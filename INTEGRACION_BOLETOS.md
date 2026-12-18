# Integracion entre Boletos y Comprobantes

## Responsabilidad de cada backend

Boletos conserva la compra y el pago. Comprobantes recibe el contrato HTTP, guarda el trabajo,
procesa la integracion fiscal de desarrollo, genera documentos y devuelve el resultado. Ningun
proyecto debe consultar directamente las tablas internas del otro.

La integracion usa rutas versionadas bajo `/api/v1` y una clave compartida en la cabecera
`X-API-Key`. El contrato tecnico completo tambien puede consultarse con el backend iniciado en
`GET /api/openapi.json`.

## Registrar una compra pagada

```http
POST /api/v1/integraciones/boletos/compras
X-API-Key: <INTEGRATION_API_KEY>
Content-Type: application/json
```

Ejemplo minimo de desarrollo:

```json
{
  "eventoId": "8eb68b62-ff48-4f84-a04a-bf23e904cb10",
  "origen": "BOLETOS",
  "compraId": "COMPRA-10001",
  "estadoPago": "PAGADO",
  "modalidad": "NORMAL",
  "tipoComprobante": "BOLETA",
  "fechaPago": "2026-11-05T15:00:00-05:00",
  "moneda": "PEN",
  "comprador": {
    "tipoDocumento": "DNI",
    "numeroDocumento": "00000001",
    "nombre": "COMPRADOR DE PRUEBA",
    "correo": "pruebas@example.invalid"
  },
  "detalle": [
    {
      "boletoIds": ["B-10001"],
      "nombreAnp": "ANP DE PRUEBA",
      "descripcion": "Ingreso",
      "cantidad": 1,
      "precioUnitario": "30.00",
      "descuento": "0.00",
      "impuesto": "0.00",
      "total": "30.00"
    }
  ],
  "total": "30.00"
}
```

El emisor se configura solo en Comprobantes mediante SUNAT_EMISOR_RUC,
SUNAT_EMISOR_RAZON_SOCIAL y SUNAT_EMISOR_DIRECCION. Boletos no necesita configurar ni enviar
estos datos. Comprobantes guarda una copia del emisor con la compra antes de responder 202;
el procesamiento fiscal, PDF y reintentos usan esa copia. Sin emisor configurado, una compra
nueva que lo omita devuelve 503 EMISOR_NO_CONFIGURADO, sin persistir datos incompletos.

Durante la transicion se aceptan mensajes antiguos con el bloque emisor: para compras nuevas,
debe coincidir con el configurado, o se devuelve 409 EMISOR_NO_COINCIDE. Perfiles antiguos sin
SUNAT_EMISOR_* siguen admitiendo su contrato completo por compatibilidad; no usar ese modo para
las compras nuevas sin emisor. Los reenvios de compras existentes comparan los datos del mensaje
con el snapshot original, sin sustituirlo por la configuracion actual. Omitir emisor en un
reenvio de una compra antigua no crea otro comprobante. Cambios en los demas datos conservan
el error 409 de idempotencia. Un emisor explicito diferente del guardado tambien produce 409.

Los importes e impuestos siguen procediendo del contrato de entrada. Comprobantes no
debe inventar tasas fiscales. Para factura, el comprador usa RUC de 11 digitos e incluye direccion.
Los importes son cadenas decimales con dos posiciones.

`eventoId` y `compraId` deben mantenerse estables en cada reintento. La respuesta `202` significa
que la solicitud fue persistida. `duplicado: true` identifica el mismo contenido recibido otra vez;
reutilizar un identificador con datos diferentes devuelve `409`.

