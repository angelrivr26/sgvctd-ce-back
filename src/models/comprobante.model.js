import { withApplicationRows } from './application-rows.js';
import { randomUUID } from 'node:crypto';
import { canonicalJson, digest } from '../utils/security.js';
import { AppError } from '../utils/errors.js';
import { validateEmissionResult } from '../validators/resultado-emision.validator.js';
import { applicationNow, addSeconds } from '../utils/time.js';
import { isSunatPermissionFault } from '../utils/sunat-permission-fault.js';
import { compraSchema } from '../validators/compra.validator.js';
import {
  desglosarIgvIncluido,
  entradaComercialGuardada,
  obtenerReglaTributaria,
} from '../services/igv-incluido.service.js';

function validateDocumentSet(documents, templateVersion) {
  const types = documents.map((document) => document.tipo);
  if (
    documents.length !== 3 ||
    new Set(types).size !== 3 ||
    !['PDF', 'XML', 'CDR'].every((type) => types.includes(type)) ||
    !templateVersion
  )
    throw new Error('El conjunto de documentos esta incompleto.');
}

export function createComprobanteModel(database) {
  database = withApplicationRows(database);
  const audit = (db, id, action, actor, detail = '') => {
    const now = applicationNow();
    return db.query(
      `INSERT INTO t_auditoria("FK_comprobante","var_accion","var_actor","var_detalle","tsp_fec_creacion")
       VALUES($1,$2,$3,$4,$5) RETURNING "PK_auditoria"`,
      [id, action, actor, detail.slice(0, 500), now],
    );
  };
  const delivery = (db, id, type) => {
    const now = applicationNow();
    return db.query(
      `INSERT INTO t_entrega(
         "PK_entrega","FK_comprobante","var_tipo","tsp_fec_proximo_intento","tsp_fec_creacion","tsp_fec_modificacion"
       ) VALUES($1,$2,$3,$4,$4,$4) RETURNING "PK_entrega"`,
      [randomUUID(), id, type, now],
    );
  };
  async function get(id, db = database) {
    const rows = await db.query('SELECT * FROM t_comprobante WHERE "PK_comprobante"=$1', [id]);
    if (!rows.length) throw new AppError(404, 'NO_ENCONTRADO', 'Comprobante no encontrado.');
    return rows[0];
  }
  return {
    get,
    async receive(
      input,
      actor = 'BOLETOS',
      { issuer = null, centralizeIssuer = false, defaultAffectation = '', boletosSchema = '' } = {},
    ) {
      // guardar la compra una sola vez, incluso si llegan solicitudes duplicadas al mismo tiempo
      // FASE 1/6. Fin de la recepcion HTTP.
      // LLAMADO POR: services/comprobante.service.js -> receive().
      // HACE: inserta la compra. Si eventoId o compraId ya existen con el mismo contenido, devuelve la fila anterior.
      // CONTINUA EN: el controller responde 202. El worker retoma despues en claim().
      const { eventoId } = input;
      const existingSql =
        'SELECT * FROM t_comprobante WHERE "var_evento_id"=$1 OR ("var_origen"=$2 AND "var_compra_id"=$3)';
      const existingValues = [eventoId, input.origen, input.compraId];
      const conflict = () =>
        new AppError(
          409,
          'CONFLICTO_IDEMPOTENCIA',
          'El evento o la compra ya existe con datos diferentes.',
        );
      const duplicateResult = (existing) => {
        if (existing.length !== 1 || existing[0].compra_id !== input.compraId) throw conflict();
        const { eventoId: ignored, ...incomingData } = input;
        const omittedAffectation = input.detalle?.some((line) => line.afectacion === undefined);
        if (input.emisor !== undefined && !omittedAffectation) {
          // El mensaje antiguo debe coincidir con su snapshot, incluso si cambio el .env.
          if (existing[0].payload_hash !== digest(canonicalJson(incomingData))) throw conflict();
        } else {
          // Omitir datos fiscales centralizados no cambia el snapshot ni consulta la regla actual.
          const { eventoId: oldEvent, ...savedData } = entradaComercialGuardada(
            existing[0].payload,
          );
          if (input.emisor === undefined) delete savedData.emisor;
          const { emisor: ignoredIssuer, ...withoutIssuer } = incomingData;
          const newData = input.emisor === undefined ? withoutIssuer : incomingData;
          if (omittedAffectation)
            savedData.detalle = savedData.detalle.map((line, index) => {
              if (input.detalle[index]?.afectacion !== undefined) return line;
              const { afectacion: ignoredAffectation, ...commercialLine } = line;
              return commercialLine;
            });
          if (canonicalJson(savedData) !== canonicalJson(newData)) throw conflict();
        }
        return { record: existing[0], duplicate: true };
      };
      const now = applicationNow();
      return database.transaction(async (tx) => {
        const previous = await tx.query(existingSql, existingValues);
        if (previous.length) return duplicateResult(previous);
        let payload = input;
        if (centralizeIssuer) {
          if (issuer && input.emisor && canonicalJson(issuer) !== canonicalJson(input.emisor))
            throw new AppError(
              409,
              'EMISOR_NO_COINCIDE',
              'El emisor recibido no coincide con SUNAT_EMISOR_* de Comprobantes.',
            );
          const selectedIssuer = issuer || input.emisor;
          if (!selectedIssuer)
            throw new AppError(
              503,
              'EMISOR_NO_CONFIGURADO',
              'Configure SUNAT_EMISOR_RUC, SUNAT_EMISOR_RAZON_SOCIAL y SUNAT_EMISOR_DIRECCION en Comprobantes.',
            );
          // El contrato comercial actual omite afectacion en todas las lineas.
          // Los mensajes antiguos explicitos o mixtos conservan su tratamiento anterior.
          if (input.detalle.every((line) => line.afectacion === undefined)) {
            const rule = await obtenerReglaTributaria(tx, selectedIssuer.ruc, boletosSchema);
            payload = desglosarIgvIncluido(input, rule);
          }
          const detalle = payload.detalle.map((line) => {
            // Mensajes antiguos conservan su afectacion; solo resolver campos omitidos en compras nuevas.
            if (line.afectacion !== undefined) return line;
            if (!['EXONERADO', 'INAFECTO'].includes(defaultAffectation))
              throw new AppError(
                503,
                'AFECTACION_NO_CONFIGURADA',
                'Configure SUNAT_AFECTACION en Comprobantes como EXONERADO o INAFECTO.',
              );
            if (line.impuesto !== '0.00')
              throw new AppError(
                422,
                'AFECTACION_IMPUESTO_INCOMPATIBLE',
                'La afectacion centralizada de este contrato requiere impuesto cero.',
              );
            return { ...line, afectacion: defaultAffectation };
          });
          payload = compraSchema.parse({ ...payload, emisor: selectedIssuer, detalle });
        }
        const { eventoId: storedEvent, ...businessData } = payload;
        const hash = digest(canonicalJson(businessData));
        const inserted = await tx.query(
          `INSERT INTO t_comprobante(
             "PK_comprobante","var_evento_id","var_origen","var_compra_id","jsn_payload","var_payload_hash",
             "tsp_fec_proximo_intento","tsp_fec_creacion","tsp_fec_modificacion"
           ) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$7,$7)
           ON CONFLICT DO NOTHING RETURNING *`,
          [
            randomUUID(),
            eventoId,
            payload.origen,
            payload.compraId,
            JSON.stringify(payload),
            hash,
            now,
          ],
        );
        if (inserted.length) {
          await audit(tx, inserted[0].id, 'COMPRA_RECIBIDA', actor);
          return { record: inserted[0], duplicate: false };
        }
        return duplicateResult(await tx.query(existingSql, existingValues));
      });
    },
    // CONSULTAS: list/detail no avanzan el flujo; solo presentan el estado actual.
    async list(filters) {
      const values = [];
      const clauses = [];
      const add = (expression, value) => {
        values.push(value);
        clauses.push(expression.replace('?', `$${values.length}`));
      };
      if (filters.fecha)
        add(
          "((\"jsn_payload\"->>'fechaPago')::timestamptz AT TIME ZONE 'America/Lima')::date = ?::date",
          filters.fecha,
        );
      if (filters.estado) add('"var_estado" = ?', filters.estado);
      if (filters.modalidad) add('"jsn_payload"->>\'modalidad\' = ?', filters.modalidad);
      if (filters.tipo) add('"jsn_payload"->>\'tipoComprobante\' = ?', filters.tipo);
      if (filters.buscar) {
        values.push(`%${filters.buscar.replace(/[\\%_]/g, '\\$&')}%`);
        const bind = `$${values.length}`;
        clauses.push(
          `("var_compra_id" ILIKE ${bind} OR "jsn_payload"->'comprador'->>'nombre' ILIKE ${bind} OR "jsn_payload"->'comprador'->>'numeroDocumento' ILIKE ${bind})`,
        );
      }
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const totals = await database.query(
        `SELECT count(*)::int AS total,
        count(*) FILTER(WHERE "var_estado"='PENDIENTE')::int AS pendientes,
        count(*) FILTER(WHERE "var_estado"='PROCESANDO')::int AS procesando,
        count(*) FILTER(WHERE "var_estado"='PROCESADO')::int AS procesados,
        count(*) FILTER(WHERE "var_estado"='REQUIERE_ATENCION')::int AS incidencias
        FROM t_comprobante ${where}`,
        values,
      );
      const rows = await database.query(
        `SELECT c.*,
        (SELECT e."var_estado" FROM t_entrega e WHERE e."FK_comprobante"=c."PK_comprobante" AND e."var_tipo"='CORREO' ORDER BY e."tsp_fec_creacion" DESC,e."PK_entrega" DESC LIMIT 1) AS estado_correo
        FROM t_comprobante c ${where}
        ORDER BY (c."jsn_payload"->>'fechaPago')::timestamptz DESC,c."tsp_fec_creacion" DESC,c."PK_comprobante" DESC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, filters.limite, (filters.pagina - 1) * filters.limite],
      );
      return { rows, summary: totals[0], page: filters.pagina, limit: filters.limite };
    },
    async detail(id) {
      const record = await get(id);
      const [documents, deliveries, history] = await Promise.all([
        database.query(
          'SELECT "PK_documento","var_tipo","var_clave","var_sha256","int_bytes" FROM t_documento WHERE "FK_comprobante"=$1 ORDER BY "var_tipo"',
          [id],
        ),
        database.query(
          'SELECT "PK_entrega","var_tipo","var_estado","int_intentos","var_ultimo_error","tsp_fec_creacion","tsp_fec_modificacion" FROM t_entrega WHERE "FK_comprobante"=$1 ORDER BY "tsp_fec_creacion" DESC,"PK_entrega" DESC',
          [id],
        ),
        database.query(
          'SELECT "var_accion","var_actor","var_detalle","tsp_fec_creacion" FROM t_auditoria WHERE "FK_comprobante"=$1 ORDER BY "tsp_fec_creacion" DESC,"PK_auditoria" DESC LIMIT 50',
          [id],
        ),
      ]);
      return { record, documents, deliveries, history };
    },
    async claim(limit, leaseSeconds) {
      // FASE 2/6.
      // LLAMADO POR: workers/procesamiento.worker.js -> emit().
      // HACE: toma compras PENDIENTES, o PROCESANDO con reserva vencida, y les pone un token temporal.
      // CONTINUA EN: services/procesamiento.service.js -> process().
      const token = randomUUID();
      const now = applicationNow();
      const leaseUntil = addSeconds(now, leaseSeconds);
      return database.transaction((tx) =>
        tx.query(
          `WITH candidates AS (
        SELECT "PK_comprobante" FROM t_comprobante WHERE ("var_estado"='PENDIENTE' AND "tsp_fec_proximo_intento" <= $2)
           OR ("var_estado"='PROCESANDO' AND "tsp_fec_reserva_hasta" < $2)
        ORDER BY "tsp_fec_proximo_intento","tsp_fec_creacion","PK_comprobante" FOR UPDATE SKIP LOCKED LIMIT $1
      ) UPDATE t_comprobante c SET "var_estado"='PROCESANDO',"int_intentos"=c."int_intentos"+1,
        "tsp_fec_reserva_hasta"=$3,"var_reserva_token"=$4,"tsp_fec_modificacion"=$2
        FROM candidates WHERE c."PK_comprobante"=candidates."PK_comprobante" RETURNING c.*`,
          [limit, now, leaseUntil, token],
        ),
      );
    },
    async saveEmission(record, result) {
      // FASE 3/6, rama aceptada.
      // LLAMADO POR: services/procesamiento.service.js -> confirmEmission().
      // HACE: guarda serie, numero y CDR aceptada. Todavia no crea PDF.
      // CONTINUA EN: startDocuments(), llamado por generateDocuments().
      const confirmed = validateEmissionResult(result, record.id);
      const now = applicationNow();
      return database.transaction(async (tx) => {
        const updated = await tx.query(
          `UPDATE t_comprobante SET "jsn_resultado_emision"=$3::jsonb,"var_estado_fiscal"=$4,
           "var_serie"=$5,"int_numero"=$6,"var_estado_documentos"='PENDIENTES',"tsp_fec_modificacion"=$7
           WHERE "PK_comprobante"=$1 AND "var_reserva_token"=$2 AND "var_estado"='PROCESANDO'
             AND "jsn_resultado_emision" IS NULL RETURNING *`,
          [
            record.id,
            record.reserva_token,
            JSON.stringify(confirmed),
            confirmed.estadoFiscal,
            confirmed.serie,
            confirmed.numero,
            now,
          ],
        );
        if (!updated.length) return null;
        await audit(
          tx,
          record.id,
          'EMISION_SUNAT_CONFIRMADA',
          'WORKER',
          `${confirmed.serie}-${confirmed.numero}`,
        );
        return updated[0];
      });
    },
    async saveRejection(record, result) {
      // FASE 3/6, rama rechazada.
      // LLAMADO POR: services/procesamiento.service.js -> confirmEmission().
      // HACE: cierra el comprobante en REQUIERE_ATENCION y crea solo la entrega BOLETOS.
      // CONTINUA EN: salta el PDF y el correo. El worker de entregas avisa a Boletos.
      const rejected = validateEmissionResult(result, record.id, 'RECHAZADO');
      const now = applicationNow();
      return database.transaction(async (tx) => {
        const saved = await tx.query(
          `UPDATE t_comprobante SET "jsn_resultado_emision"=$3::jsonb,"var_estado_fiscal"=$4,
           "var_serie"=$5,"int_numero"=$6,"var_estado"='REQUIERE_ATENCION',"var_estado_documentos"='NO_HABILITADOS',
           "var_ultimo_error"=$7,"tsp_fec_reserva_hasta"=NULL,"var_reserva_token"=NULL,"tsp_fec_modificacion"=$8
           WHERE "PK_comprobante"=$1 AND "var_reserva_token"=$2 AND "var_estado"='PROCESANDO' AND "jsn_resultado_emision" IS NULL RETURNING "PK_comprobante"`,
          [
            record.id,
            record.reserva_token,
            JSON.stringify(rejected),
            rejected.estadoFiscal,
            rejected.serie,
            rejected.numero,
            `SUNAT ${rejected.respuestaSunat.codigo}: ${rejected.respuestaSunat.descripcion}`.slice(
              0,
              500,
            ),
            now,
          ],
        );
        if (!saved.length) return false;
        await delivery(tx, record.id, 'BOLETOS');
        await audit(
          tx,
          record.id,
          'RESPUESTA_SUNAT_NO_ACEPTADA',
          'WORKER',
          rejected.respuestaSunat.codigo,
        );
        return true;
      });
    },
    async defer(record) {
      // ESPERA, no es un paso nuevo.
      // LLAMADO POR: procesamiento.service.js -> confirmEmission(), cuando SUNAT esta ocupada.
      // HACE: suelta la reserva y devuelve un intento. No llama a SUNAT.
      // CONTINUA EN: el siguiente ciclo del worker vuelve a claim().
      const now = applicationNow();
      await database.query(
        `UPDATE t_comprobante SET "var_estado"='PENDIENTE',"int_intentos"=GREATEST(0,"int_intentos"-1),
         "tsp_fec_proximo_intento"=$3,"tsp_fec_reserva_hasta"=NULL,"var_reserva_token"=NULL,"tsp_fec_modificacion"=$4
         WHERE "PK_comprobante"=$1 AND "var_reserva_token"=$2 AND "var_estado"='PROCESANDO' RETURNING "PK_comprobante"`,
        [record.id, record.reserva_token, addSeconds(now, 5), now],
      );
    },
    async startDocuments(record) {
      // FASE 4/6.
      // LLAMADO POR: services/procesamiento.service.js -> generateDocuments().
      // HACE: marca GENERANDO solo si la emision ya quedo COMPLETADO y el token sigue vigente.
      // CONTINUA EN: services/documentos.service.js -> generate().
      const now = applicationNow();
      const rows = await database.query(
        `UPDATE t_comprobante SET "var_estado_documentos"='GENERANDO',"tsp_fec_modificacion"=$3
         WHERE "PK_comprobante"=$1 AND "var_reserva_token"=$2 AND "var_estado"='PROCESANDO'
           AND "jsn_resultado_emision"->>'estado'='COMPLETADO' RETURNING *`,
        [record.id, record.reserva_token, now],
      );
      return rows[0] ?? null;
    },
    async complete(record, documents, templateVersion) {
      // FASE 4/6, cierre documental.
      // LLAMADO POR: services/procesamiento.service.js -> generateDocuments().
      // HACE: deja el comprobante PROCESADO y crea dos entregas: BOLETOS y CORREO.
      // CONTINUA EN: workers/procesamiento.worker.js -> deliver().
      const now = applicationNow();
      return database.transaction(async (tx) => {
        const updated = await tx.query(
          `UPDATE t_comprobante SET "var_estado"='PROCESADO',"var_estado_documentos"='DISPONIBLES',
          "var_version_plantilla"=$3,"var_ultimo_error"=NULL,"tsp_fec_reserva_hasta"=NULL,"var_reserva_token"=NULL,"tsp_fec_modificacion"=$4
          WHERE "PK_comprobante"=$1 AND "var_reserva_token"=$2 AND "var_estado"='PROCESANDO'
            AND "jsn_resultado_emision" IS NOT NULL AND "var_estado_documentos"='GENERANDO'
          RETURNING "PK_comprobante","var_serie","int_numero"`,
          [record.id, record.reserva_token, templateVersion, now],
        );
        if (!updated.length) return false;
        validateDocumentSet(documents, templateVersion);
        for (const document of documents) {
          await tx.query(
            `INSERT INTO t_documento("PK_documento","FK_comprobante","var_tipo","var_clave","var_sha256","int_bytes")
            VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT("FK_comprobante","var_tipo") DO UPDATE
            SET "var_clave"=EXCLUDED."var_clave","var_sha256"=EXCLUDED."var_sha256","int_bytes"=EXCLUDED."int_bytes" RETURNING "PK_documento"`,
            [
              randomUUID(),
              record.id,
              document.tipo,
              document.clave,
              document.sha256,
              document.bytes,
            ],
          );
        }
        await delivery(tx, record.id, 'BOLETOS');
        await delivery(tx, record.id, 'CORREO');
        await audit(
          tx,
          record.id,
          'DOCUMENTOS_DISPONIBLES',
          'WORKER',
          `${updated[0].serie}-${updated[0].numero}`,
        );
        return true;
      });
    },
    async fail(record, { message, retry, uncertain = false, fiscalState, delaySeconds = 5 }) {
      // RUTA DE ERROR. No borra una emision ya confirmada.
      // LLAMADO POR: procesamiento.service.js -> process() o confirmEmission().
      // HACE: programa otro intento o pasa a REQUIERE_ATENCION. Si ya no hay reintento, avisa a Boletos.
      // CONTINUA EN: un reintento vuelve a la fase 2. Sin reintento, se avisa a Boletos.
      const now = applicationNow();
      return database.transaction(async (tx) => {
        const updated = await tx.query(
          `UPDATE t_comprobante SET "var_estado"=$3,
          "var_estado_fiscal"=CASE WHEN "jsn_resultado_emision" IS NOT NULL THEN "var_estado_fiscal" ELSE $4 END,
          "var_estado_documentos"=CASE WHEN "jsn_resultado_emision" IS NOT NULL THEN 'ERROR' ELSE "var_estado_documentos" END,
          "var_ultimo_error"=$5,
          "tsp_fec_proximo_intento"=$6,"tsp_fec_reserva_hasta"=NULL,"var_reserva_token"=NULL,"tsp_fec_modificacion"=$7
          WHERE "PK_comprobante"=$1 AND "var_reserva_token"=$2 AND "var_estado"='PROCESANDO' RETURNING "PK_comprobante"`,
          [
            record.id,
            record.reserva_token,
            retry ? 'PENDIENTE' : 'REQUIERE_ATENCION',
            fiscalState || (uncertain ? 'RESULTADO_INCIERTO' : 'PENDIENTE'),
            message.slice(0, 500),
            addSeconds(now, delaySeconds),
            now,
          ],
        );
        if (!updated.length) return;
        await audit(
          tx,
          record.id,
          retry ? 'REINTENTO_PROGRAMADO' : 'REQUIERE_ATENCION',
          'WORKER',
          message,
        );
        if (!retry) await delivery(tx, record.id, 'BOLETOS');
      });
    },
    // FUERA DEL FLUJO AUTOMATICO. Lo llama el panel: POST /comprobantes/:id/reintentar.
    // Vuelve a PENDIENTE para que el worker retome la fase 2. No reenvia un rechazo SUNAT.
    async retry(id, actor) {
      const now = applicationNow();
      return database.transaction(async (tx) => {
        const updated = await tx.query(
          `UPDATE t_comprobante SET "var_estado"='PENDIENTE',"int_intentos"=0,
          "tsp_fec_proximo_intento"=$2,"var_ultimo_error"=NULL,"tsp_fec_modificacion"=$2
          WHERE "PK_comprobante"=$1 AND "var_estado"='REQUIERE_ATENCION'
          AND COALESCE("jsn_resultado_emision"->>'estado','')<>'RECHAZADO' RETURNING *`,
          [id, now],
        );
        if (!updated.length) {
          await get(id, tx);
          throw new AppError(
            409,
            'ESTADO_INVALIDO',
            'Solo se pueden reintentar incidencias recuperables. Un rechazo SUNAT persistido requiere revisar los datos de origen.',
          );
        }
        // La fila de la compra sigue bloqueada: el worker no puede reservarla hasta el commit.
        // Reutilizar numero y XML, conservando el SOAP anterior antes de limpiar la respuesta activa.
        const [submission] = await tx.query(
          'SELECT * FROM t_sunat_envio WHERE "PK_comprobante"=$1 FOR UPDATE',
          [id],
        );
        if (
          !updated[0].resultado_emision &&
          submission?.estado === 'RESPONDIDO' &&
          isSunatPermissionFault(submission.respuesta_soap)
        ) {
          const archived = JSON.stringify([
            {
              codigo: '0111',
              soap: submission.respuesta_soap,
              httpStatus: submission.http_status,
              fechaRespuesta: submission.fecha_respuesta,
              reintentoManualEn: now,
              actor,
            },
          ]);
          await tx.query(
            `UPDATE t_sunat_envio SET "jsn_solicitud"=jsonb_set("jsn_solicitud",'{excepcionesPrevias}',
               COALESCE("jsn_solicitud"->'excepcionesPrevias','[]'::jsonb) || $2::jsonb),
             "var_estado"='PREPARADO',"var_respuesta_soap"=NULL,"int_http_status"=NULL,
             "tsp_fec_respuesta"=NULL,"var_error_transporte"=NULL
             WHERE "PK_comprobante"=$1 RETURNING "PK_comprobante"`,
            [id, archived],
          );
          await audit(
            tx,
            id,
            'REINTENTO_PERMISO_SUNAT',
            actor,
            'Fault 0111 archivado en solicitud.excepcionesPrevias; mismo XML, serie y numero.',
          );
        }
        await audit(tx, id, 'REINTENTO_MANUAL', actor);
        return updated[0];
      });
    },
    async resend(id, actor) {
      return database.transaction(async (tx) => {
        await tx.query(
          'SELECT "PK_comprobante" FROM t_comprobante WHERE "PK_comprobante"=$1 FOR UPDATE',
          [id],
        );
        const record = await get(id, tx);
        if (record.estado !== 'PROCESADO')
          throw new AppError(
            409,
            'ESTADO_INVALIDO',
            'El comprobante todavia no tiene documentos disponibles.',
          );
        const pending = await tx.query(
          'SELECT "PK_entrega" FROM t_entrega WHERE "FK_comprobante"=$1 AND "var_tipo"=\'CORREO\' AND "var_estado" IN (\'PENDIENTE\',\'PROCESANDO\')',
          [id],
        );
        if (pending.length)
          throw new AppError(409, 'CORREO_PENDIENTE', 'Ya hay un envio de correo pendiente.');
        const created = await delivery(tx, id, 'CORREO');
        await audit(tx, id, 'REENVIO_CORREO_SOLICITADO', actor);
        return created[0];
      });
    },
    async retryDeliveries(id, actor) {
      const now = applicationNow();
      return database.transaction(async (tx) => {
        await get(id, tx);
        const updated = await tx.query(
          `UPDATE t_entrega SET "var_estado"='PENDIENTE',"int_intentos"=0,"var_ultimo_error"=NULL,
          "tsp_fec_proximo_intento"=$2,"tsp_fec_modificacion"=$2
          WHERE "FK_comprobante"=$1 AND "var_estado"='REQUIERE_ATENCION' RETURNING "PK_entrega"`,
          [id, now],
        );
        if (!updated.length)
          throw new AppError(
            409,
            'SIN_ENTREGAS_FALLIDAS',
            'No hay entregas fallidas para reintentar.',
          );
        await audit(tx, id, 'REINTENTO_ENTREGAS_SOLICITADO', actor);
        return { entregas: updated.length };
      });
    },
    async document(id, type) {
      const rows = await database.query(
        'SELECT * FROM t_documento WHERE "FK_comprobante"=$1 AND "var_tipo"=$2',
        [id, type],
      );
      if (!rows.length)
        throw new AppError(404, 'DOCUMENTO_NO_DISPONIBLE', 'El documento aun no esta disponible.');
      return rows[0];
    },
  };
}
