import { applicationNow } from '../utils/time.js';

/** Solo persistencia de resumen; no cambia el diario de sendBill de facturas. */
export function createSunatResumenModel(database) {
  const persist = (sql, values, action, detail) =>
    database.transaction(async (tx) => {
      const rows = await tx.query(sql, values);
      if (rows.length)
        await tx.query(
          `INSERT INTO t_auditoria("FK_comprobante","var_accion","var_actor","var_detalle","tsp_fec_creacion")
       VALUES($1,$2,'WORKER',$3,$4) RETURNING "PK_auditoria"`,
          [values[0], action, detail, applicationNow()],
        );
      return rows.length === 1;
    });
  return {
    async nextNumber(environment, ruc, date) {
      const rows = await database.query(
        `INSERT INTO t_sunat_resumen_contador(var_ambiente,var_ruc,dat_fecha,int_numero)
         VALUES($1,$2,$3,1)
         ON CONFLICT(var_ambiente,var_ruc,dat_fecha) DO UPDATE
         SET int_numero=t_sunat_resumen_contador.int_numero+1
         WHERE t_sunat_resumen_contador.int_numero<99999 RETURNING int_numero`,
        [environment, ruc, date],
      );
      if (!rows.length) throw new Error('Se agotaron los correlativos diarios del resumen.');
      return String(rows[0].int_numero);
    },
    async saveTicket(id, ticket) {
      return persist(
        `UPDATE t_sunat_envio SET "jsn_solicitud"=jsonb_set("jsn_solicitud",'{resumen,ticket}',to_jsonb($2::text))
         WHERE "PK_comprobante"=$1 AND "var_estado"='RESPONDIDO'
         AND "jsn_solicitud"->'resumen'->>'ticket' IS NULL RETURNING "PK_comprobante"`,
        [id, ticket],
        'RESUMEN_TICKET_RECIBIDO',
        `Ticket SUNAT: ${ticket}`,
      );
    },
    async saveStatus(id, ticket, response) {
      // CAS: una consulta tardia no reemplaza una CDR ya persistida.
      return persist(
        `UPDATE t_sunat_envio SET
         "jsn_solicitud"=jsonb_set("jsn_solicitud",'{resumen,resultado}', $3::jsonb)
         WHERE "PK_comprobante"=$1 AND "var_estado"='RESPONDIDO'
         AND "jsn_solicitud"->'resumen'->>'ticket'=$2
         AND "jsn_solicitud"->'resumen'->'resultado' IS NULL RETURNING "PK_comprobante"`,
        [id, ticket, JSON.stringify({ ...response, fechaRespuesta: applicationNow() })],
        'RESUMEN_CDR_RECIBIDA',
        `CDR del Resumen Diario; ticket SUNAT: ${ticket}`,
      );
    },
    async savePoll(id, ticket, response) {
      await database.query(
        `UPDATE t_sunat_envio SET
         "jsn_solicitud"=jsonb_set("jsn_solicitud",'{resumen,ultimaConsulta}', $3::jsonb)
         WHERE "PK_comprobante"=$1 AND "var_estado"='RESPONDIDO'
         AND "jsn_solicitud"->'resumen'->>'ticket'=$2
         AND "jsn_solicitud"->'resumen'->'resultado' IS NULL RETURNING "PK_comprobante"`,
        [id, ticket, JSON.stringify({ ...response, fechaRespuesta: applicationNow() })],
      );
    },
  };
}
