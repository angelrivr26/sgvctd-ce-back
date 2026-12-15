import { withApplicationRows } from './application-rows.js';
import { applicationNow, addMilliseconds, addSeconds } from '../utils/time.js';

export function createSunatModel(database) {
  database = withApplicationRows(database, { sunat: true });
  const get = async (id) =>
    (await database.query('SELECT * FROM t_sunat_envio WHERE "PK_comprobante"=$1', [id]))[0] ??
    null;
  return {
    get,
    async nextNumber() {
      return String(
        (
          await database.query('SELECT nextval(\'t_sunat_envio_int_numero_seq\') AS "int_numero"')
        )[0].numero,
      );
    },
    async prepare(id, request) {
      // FASE 2/6, persistencia previa al envio.
      // LLAMADO POR: sunat.service.js -> prepareRequest(), despues de signUblXml().
      // HACE: inserta la UBL firmada en sunat_envios con estado PREPARADO. No abre red.
      // CONTINUA EN: sunat.service.js -> sendPreparedRequest().
      const now = applicationNow();
      await database.query(
        `INSERT INTO t_sunat_envio("PK_comprobante","var_ambiente","var_serie","int_numero","jsn_solicitud","tsp_fec_creacion")
         VALUES($1,$2,$3,$4,$5::jsonb,$6)
         ON CONFLICT("PK_comprobante") DO NOTHING RETURNING "PK_comprobante"`,
        [id, request.ambiente, request.serie, request.numero, JSON.stringify(request), now],
      );
      return get(id);
    },
    async beginSend(id, zip, timeoutMs) {
      // FASE 2/6, compuerta de envio.
      // LLAMADO POR: sunat.service.js -> transport.send(), callback onPrepared, antes del POST.
      // HACE: deja pasar un solo envio a la vez y cambia la fila a ENVIO_INICIADO.
      // CONTINUA EN: el mismo transport.send() hace el POST. Si devuelve false, no hay red.
      const now = applicationNow();
      const availableAt = addMilliseconds(now, timeoutMs + 10000);
      return database.transaction(async (tx) => {
        // Una fila de control inactiva creada con el reloj historico de BD se normaliza
        // una sola vez; no modifica comprobantes ni diarios fiscales anteriores.
        await tx.query(
          `UPDATE t_sunat_control SET "tsp_fec_disponible_desde"=$1
           WHERE "PK_sunat_control"=1 AND "var_operacion_id" IS NULL AND "tsp_fec_disponible_desde">$2 RETURNING "PK_sunat_control"`,
          [now, addSeconds(now, 600)],
        );
        const gate = await tx.query(
          `UPDATE t_sunat_control SET "var_operacion_id"=$1,
           "tsp_fec_disponible_desde"=$2
           WHERE "PK_sunat_control"=1 AND "tsp_fec_disponible_desde"<=$3 RETURNING "PK_sunat_control"`,
          [id, availableAt, now],
        );
        if (!gate.length) return false;
        const started = await tx.query(
          `UPDATE t_sunat_envio SET "var_estado"='ENVIO_INICIADO',"var_zip_base64"=$2
           WHERE "PK_comprobante"=$1 AND "var_estado"='PREPARADO' RETURNING "PK_comprobante"`,
          [id, zip.toString('base64')],
        );
        if (!started.length)
          await tx.query(
            `UPDATE t_sunat_control SET "tsp_fec_disponible_desde"=$2,"var_operacion_id"=NULL
             WHERE "PK_sunat_control"=1 AND "var_operacion_id"=$1 RETURNING "PK_sunat_control"`,
            [id, now],
          );
        return started.length === 1;
      });
    },
    async saveResponse(id, { text, httpStatus }, date) {
      // FASE 3/6, diario crudo de respuesta.
      // LLAMADO POR: sunat.service.js -> transport.send(), callback onResponse.
      // HACE: guarda el SOAP tal como llego y libera la compuerta. Todavia no decide aceptado o rechazado.
      // CONTINUA EN: parseSunatResponse() dentro del mismo send().
      await database.transaction(async (tx) => {
        const saved = await tx.query(
          `UPDATE t_sunat_envio SET "var_estado"='RESPONDIDO',"var_respuesta_soap"=$2,
           "int_http_status"=$3,"tsp_fec_respuesta"=$4 WHERE "PK_comprobante"=$1 AND "var_estado"='ENVIO_INICIADO'
           RETURNING "PK_comprobante"`,
          [id, text, httpStatus, date],
        );
        if (!saved.length) throw new Error('No se pudo persistir la respuesta SUNAT.');
        await tx.query(
          `UPDATE t_sunat_control SET "tsp_fec_disponible_desde"=$2,"var_operacion_id"=NULL
           WHERE "PK_sunat_control"=1 AND "var_operacion_id"=$1 RETURNING "PK_sunat_control"`,
          [id, addSeconds(date, 5)],
        );
      });
    },
    async saveTransportError(id, code) {
      // RESULTADO INCIERTO. No es un reintento.
      // LLAMADO POR: sunat.service.js -> sendPreparedRequest(), si el POST ya empezo y fallo la lectura.
      // HACE: anota el error de transporte y deja la fila en ENVIO_INICIADO.
      // CONTINUA EN: consultarResultado(), que se niega a reenviar esa operacion.
      await database.query(
        `UPDATE t_sunat_envio SET "var_error_transporte"=$2
         WHERE "PK_comprobante"=$1 AND "var_estado"='ENVIO_INICIADO' RETURNING "PK_comprobante"`,
        [
          id,
          String(code)
            .replace(/[^A-Za-z0-9_:-]/g, '')
            .slice(0, 80),
        ],
      );
    },
    async retryAfterSoapFault(id) {
      await database.query(
        `UPDATE t_sunat_envio SET "var_estado"='PREPARADO',"var_respuesta_soap"=NULL,"int_http_status"=NULL,
         "tsp_fec_respuesta"=NULL,"var_error_transporte"=NULL
         WHERE "PK_comprobante"=$1 AND "var_estado"='RESPONDIDO' RETURNING "PK_comprobante"`,
        [id],
      );
    },
  };
}
