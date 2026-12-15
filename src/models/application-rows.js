/** Map SERNANP columns to the existing application contract; no SQL rewriting. */
const applicationFields = {
  PK_comprobante: 'id',
  var_evento_id: 'evento_id',
  var_origen: 'origen',
  var_compra_id: 'compra_id',
  jsn_payload: 'payload',
  var_payload_hash: 'payload_hash',
  var_estado: 'estado',
  var_estado_fiscal: 'estado_fiscal',
  var_estado_documentos: 'estado_documentos',
  jsn_resultado_emision: 'resultado_emision',
  var_version_plantilla: 'version_plantilla',
  var_serie: 'serie',
  int_numero: 'numero',
  int_intentos: 'intentos',
  tsp_fec_proximo_intento: 'proximo_intento',
  tsp_fec_reserva_hasta: 'reserva_hasta',
  var_reserva_token: 'reserva_token',
  var_ultimo_error: 'ultimo_error',
  tsp_fec_creacion: 'creado_en',
  tsp_fec_modificacion: 'actualizado_en',
  PK_documento: 'id',
  FK_comprobante: 'comprobante_id',
  var_tipo: 'tipo',
  var_clave: 'clave',
  var_sha256: 'sha256',
  int_bytes: 'bytes',
  PK_entrega: 'id',
  PK_auditoria: 'id',
  var_accion: 'accion',
  var_actor: 'actor',
  var_detalle: 'detalle',
  var_ambiente: 'ambiente',
  jsn_solicitud: 'solicitud',
  var_zip_base64: 'zip_base64',
  var_respuesta_soap: 'respuesta_soap',
  int_http_status: 'http_status',
  tsp_fec_respuesta: 'fecha_respuesta',
  var_error_transporte: 'error_transporte',
  PK_sunat_control: 'id',
  var_operacion_id: 'operacion_id',
  tsp_fec_disponible_desde: 'disponible_desde',
};
export function withApplicationRows(database, { sunat = false } = {}) {
  return {
    query: async (sql, values = []) =>
      (await database.query(sql, values)).map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([key, value]) => [
            (sunat && key === 'PK_comprobante' ? 'comprobante_id' : applicationFields[key]) ?? key,
            value,
          ]),
        ),
      ),
    transaction: (work) => database.transaction((tx) => work(withApplicationRows(tx, { sunat }))),
  };
}