Desplegar primero Comprobantes con esta compatibilidad y los tres SUNAT_EMISOR_* configurados;
despues actualizar Boletos y retirar COMPROBANTES_EMISOR_RUC, COMPROBANTES_EMISOR_RAZON_SOCIAL
y COMPROBANTES_EMISOR_DIRECCION de su entorno. Reiniciar los servicios afectados. No requiere
migracion ni cambios de datos historicos: los payloads antiguos de Boletos no se reconstruyen.
Los importes e impuestos de las lineas, series, firma, sendBill, Resumen Diario, documentos,
correo y callback no cambian con esta centralizacion. Una compra pendiente de otro emisor
sigue requiriendo su ambiente original; no se transforma al cambiar el .env.

### Afectacion centralizada (2026-12-16)

Boletos ya no lee COMPROBANTES_AFECTACION y omite afectacion en las lineas nuevas.
Comprobantes usa SUNAT_AFECTACION=EXONERADO o INAFECTO exclusivamente para los campos
omitidos, con impuesto cero, y guarda la regla junto a la compra antes del 202. Falta de
regla devuelve 503 AFECTACION_NO_CONFIGURADA; impuesto no cero con afectacion omitida
devuelve 422 AFECTACION_IMPUESTO_INCOMPATIBLE. No se cambian precios, descuentos ni total pagado.

Los mensajes antiguos con afectacion explicita conservan sus valores (incluidos GRAVADO
y POR_DEFINIR del contrato previo); no se sobreescriben con la regla central. El fallback
historico SUNAT_AFECTACION_POR_DEFINIR sigue independiente y no se cambia con este ajuste.
En reenvios, los campos fiscales omitidos se comparan usando los demas datos del snapshot,
sin consultar la regla vigente. Los campos explicitos diferentes siguen produciendo 409.
No se actualizan payloads, hashes, XML o CDR historicos ni se duplican trabajos.

Configurar primero SUNAT_AFECTACION en Comprobantes segun Contabilidad y desplegar el receptor
compatible; despues desplegar Boletos y retirar COMPROBANTES_AFECTACION de su entorno.
Reiniciar primero Comprobantes y luego Boletos. El contrato anterior no requiere migracion.

### IGV incluido sin cambiar el contrato de Boletos (2026-12-18)

Boletos mantiene el mensaje actual: precio final por boleto, impuesto 0.00 y total pagado,
sin emisor ni afectacion en las compras nuevas. No envia configuracionTributaria ni porcentajeIgv;
el receptor rechaza esos campos internos por HTTP. No requiere modificar ningun backend o panel de Boletos.

Comprobantes lee solo var_igv_afectacion y var_igv_porcentaje de la tabla existente t_parametros
en BOLETOS_DB_SCHEMA (misma DATABASE_URL). var_tipo debe ser comprobantes_igv. Afectacion:
0 EXONERADO, 1 GRAVADO, 2 INAFECTO. Porcentaje en centesimas: 1800 equivale a 18.00 %.
No requiere fechas ni RUC en los identificadores. No cambia los proyectos de Boletos.

Al recibir por primera vez se usa la configuracion vigente y se guarda el desglose antes del 202.
Una compra que llega tarde usa los valores de ese momento, no los de fechaPago. Los duplicados
conservan snapshot, importes y hash sin volver a consultar; cambios comerciales mantienen 409.
Con ambos parametros ausentes o esquema vacio conserva SUNAT_AFECTACION; parametros parciales,
duplicados o incompatibles devuelven 503 antes de persistir. Mensajes antiguos explicitos o mixtos
conservan su tratamiento. Los snapshots anteriores siguen admitiendo vigenteDesde opcional.

