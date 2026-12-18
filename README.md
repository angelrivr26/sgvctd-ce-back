# Backend de comprobantes SERNANP

Backend asincrono para recibir compras pagadas desde Boletos, procesarlas contra SUNAT,
generar PDF/XML/CDR y devolver el resultado. El archivo de entorno seleccionado configura
beta o produccion. Se han validado operaciones de factura y boleta con EDM; esto no acredita
la habilitacion tributaria ni la configuracion institucional de SERNANP.

## Preparacion

Requiere Node.js 20.12 o superior, siempre dentro de la rama 20, y OpenSSL para crear el
certificado local de beta. El entorno portátil del proyecto usa Node.js 20.20.2. La rama 20
ya no recibe mantenimiento oficial; se conserva por compatibilidad con el servidor de Boletos.
Abra una terminal nueva de VS Code antes de instalar: la configuracion del proyecto coloca el
runtime portatil primero en `PATH`. `.npmrc` y el script `preinstall` rechazan cualquier instalacion
que no se ejecute con Node.js 20; `package.json` no descarga ni sustituye el runtime del sistema.

Para una instalacion nueva, antes de iniciar el DBA debe ejecutar [sql/001_esquema.sql](sql/001_esquema.sql) en la base PostgreSQL. Para una base existente, debe ejecutar [sql/002_nomenclatura_sernanp.sql](sql/002_nomenclatura_sernanp.sql) siguiendo las instrucciones de migracion al final de este documento y entregar `DATABASE_URL` con acceso al esquema `comprobantes`. El backend no crea ni modifica tablas durante el arranque.

```powershell
npm install
npm run setup:local
# Completar .env con los datos de conexion y SUNAT antes de iniciar.
npm run dev
```

`npm run dev` inicia la API y, cuando `WORKERS_ENABLED=true`, tambien los workers. No ejecute al
mismo tiempo un worker local y otro desplegado sobre la misma base. `npm run worker` se usa solo en
un ambiente controlado con PostgreSQL.

El correo de factura y boleta adjunta unicamente el PDF, tanto en envios como en reenvios.
XML y CDR se conservan para consulta y descarga en el sistema. La captura local registra solo
el PDF como adjunto previsto.

Docker Compose carga `.env` por defecto. Para desarrollo use `MAIL_MODE=capture`; para envio
real configure `MAIL_MODE=smtp` y todas las variables `SMTP_*` en ese mismo archivo. Si SMTP no
responde o la configuracion esta incompleta, registra `SMTP_CONFIG_INCOMPLETA` y reintenta el
correo sin detener el inicio de sesion, la emision fiscal ni los callbacks.

Comandos de verificacion:

```powershell
npm run check
npm run format:check
npm run sunat:diagnostico
```

`sunat:diagnostico` solo consulta el WSDL del ambiente configurado; no emite un comprobante.

## Configuracion SUNAT

- Desarrollo: configure `SUNAT_URL` con la URL beta y complete el usuario, la clave de pruebas, las series y el codigo de local. Puede crear un certificado autofirmado local.
- Produccion: configure `SUNAT_URL` con la URL de produccion y complete usuario, clave, certificado, clave privada, series y codigo de local institucionales. Los certificados se comprueban al preparar la firma, antes del envio; su ausencia no impide cargar la configuracion.
- `NODE_ENV` configura la ejecucion de Node y no selecciona ni restringe la URL SUNAT. Un contenedor con `NODE_ENV=production` puede usar beta para pruebas.
- Al iniciar, la aplicación verifica en modo lectura que el DBA haya creado todas las tablas y la secuencia requeridas.

Consulte [.env.example](.env.example) para todas las variables.

`.env.example` contiene los nombres con valores vacios; no se carga al ejecutar la aplicacion.
Los valores de desarrollo se completan en `.env`. `setup:local` copia esa plantilla y genera las
credenciales locales de acceso, pero requiere completar la configuracion antes de iniciar, incluidos los
campos numericos de puertos, tiempos y concurrencia. Si `.env` ya existe, no lo sobrescribe.

El panel humano usa `ADMIN_USERNAME` y `ADMIN_PASSWORD` del archivo de entorno. El navegador
conserva la credencial solo en memoria y la envia mediante autenticacion HTTP Basic en cada
consulta protegida; al recargar la pagina debe ingresar nuevamente. Use HTTPS fuera de loopback.

