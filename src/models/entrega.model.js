import { withApplicationRows } from './application-rows.js';
import { randomUUID } from 'node:crypto';
import { applicationNow, addSeconds } from '../utils/time.js';

export function createEntregaModel(database) {
  database = withApplicationRows(database);
  return {
    claim(limit, leaseSeconds) {
      // FASES 5 y 6/6.
      // LLAMADO POR: workers/procesamiento.worker.js -> deliver().
      // HACE: reserva entregas PENDIENTES, o PROCESANDO con reserva vencida, sin tomar la misma dos veces.
      // CONTINUA EN: services/entrega.service.js -> process().
      const now = applicationNow();
      const leaseUntil = addSeconds(now, leaseSeconds);
      return database.transaction((tx) =>
        tx.query(
          `WITH candidates AS (
        SELECT "PK_entrega" FROM t_entrega WHERE ("var_estado"='PENDIENTE' AND "tsp_fec_proximo_intento"<=$2)
        OR ("var_estado"='PROCESANDO' AND "tsp_fec_reserva_hasta"<$2)
        ORDER BY "tsp_fec_proximo_intento","tsp_fec_creacion","PK_entrega" FOR UPDATE SKIP LOCKED LIMIT $1
      ) UPDATE t_entrega e SET "var_estado"='PROCESANDO',"int_intentos"=e."int_intentos"+1,
        "var_reserva_token"=$3,"tsp_fec_reserva_hasta"=$4,"tsp_fec_modificacion"=$2
        FROM candidates WHERE e."PK_entrega"=candidates."PK_entrega" RETURNING e.*`,
          [limit, now, randomUUID(), leaseUntil],
        ),
      );
    },
    complete(job, state) {
      // FIN DE LA ENTREGA.
      // LLAMADO POR: entrega.service.js -> process(), cuando el destino respondio bien.
      // HACE: marca la entrega terminada y deja auditoria. No vuelve a SUNAT.
      // CONTINUA EN: aqui cierra el recorrido de esa entrega.
      const now = applicationNow();
      return database.transaction(async (tx) => {
        const updated = await tx.query(
          `UPDATE t_entrega SET "var_estado"=$3,"var_ultimo_error"=NULL,
          "var_reserva_token"=NULL,"tsp_fec_reserva_hasta"=NULL,"tsp_fec_modificacion"=$4
          WHERE "PK_entrega"=$1 AND "var_reserva_token"=$2 RETURNING "PK_entrega"`,
          [job.id, job.reserva_token, state, now],
        );
        if (updated.length)
          await tx.query(
            `INSERT INTO t_auditoria("FK_comprobante","var_accion","var_actor","var_detalle","tsp_fec_creacion")
          VALUES($1,$2,'WORKER',$3,$4) RETURNING "PK_auditoria"`,
            [job.comprobante_id, `${job.tipo}_${state}`, job.id, now],
          );
      });
    },
    fail(job, retry, delaySeconds) {
      // RUTA DE ERROR DE ENTREGA. No cambia el resultado fiscal ni llama a SUNAT.
      // LLAMADO POR: entrega.service.js -> process(), cuando el callback o el archivo local fallan.
      // CONTINUA EN: si quedan intentos, el siguiente deliver() vuelve a tomar la misma entrega.
      const now = applicationNow();
      return database.query(
        `UPDATE t_entrega SET "var_estado"=$3,"var_ultimo_error"=$4,
        "tsp_fec_proximo_intento"=$5,"var_reserva_token"=NULL,"tsp_fec_reserva_hasta"=NULL,"tsp_fec_modificacion"=$6
        WHERE "PK_entrega"=$1 AND "var_reserva_token"=$2 RETURNING "PK_entrega"`,
        [
          job.id,
          job.reserva_token,
          retry ? 'PENDIENTE' : 'REQUIERE_ATENCION',
          'No se pudo completar la entrega. Verifique el servicio destino.',
          addSeconds(now, delaySeconds),
          now,
        ],
      );
    },
  };
}