004 es un INSERT directo de ambas filas, a ejecutar una sola vez. Despues actualizar ambos valores
juntos, sin duplicarlos. No crea tablas ni columnas. Solo desplegar Comprobantes y configurar
USAGE/SELECT para su usuario de BD. Consultar [operacion](README.md#igv-incluido-parametros-existentes-de-boletos-2026-12-18).

## Consultar el resultado

```http
GET /api/v1/integraciones/boletos/comprobantes/{id}
X-API-Key: <INTEGRATION_API_KEY>
```

Boletos solo debe considerar terminado el flujo satisfactorio cuando se cumplan simultaneamente:

- `estado=PROCESADO`.
- `estadoFiscal=ACEPTADO`.
- `estadoDocumentos=DISPONIBLES`.
- `respuestaSunat.codigo=0`.

`respuestaSunat: null` significa que no existe una respuesta SUNAT persistida y validada. Un `202`,
una serie asignada o el campo de compatibilidad `simulado` no sustituyen esa evidencia.

## Callback a Boletos

Cuando el trabajo termina o requiere atencion, Comprobantes envia un `POST` a
`BOLETOS_CALLBACK_URL` con estas cabeceras:

- `X-API-Key: <BOLETOS_CALLBACK_KEY>`.
- `Idempotency-Key: <notificacionId>`.
- `Content-Type: application/json`.

Ejemplo abreviado:

```json
{
  "notificacionId": "uuid",
  "eventoId": "uuid",
  "compraId": "COMPRA-10001",
  "comprobanteId": "uuid",
  "estado": "PROCESADO",
  "estadoFiscal": "ACEPTADO",
  "estadoDocumentos": "DISPONIBLES",
  "respuestaSunat": {
    "ambiente": "beta",
    "codigo": "0",
    "descripcion": "Respuesta del ambiente beta",
    "fechaRespuesta": "2026-11-05T20:00:05.000Z"
  },
  "serie": "B001",
  "numero": "123",
  "actualizadoEn": "2026-11-05T20:00:06.000Z",
  "documentos": [
    {
      "tipo": "PDF",
      "sha256": "...",
      "descarga": "/api/v1/integraciones/boletos/comprobantes/uuid/documentos/PDF"
    }
  ],
  "simulado": false
}
```

Boletos debe aceptar repeticiones del mismo `notificacionId`. Un fallo del callback o de documentos
no debe modificar el estado del pago. Si no se configura `BOLETOS_CALLBACK_URL`, Comprobantes guarda
el payload localmente en `CALLBACK_DIRECTORY`; eso sirve para desarrollo y no equivale a una
notificacion recibida por Boletos.

El campo `simulado: false` es compatibilidad temporal del contrato actual. No acredita que el
documento sea fiscalmente valido ni que se haya habilitado produccion.

## Descargar documentos

```http
GET /api/v1/integraciones/boletos/comprobantes/{id}/documentos/{tipo}
X-API-Key: <INTEGRATION_API_KEY>
```

`tipo` puede ser `PDF`, `XML` o `CDR`. La respuesta incluye `X-Content-SHA256`; Boletos puede
compararlo con el hash anunciado en el callback antes de conservar o mostrar el archivo.

## Variables compartidas

| Comprobantes           | Boletos                          | Regla                                           |
| ---------------------- | -------------------------------- | ----------------------------------------------- |
| `INTEGRATION_API_KEY`  | Clave para llamar a Comprobantes | Deben coincidir y tener al menos 32 caracteres. |
| `BOLETOS_CALLBACK_URL` | Endpoint receptor                | Debe usar HTTPS, salvo loopback local.          |
| `BOLETOS_CALLBACK_KEY` | Clave que valida el callback     | Deben coincidir y tener al menos 32 caracteres. |

No se comparten credenciales, certificados ni claves privadas de SUNAT con Boletos. Tampoco deben
versionarse datos personales, comprobantes o documentos reales.

## Comportamiento ante fallos

- Boletos puede repetir el `POST /compras` con los mismos identificadores y contenido.
- Comprobantes usa reservas con vencimiento para recuperar workers interrumpidos.
- Una respuesta SOAP/CDR persistida se reutiliza; no se repite el envio fiscal para regenerar PDF.
- Un envio iniciado sin respuesta persistida queda para conciliacion y no se reenvia a ciegas.
- Correo y callback poseen trabajos y reintentos separados del estado fiscal.