La precedencia es: valores proporcionados por las pruebas, entorno del proceso y archivo seleccionado.
SUNAT requiere ambiente, URL, usuario, clave, series y codigo de local explicitos; si falta alguno,
el arranque indica el nombre de la variable. Solo los ajustes tecnicos, como el timeout, conservan
valores predeterminados. `.env` es configuracion local y no debe versionarse: debe provisionarse antes de iniciar cada
despliegue. Si cambia, reinicie el proceso; en Docker Compose, recree el contenedor para cargarlo.

## Archivo separado para produccion

Local usa `.env`. Produccion usa directamente `.env.production`, que debe provisionarse en
cada servidor. Complete alli la conexion PostgreSQL, origen del frontend, credenciales, series,
certificados, correo y callback con los datos de ese ambiente. Ambos archivos operativos
deben mantenerse fuera de los cambios publicados. Verifique `git ls-files .env .env.production`:
una regla de exclusion no retira archivos que ya estaban versionados. `.env.example` se conserva
como plantilla vacia para desarrollo.

`.env.production` incluye `COMPROBANTES_ENV_FILE=.env.production`: Compose y los cargadores de
configuracion usan ese archivo, sin completar campos ausentes desde `.env`. Las variables ya
definidas en el entorno del servidor conservan prioridad; evite dejar alli valores de otro ambiente.

Para desplegar con Docker Compose:

```powershell
docker compose --env-file .env.production up -d --build
```

Para ejecutar directamente con Node:

```powershell
npm run start:prod
```

Tambien existen `npm run worker:prod` y `npm run sunat:diagnostico:prod`. No ejecute el worker
separado junto con el de la API sin configurar antes `WORKERS_ENABLED` y la concurrencia.
El diagnostico solo consulta WSDL; no acredita emision productiva.

Los certificados deben existir en las rutas configuradas. En Docker, monte los archivos en el
contenedor y configure alli sus rutas; `.env.production` no monta archivos ni configura persistencia
para documentos. Esos recursos deben provisionarse en el servidor antes de iniciar.

## Documentacion vigente

- [Backend y arquitectura actual](BACKEND_Y_ARQUITECTURA.md)
- [Integracion con Boletos](INTEGRACION_BOLETOS.md)
- Contrato OpenAPI disponible con el backend iniciado: `GET /api/openapi.json`
- Historial de decisiones: [BITACORA](BITACORA.md)

## Limites que el equipo de despliegue debe conocer

La habilitacion institucional requiere credenciales/certificado, series y validacion contable de afectaciones. Este repositorio no realiza esas aprobaciones. Existen validaciones productivas con EDM registradas en BITACORA. El correo usa `MAIL_MODE=capture` o `smtp` segun configuracion; los documentos se guardan en disco local y requieren almacenamiento compartido antes de escalar horizontalmente.

## Pruebas locales y recuperacion

- Si se comparte la BD con el servidor, deshabilitar alli la integracion de Boletos (`COMPROBANTES_ENABLED=false`) y los workers de Comprobantes (`WORKERS_ENABLED=false`), y reiniciar ambos procesos remotos. En localhost habilitar los procesos que realizaran la prueba. Cerrar el navegador o desconectar la VPN no detiene los workers del servidor; conservar la VPN si permite acceder a la BD.
- Reiniciar los backends despues de modificar sus archivos de entorno. Para cambiar de beta a produccion revisar URL, usuario, clave, certificado y clave privada del ambiente; cambiar solo la URL no completa la configuracion.
- Un comprobante PENDIENTE depende del worker y de su proximo intento; el boton Reintentar procesamiento corresponde a estados recuperables de REQUIERE_ATENCION. Revisar el error antes de reintentar. Con ticket de Resumen Diario persistido se consulta ese mismo ticket; no se genera otro envio por el reintento.
- Un HTTP 401 con HTML al consultar `getStatus` en beta puede ser una incidencia del servicio, distinta de un rechazo fiscal. Conservar el ticket y consultar nuevamente mediante el flujo existente. Un error ENOENT de certificado exige revisar la ruta en el proceso que tomo el trabajo, incluido el servidor si comparte la BD.
- Para correo real completar `MAIL_MODE=smtp` y `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. Cambiar desde captura y reiniciar no reenvia entregas anteriores CAPTURADO_PRUEBA; usar Reenviar correo. El correo adjunta solo PDF; XML y CDR siguen disponibles en el sistema.

Antes de publicar, revisar los archivos seleccionados: excluir `.env`, `.env.production`, `.local`, certificados y claves privadas. Incluir los scripts nuevos de pruebas y las plantillas sin secretos. La bitacora distingue pruebas automatizadas, operaciones observadas y limites pendientes.

## Emisor fiscal configurado por ambiente

Configure SUNAT_EMISOR_RUC, SUNAT_EMISOR_RAZON_SOCIAL y SUNAT_EMISOR_DIRECCION juntos en el archivo de entorno de Comprobantes. Boletos omite emisor en compras nuevas; Comprobantes lo incorpora y congela al recibirlas. Los mensajes antiguos con emisor siguen siendo compatibles y se validan contra la configuracion para compras nuevas. Los reenvios de compras existentes conservan su snapshot original, aunque cambie el .env. Un XML preparado de otro RUC sigue bloqueado antes del envio: no se transforma al emisor nuevo. Los tres campos vacios solo conservan compatibilidad con el contrato antiguo completo; una compra nueva sin emisor ni configuracion devuelve 503.

En el mismo archivo configure SUNAT_URL, SUNAT_USERNAME (RUC mas usuario SOL secundario), SUNAT_PASSWORD, SUNAT_CERTIFICATE_PATH y SUNAT_PRIVATE_KEY_PATH (archivos PEM), SUNAT_SERIE_FACTURA, SUNAT_SERIE_BOLETA y SUNAT_CODIGO_LOCAL. El correlativo sigue en la base de datos; no se reinicia cambiando la serie ni el emisor. PDF_ISSUER_NAME y PDF_ISSUER_ADDRESS solo controlan el encabezado PDF y deben mantenerse coherentes con el emisor fiscal.

El perfil local alterno se selecciona desde backend-comprobantes con COMPROBANTES_ENV_FILE=.local/edm/.env en el entorno del proceso. emisor.json no se carga ni se necesita para ejecutar. Cada empresa debe usar una base o esquema y numeracion separados. Cambiar el archivo requiere reiniciar Node; en Compose hay que recrear el contenedor. No requiere recompilar el codigo. Las variables del proceso tienen prioridad sobre el archivo.

## Procedimiento de implementacion institucional para TI

### 1. Separar ambientes y empresas

La prueba alterna usa PGlite persistente en `.local/edm/data`, esquema `comprobantes_edm`,
puerto 4015, documentos separados, correo capturado y workers detenidos. Se inicializo una
instancia vacia con `sql/001_esquema.sql`, cambiando solo el esquema y omitiendo la eliminacion
de la tabla historica `sesiones`. Se verificaron las seis tablas y la secuencia con
`verifyDatabaseSchema`; no se consumieron correlativos ni se enviaron comprobantes.

TI no debe copiar esa base, sus documentos, certificados, credenciales ni su numeracion para
SERNANP. La prueba local no acredita funcionamiento del despliegue PostgreSQL ni habilitacion
tributaria de SERNANP. `emisor.json` es auxiliar y no se carga durante la ejecucion.

### 2. Provisionar PostgreSQL y verificar numeracion

El DBA debe crear una base o esquema exclusivo de Comprobantes institucional. Configure
`DB_DRIVER=postgres`, `DATABASE_URL`, `DB_SCHEMA` y los parametros de conexion en
`.env.production`. El script `sql/001_esquema.sql` utiliza el esquema `comprobantes` de forma
explicita: si se elige otro, el DBA debe adaptar CREATE SCHEMA y SET search_path antes de ejecutarlo.
Cambiar solo DB_SCHEMA no modifica el destino del script SQL.

El script contiene migraciones, un DROP de la antigua tabla de sesiones y ajuste de secuencia.
Debe revisarse y respaldarse la instalacion existente antes de aplicarlo. No ejecutarlo como
un mecanismo para reiniciar la numeracion de una serie en uso.

Para consultar la secuencia sin consumir un numero (adaptar el esquema si corresponde):

```sql
SELECT last_value, is_called FROM comprobantes.t_sunat_envio_int_numero_seq;
```

En una instalacion nueva, `last_value=1` e `is_called=false` indican que el primer numero sera 1.
Si `is_called=true`, la secuencia ya fue utilizada. No usar nextval como diagnostico: consume un
numero. El sistema dispone de una secuencia por esquema, no de un contador independiente por
RUC y serie; no compartirla entre empresas. Para una serie existente, coordinar con Contabilidad
los numeros emitidos, pendientes y reservados en todos los sistemas antes de habilitar envios.

### 3. Completar el archivo de entorno institucional

Usar `.env.example` como inventario de variables; no copiar el archivo operativo de otra empresa.
Completar al menos estos grupos, ademas de puertos, tiempos, concurrencia y almacenamiento:

| Grupo                  | Variables                                                           |
| ---------------------- | ------------------------------------------------------------------- |
| Identidad fiscal       | SUNAT_EMISOR_RUC, SUNAT_EMISOR_RAZON_SOCIAL, SUNAT_EMISOR_DIRECCION |
| Destino fiscal         | SUNAT_URL                                                           |
| Autenticacion          | SUNAT_USERNAME, SUNAT_PASSWORD                                      |
| Firma                  | SUNAT_CERTIFICATE_PATH, SUNAT_PRIVATE_KEY_PATH                      |
| Numeracion/local       | SUNAT_SERIE_FACTURA, SUNAT_SERIE_BOLETA, SUNAT_CODIGO_LOCAL         |
| Acceso API/panel       | INTEGRATION_API_KEY, ADMIN_USERNAME, ADMIN_PASSWORD                 |
| Integracion de retorno | BOLETOS_CALLBACK_URL, BOLETOS_CALLBACK_KEY                          |
| Presentacion           | PDF_ISSUER_NAME, PDF_ISSUER_ADDRESS                                 |

SUNAT_USERNAME contiene RUC seguido del usuario SOL secundario, sin espacios; SUNAT_PASSWORD
es la clave de ese usuario. Confirmar los permisos de envio en SOL. Provisionar el certificado
institucional y su clave privada en PEM, verificar correspondencia, vigencia, registro en SOL y
situacion de revocacion. La importacion del P12 al almacen de Windows no configura el backend.
El cargador actual lee una clave PEM sin contrasena: restringir su acceso al proceso de servicio.
No guardar material privado ni contrasenas en Git. En Docker, montar archivos y persistencia;
las rutas del entorno deben corresponder al interior del contenedor.

Contabilidad confirma afectacion tributaria y disponibilidad de la serie y local. No inferir
exoneracion o inafectacion por tratarse de una entidad estatal. No reutilizar series o correlativos
sin coordinacion con el sistema de facturacion existente.

### 4. Coordinar el contrato con Boletos

El emisor se configura unicamente en Comprobantes con los tres SUNAT_EMISOR__; Boletos ya no
lee ni envia COMPROBANTES_EMISOR__. La afectacion omitida se incorpora desde SUNAT_AFECTACION al recibir la compra. Configurar la URL
alcanzable de Comprobantes y las claves compartidas segun INTEGRACION_BOLETOS.md.
La configuracion no transforma una compra de un emisor en una venta de otro.

### 5. Validar y habilitar de forma controlada

Mantener WORKERS_ENABLED=false durante la preparacion. Verificar configuracion, pruebas y firma
local. `npm run sunat:diagnostico:prod` solo consulta el WSDL del archivo `.env.production`;
no autentica al emisor ni acredita aceptacion fiscal. Revisar respuesta de `/api/health` y proxy
publicado para confirmar el backend y ambiente seleccionados. No usar la compra historica de otra
empresa como prueba.

Iniciar con `npm run start:prod`, o desplegar con
`docker compose --env-file .env.production up -d --build`. Confirmar previamente que el esquema
no sea atendido por otro worker. Habilitar procesamiento solo al preparar una operacion real y
controlada del emisor institucional. Las facturas conservan el envio individual `sendBill`.
Las boletas nuevas usan Resumen Diario `sendSummary` y consulta del ticket `getStatus`;
no se envian individualmente.

El cierre satisfactorio requiere estado PROCESADO, estadoFiscal ACEPTADO, documentos DISPONIBLES
y respuestaSunat con ambiente production y codigo 0, revisando tambien observaciones y CDR.
Conservar la evidencia de SOAP/CDR. Ante un resultado incierto, conciliar antes de reenviar.
Las comprobaciones locales no sustituyen la validacion de la firma de la CDR recibida.

Cambios del archivo requieren reinicio de Node o recreacion del contenedor, sin recompilar.
Revisar variables del servicio: tienen prioridad sobre el archivo y pueden conservar datos antiguos.
Cambiar de empresa exige ademas provisionar su certificado, coordinar Boletos y mantener separada
la base y numeracion; cambiar solo el RUC no completa la implementacion.

En perfiles productivos solo de facturas puede dejar SUNAT_SERIE_BOLETA vacio: se requiere
configurar una serie Bxxx coordinada antes de procesar boletas. Beta sigue requiriendo ambas
series. Una serie de boleta informada se valida incluso en produccion.

## Boletas mediante Resumen Diario

La ruta de factura conserva `sendBill`, su diario, lectura de CDR y recuperacion
`getStatusCdr`. La ruta de boleta nueva, tanto en beta como en produccion, prepara un
resumen complementario de una linea por compra. La guia SUNAT permite uno o mas documentos
del mismo dia y multiples resumenes complementarios; no se espera al cierre del dia.

Antes de habilitar boletas en una base existente, el DBA debe ejecutar
[sql/003_resumen_diario.sql](sql/003_resumen_diario.sql) en la base correcta, con
`search_path` apuntando exclusivamente al esquema `DB_SCHEMA` de Comprobantes y `pg_catalog`.
Es una migracion aditiva y repetible: solo crea `t_sunat_resumen_contador`; no modifica
comprobantes, diarios, estados, series ni secuencias de facturas. Instalaciones nuevas con
001 ya incluyen esta tabla. La aplicacion no aplica migraciones al arrancar; una base sin
003 puede continuar facturando y muestra un error explicito al preparar una boleta.

- Configurar `SUNAT_SERIE_BOLETA=Bxxx` con la serie y numeracion coordinadas para el emisor.
  No reutilizar series/numeracion de otro sistema. Coordinar tambien el correlativo RC
  del dia si otro sistema presenta resumenes para el mismo RUC.
- No hay una URL ni credenciales adicionales: usa `SUNAT_URL`, certificado y usuario del
  mismo ambiente. Cambiar el .env requiere reiniciar. Nunca cambiar de ambiente para
  continuar un diario ya preparado: debe resolverse en el ambiente original.
- Se validan los datos recibidos y se firman el Invoice de boleta UBL 2.1 y el resumen
  SummaryDocuments UBL 2.0 / CustomizationID 1.1. Los importes salen del Invoice validado,
  sin inferir afectaciones ni tasas fiscales. Soporta gravado, exonerado e inafecto;
  una boleta con varias tasas gravadas diferentes requiere ampliacion del contrato.
- El contador RC es atomico por ambiente, RUC y fecha Lima, de 1 a 99999. Es independiente
  del correlativo del comprobante, que mantiene el mecanismo existente. La preparacion
  concurrente puede dejar huecos de reserva, pero solo se envia el diario ganador.
- Antes del POST se guarda el XML firmado. `sendSummary` devuelve un ticket, que se guarda
  antes de consultar. El estado 98 espera al siguiente ciclo (al menos 5 segundos) sin
  consumir intentos de emision; pasado un dia requiere atencion. Los fallos de red al
  consultar usan la politica existente de reintentos y conservan el ticket.
- Solo una CDR final coherente, con archivo y referencia RC correctos y codigo 0, habilita
  PDF, XML, correo y callback. Un rechazo con CDR no se convierte en aceptacion ni se reenvia.
  El XML descargable es la boleta firmada; la CDR corresponde al resumen de una sola boleta.
  El resumen firmado permanece en `t_sunat_envio.jsn_solicitud.resumen.xml`.
- El diario conserva la respuesta original de `sendSummary`, ticket, ultima consulta y CDR
  final en `jsn_solicitud.resumen`. El historial del detalle registra
  `RESUMEN_TICKET_RECIBIDO` y `RESUMEN_CDR_RECIBIDA`, incluyendo el ticket.
- Si se pierde el ticket despues de comenzar el POST, el envio queda incierto: conciliar
  con SUNAT antes de cualquier reenvio. Si el ticket existe, el boton de reintento consulta
  ese mismo ticket, sin renumerar, volver a firmar ni reenviar la boleta. El tratamiento
  manual existente del Fault Client.0111 permite reintentar un rechazo de permisos al envio,
  conservando XML y numeracion. No se habilitan automaticamente boletas historicas bloqueadas.

Validacion de desarrollo: pruebas aisladas con respuestas SOAP controladas cubren aceptacion,
98, rechazo, concurrencia, reinicio, timeout, permisos, CDR ajena y regresion de factura.
La prueba externa con datos y certificado ficticios obtuvo ticket y CDR de aceptacion beta
(codigo 0, sin observaciones). Tambien se observaron respuestas HTTP 401 HTML intermitentes
desde nginx al consultar otros tickets. Se conserva el ticket para reconsultar sin reenviar;
no se omite la autenticacion ni se simula aceptacion. El SOAPAction usa URI entre comillas.
No se acredita E2E productivo de boleta. No se uso EDM ni produccion en estas pruebas.

Fuentes: [guia SUNAT del Resumen Diario](https://cpe.sunat.gob.pe/guias-y-manuales)
y [Manual del Programador SUNAT](https://cpe.sunat.gob.pe/sites/default/files/inline-files/manual_programador%20%281%29.pdf).

## Migracion de nomenclatura SERNANP (2026-12-13)

Para una base existente con las seis tablas anteriores, usar [sql/002_nomenclatura_sernanp.sql](sql/002_nomenclatura_sernanp.sql). El script 001 queda para instalaciones nuevas y rechaza bases pendientes de migrar.

1. Respaldar la base y detener todas las instancias de API y workers de Comprobantes.
2. Ejecutar 002 con el propietario de las tablas (o el DBA) en la base correcta, usando un cliente que se detenga ante el primer error, por ejemplo: `psql -X --set ON_ERROR_STOP=on --file sql/002_nomenclatura_sernanp.sql`. Usar la conexion habitual del DBA sin incluir credenciales en el comando.
3. Desplegar esta version de la aplicacion y reiniciar API y workers. Verificar arranque, consultas, documentos historicos y procesamiento pendiente.

Los scripts usan el esquema `comprobantes`. Si DB_SCHEMA es distinto, el DBA debe adaptar las referencias al esquema en el script antes de ejecutarlo. No ejecutar 001 sobre una base antigua.

002 es transaccional y repetible. Renombra tablas y columnas conservando filas, tipos, defaults, indices, restricciones, reservas y permisos existentes. Conserva los nombres de indices y restricciones y no reinicia `t_sunat_envio_int_numero_seq`. No copia datos ni contacta SUNAT. Requiere el esquema anterior completo; estructuras incompletas o con nombres antiguos y nuevos en conflicto producen un error y rollback. Ante un error en una sesion interactiva, ejecutar ROLLBACK antes de continuar. Ante una falla de despliegue posterior al commit, mantener los procesos detenidos y restaurar el respaldo junto con la version anterior de la aplicacion.

Las tablas nuevas son `t_comprobante`, `t_documento`, `t_entrega`, `t_auditoria`, `t_sunat_envio` y `t_sunat_control`. Los prefijos PK_ y FK_ se citan con comillas dobles en SQL. El mapeo de resultados mantiene los contratos HTTP y propiedades internas anteriores; no cambia los flujos de negocio. Boletos y su tabla de integracion quedan fuera de esta migracion.

Validacion: `npm test` incluye migracion con datos historicos y rollback por conflicto; `npm run check` verifica sintaxis y configuracion. Las pruebas usan datos ficticios y PGlite en memoria. La aplicacion no ejecuta la migracion al arrancar.

## Prevalidacion fiscal local antes de emitir

Desde backend-comprobantes, seleccione el archivo de entorno que desea verificar:

```powershell
$env:COMPROBANTES_ENV_FILE='.local/edm/.env'
npm run sunat:prevalidar
# Cuando exista un contrato de venta preparado localmente:
npm run sunat:prevalidar -- --compra .local/edm/venta.json
```

El comando valida configuracion fiscal, formato RUC/usuario, identidad y vigencia temporal del
certificado, y correspondencia con la clave privada. Con --compra valida el contrato y construye,
firma y verifica el XML solo en memoria usando el numero 1 de previsualizacion. No guarda ese XML,
no reserva numeros, no inicia workers y no contacta SUNAT. No comprueba revocacion, registro en
SOL, permisos del usuario, XSD ni reglas fiscales externas. Mantener el JSON con datos de venta
fuera de Git. La respuesta productiva debe obtenerse por el proveedor persistente normal, que
reserva numeros y conserva SOAP/CDR; no usar la previsualizacion como documento emitido.

Las compras de SERNANP no deben convertirse en ventas de una empresa alterna. Una prueba
productiva requiere los datos y afectacion confirmados de una operacion real del emisor usado.
Una validacion con otro emisor no acredita habilitacion, series ni tratamiento fiscal institucional.

## Pruebas beta con identidad del emisor configurado

Beta admite el RUC del emisor: no exige el RUC ficticio historico de este proyecto. Configure el
emisor unicamente en Comprobantes (SUNAT_EMISOR_*). Para beta,
SUNAT_USERNAME es RUC seguido de MODDATOS y SUNAT_PASSWORD es MODDATOS, segun
https://orientacion.sunat.gob.pe/12-pautas-servicio-beta.
El certificado local generado contiene el RUC configurado y la marca SOLO PRUEBA SUNAT BETA.
Use una carpeta SUNAT_CERTIFICATE_DIRECTORY distinta por emisor. No reutilice el certificado
beta anterior de otro RUC ni el certificado privado productivo para esta prueba. La aplicacion
rechaza el certificado beta en produccion. Reinicie ambos backends tras modificar su entorno.

El cambio de ambiente requiere URL, usuario, clave y certificado del ambiente correspondiente,
revision de cola y numeracion, y reglas tributarias confirmadas. Una CDR beta aceptada acredita
el resultado de esa prueba y no la habilitacion productiva. No cambie payloads historicos para
reintentar: use una compra nueva y preserve la evidencia anterior. EXONERADO/INAFECTO/GRAVADO
siguen requiriendo validacion contable; el nombre del emisor no determina la afectacion.

## Afectacion centralizada para compras nuevas

Configurar `SUNAT_AFECTACION=EXONERADO` o `INAFECTO` en Comprobantes, segun la regla
confirmada. Boletos ya no lee `COMPROBANTES_AFECTACION` y omite el campo por linea.
La recepcion completa unicamente las afectaciones omitidas y guarda la compra fiscal
completa antes del 202. Se conservan precio, cantidad, descuento, impuesto cero y total.
Los mismos importes y reglas generan el mismo XML de factura, boleta y Resumen Diario.

Los mensajes antiguos con afectacion explicita conservan sus valores, incluso en lineas
mixtas; no se convierten a la regla actual. Los reenvios reutilizan el snapshot y hash
originales. Un dato fiscal omitido en un reenvio no causa duplicados; un cambio explicito
de afectacion o de datos comerciales sigue produciendo conflicto 409.

Sin regla central, una compra nueva con afectacion omitida devuelve 503
`AFECTACION_NO_CONFIGURADA`, sin persistirla. Con impuesto distinto de cero devuelve 422
`AFECTACION_IMPUESTO_INCOMPATIBLE`. Esta variable no admite `GRAVADO`; el calculo de IGV incluido
requiere una regla vigente en BD, descrita a continuacion. El contrato antiguo completo y su fallback
`SUNAT_AFECTACION_POR_DEFINIR` siguen siendo compatibles e independientes.

Actualizar primero Comprobantes con este receptor y su configuracion, y despues Boletos,
retirando `COMPROBANTES_AFECTACION`. Reiniciar en ese orden. No requiere migracion ni
actualizar datos historicos para ese contrato anterior. Ver [contrato de integracion](INTEGRACION_BOLETOS.md).

## IGV incluido: parametros existentes de Boletos (2026-12-18)

El calculo y la validacion permanecen en Comprobantes. Solo lee dos registros existentes en
sgvcboletos.t_parametros; no se modifican los proyectos de Boletos ni se crean tablas o columnas.
El RUC del emisor se toma de SUNAT_EMISOR_RUC del .env y no se repite en los parametros.

En el .env de Comprobantes:

    DB_SCHEMA=comprobantes
    BOLETOS_DB_SCHEMA=sgvcboletos

Ambos esquemas deben estar en la misma base DATABASE_URL. La aplicacion requiere USAGE del
esquema de Boletos y SELECT sobre t_parametros, sin escritura. BOLETOS_DB_SCHEMA vacio deshabilita
la consulta y conserva SUNAT_AFECTACION. No cambia search_path ni abre otra conexion.

Los dos parametros usan var_tipo=comprobantes_igv:

| var_identificador  | int_valor                                               |
| ------------------ | ------------------------------------------------------- |
| var_igv_afectacion | 0 EXONERADO; 1 GRAVADO (aplica IGV); 2 INAFECTO.        |
| var_igv_porcentaje | Centesimas de porcentaje: 1800 = 18.00 %, 600 = 6.00 %. |

EXONERADO/INAFECTO requiere porcentaje cero; GRAVADO requiere porcentaje positivo (limite tecnico
10000 = 100 %, que no constituye autorizacion tributaria). No se cambia el tipo int_valor.

Instalacion:

1. Revisar [004_parametros_tributarios.sql](sql/004_parametros_tributarios.sql) y ejecutar una
   sola vez en la base compartida. Es un INSERT directo de ambas filas con valores iniciales
   EXONERADO y cero. No crea objetos ni evita duplicados si se repite.
2. Otorgar los permisos de lectura y reiniciar solo Comprobantes con BOLETOS_DB_SCHEMA configurado.
3. Para cambios posteriores, actualizar ambos valores en una sola sentencia o transaccion.
   No insertar otra copia. El backend los lee juntos, valida duplicados y combinaciones y no usa cache.
4. Probar factura y boleta nuevas en beta con la tasa confirmada por Contabilidad. Las pruebas
   automatizadas no acreditan aceptacion SUNAT en linea. No publicar credenciales del .env.

La regla vigente se guarda al recibir cada compra por primera vez, antes del 202, junto al
desglose fiscal. No se elige por fechaPago ni se conserva un historial de parametros: una compra
que llega tarde usa los valores vigentes al recibirla. Cambiar parametros NO recalcula compras
ya recibidas, documentos ni reintentos; estos conservan su regla e importes originales. Las reglas
son comunes al emisor del ambiente: cambiar el RUC no modifica automaticamente la tasa.
El campo interno vigenteDesde es opcional solo para conservar snapshots del formato anterior.

Si faltan ambos registros se mantiene SUNAT_AFECTACION anterior. Un solo registro, duplicados,
grupo incorrecto o valores incompatibles devuelve 503 PARAMETROS_TRIBUTARIOS_INVALIDOS antes de
guardar. Si falta tabla/esquema, PARAMETROS_TRIBUTARIOS_NO_INSTALADOS; sin permisos,
PARAMETROS_TRIBUTARIOS_SIN_PERMISO. Los otros parametros no forman parte de la consulta.

Con IGV incluido, base = total / (1 + tasa), redondeada por boleto; IGV = total - base.
Se usan enteros: 118.00 al 18 % es 100.00 + 18.00; 12.00 es 10.17 + 1.83. El total cobrado
no aumenta. XML usa porcentaje explicito; factura, boleta, resumen y PDF usan el detalle guardado.
configuracionTributaria y porcentajeIgv son internos, no enviados por Boletos. Los mensajes
anteriores con afectaciones explicitas o mixtas conservan su tratamiento.

Alcance: una linea por boleto, cantidad 1, precio final, sin descuentos/impuesto previo y una tasa
por comprobante. No incluye gratuidades, tasas por ANP, notas o devoluciones. Se conservan
sendBill, sendSummary/getStatus, firma, numeracion, correo PDF, callbacks y reservas.

## Reintento manual tras corregir permisos SUNAT

El boton Reintentar procesamiento permite recuperar un Fault SOAP `Client.0111` (sin perfil de
emision) cuando no hay resultado fiscal persistido. Dentro de la misma transaccion se archiva
la respuesta SOAP completa, HTTP, fecha y actor en `jsn_solicitud.excepcionesPrevias`, se registra
`REINTENTO_PERMISO_SUNAT` y el envio vuelve a PREPARADO conservando el XML firmado, la serie
y el numero originales. El worker realiza el nuevo POST solo despues de confirmar la transaccion.

No crea una compra ni consume otro numero. No aplica a otros errores, CDR de rechazo o aceptacion,
XML de respuesta invalido ni envios con resultado incierto. No comprueba que SUNAT ya haya
propagado el permiso: el nuevo intento puede recibir otro 0111. Compare la fecha de respuesta del
diario para distinguir una respuesta nueva de una historica. Actualizar el permiso en SOL no
cambia por si solo la respuesta previamente almacenada. Reiniciar backend tras desplegar el cambio.
