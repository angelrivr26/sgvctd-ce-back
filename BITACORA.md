# Bitacora de cambios — Comprobantes electronicos

## 2026-11-20 - Acceso humano sin sesiones persistidas

- **Alcance:** el panel valida `ADMIN_USERNAME` y `ADMIN_PASSWORD` directamente desde el entorno
  mediante autenticacion HTTP Basic. Se retiran tokens, cookies, vencimiento de sesiones, la ruta
  de cierre remoto y la tabla `sesiones`; el script SQL elimina esa tabla si existe. El frontend
  conserva la credencial solo en memoria y muestra un mensaje generico junto al formulario cuando
  el acceso es incorrecto.
- **Motivo:** simplificar el acceso de una aplicacion desplegada en una zona segura, sin modificar
  la integracion con Boletos, el procesamiento asincrono, los documentos ni las rutas del panel.
- **Validacion:** se agrego una prueba del contrato de login, credenciales invalidas, ausencia de
  cookie y consulta autenticada. `npm test` aprobo 26/26 pruebas, `npm run check` verifico 56
  archivos y el build de produccion del frontend aprobo. Se revisaron formato y espacios del diff.
- **Limitaciones:** al recargar la pagina se debe ingresar nuevamente. HTTP Basic requiere HTTPS
  fuera de loopback y no permite revocar una credencial por navegador sin cambiar la clave del
  entorno.

## 2026-11-16 - Configuracion SUNAT por URL

- Alcance: se retiro `SUNAT_ENV`. La aplicacion toma el destino exclusivamente de `SUNAT_URL`: beta en desarrollo y produccion en el despliegue segun la URL configurada. La etiqueta interna necesaria para las reglas tecnicas de beta se deriva de la URL de SUNAT, sin exigir otra variable de entorno.
- Motivo: eliminar una seleccion duplicada que podia diferir de la URL efectivamente desplegada y simplificar la configuracion.
- Validacion: `npm test` aprobo 25 de 25 pruebas y `npm run check` verifico sintaxis, configuracion SUNAT y archivos de entorno.
- Limitacion: la deteccion automatica de beta reconoce el host oficial `e-beta.sunat.gob.pe`; una URL alternativa de beta requiere conservar el host oficial o adaptar esa regla tecnica.

## 2026-11-15 - Separacion segura de correo local y desplegado

- Alcance: `MAIL_MODE` pasa a ser obligatorio y Docker Compose carga exclusivamente `.env`, sin
  sobrescribir el modo de correo, workers, base de datos, SUNAT ni autenticacion. El servicio
  verifica SMTP antes de iniciar un proceso que ejecuta workers. No deben ejecutarse workers
  locales y desplegados simultaneamente sobre la misma base. Una configuracion SMTP incompleta o
  una indisponibilidad temporal se registra como incidencia de correo, pero no impide el inicio de
  sesion ni detiene la emision fiscal o los callbacks. Se conservan los reintentos independientes
  del correo.
- Motivo: evitar diferencias ocultas entre `.env` y Docker, y dejar explicito que un worker de
  localhost no debe competir con el worker desplegado sobre la misma base.
- Diagnostico: los errores de entrega ahora se registran por identificador, tipo e intento, sin
  destinatarios, documentos ni credenciales. El estado persistido y los reintentos no cambian.
- Interfaz: la accion y su confirmacion ahora dicen `Reenviar correo`, sin afirmar que el destino es
  un buzon local; los estados historicos `CAPTURADO_PRUEBA` siguen identificandose como tales.
- Seguridad: `.env.example` deja de contener datos de conexion reales. El `.env` operativo se
  conserva porque actualmente forma parte del inicio de la integracion; Docker Compose lo inyecta
  en ejecucion y `.dockerignore` evita copiarlo dentro de la imagen. La migracion futura a secretos
  administrados debe coordinarse sin retirar primero el archivo requerido por el despliegue.
- Validacion: 25/25 pruebas aprobadas, `npm run check` verifico 54 archivos y el frontend completo
  genero correctamente su build de produccion. Los archivos modificados cumplen Prettier; el
  chequeo global conserva siete incidencias preexistentes del frontend, fuera de este cambio.
  Docker no esta instalado en el equipo local, por lo que `docker compose config` debe ejecutarse
  en el servidor antes de recrear el contenedor.
- Limitacion: las credenciales SMTP se suministran exclusivamente en el entorno desplegado; no se
  inventan ni duplican dentro del codigo o de archivos de ejemplo.

## 2026-11-15 - Generacion PDF nativa con jsPDF

- Alcance: se reemplazo el proceso HTML/Chromium por un render A4 nativo con `jsPDF` 4.2.1. El
  documento conserva cabecera, comprador, detalle y referencias de boletos, forma de pago, totales,
  importe en letras, advertencia de ambiente, metadatos deterministas y paginacion. La version
  interna pasa a `factura-jspdf-v1`/`boleta-jspdf-v1`.
- Motivo: eliminar la dependencia operativa de Chrome/Chromium dentro del contenedor. El nuevo motor
  funciona directamente en Node.js, sin DOM, ejecutables externos, perfiles temporales, JavaScript
  de navegador ni llamadas de red.
- Configuracion: `DOCUMENT_DIRECTORY=./documentos` en `.env`, `.env.example` y el valor por defecto;
  se resuelve dentro del directorio de ejecucion (`/app/documentos` en Docker). `documentos/` queda
  ignorado por Git. Se retiraron las variables `PDF_BROWSER_*` y `PDF_RENDER_TIMEOUT_MS` que ya no
  tienen efecto.
- Consistencia: no cambiaron recepcion, contrato HTTP, confirmacion SUNAT, XML/CDR, idempotencia,
  reservas, reintentos, correo ni callback. Una emision ya confirmada puede recuperar documentos sin
  volver a emitir. Las plantillas HTML historicas permanecen solo para compatibilidad interna.
- Dependencias: se agrego `jspdf` 4.2.1 y se retiro `pdf-lib`, su unico consumidor anterior. Se
  conservo `package-lock.json`; `npm audit --audit-level=low` reporto cero vulnerabilidades.
- Validacion: 24/24 pruebas aprobadas, incluida generacion real sin navegador, igualdad binaria entre
  renders repetidos y detalle multipagina. `npm run check` verifico 54 archivos; los archivos
  modificados cumplen Prettier. Una prueba aislada con el `.env` genero PDF/XML/CDR ficticios en
  `./documentos`, con PDF `boleta-jspdf-v1` valido de una pagina, sin conectar BD ni SUNAT.
- Limitaciones: la carpeta dentro del contenedor no sobrevive a su recreacion si el despliegue no
  monta un volumen. Este cambio no reprograma automaticamente trabajos que ya agotaron intentos.

## 2026-11-15 - Diagnostico de preparacion documental en Docker

- Alcance: se agregaron logs JSON por etapa desde la reserva documental hasta el cierre en base de
  datos. Las trazas identifican validacion, HTML, resolucion y ejecucion de Chromium, PDF, creacion
  de directorios, escritura temporal, publicacion de PDF/XML/CDR y persistencia de sus metadatos.
- Motivo: una compra con emision confirmada quedaba en `REQUIERE_ATENCION` con un mensaje generico
  que no permitia distinguir una falla del navegador PDF, del filesystem del contenedor o de la
  actualizacion final en PostgreSQL.
- Operacion y privacidad: al componer el servicio se registra `DOCUMENT_DIRECTORY` configurado y su
  ruta absoluta efectiva dentro del contenedor. Los errores incluyen codigo, etapa, ruta tecnica y
  traza acotada; no se registran payloads, XML, CDR, credenciales ni datos del comprador.
- Validacion: 23/23 pruebas aprobaron, incluidos casos nuevos para una falla de renderizado PDF y
  una falla de escritura documental ya confirmada; `npm run check` verifico la sintaxis de 53
  archivos y la bitacora. Los archivos de este cambio cumplen Prettier. El chequeo global conserva
  siete diferencias de formato preexistentes en el frontend, que no se modifico.
- Limitaciones: este cambio es exclusivamente diagnostico; no instala Chromium, no modifica la
  imagen Docker, no cambia `DOCUMENT_DIRECTORY`, no agrega volumen persistente y no reprograma
  comprobantes que ya agotaron sus intentos. El proveedor fiscal y la logica de emision no cambian.

## 2026-11-14 - Credenciales y callback alineados con Boletos

- Configuracion: `INTEGRATION_API_KEY` y `COMPROBANTES_API_KEY` coinciden; asimismo,
  `BOLETOS_CALLBACK_KEY` coincide con `COMPROBANTES_CALLBACK_KEY`. Los valores no se registran en la
  bitacora ni en la salida de validacion.
- Retorno: `BOLETOS_CALLBACK_URL` apunta al endpoint versionado de desarrollo de TuTicket. El router
  receptor se adelanta a los middlewares JWT heredados para que use exclusivamente su `X-API-Key`.
- Pruebas: aprobaron 17 de 17 casos de integracion entre proyectos y 21 de 21 pruebas de
  `backend-comprobantes`; `npm run check` verifico 52 archivos. Las pruebas usan PGlite, proveedor
  fiscal controlado, PDF de prueba y correo capturado; no contactan SUNAT, SMTP ni compras reales.
- Despliegue: los cambios de entorno requieren reconstruir o reiniciar los dos backends. Los
  registros que ya agotaron intentos se recuperan solo despues de verificar la nueva version y
  mediante una reprogramacion controlada que no repita emision fiscal.
- Contenedor beta: la primera compra recibida despues de habilitar la integracion demostro que la
  imagen Alpine no tenia OpenSSL y agoto la preparacion local antes de contactar SUNAT. El Dockerfile
  instala `openssl` junto con `tzdata`, permitiendo crear el certificado autofirmado exclusivo de
  beta cuando no se proporcionan rutas institucionales. Produccion mantiene la exigencia de
  certificado y clave privada configurados.

## 2026-11-14 - Lectura directa de la integracion desde .env

- Alcance: se retiro `backend-externo/src/config/integracion-comprobantes.config.js` y la
  configuracion del job se concentra en `integracion-comprobantes.service.js`, que toma directamente
  `DB_SCHEMA` y las variables `COMPROBANTES_*` cargadas en `process.env`.
- Motivo: permitir que el despliegue use sin restricciones el origen interno definido en
  `COMPROBANTES_API_URL`, incluido `http://10.10.14.130:4005`, y evitar duplicar en codigo las
  garantias operativas administradas en `.env`.
- Contrato: los valores numericos solo se convierten con `Number` para que temporizadores, lotes y
  concurrencia conserven los tipos esperados. `COMPROBANTES_ENABLED` sigue siendo el interruptor
  explicito del job; no se aplican validaciones de URL, claves, fecha, emisor o afectacion al cargar
  la configuracion.
- Documentacion y pruebas: se actualizo la guia de integracion y la prueba ahora verifica que una URL
  HTTP interna y los demas valores se copian directamente desde el entorno. La sintaxis de los dos
  archivos JavaScript modificados es valida; 15 de 16 pruebas de integracion aprobaron, incluida la
  prueba de 2000 compras ficticias.
- Limitacion conocida: el caso HTTP entre ambos proyectos no inicia porque conserva una referencia
  preexistente a `backend-comprobantes/src/database/migrate.js`, archivo que ya no existe. Este cambio
  no sincroniza las claves de los despliegues ni corrige el middleware JWT que actualmente intercepta
  el callback; ambos puntos requieren su propia correccion operativa o de rutas.

## 2026-11-13 - Activacion operativa del correo SMTP

- Alcance: se completo la configuracion privada de `backend-comprobantes` con `MAIL_MODE=smtp`,
  reutilizando la cuenta SMTP ya administrada por Boletos sin copiar credenciales a archivos
  versionados ni mostrarlas en consola.
- Verificacion: la autenticacion SMTP respondio correctamente mediante `verify()`, sin enviar un
  mensaje de prueba. El backend del puerto 4005 se reinicio de forma controlada y volvio a quedar
  escuchando con la nueva configuracion.
- Recuperacion: un comprobante previamente aceptado por SUNAT y recuperado con PDF/XML/CDR fue
  reenviado una sola vez mediante el flujo auditado; la entrega termino en estado `ENVIADO`. No se
  repitio la emision fiscal ni se procesaron otras compras desde el script de recuperacion.
- Privacidad: no se registran en esta bitacora el destinatario, las credenciales ni identificadores
  del comprobante. El archivo temporal de diagnostico se retiro al terminar.
- Validacion final: 21/21 pruebas aprobadas, `npm run check` verifico 52 archivos y el backend
  continuo escuchando en `127.0.0.1:4005` despues del reinicio.

## 2026-11-13 - Preparacion SUNAT recuperable y diagnostico por etapa

- Alcance: la preparacion local del envio clasifica por separado la reserva de numeracion, creacion
  del UBL, carga del certificado/firma y persistencia del diario. Un fallo en esas etapas se registra
  como local, recuperable y no incierto; solo un envio iniciado sin respuesta conserva la proteccion
  de resultado incierto que impide reenviar a ciegas.
- Motivo: las compras 57926, 57927 y la factura 57931 agotaron cinco intentos antes de crear el diario, pero el manejo
  generico ocultaba la excepcion con `No se pudo confirmar el resultado del proveedor` y obligaba al
  operador a solicitar un reintento manual aunque SUNAT nunca habia sido contactada.
- Seguridad: los mensajes persistidos solo incluyen la etapa y un codigo acotado, sin rutas,
  credenciales, SQL ni datos del comprador. Se mantiene idempotencia y no se relaja la proteccion
  ante una respuesta fiscal realmente incierta.
- Recuperacion controlada: despues de confirmar que la compra 57927 no tenia diario, serie,
  respuesta ni envio previo, se repuso una sola vez a pendiente con auditoria
  `CORRECCION_AUTOMATICA`. El worker reiniciado la proceso como `B001-40`; SUNAT beta respondio HTTP
  200 y el comprobante termino `PROCESADO`, `ACEPTADO` y con documentos `DISPONIBLES`.
- Verificacion de factura: se comprobo igualmente que 57931 no tenia diario, serie, numero ni llamada
  HTTP previa. Tras cargar la correccion en el worker, se proceso en el primer intento como
  `F001-52`; SUNAT beta respondio HTTP 200 y termino `PROCESADO`, `ACEPTADO` y con documentos
  `DISPONIBLES`.
- Validacion: 21/21 pruebas aprobadas, incluidas las regresiones que impiden presentar errores locales conocidos o inesperados como
  resultado incierto; `npm run check` valido la sintaxis de 53 archivos. No se modificaron
  dependencias ni archivos de bloqueo.

## 2026-11-12 - Envio de comprobantes por SMTP

- Alcance: el correo conserva el modo local `capture` y agrega `smtp` mediante Nodemailer. El envio
  usa el destinatario congelado en la compra y adjunta las copias verificadas del PDF y XML despues
  de que el comprobante y sus documentos quedaron procesados.
- Motivo: entregar el comprobante al comprador al finalizar correctamente la validacion fiscal, sin
  acoplar SMTP a la transaccion, a SUNAT ni al callback de Boletos.
- Configuracion: se agregan `MAIL_MODE`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`,
  `SMTP_PASS` y `SMTP_FROM`. `capture` permanece como valor predeterminado y no abre conexiones.
- Consistencia: un rechazo fiscal no crea correo; un fallo SMTP usa los reintentos existentes y no
  modifica ni reemite el comprobante. El CDR permanece disponible como documento tecnico, pero no
  se adjunta al correo dirigido al comprador.
- Validacion: 19/19 pruebas aprobadas, incluidos configuracion incompleta, captura local, SMTP
  simulado, adjuntos y circuito fiscal; `npm run check` verifico 52 archivos y la auditoria reporto
  cero vulnerabilidades conocidas. No se realizo ningun envio SMTP real.

## 2026-11-12 - Retiro de actualizacion manual del PDF

- Alcance: se retira del detalle el boton `Actualizar formato PDF` y se elimina su flujo completo en
  frontend y backend: campos de estado, cliente HTTP, endpoint, controlador, servicio, operacion de
  persistencia, contrato OpenAPI y prueba exclusiva de regeneracion.
- Motivo: simplificar el circuito durante las pruebas y dejar una sola forma de crear el PDF: la
  generacion automatica que ocurre al procesar correctamente el comprobante.
- Consistencia: se conserva `version_plantilla` como metadato interno de los documentos generados y
  no se cambia el esquema de base de datos. La descarga de PDF/XML/CDR, recuperacion documental,
  reintentos y entregas permanecen sin cambios.
- Validacion: 17/17 pruebas del backend y `npm run check` aprobados; el build Angular de produccion
  finaliza correctamente con bundle inicial de 317.56 kB. La busqueda de referencias confirma que
  no quedan usos activos del boton, endpoint ni campos publicos retirados. No se modificaron
  dependencias ni archivos de bloqueo.

## 2026-11-12 - Listado ordenado por fecha de pago

- Alcance: la consulta paginada de Control y seguimiento ordena los comprobantes por `fechaPago`
  descendente; `creado_en` e `id` permanecen como criterios de desempate estable.
- Motivo: mostrar primero las compras con pago mas reciente, independientemente del momento en que
  hayan ingresado al backend de Comprobantes.
- Consistencia: `fechaPago` se interpreta como `timestamptz`, respetando el offset recibido en el
  contrato. No se modifican filtros, resumen, limites, paginacion ni datos persistidos.
- Validacion: `npm run check` aprobo la sintaxis de 52 archivos y la presencia de la bitacora. La
  comprobacion funcional del orden en el listado queda a cargo del usuario, segun lo solicitado. El
  cambio no altera contratos HTTP ni dependencias.

## 2026-11-12 - Cabecera institucional configurable en el PDF

- Alcance: se elimina `Establecimiento del emisor` del bloque de datos del cliente en factura y
  boleta. La razon social y direccion visibles en la cabecera se configuran con `PDF_ISSUER_NAME` y
  `PDF_ISSUER_ADDRESS`; la direccion admite `\n` para conservar saltos de linea. El entorno local y
  `.env.example` quedan preparados con los datos publicos indicados de SERNANP.
- Motivo: separar los datos institucionales de presentacion de los datos ficticios usados por el
  emisor fiscal durante las pruebas, manteniendo el encabezado ajustable sin editar las plantillas.
- Seguridad y consistencia: los valores se escapan antes de incorporarse al HTML. La configuracion
  solo modifica la representacion PDF; el RUC y el emisor fiscal del contrato, XML y CDR no se
  reemplazan. La version pasa a `factura-html-v2`/`boleta-html-v2`, de modo que los PDF anteriores
  pueden regenerarse mediante el flujo auditado existente.
- Validacion: 17/17 pruebas aprobadas, incluido el transporte de la configuracion al renderizador,
  la omision de la linea retirada y los saltos del domicilio. `npm run check` valida 52 archivos y
  la carga real del `.env` reconoce la razon social y las tres lineas de direccion. Un render real
  con Chromium produjo una boleta `boleta-html-v2` valida de 90 036 bytes con la cabecera
  institucional y sin el campo retirado.
- Limitaciones: es necesario reiniciar los procesos del backend para releer el `.env`; los PDF ya
  almacenados conservan su contenido hasta que el operador use `Actualizar formato PDF`.

## 2026-11-12 - Representacion PDF con plantillas HTML de factura y boleta

- Alcance: el backend reemplaza el dibujo lineal del PDF por dos plantillas HTML A4 independientes,
  `factura.html` y `boleta.html`, seleccionadas automaticamente mediante el `tipoComprobante`
  persistido. La presentacion incorpora cabecera del emisor, comprador, forma de pago, detalle,
  cuadro de totales, importe en letras y advertencia del ambiente. Conserva almacenamiento por
  contenido, SHA-256, XML/CDR, recuperacion documental y `version_plantilla`. El detalle ofrece
  `Actualizar formato PDF` solo para versiones antiguas; regenera el PDF con control optimista y
  auditoria, sin modificar ni reenviar XML/CDR.
- Motivo: aproximar la representacion impresa al formato institucional solicitado sin trasladar al
  frontend la autoridad sobre el documento ni permitir que el operador contradiga el XML emitido.
  Los datos fiscales y del comprador provienen del snapshot; solo la razon social y direccion
  visibles en la cabecera admiten configuracion de presentacion en el backend.
- Seguridad y operacion: Chrome, Chromium o Edge se invoca en modo headless con JavaScript y
  resolucion de red deshabilitados, perfil temporal por render y timeout configurable. Se documentan
  `PDF_BROWSER_PATH`, `PDF_RENDER_TIMEOUT_MS` y el uso excepcional de
  `PDF_BROWSER_NO_SANDBOX`. La alternativa inicial con `puppeteer-core` se retiro despues de la
  auditoria; el lockfile final no la contiene.
- Validacion: 17/17 pruebas del backend, `npm run check` y build Angular de produccion aprobados. El
  render real con Chrome genero
  una boleta A4 de una pagina (88 055 bytes) y una compra de 80 lineas en cuatro paginas (118 567
  bytes), ambas cargadas nuevamente como PDF valido. `npm audit --audit-level=low` queda en cero
  vulnerabilidades despues de retirar `puppeteer-core`. La revision visual local confirma la
  estructura del formato de referencia. `npm run format:check` mantiene tres observaciones
  preexistentes en esta bitacora y en dos HTML del frontend ajenos al cambio.
- Limitaciones: los PDF ya almacenados no se reescriben automaticamente; el operador puede actualizar
  cada representacion desfasada desde el detalle. El servidor debe disponer de un navegador Chromium
  compatible. La boleta conserva una plantilla propia y similar a la factura hasta recibir el diseno
  institucional definitivo.

## 2026-11-12 - Formato visual de montos en soles

- Alcance: la consulta y el detalle del frontend presentan todos los importes visibles como
  `S/ 12.00`, con simbolo a la izquierda, punto decimal y dos decimales. Se conserva `PEN` como
  moneda y solo se fija `en-US` como patron numerico del `CurrencyPipe` para esta representacion.
- Motivo: alinear visualmente los montos con el formato solicitado para la pagina operada en Lima,
  Peru, evitando la salida anterior `12,00 S/`.
- Validacion: `npm run build` de produccion aprobado con bundle inicial de 317.56 kB. La comprobacion
  directa del formateador Angular devuelve `S/ 12.00` y `S/ 1,234.50`. No se modifican importes,
  calculos, modelos, contratos HTTP, payloads ni persistencia del backend.
- Limitaciones: el ajuste se aplica a la interfaz de `frontend-comprobantes`; los documentos PDF,
  XML y CDR mantienen su representacion propia.

## 2026-11-12 - Fechas operativas generadas por el backend

- Alcance: las nuevas recepciones, auditorias, sesiones, reservas, reintentos, entregas y registros
  SUNAT envian fechas ISO generadas por Node.js como parametros SQL. Las comparaciones de vencimiento
  tambien usan esa misma referencia y dejan de depender de `now()` de PostgreSQL. Los comprobantes y
  documentos historicos no se actualizan.
- Motivo: el servidor PostgreSQL de desarrollo conserva su reloj adelantado a 2052 y no existe acceso
  de infraestructura para corregirlo. La aplicacion necesita fechas actuales y coherentes para nuevas
  operaciones sin alterar el flujo fiscal, los estados ni la idempotencia.
- Validacion: 14/14 pruebas del backend aprobadas, incluida una base con defaults deliberadamente
  fijados en 2052; la recepcion, auditoria y reserva quedaron dentro del reloj de Node.js. `npm run check`
  verifico la sintaxis. La suite de Boletos aprobo 15 casos funcionales y mantiene un caso E2E
  historico bloqueado porque importa `database/migrate.js`, retirado antes de este cambio.
- Limitaciones: los defaults `now()` permanecen en el SQL administrativo como respaldo, pero el
  runtime vigente envia todos los tiempos operativos. `sunat_control` normaliza al primer envio su
  unica fila inactiva si conserva una fecha heredada muy futura; no modifica comprobantes anteriores.

## 2026-11-11 - Ambientes local y desarrollo para frontend-comprobantes

- Alcance: `frontend-comprobantes` incorpora archivos de ambiente explicitos para desarrollo
  local, desarrollo desplegado y produccion. Todos conservan `API_URL=/api/v1` para mantener las
  solicitudes y la cookie de sesion en el mismo origen. Se agregan comandos `start:local`,
  `start:desarrollo` y `build:desarrollo`; el proxy local apunta a `127.0.0.1:4005` y el proxy de
  desarrollo apunta a `https://desarrollo.sernanp.gob.pe`. El README documenta los comandos y la
  responsabilidad del proxy inverso del servidor. No se modifican contratos HTTP, componentes,
  credenciales ni `frontend-externo`.
- Motivo: permitir terminar pruebas contra servicios locales y generar el mismo frontend para el
  servidor de desarrollo sin comentar/descomentar URLs ni introducir variables `.env` en el
  navegador. Angular selecciona el ambiente durante `ng serve` o `ng build`; las variables privadas
  permanecen exclusivamente en los backends.
- Validacion: aprobaron `npm run build` y `npm run build:desarrollo`, ambos con bundle inicial de
  317.62 kB. El modo local servido temporalmente en el puerto 4215 respondio HTTP 200 para la
  aplicacion y para `/api/health` a traves del proxy, confirmando
  `development / SUNAT_BETA`. El modo desarrollo servido temporalmente en 4216 compilo y respondio
  HTTP 200 para la aplicacion. Antes de este cambio tambien aprobaron 13/13 pruebas y `npm run check`
  del backend refactorizado.
- Limitaciones: `https://desarrollo.sernanp.gob.pe/api/health` responde actualmente HTTP 404; el
  servidor aun debe desplegar `backend-comprobantes` y dirigir de forma especifica `/api/v1` hacia
  ese servicio. El proxy de Angular solo existe durante `ng serve` y no forma parte de los archivos
  estaticos generados. No se proceso ni reintento la compra 57910 durante esta adecuacion.

## 2026-11-08 - Frontend compatible con Node.js 20 mediante Angular 21

- Alcance: el frontend cambia de Angular 22.2 a Angular 21.2, alinea Angular Core, CLI, Build y
  Compiler CLI en sus ultimos parches de la rama 21, usa TypeScript 5.9.3 y fija `.nvmrc` en
  Node.js 20.20.2. Se actualizan exclusivamente `package.json`, `package-lock.json` y `.nvmrc`;
  no se modifican componentes, plantillas, estilos, servicios, rutas ni contratos HTTP.
- Motivo: Angular 22 exige Node.js 22.22.3 o superior y no puede ejecutarse con el runtime
  Node.js 20 requerido por la solucion. Angular 21 admite Node.js 20 desde la version 20.19.0.
- Validacion: con Node.js 20.20.2, el arbol instalado queda en Angular Core 21.2.26,
  CLI/Build 21.2.29 y TypeScript 5.9.3; `npm run build` de produccion aprueba y `npm start`
  compila en modo desarrollo y publica localmente en el puerto 4205. `npm audit --omit=dev`
  informa cero vulnerabilidades y `git diff --check` aprueba.
- Limitaciones: la auditoria completa informa 16 vulnerabilidades moderadas transitivas en las
  herramientas de desarrollo de Angular CLI 21, sin correccion compatible dentro de la rama;
  no se aplica `npm audit fix --force`. No se ejecuta la suite E2E porque crea comprobantes y
  depende del backend y de credenciales locales; ademas conserva escenarios anteriores del boton
  de compra de prueba actualmente oculto.

## 2026-11-08 - Instalacion protegida para Node.js 20

- Alcance: se restauran `.npmrc` y `.nvmrc`, y `package.json` incorpora un `preinstall` que valida
  Node.js `>=20.12 <21` mediante `scripts/verificar-node.js`.
- Motivo: impedir que `npm install` continue con Node.js 24 despues de mostrar solamente una
  advertencia de `engines`.
- Validacion: el runtime Node.js 20.20.2 aprueba el validador, las pruebas y el chequeo del backend;
  npm bajo Node.js 24 debe finalizar con `EBADENGINE` antes de instalar.
- Limitaciones: ningun campo de `package.json` puede reemplazar el runtime del sistema. La seleccion
  automatica depende de abrir una terminal nueva de VS Code, usar NVM o instalar Node.js 20 como
  version predeterminada.

## 2026-11-08 - Pruebas internas excluidas de Git

- Alcance: se agrega `tests/` a `.gitignore`; la suite permanece disponible solamente en el
  entorno local de desarrollo. Los comandos de formato dejan de depender de esa carpeta y la guia
  tecnica aclara que `npm test` requiere la suite interna.
- Motivo: evitar que las pruebas internas se incorporen a los commits o a la entrega del backend.
- Validacion: la suite local continua ejecutable con `npm test`; `npm run check` sigue validando el
  codigo versionado.
- Limitaciones: un clon nuevo no recibira la carpeta `tests/` y no podra ejecutar `npm test` hasta
  que el equipo proporcione internamente esa suite.

## 2026-11-08 - Documentacion tecnica trasladada y actualizada

- Alcance: `BACKEND_Y_ARQUITECTURA.md` e `INTEGRACION_BOLETOS.md` pasan de `docs/` a la raiz; se
  actualizan sus contenidos, los enlaces del README y los patrones de formato que apuntaban a la
  carpeta retirada.
- Motivo: reunir la documentacion principal en un solo nivel y describir el flujo actual de seis
  fases, las consultas del frontend, el contrato HTTP y las limitaciones de esta entrega.
- Validacion: la documentacion se contrasto con rutas, composicion, servicios, configuracion,
  esquema SQL y scripts vigentes. Con Node.js 20.20.2 aprobaron 13/13 pruebas, la sintaxis de 49
  archivos y el formato del backend. No se modificaron contratos, codigo de ejecucion ni
  dependencias.
- Limitaciones: la configuracion de produccion no constituye certificacion ni autorizacion fiscal;
  correo, callbacks sin URL y almacenamiento continuan siendo locales para desarrollo. El formato
  conjunto permanece pendiente por dos HTML preexistentes de `frontend-comprobantes`, fuera de este
  cambio.

## 2026-11-08 - Retiro de la copia estatica OpenAPI

- Alcance: se elimina `docs/openapi.json`, se ignora su regeneracion local y el README pasa a
  indicar el endpoint dinamico `GET /api/openapi.json`.
- Motivo: el JSON era una copia generada de `src/routes/openapi.js` y no era necesario para
  ejecutar ni integrar el backend.
- Validacion: se conserva la definicion OpenAPI usada por la aplicacion, su endpoint HTTP y el
  generador `npm run docs:api`; no se modificaron rutas ni contratos.
- Limitaciones: para entregar una copia importable sin iniciar el backend se debe ejecutar
  `npm run docs:api`, lo que volvera a crear `docs/openapi.json` localmente.

## 2026-11-08 - Retiro del reporte generado de dependencias

- Alcance: se elimina `docs/auditoria-dependencias.json`; se conserva
  `scripts/auditar-dependencias.js` para ejecutar futuras revisiones.
- Motivo: el JSON era una evidencia generada y redundante que no forma parte del runtime ni del
  contrato HTTP del backend.
- Validacion: cambio exclusivamente documental; no se modificaron dependencias, codigo de
  ejecucion ni `docs/openapi.json`.
- Limitaciones: cuando cambien dependencias se debe volver a ejecutar la auditoria y registrar el
  resultado relevante en esta bitacora.

## 2026-11-08 - Flujo de seis fases y runtime unico Node.js 20

- Alcance: el recorrido tecnico se presenta en seis fases de negocio: recepcion, envio SUNAT,
  respuesta, documentos, correo de prueba y callback a Boletos. `src/composition.js` reemplaza al
  servicio de composicion anterior y solo expone autenticacion, consultas/comandos de comprobantes
  y worker; no cambian las rutas HTTP versionadas, los estados, las tablas ni el contrato con
  `backend-externo` y el frontend.
- Simplificacion: PDF, almacenamiento e integridad se concentran en `documentos.service.js`; UBL,
  certificado y firma se concentran en `sunat-documento.service.js`. Se retiran seis servicios
  auxiliares y se mantiene separado el transporte/diario SUNAT, el correo y la notificacion a
  Boletos. La recepcion sigue persistiendo antes del `202`, y las reservas, idempotencia, reintentos
  y recuperacion documental conservan su comportamiento.
- Runtime: manifiesto, lockfile, terminal de VS Code y scripts locales quedan limitados a Node.js
  `>=20.12 <21`; el runtime portatil verificado es `20.20.2`. `.npmrc` rechaza instalaciones con una
  rama distinta. Node 20 esta fuera de mantenimiento oficial y se conserva por compatibilidad con
  el servidor compartido de Boletos.
- Pruebas: se restaura `npm test` como suite versionada. Con Node.js 20.20.2 aprueban 13/13 casos de
  contrato, reglas monetarias, UBL beta, circuito PGlite completo, consulta/listado/descarga,
  documentos e integridad, correo capturado, idempotencia concurrente, aceptacion/rechazo,
  recuperacion sin reenvio a SUNAT y concurrencia del worker. `npm run check` aprueba sintaxis y
  configuracion, el formato Prettier queda conforme y el diagnostico de solo lectura confirma el
  WSDL de SUNAT beta disponible. `npm audit --audit-level=low` informa cero vulnerabilidades; no se
  modificaron dependencias.
- Limitaciones: el correo continua como captura JSON local y no usa SMTP. No se realizo una emision
  SUNAT ni se contacto produccion; la unica llamada externa fue la consulta WSDL de beta. Beta sigue
  usando emisor/certificado de prueba sin validez tributaria. El almacenamiento permanece local y
  requiere sustitucion si se despliegan varias instancias.

## 2026-11-06 - EXONERADO temporal para pruebas integrales

- Por indicacion del usuario, la configuracion privada del puente local cambia `COMPROBANTES_AFECTACION` de `POR_DEFINIR` a `EXONERADO` para que las compras nuevas de prueba informen la afectacion antes de llegar a Comprobantes. Como salvaguarda transitoria, Comprobantes carga `SUNAT_AFECTACION_POR_DEFINIR=EXONERADO` si recibe un snapshot antiguo sin definir.
- Se reinician solamente `backend-externo` local en el puerto 3010 y `backend-comprobantes` local en el puerto 4005. No se despliega ningun servicio, no se contacta produccion y no se versionan credenciales ni archivos `.env`.
- La compra `57896`, congelada previamente con `POR_DEFINIR`, se corrige de forma consistente en Comprobantes y en `sgvcboletos.t_comprobante_integracion`; se recalcula su hash, se registra la auditoria y se reprocesa. Antes de la correccion no tenia serie, numero, diario SUNAT ni resultado fiscal.
- Validacion funcional: SUNAT beta responde HTTP 200 y CDR codigo `0` para `B001-18`; el comprobante queda `PROCESADO`, fiscal `ACEPTADO`, documentos `DISPONIBLES` y la integracion de Boletos queda `FINALIZADO`. Es una prueba con emisor ficticio y sin validez tributaria.
- Validacion tecnica: verificador versionado y sintaxis de 44 archivos, formato Prettier, `git diff --check` del backend y build Angular de produccion aprobados. Sin cambios de dependencias.
- Limitacion: `EXONERADO` es una regla temporal solicitada para pruebas completas. Antes de produccion, Contabilidad debe confirmar la afectacion aplicable y si depende de tarifa, concepto o ANP.

## 2026-11-06 - Reproceso beta de las compras 57894 y 57895

- Por indicacion del usuario se corrige el snapshot tributario congelado de las dos compras del dia: `57894` pasa de `POR_DEFINIR` a `EXONERADO` y `57895` pasa de `POR_DEFINIR` a `INAFECTO`. La correccion se replica en `comprobantes` y `sgvcboletos.t_comprobante_integracion`, recalcula el hash de idempotencia y deja trazabilidad en `auditoria`; no se modifican pagos ni boletos.
- El primer reproceso detecta `ERR_INVALID_URL` antes de obtener estado HTTP porque `src/config/sunat.js` capturaba los endpoints desde `process.env` al importar el modulo, antes de que `loadConfig()` cargara `.env`. Se corrige para resolver la URL desde el objeto de ambiente recibido, usar como respaldo los endpoints oficiales y exigir HTTPS. `npm run check` incorpora la regresion para override, respaldo beta y rechazo de HTTP.
- Como ambos diarios estaban en `ENVIO_INICIADO` sin HTTP, fecha ni SOAP, se restauran de forma controlada a `PREPARADO`, conservando sus solicitudes y referencias; no se genera una segunda numeracion. Se reinicia solo `backend-comprobantes` local y el puente de Boletos permanece activo.
- Validacion: SUNAT beta responde HTTP 200 y CDR codigo `0` para `B001-12` (`EXONERADO`) y `B001-13` (`INAFECTO`). Ambos registros quedan `PROCESADO`, fiscal `ACEPTADO`, documentos `DISPONIBLES`; los callbacks dejan ambas integraciones de Boletos en `FINALIZADO`. Son operaciones de prueba con emisor ficticio en beta, sin validez tributaria ni contacto con produccion.
- Pruebas: verificador versionado de configuracion, sintaxis de 44 archivos, formato Prettier, `git diff --check` del backend y build Angular de produccion aprobados. La revision equivalente del frontend solo informa espacios finales en `login.component.html`, cambio previo ajeno que se preserva. Sin cambios de dependencias ni credenciales versionadas.

## 2026-11-06 - Puente local para TuTicket desplegado

- Se inicia `backend-externo` local como puente operativo entre la base compartida del TuTicket desplegado y `backend-comprobantes` local en el puerto 4005. No se despliega ni se expone `backend-comprobantes` en el servidor.
- Motivo: el backend remoto de TuTicket no puede acceder al `localhost` de la estacion de desarrollo; el puente local usa la configuracion privada existente y el flujo HTTP versionado para incorporar compras elegibles.
- El job normal descubrio y envio las dos compras pagadas del 2026-11-06 que estaban sin fila de integracion. No se editaron compras ni se ejecutaron reintentos manuales.
- Validacion: la consulta de solo lectura confirma 2 comprobantes del dia en la base local, ambos `REQUIERE_ATENCION` con estado fiscal `PENDIENTE`; Boletos conserva las dos filas correlacionadas con el mismo estado. El puente escucha localmente en el puerto 3010.
- Limitacion: el proceso local debe permanecer activo mientras Comprobantes no este desplegado; si se detiene la estacion, las compras nuevas permaneceran pendientes hasta reiniciarlo.

## 2026-11-06 - Registro y resumen organizados en pestañas

- La vista de consulta se divide en dos pestañas: `Registro de comprobantes`, activa inicialmente con filtros, tabla y paginacion; y `Resumen`, que contiene los cuatro indicadores de la consulta.
- Motivo: priorizar el acceso directo a la tabla y conservar los indicadores en una segunda vista sin duplicar consultas ni modificar su actualizacion automatica.
- Los controles usan semantica `tab`/`tabpanel`, estado `aria-selected` y asociaciones `aria-controls`/`aria-labelledby`; el diseño se adapta al ancho disponible en movil.
- Sin cambios de dependencias, backend, base de datos, credenciales o integraciones externas.
- Validacion: build Angular de produccion, formato Prettier y `git diff --check` aprobados. La plantilla compila con `Registro de comprobantes` como pestaña inicial y navegacion por Flecha izquierda/derecha, Inicio y Fin; no se ejecuto E2E de navegador porque requiere los servicios locales autenticados.

## 2026-11-06 - Panel lateral plegable en el frontend

- Se incorpora un boton accesible para ocultar y volver a desplegar el panel lateral que contiene la marca SERNANP, la navegacion y la version de la aplicacion.
- El contenido principal aprovecha el espacio liberado en escritorio; en movil el panel oculto se reduce a una barra compacta que conserva visible el control de apertura.
- Motivo: permitir que el usuario amplie el area de consulta sin perder acceso a la navegacion. El control informa su estado con `aria-expanded`, `aria-controls` y una etiqueta dinamica para teclado y lectores de pantalla.
- Sin cambios de dependencias, backend, base de datos, credenciales o integraciones externas.
- Validacion: build Angular de produccion, formato Prettier y `git diff --check` aprobados. La plantilla compila con el estado y los atributos accesibles del control; no se ejecuto E2E de navegador porque requiere los servicios locales autenticados y la suite existente aun contiene escenarios del boton de compra de prueba ahora oculto.

## 2026-11-06 - Acceso de compra de prueba oculto

- Se comenta el boton `Compra de prueba` de la cabecera del registro de comprobantes. El codigo se conserva para poder rehabilitarlo de forma controlada.
- Motivo: retirar de la interfaz el acceso a la creacion manual de compras de prueba sin modificar la consulta, el procesamiento ni los contratos HTTP.
- Sin cambios de dependencias, credenciales, backend, base de datos o integraciones externas.
- Validacion: `npm run build` equivalente ejecutado con Angular CLI y Node.js 24.15.0, formato Prettier y revision `git diff --check` aprobados.

## 2026-11-05 - Filtro diario por fecha de pago sin cambiar el reloj del servidor

- La consulta inicia con el dia actual de Lima (`America/Lima`) y conserva un unico dia obligatorio al actualizar, paginar o aplicar filtros adicionales. Limpiar restablece el dia de Lima en vez de consultar todas las fechas.
- El parametro `fecha=AAAA-MM-DD` ahora filtra `payload.fechaPago` en Lima, campo validado del contrato de Boletos, en lugar de `creado_en`. La respuesta agrega `fechaPago` y la tabla presenta esa fecha como fecha de pago.
- Motivo: PostgreSQL conserva un reloj adelantado que no se puede modificar; usar su `creado_en` ocultaba compras cuyo pago si corresponde al dia solicitado. La correccion tambien aplica a registros existentes sin alterar sus datos.
- No se modificaron el reloj, esquema ni filas de la base, y no se aceptan fechas administrativas enviadas por el navegador. Sin cambios de dependencias, credenciales o integraciones externas.
- Validacion: consulta de solo lectura sobre la base local devuelve los 2 comprobantes con `fechaPago` 2026-11-05; circuito backend 23/23 aprobado, incluido `creado_en` deliberadamente fijado en 2052; sintaxis de 44 archivos, formato y build Angular de produccion aprobados; OpenAPI regenerado. La suite backend completa obtuvo 46/47: permanece una prueba interna ajena a este cambio cuya expresion espera el texto historico `DBA debe ejecutar`, mientras el mensaje vigente indica `Ejecutar sql/001_esquema.sql`.

## 2026-11-05 - Comentarios de recorrido para lectura de LT

- Cada metodo del flujo 01 a 18 indica quien lo llama, que hace y en que archivo continua. El mapa vive en `application.service.js`.
- Cambio solo de comentarios. No se modifica validacion, UBL, firma, SOAP, lectura de CDR, persistencia ni callback.

## 2026-11-05 - Esquema administrado exclusivamente por DBA

- Se eliminan el ejecutor automatico `database/migrate.js`, los comandos `db:migrate` y `db:configurar-boletos`, y sus scripts. API y worker ya no crean esquemas, tablas ni historial de migraciones.
- `sql/001_esquema.sql` queda como unico script administrativo, idempotente y ejecutable directamente por el DBA sobre el esquema `comprobantes`.
- El arranque usa `verifyDatabaseSchema()` en modo lectura. Si faltan tablas o `sunat_numero_seq`, se detiene con un mensaje explicito sin intentar modificar la base.
- Validacion: 47/47 pruebas internas aprobadas, incluida ausencia/presencia del esquema DBA; sintaxis de 44 archivos y formato aprobados. No se modifico una base real.

## 2026-11-05 - Pruebas internas fuera de la entrega

- La carpeta `tests` se retira del repositorio. Las pruebas se conservan solamente en `.local/tests`, ruta excluida por `.gitignore`, y se ejecutan internamente con `.local/probar-backend.cmd`. Los patrones `tests/`, `*.test.js` y `*.spec.js` evitan agregar pruebas nuevas por accidente.
- Se elimina `npm test` del paquete entregable y los comandos de sintaxis/formato dejan de buscar pruebas locales. El codigo de produccion, migraciones y documentacion no dependen de esos archivos.

## 2026-11-05 - Flujo unico SUNAT y limpieza para transferencia

- Se elimina la seleccion entre proveedor simulado y beta. La aplicacion compone un solo proveedor SUNAT; `SUNAT_ENV=beta|production` selecciona el endpoint y los datos del ambiente con el mismo flujo UBL, firma, SOAP y CDR.
- Se retiran del runtime el simulador, endpoints de demostracion, generadores duplicados, scripts `probar-*`/`recuperar-*` y el campo artificial `escenarioPrueba` del contrato de compra. Solo queda `npm run sunat:diagnostico`, que consulta el WSDL sin emitir.
- El esquema se consolida en `sql/001_esquema.sql`. Es idempotente, conserva datos y copia el diario beta historico si existe sin eliminarlo.
- La documentacion vigente se concentra en `README.md`, `docs/BACKEND_Y_ARQUITECTURA.md` y `docs/INTEGRACION_BOLETOS.md`; OpenAPI permanece como contrato generado.
- Se conserva temporalmente `simulado: false` en GET/callback por compatibilidad con la validacion actual de `backend-externo`; no selecciona proveedor ni habilita codigo ficticio.
- Produccion requiere credenciales, certificado, series, local y validacion tributaria institucionales. Correo y almacenamiento siguen siendo locales; esta entrega no afirma certificacion ni envio productivo.
- Validacion final: 46/46 pruebas aprobadas, script SQL unico e idempotente verificado, sintaxis y formato aprobados. No se realizaron llamadas externas, envios SUNAT ni cambios sobre una base real.

## 2026-11-05 - Analisis profesional del flujo interno del backend

- Se incorpora `docs/ANALISIS_FLUJO_BACKEND_COMPROBANTES_2026-11-05.md` con el orden exacto desde el arranque, recepcion HTTP, reserva, proveedor SUNAT beta, persistencia fiscal, documentos y entregas a Boletos.
- El analisis clasifica piezas de runtime, desarrollo, simulacion y herramientas beta; identifica simplificaciones seguras y controles que deben conservarse. No modifica la conexion SUNAT beta, contratos, esquema, configuracion privada ni codigo funcional.
- Se documenta que la implementacion actual es beta y bloquea produccion, ademas de pendientes de correo real, almacenamiento compartido, migraciones controladas, reglas contables y operacion productiva.
- Primera limpieza sin cambio fiscal: `npm test` portable, mapa corto del orden real en el punto de composicion, import directo del certificado beta y retiro de su reexportador, CORS limitado a metodos existentes, mensaje documental neutral y guias de arquitectura/operacion alineadas con el proveedor beta actual.
- Validacion final: `npm test` portable aprueba 65/65 pruebas con Node.js 24.22.2; `npm run check` y `npm run format:check` aprobados. No se realizaron llamadas externas a SUNAT ni cambios de BD real.

## 2026-11-05 - Comentarios de continuidad del flujo Boletos

- La ruta de integracion, el procesamiento y la notificacion a Boletos indican los pasos 6 y 7 del recorrido y el siguiente archivo que recibe el control.
- Cambio exclusivamente documental en este proyecto; no modifica validacion, procesamiento, proveedor, documentos ni callback.
- No se ejecutan pruebas por solicitud del usuario.

## 2026-11-05 - Campo opcional nombreAnp en el detalle

- El contrato de compra acepta `detalle[].nombreAnp` con un maximo de 200 caracteres. Boletos lo obtiene de `t_anp.var_nombre` y las descripciones nuevas lo incluyen para XML/PDF.
- El campo se mantiene opcional en el receptor para aceptar snapshots creados antes del cambio; si una solicitud nueva lo envia, no puede estar vacio. No se recalculan ni migran payloads historicos.
- Se actualiza el generador de compras ficticias y las pruebas de contrato. No cambia emision, numeracion, importes, impuestos, proveedor fiscal ni esquema de BD de Comprobantes.

## 2026-11-04 - Fecha de emision del simulador independiente del reloj PostgreSQL

- Las nuevas operaciones simuladas persisten el reloj de Node.js en proveedor_simulado.fecha_emision al solicitar emision. Resultado, XML y PDF consumen esa fecha unica; no se recalcula en reintentos, consultas o reconciliacion. No se usa fechaPago como sustituto de emision.
- Migracion aditiva 005: columna nullable sin DEFAULT now(), sin backfill de registros historicos. Se conserva el resultado confirmado o comportamiento anterior para operaciones legadas; no se inventa una fecha retrospectiva ni se alteran originales ya generados.
- Sin cambios al reloj del servidor, fechas administrativas/reservas, proveedor beta, flujos de Boletos, frontend o dependencias. Los campos de auditoria de BD continuaran reflejando su reloj actual. Guia y limites en docs/FECHAS_DE_EMISION.md.
- Validacion: 65 pruebas backend aprobadas, incluidas cinco de fechas con creado_en en 2052 en BD temporal. Verifican resultado/XML/PDF, fecha de pago independiente, reloj Node predeterminado, idempotencia simultanea y recuperacion de respuesta perdida. Sintaxis de 67 archivos y formato de archivos modificados aprobados; SQL portable regenerado.
- Migracion 005 aplicada y verificada en sgvcb/comprobantes: fecha_emision nullable, sin default. Lectura posterior confirma que los tres comprobantes historicos revisados conservan su fecha y proveedor; no se modificaron sus documentos ni se insertaron compras ficticias. Backend local disponible HTTP 200 con SUNAT_BETA. No se realizaron envios externos a SUNAT ni SMTP durante esta adecuacion.

## 2026-11-04 - Proveedor SUNAT beta conectado al worker de compras

- Se habilita FISCAL_PROVIDER=sunat-beta para compras nuevas, conservando proveedor por compra y el simulador. No se modifica codigo de Boletos ni su pago, job o frontend. El contrato existente recibe la respuestaSunat real por GET/callback.
- UBL 2.1 de la compra con importes en centimos, firma y ZIP; emisor ficticio 20000000001, series beta F001/B001 y local ficticio 0000. POR_DEFINIR necesita perfil beta explicito de impuesto cero; no se decide el regimen tributario real ni se cambia el payload original. No hay adaptador productivo.
- Migraciones aditivas 003 y 004 en el esquema propio: proveedor_fiscal, diario de solicitud firmada/ZIP/SOAP y control de envio beta entre procesos. La 004 completa seleccion y diagnostico porque el servidor de desarrollo ya habia aplicado la 003 inicial. Una llamada a la vez, separacion temporal y espera sin consumir intentos; sin transaccion durante HTTP. Un envio iniciado sin respuesta no se repite, tampoco al reintentar manualmente.
- Aceptacion y respuesta persistidas antes del PDF beta-v2. Rechazos y SOAP Fault conservan codigo/descripcion, vuelven a Boletos y no generan PDF/correo. Fallas documentales recuperan la misma emision sin contactar SUNAT. SMTP sigue capturado localmente.
- En frontend Comprobantes solo se adecuan etiquetas de pruebas y estados beta, descripciones de originales y disponibilidad del reintento para rechazos persistidos; sin cambios a pantallas ni flujos de Boletos.
- Validacion externa aislada por API y worker: boleta B001-67314313 y factura F001-42209689 aceptadas con CDR 0 y PDF. Cuatro POST ficticios secuenciales: dos aceptaciones y dos SOAP Fault usados para corregir EXO (catalogo 05) y local 0000. Evidencia resumida en docs/beta-web-resultados.json; archivos completos privados en .local. Una ejecucion sandbox sin respuesta por red EACCES quedo incierta y no se reenvio esa operacion.
- Validacion final: 60 pruebas de backend y 16 de integracion de Boletos aprobadas, build Angular de produccion aprobado y cinco casos de navegador sobre BD aislada/simulador. El primer pase de navegador aprobo cuatro; el quinto tenia Origin fijo 4205 y la prueba aislada usaba 4206: se repitio con una copia temporal ajustada al puerto de pruebas y paso, sin modificar la seguridad o los tests originales. El callback de la factura realmente aceptada fue validado offline por el normalizador existente de Boletos.
- Migraciones 001-004 aplicadas en sgvcb/comprobantes; configuracion privada activada en sunat-beta, SUNAT_ENV=beta y perfil ficticio EXONERADO para POR_DEFINIR, conservando claves/callback y respaldo privado. El backend local responde HTTP 200 con proveedor SUNAT_BETA. Las compras historicas siguen simuladas; la siguiente compra de desarrollo usa beta. No se insertaron compras ficticias en sgvcb.
- No hay cambios de dependencias ni lockfiles. La conciliacion remota, QR/cadena CDR y reglas productivas siguen pendientes; beta no permite carga masiva. El reloj compartido de PostgreSQL conserva el desfase ya documentado.

## 2026-11-03 - Prueba de compra PagoEfectivo integrada

- Se detecto la configuracion deshabilitada en Boletos y se preparo la comunicacion local y claves sin mostrarlas ni versionarlas. El usuario autoriza usar emisor ficticio en desarrollo; continua FISCAL_PROVIDER=simulado y no se contacta SUNAT o SMTP.
- El contrato permite direccion de comprador omitida/vacia en BOLETA, conforme al mensaje que ya produce Boletos. FACTURA conserva direccion obligatoria. La plantilla omite la linea ausente y el tipo Angular se alinea con el contrato; no se inventa domicilio. Regenerado OpenAPI. Las reglas fiscales del futuro adaptador SUNAT quedan pendientes de Contabilidad.
- En Boletos se corrige generacion de UUID para PostgreSQL 12.15, sin gen_random_uuid() ni nuevas extensiones, y se hacen visibles los estados de arranque y codigos de fallo del job.
- La compra ya pagada del usuario se proceso por los backends en ejecucion: resultado SIMULADO persistido en Boletos, documentos DISPONIBLES, PDF descargado y verificado por SHA-256, callback ENVIADO y correo CAPTURADO_PRUEBA. Un intento; no se repitio el pago. Los datos e identificadores reales no se guardan en esta bitacora.
- Verificacion de fechas: el reloj PostgreSQL marca marzo de 2052 y la aplicacion noviembre de 2026. No se ajusto el reloj compartido; documentado para infraestructura, ya que las fechas/filtros de BD pueden resultar incorrectos.
- Validacion: 45 pruebas backend aprobadas, incluida boleta sin direccion con PDF y rechazo de factura sin direccion. Build Angular aprobado. En Boletos: 16 pruebas de integracion aprobadas tras corregir UUID (incluidas 2000 compras por lotes) y 110 regresiones de pagos aprobadas. No se cambiaron dependencias o lockfiles.

## 2026-11-03 - BD preparada para prueba desde Boletos

- Restablecida la conectividad de sgvcb, se completo la migracion de la tabla de integracion propia de Boletos y sus indices en sgvcboletos. Verificacion posterior por lectura: cero solicitudes y envio deshabilitado; sin cambios a compras ni datos ficticios en esa BD.
- Los backends locales responden en 3010 (Boletos) y 4005 (Comprobantes). La configuracion de Boletos aun no contiene URL, claves, corte ni emisor; Comprobantes tampoco tiene URL de callback configurada. No se declaro una compra integrada ni una emision real.
- Falta completar la configuracion privada y reiniciar para probar una compra. La emision web sigue simulada y el correo se captura localmente. Se actualizo la guia operativa de Boletos; no hubo cambios de codigo, dependencias ni frontend.

## 2026-11-03 - Integracion con el backend de Boletos

- Se incorpora respuestaSunat al detalle de la API y al callback. Su valor sigue siendo NULL para el proveedor simulado: no se inventa aceptacion SUNAT ni se conecta el circuito beta de consola al worker web. Se actualiza OpenAPI y la guia del contrato.
- La captura, envio y recepcion del resultado se implementan en el backend externo de Boletos, en un modulo posterior a la compra y con tabla propia. No hay cambios de frontend ni de la confirmacion de pagos. El simulador historico de PagoEfectivo se renombra conservando su comportamiento.
- Validacion: 44 pruebas de Comprobantes aprobadas; sintaxis de sus 60 archivos y formato verificados. Las 15 pruebas nuevas de Boletos cubren el circuito HTTP entre proyectos con cuatro compras, recuperacion de 202 perdido, PDF, correo capturado y callback persistido en BD temporal. Incluyen ademas lotes de 2000 compras ficticias y ausencia de ciclos superpuestos cuando falla la persistencia. No se uso SUNAT ni SMTP real.
- Limites operativos: integracion deshabilitada por defecto, requiere datos de emisor, reglas contables, claves y fecha de corte. El intento de aplicar la migracion de Boletos en sgvcb fallo por ETIMEDOUT; solo se aplico y verifico en memoria. La web mantiene correo local de pruebas, sin entrega real al cliente.
- Regresiones Boletos: 110 pruebas Jest y nueve pruebas PostgreSQL temporales de PagoEfectivo aprobadas. Suites antiguas de Express presentan SQL ausente y mocks incompletos, documentados en la guia y bitacora del backend externo; no se declaran aprobadas.

## Regla permanente

Cada cambio en `backend-comprobantes/` o `frontend-comprobantes/` debe actualizar este archivo en el mismo trabajo. Registrar fecha de Lima, alcance, motivo, validaciones reales y pendientes. No registrar credenciales ni datos personales. Esta bitacora no sustituye el historial de Git ni la auditoria operativa de la aplicacion.

## 2026-11-02 — Configuracion de ambientes SUNAT

- SUNAT_ENV, SUNAT_BETA_URL, SUNAT_PRODUCTION_URL y SUNAT_TIMEOUT_MS centralizados en config/sunat.js y documentados en .env.example. El transporte recibe configuracion y ya no contiene un endpoint fijo exportado.
- Los comandos de pruebas leen .env sin modificar process.env ni cargar la configuracion de BD. Entorno del proceso y overrides tienen prioridad sobre .env. NODE_ENV conserva una responsabilidad independiente.
- Se valida correspondencia entre ambiente y URL oficial (HTTPS, host y ruta), con :443 equivalente. El circuito beta rechaza production antes de crear archivos o realizar llamadas HTTP; configurar el endpoint productivo no habilita un adaptador aun no implementado.
- Configuracion privada .env actualizada solo con estas variables, conservando acceso, DB y proveedor web simulado; copia privada anterior guardada en .local.
- Validacion: 44 pruebas aprobadas (38 anteriores y 6 de ambientes/configuracion), sintaxis de 60 archivos y formato verificados. Diagnostico real con .env: SUNAT beta devolvio WSDL HTTP 200 a las 20:38:27 de Lima. No se enviaron comprobantes adicionales ni se contacto produccion.

## 2026-11-02 — Prueba de comunicacion con SUNAT beta

- El usuario solicita pruebas reales contra el servicio beta. Se incorpora circuito independiente por consola: XML UBL 2.1 ficticio, firma RSA-SHA256 con certificado autofirmado, WS-Security MODDATOS, sendBill y lectura de CDR. El destino se limita al endpoint beta oficial; no recibe compras reales ni modifica sgvcb.
- Servicios de XML de prueba, firma, transporte y respuesta separados; PDF de prueba condicionado a codigo CDR 0 y referencia concordante. El proveedor de la aplicacion web permanece simulado durante la validacion de este circuito.
- Dependencias exactas xml-crypto 6.4.0, @xmldom/xmldom 0.9.12 y fflate 0.8.3; lockfile actualizado. Auditoria reproducible de ambos proyectos completada: cero vulnerabilidades conocidas, evidencia en docs/auditoria-dependencias.json.
- WSDL oficial consultado con HTTP 200. Dos envios externos realizados: factura F001-87787056 a las 16:47:17 de Lima y boleta B001-75206239 a las 16:49:04, ambas con CDR codigo 0, referencia concordante, sin observaciones y PDF generado despues de guardar la respuesta. Evidencia y hashes en docs/sunat-beta-resultados.json y guia PRUEBAS_SUNAT_BETA.md.
- Recuperacion offline de ambas respuestas verificada sin reenvio. El ZIP de factura incluia directorio dummy/ vacio: se ajusto el lector y se recupero el resultado ya recibido; el snapshot se reconstruyo comprobando igualdad exacta del XML firmado por SHA-256. El ZIP del primer envio no se habia archivado; el circuito actual lo conserva antes de la llamada HTTP.
- 38 pruebas de backend aprobadas: 26 regresiones y 12 de beta sin conexion externa. Cubren firma y alteracion del importe, identidad/ambiguedad CDR, directorio dummy, ZIP con rutas/tamano excesivo, XML con entidades, SOAP Fault, rechazo con HTTP 200, transporte fijo beta, timeout sin reenvio y PDF condicionado/recuperable. Sintaxis y formato verificados al cierre.
- No se modifica .env, sgvcb ni frontend. El flujo de compras web conserva el simulador. Pendientes antes de conectarlo al worker: contrato fiscal de compras, correlativos persistentes, reconciliacion remota, boletas/resumenes y etiquetas de ambiente. Beta no valida consistencia de datos ni acredita produccion; PDF beta de prueba sin QR fiscal ni verificacion criptografica de firma de CDR.

## 2026-11-01 — Inicio desde terminales de VS Code

- Configuracion local de terminales Windows en ambos proyectos para usar el Node 24 portable existente; el frontend prioriza su Angular CLI local. Permite los comandos habituales npm run dev y ng serve -o.
- Workspace dedicado comprobantes.code-workspace para abrir ambas carpetas en una ventana, con el mismo entorno de terminal. No se cambia el Node global ni configuraciones de Boletos.
- Puerto Angular predeterminado 4205 y host localhost, coherentes con el origen autorizado y el proxy. No hay cambios de dependencias ni de BD.
- Validacion: ambos entornos resuelven Node v24.22.2; npm local 11.19.1 y Angular CLI local del frontend comprobados. Angular confirma 4205 como puerto configurado. Compilacion Angular aprobada, 26 pruebas de backend aprobadas y sintaxis de 48 archivos verificada. JSON del workspace y carpetas referidas verificados; configuraciones formateadas con Prettier. Las terminales nuevas de VS Code deben abrirse despues de cargar la carpeta/workspace; no se automatizo la interfaz de VS Code.

## 2026-11-01 — PostgreSQL temporal compartido con Boletos

### Alcance y motivo

- El usuario eligio la base sgvcb existente para comenzar sin esperar una base independiente. Se creo el esquema propio comprobantes, separado de sgvcboletos.
- DB_SCHEMA configurable, validado y aplicado en todas las conexiones del pool y dentro de la transaccion de migracion. Se rechazan esquemas reservados y sgvcboletos.
- Las seis tablas funcionales y schema_migrations quedan dentro de comprobantes. No se modificaron las tablas ni archivos de configuracion de los proyectos existentes de Boletos.
- Configuracion privada de Comprobantes actualizada a PostgreSQL con una copia local del .env anterior. Los datos de PGlite no se trasladan automaticamente.
- Comandos db:configurar-boletos, db:migrate y db:script; SQL completo regenerable en docs/crear-tablas-comprobantes.sql y guia de configuracion/traslado en docs/BASE_DATOS.md.
- Tiempos limite de conexion, consulta y espera de bloqueos configurables; se mantiene el pool acotado.

### Validacion realizada

- 19 pruebas de backend aprobadas: 16 regresiones y 3 casos nuevos de nombres de esquema, aislamiento frente a tablas homonimas y ejecucion repetida del SQL portable.
- Conexion real a sgvcb comprobada; migracion aplicada en el esquema comprobantes y siete tablas verificadas. El esquema sgvcboletos conserva sus 58 tablas.
- Migracion repetida en sgvcb sin duplicar tablas ni el historial: schema_migrations conserva una aplicacion de 001_inicial.sql. Se verificaron los nombres de las siete tablas y cinco conexiones distintas del pool, todas con current_schema()=comprobantes.
- Consulta real del modelo de comprobantes aprobada con cero compras iniciales. No se insertaron compras ficticias ni se ejecuto la suite con TRUNCATE sobre sgvcb.
- Sintaxis JavaScript y formato de los archivos modificados verificados. No hubo cambios de dependencias ni de frontend.

### Operacion y limites

- La integracion entre aplicaciones sigue siendo por API. Compartir base no habilita consultas directas a las tablas de Boletos.
- La aplicacion conserva el proveedor fiscal simulado. Este cambio no implementa SUNAT ni envio SMTP.
- Para una base independiente se cambia DATABASE_URL conservando DB_SCHEMA; si se conservaran registros existentes, primero exportar/restaurar el esquema y trasladar los documentos segun la guia. Cambiar la conexion no copia datos.
- Las pruebas destructivas siguen limitadas a bases temporales/dedicadas y nunca se ejecutan sobre sgvcb.

## 2026-10-30 — 0.1.0 — Primera implementacion local

### Alcance

- Creacion de backend Node.js/Express y frontend Angular, conservando las carpetas y convenciones de Boletos.
- Contrato versionado para compras normales/express y boleta/factura. Una compra con varios boletos produce un comprobante.
- Validacion de importes decimales, totales, datos de comprador y boletos duplicados. Datos del emisor recibidos en el mensaje.
- Recepcion exclusiva de compras declaradas PAGADO en el contrato; sin reglas fiscales inferidas.
- Recepcion persistente, idempotencia por evento y compra, reservas con vencimiento, reintentos y reconciliacion antes de emitir.
- Proveedor simulado reemplazable; documentos persistentes con SHA-256; correo y notificaciones capturados localmente.
- Consulta contable, filtros por dia de Lima, paginacion, historial, descargas y reenvio de correo.
- Acceso con cookie HttpOnly, hash scrypt, credencial independiente para Boletos y verificacion de origen en acciones humanas.
- PGlite local y PostgreSQL mediante Sequelize; migraciones versionadas. Workers separables con PostgreSQL.
- Reserva exclusiva del directorio PGlite para impedir aperturas simultaneas; recuperacion de reserva local tras interrumpir un proceso. Cierre ordenado de HTTP, workers y BD.
- Node portable oficial verificado, lockfiles y auditoria de dependencias. Override acotado de uuid para corregir GHSA-w5hq-g745-h8pq en la dependencia de Sequelize.
- Instruccion de mantener esta bitacora en AGENTS.md de ambos proyectos.
- Formato uniforme con Prettier, contrato OpenAPI generado desde el validador e informe reproducible de auditoria para ambos proyectos.

### Validacion realizada

- 16 pruebas de backend aprobadas: cuatro combinaciones, validacion de compra pagada y dinero, recepcion simultanea, reservas concurrentes, respuesta perdida, recuperacion de archivos/correo, acceso e integridad y cierre/reapertura de la BD persistente.
- 4 pruebas de navegador aprobadas con Edge: factura express con tres boletos y descarga PDF/reenvio, pantalla movil de 390 px sin desbordamiento, rechazo sin documentos y retorno al acceso tras perder la sesion.
- Compilacion Angular de produccion aprobada, con TypeScript y plantillas estrictas. Bundle inicial aproximado de 325 kB, transferencia estimada 88 kB.
- Sintaxis de JavaScript y formato de ambos proyectos verificados.
- Auditoria final de ambos proyectos: cero vulnerabilidades conocidas, incluyendo dependencias de desarrollo. Evidencia en docs/auditoria-dependencias.json, fecha de Lima 2026-10-30.
- Correccion visual encontrada por la prueba movil: etiqueta accesible posicionada dentro de la tabla para evitar desbordamiento fuera del contenedor.

### Limites de esta etapa

- Sin conector fiscal real ni SMTP. Los documentos no tienen validez tributaria.
- Los proyectos existentes de Boletos permanecen sin modificaciones. Falta incorporar alli la outbox y el consumidor del resultado, conforme al contrato documentado.
- Pendientes reglas contables, series, tratamiento de gratuidades/correcciones, identidad institucional y pruebas productivas de capacidad con PostgreSQL externo.

## 2026-11-01 — Separacion de emision y documentos

### Alcance y motivo

- Confirmacion del proveedor persistida antes del PDF. La recuperacion de documentos conserva estado fiscal, numeracion y fecha, incluso si el proveedor deja de estar disponible.
- Servicios separados para documentos simulados del proveedor, plantilla versionada, render PDF y almacenamiento. Sin cambios de dependencias ni conexion SUNAT real.
- Migracion aditiva 002 con resultado_emision, estado_documentos y version_plantilla. Compatibilidad con archivos historicos y claves nuevas por contenido para evitar sobrescrituras de reservas antiguas.
- API, callback y Angular distinguen estado fiscal y documentos. Descarga/correo habilitados solo al confirmar el conjunto de archivos.
- Documentacion de la politica de entrega, contratos y limites en docs/DOCUMENTOS_Y_EMISION.md.

### Validacion

- 26 pruebas de backend aprobadas. Incluyen confirmacion incompleta/pendiente sin PDF ni correo, agotamiento y recuperacion de documentos sin proveedor, reservas vencidas, PDF multipagina reproducible, reapertura de la base con confirmacion persistida y compatibilidad de migracion con archivos anteriores.
- 5 pruebas de navegador aprobadas con Edge, usando backend aislado en memoria. Incluyen estados separados, recuperacion documental visible sin descarga/reenvio, rechazo sin documentos, descarga PDF, correo y pantalla movil. El caso visual de falla documental usa una respuesta controlada; la falla real y su recuperacion se verifican en backend.
- Compilacion Angular de produccion aprobada; sintaxis de 48 archivos JavaScript y formato de ambos proyectos verificados.
- Migracion 002 aplicada en sgvcb/comprobantes. Consultas posteriores verificaron las tres columnas, ambas versiones de migracion, siete tablas de Comprobantes y 58 tablas conservadas en sgvcboletos. Consulta del modelo real aprobada con cero compras. No se insertaron compras ficticias en sgvcb.
- OpenAPI y SQL portable regenerados; pruebas de migracion repetida y conservacion de rutas anteriores aprobadas. No se modificaron dependencias ni lockfiles.

### Limites

- Proveedor, XML y CDR simulados; no se incorporan certificados, firma, QR fiscal ni envios reales. Plantilla JavaScript sobre pdf-lib; el motor puede sustituirse por HTML/CSS mediante su contrato.
- Sigue pendiente el dimensionamiento productivo con PostgreSQL, reglas contables y modalidad SUNAT/PSE.

# Cambio: exclusión de archivos locales de Git

- **Alcance:** se declaran `.local/` y `.tools/` como directorios locales ignorados por Git.
- **Motivo:** evitar subir datos, documentos, certificados y herramientas locales del entorno de desarrollo.
- **Validación:** se revisó que las reglas de `.gitignore` incluyan ambos directorios.
- **Limitaciones:** Git no deja de seguir archivos que ya estaban versionados; esos requieren retirarse del índice por separado. No se borró ningún archivo local.

# Cambio: endpoints SUNAT configurables

- **Alcance:** `src/config/sunat.js` lee las URL de Beta y Producción desde `SUNAT_BETA_URL` y `SUNAT_PRODUCTION_URL`; se documentan en `.env.example`.
- **Motivo:** permitir cambiar endpoints por ambiente sin editar código y mantener la misma lógica de envío.
- **Validación:** cambio limitado a la fuente de configuración de los endpoints; no se ejecutaron pruebas en esta sesión.
- **Limitaciones:** las variables deben existir en el `.env` local o en el entorno de ejecución. No se reorganizaron servicios SUNAT porque no se pudo inspeccionar sus imports.

# Corrección: variables duplicadas en configuración local

- **Alcance:** se elimina una segunda declaración local de las URL SUNAT en `.env`.
- **Motivo:** evitar ambigüedad al cargar configuración de desarrollo.
- **Validación:** se verificó contra el contenido compartido por el usuario; se conserva una declaración de cada URL.
- **Limitaciones:** no se pudo ejecutar `npm run dev` ni revisar `src/database/schema.js` porque la terminal no está disponible en esta sesión.

# Corrección: detección de tablas del esquema PostgreSQL

- **Alcance:** `src/database/schema.js` verifica tablas y secuencias mediante los catálogos de PostgreSQL y amplía el error con la base, el usuario y el esquema activo de la conexión.
- **Motivo:** `information_schema` puede ocultar objetos según los privilegios de la conexión y reportar falsamente que faltan tablas.
- **Validación:** revisión estática del código y contraste con las tablas reportadas por el usuario; no se ejecutaron pruebas porque la terminal no está disponible.
- **Limitaciones:** si Node se conecta a otra base o esquema, el nuevo error mostrará esa conexión. La aplicación aún necesita permisos para operar sobre las tablas.

# Configuración de runtime Node.js 20

- **Alcance:** el backend declara soporte para Node.js 20 en `package.json` y fija Node.js 20.20.2 en `.nvmrc`.
- **Motivo:** alinear el runtime del backend con el requisito solicitado sin cambiar funcionalidades ni frontend.
- **Validación:** revisión del cambio de configuración; no fue posible leer el lockfile ni ejecutar npm en esta sesión porque la herramienta de terminal falló al iniciar.
- **Limitaciones:** las dependencias y el arranque aún deben validarse bajo Node.js 20. Esta rama de Node está fuera de mantenimiento oficial desde el 24 de marzo de 2026.

# Configuración SMTP del despliegue (2026-11-15)

- **Alcance:** se habilita `MAIL_MODE=smtp` en el `.env` operativo de Comprobantes y se trasladan las variables SMTP usadas por Backend Externo. Se completa `SMTP_SECURE=false` y el remitente con la misma cuenta institucional.
- **Motivo:** los contenedores son procesos aislados; Comprobantes no hereda el entorno SMTP de Backend Externo ni necesita comunicarse con ese backend para enviar sus propios correos.
- **Validación:** carga de configuración, pruebas automatizadas, verificación sintáctica y comprobación de conexión SMTP sin envío de mensajes.
- **Limitaciones:** las credenciales dependen del servidor institucional y deben rotarse/gestionarse como secretos del despliegue. La verificación SMTP no confirma por sí sola la entrega final en la bandeja del destinatario.

# Uso obligatorio de la configuración SMTP (2026-11-15)

- **Alcance:** `composition.js` entrega al servicio de correo el valor exacto de `MAIL_MODE` cargado desde `.env`, junto con `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` y `SMTP_FROM` agrupados en `config.smtp`.
- **Motivo:** evitar que una configuración ausente cambie silenciosamente a captura local; `env.js` ya valida que el modo sea explícito.
- **Validación:** pruebas automatizadas, verificación sintáctica y revisión del flujo `.env` → `env.js` → `composition.js` → `correo.service.js`.
- **Limitaciones:** las credenciales permanecen fuera del código JavaScript y deben existir en el `.env` operativo de cada contenedor.

# Paso 1: configuracion SUNAT explicita (2026-11-16)

- **Alcance:** `parseSunatConfig()` lee ambiente, URL, usuario, clave, series y codigo de local del entorno, sin reemplazarlos por datos beta. Los campos obligatorios se leen y validan en una sola asignacion. Se actualizan `.env.example`, README, el aviso de `setup:local` y las comprobaciones de configuracion. Se excluye `.env` de Git y se retira del indice conservando el archivo local. En el entorno local beta se trasladan al `.env` los cinco valores que antes aportaba el codigo; no se sobrescriben valores configurados.
- **Motivo:** evitar que variables ausentes pasen inadvertidas en local gracias a valores incrustados en JavaScript y fallen al desplegar. La precedencia sigue siendo overrides > entorno del proceso > `.env`. Se conservan los valores tecnicos predeterminados (timeout y directorios) y las validaciones de formato, HTTPS y certificados.
- **Validacion:** `npm test` aprobado: 25 pruebas de negocio, contratos, concurrencia, recuperacion, documentos y correo, con `COMPROBANTES_SKIP_ENV=1`. `npm run check` aprobado: sintaxis de 54 archivos, lectura de valores explicitos y rechazo de cada variable ausente/vacia en beta y produccion, HTTPS y certificados requeridos. Carga local con `loadConfig()` correcta sin abrir conexiones. Formato de los archivos JavaScript y Markdown modificados y `git diff --check` verificados; `.env` permanece en disco y Git lo ignora.
- **Limitaciones:** cada despliegue debe proveer las variables antes de iniciar y reiniciar/recrear el proceso/contenedor tras cambiarlas. La exclusion de `.env` no elimina versiones anteriores del historial. `tests/` ya estaba ignorado por el repositorio; la adaptacion de las pruebas de correo es local, y las nuevas comprobaciones SUNAT quedan versionadas en `scripts/check.js`. Sin cambios de dependencias, servicios de procesamiento ni reglas contables; no se prueba emision ni entrega reales.

# Archivo separado de produccion (2026-11-16)

- **Alcance:** plantilla `.env.production.example` sin secretos y copia operativa `.env.production` excluida de Git y del contexto Docker. La API y el diagnostico seleccionan el archivo mediante `COMPROBANTES_ENV_FILE`; Compose usa la misma variable. Comandos `start:prod`, `worker:prod` y `sunat:diagnostico:prod` cargan explicitamente `.env.production`. `.env` local permanece en disco y conserva sus valores.
- **Motivo:** permitir valores distintos por ambiente sin editar el codigo ni mezclar produccion con el archivo local. La eliminacion de `.env` mostrada por Git corresponde a su retirada del indice, no a su borrado del disco.
- **Validacion:** `npm test` aprobado (25 pruebas, sin cargar el entorno operativo); `npm run check` aprobado (55 archivos y escenarios aislados de seleccion local/produccion, uso del mismo archivo por el diagnostico, prioridad del entorno del servidor, ausencia de mezcla con `.env` y fallo al faltar el archivo seleccionado). Formato y `git diff --check` correctos. `.env` y `.env.production` existen y Git los ignora; la plantilla de produccion queda visible para versionar.
- **Limitaciones:** faltan los valores privados de produccion, que debe completar el responsable del despliegue. Docker no esta instalado en este entorno: no se ejecuto Compose ni un despliegue. No se inicia la API ni se contacta SUNAT, PostgreSQL o SMTP reales. El servidor debe provisionar certificados y persistencia documental. Sin cambios de dependencias ni lockfile.

# Una sola variable SUNAT_URL (2026-11-16)

- **Alcance:** `parseSunatConfig()` lee directamente `SUNAT_URL`, eliminando la seleccion entre dos nombres de variable. Se actualizan las plantillas, los archivos operativos locales, README y las comprobaciones de configuracion. Se conserva la URL configurada para cada ambiente y no se modifican credenciales.
- **Motivo:** el archivo seleccionado para cada despliegue ya determina los valores; no se necesita otra seleccion de URL en JavaScript.
- **Validacion:** `npm test` aprobado (25 pruebas con el entorno operativo deshabilitado); `npm run check` aprobado (55 archivos y seleccion de URL local/produccion tanto para API como diagnostico). Carga local correcta con `SUNAT_URL`; migracion de ambos archivos verificada conservando sus URL. Formato y `git diff --check` correctos. Sin referencias activas a los nombres anteriores; se conserva el historial de esta bitacora.
- **Limitaciones:** otros servidores deben renombrar su variable a `SUNAT_URL` antes de actualizar. `SUNAT_ENV` se conserva para las reglas de beta/produccion, certificados y marcado de documentos. Sin cambios de dependencias ni envios reales.

# URL SUNAT definida por el despliegue (2026-11-16)

- **Alcance:** se elimina la restriccion que obligaba a usar `SUNAT_ENV=production` cuando `NODE_ENV=production`. La URL se toma directamente de `SUNAT_URL` del entorno seleccionado. Se confirma que `.env` contiene la URL beta y `.env.production` la productiva, sin modificar esos archivos.
- **Motivo:** el despliegue debe decidir los valores; el modo de ejecucion de Node no debe seleccionar el destino SUNAT ni impedir usar beta en un contenedor de pruebas.
- **Validacion:** `npm test` aprobado (25 pruebas); `npm run check` aprobado (55 archivos y comprobacion aislada de `NODE_ENV=production` con SUNAT beta, conservando la URL y la configuracion del archivo local). Formato y `git diff --check` correctos. Se verificaron las URL de ambos archivos operativos sin mostrar credenciales.
- **Limitaciones:** `SUNAT_ENV` sigue identificando las reglas de certificados y el marcado de documentos beta; no selecciona la URL. Se conservan esas reglas para no alterar la generacion de documentos de prueba. No se despliega ni se realizan envios reales; sin cambios de dependencias.

# Simplificacion de la comprobacion de certificados (2026-11-16)

- **Alcance:** se eliminan `const beta` y la comprobacion de rutas de certificados de `parseSunatConfig()`. `loadSunatCertificate()` ya comprueba ambas rutas al preparar la firma. `SUNAT_URL` sigue leyendose directamente y conserva el requisito HTTPS.
- **Motivo:** evitar una comprobacion duplicada y separar la lectura de configuracion de la preparacion de certificados. HTTPS impide configurar el envio de credenciales por HTTP sin cifrar; no selecciona el ambiente.
- **Validacion:** `npm test` aprobado (25 pruebas); `npm run check` aprobado (55 archivos), incluidos los casos de ambas rutas ausentes y de certificado o clave ausentes en produccion: la configuracion carga y el servicio de certificados rechaza la preparacion. Formato y `git diff --check` correctos.
- **Limitaciones:** la ausencia de rutas ya no bloquea cargar la configuracion; se detecta al preparar la firma, antes del envio. `SUNAT_ENV` mantiene sus valores admitidos y su uso en el marcado beta y las reglas del proveedor. Sin cambios de credenciales, dependencias ni llamadas reales a servicios externos.

# Confirmacion del archivo local SUNAT (2026-11-16)

- **Alcance:** se guarda `.env` con una unica declaracion `SUNAT_URL` apuntando a beta, sin `SUNAT_BETA_URL` ni `SUNAT_PRODUCTION_URL`. El archivo en disco ya contenia esa configuracion; se vuelve a guardar por solicitud del usuario.
- **Motivo:** asegurar que el archivo local coincide con el nombre de variable usado por el codigo.
- **Validacion:** comprobacion automatica de URL beta y ausencia de nombres anteriores; comparacion de las demas variables antes y despues sin cambios. `npm test` aprobado (25 pruebas) y `npm run check` aprobado (55 archivos y seleccion de configuracion).
- **Limitaciones:** no se controla el contenido sin guardar de las pestañas del editor. No se modifica produccion ni se realizan conexiones externas; `.env` permanece fuera de Git.

# Plantilla de desarrollo sin valores (2026-11-16)

- **Alcance:** `.env.example` conserva los nombres de variables y comentarios con todos los valores vacios. Se verifica que `.env` tiene los datos requeridos para su configuracion de BD, SUNAT beta, correo y acceso. Se agregan vacios cuatro campos opcionales ausentes: nombre y direccion del encabezado PDF, certificado y clave privada SUNAT. Se conservan todos los valores locales existentes y se aclara el uso de la plantilla en README y `setup:local`.
- **Motivo:** concentrar los valores operativos de desarrollo en `.env` y mantener `.env.example` solo como lista de campos por completar.
- **Validacion:** variables requeridas presentes, URL beta correcta, 48 valores de plantilla vacios y conservacion de los valores existentes. `npm test` aprobado (25 pruebas); `npm run check` aprobado (55 archivos y escenarios de configuracion); carga local correcta sin conexiones. Formato y `git diff --check` correctos.
- **Limitaciones:** verificar presencia y carga no comprueba conectividad ni vigencia de credenciales. Los campos PDF agregados permanecen vacios; en beta se mantiene la generacion local de certificados. Una instalacion nueva debe completar la plantilla, incluidos campos numericos, antes de arrancar. No se modifica produccion ni se contactan servicios externos.

# Retiro de la plantilla adicional de produccion (2026-11-16)

- **Alcance:** se elimina `.env.production.example` y su excepcion generica en `.gitignore`. README indica el uso directo de `.env.production`. Se conserva el contenido de `.env`, `.env.production` y `.env.example`.
- **Motivo:** reducir archivos de configuracion a solicitud del usuario; el despliegue ya lee `.env.production` y no necesita otra plantilla.
- **Validacion:** referencias revisadas; ausencia de la plantilla y presencia de los tres archivos conservados verificadas. `npm test` aprobado (25 pruebas), `npm run check` aprobado (55 archivos y escenarios de configuracion) y `git diff --check` correcto.
- **Limitaciones:** `.env.production` permanece excluido de Git y debe provisionarse en cada servidor. Las entradas anteriores de esta bitacora conservan el historial del archivo retirado. Sin cambios de comportamiento, credenciales ni dependencias.

# Simplificacion de receive() en comprobantes.service.js (2026-11-16)

- **Alcance:** se reemplazan cuatro comentarios de navegacion repetidos por una nota sobre el orden de validacion y guardado. El metodo y sus operaciones no cambian.
- **Motivo:** hacer mas legible la recepcion sin quitar pasos de negocio.
- **Validacion:** inspeccion del diff; el metodo conserva la validacion del contrato, la persistencia y la respuesta con indicador de duplicado. No se ejecutaron pruebas porque no cambia el comportamiento.
- **Limitaciones:** no se modificaron el modelo ni el contrato HTTP; siguen para su revision en los siguientes pasos.

# Restauracion del mapa de receive() (2026-11-16)

- **Alcance:** se restablecen en `receive()` los comentarios de fase, llamador y continuacion, como pidio el usuario. Los pasos del metodo no cambian.
- **Motivo:** ayudar al siguiente programador a seguir el flujo HTTP hacia el modelo y de vuelta a la respuesta 202.
- **Validacion:** inspeccion del metodo y del comentario de flujo; sin cambio funcional ni ejecucion de pruebas.
- **Limitaciones:** ninguna en el flujo; el siguiente paso sigue siendo revisar `model.receive()`.

# Refactorizacion legible de la solicitud SUNAT (2026-11-16)

- **Alcance:** `createSunatRequest()` delega la preparacion de lineas, agrupacion tributaria, fecha de Lima, participantes y detalle XML en funciones pequenas del mismo archivo.
- **Motivo:** permitir que el flujo principal se lea en orden y que cada calculo tenga un nombre directo, sin cambiar el contrato ni introducir abstracciones nuevas.
- **Validacion:** comparacion del XML y del resultado de la solicitud, pruebas automatizadas y verificacion sintactica del proyecto.
- **Limitaciones:** se conserva deliberadamente el formato XML compacto, los calculos con `BigInt`, los redondeos, el orden de las validaciones y sus mensajes; no se realizan llamadas reales a SUNAT.

# Adecuacion inicial al flujo SUNAT UBL 2.1 (2026-11-16)

- **Alcance:** el XML incorpora los identificadores y atributos de los catalogos SUNAT para tipo de operacion, tipo de documento, identidad, afectacion IGV, precio, unidad, moneda y categoria tributaria. Emisor y comprador usan `PartyTaxScheme`; las series se validan con prefijo `F` o `B`. El servicio distingue excepciones SOAP de rechazos fiscales, conserva las observaciones de la CDR y recupera mediante `getStatusCdr` una respuesta perdida despues de iniciar un envio en produccion. Las boletas individuales quedan bloqueadas en produccion porque requieren Resumen Diario.
- **Motivo:** evitar rechazos por una estructura UBL incompleta y no registrar una falla tecnica SOAP como rechazo tributario. La conciliacion impide reenviar a ciegas una factura cuyo resultado de red sea incierto.
- **Validacion:** 25 pruebas automatizadas aprobadas y `node scripts/check.js` aprobado con sintaxis de 55 archivos. Se agregaron verificaciones de `ProfileID`, catalogos 01, 06 y 07, `PartyTaxScheme`, ausencia del antiguo `listID="0101"` y prefijos de series. Formato y `git diff --check` verificados.
- **Limitaciones:** no se realizo una emision real porque el entorno no contiene credenciales ni certificado productivos. El flujo productivo de boletas necesita implementar y probar `SummaryDocuments`, `sendSummary` y consulta por ticket; hasta entonces se rechaza antes de contactar SUNAT. Quedan pendientes la validacion local contra los XSD/reglas vigentes y la validacion criptografica de la firma recibida en la CDR.

# Identificacion documental del emisor SUNAT (2026-11-16)

- **Alcance:** se incorpora `PartyIdentification/ID` con `schemeID="6"` y atributos del catalogo 06 antes de `PartyTaxScheme`, tanto para el emisor como para el comprador.
- **Motivo:** SUNAT beta devolvio el codigo `1008` para la compra 57976 porque la adecuacion anterior habia reemplazado ese nodo en lugar de conservarlo junto con `PartyTaxScheme`.
- **Validacion:** la prueba de contrato comprueba la ruta completa `AccountingSupplierParty/Party/PartyIdentification/ID`, el RUC ficticio y el tipo de documento 6; se ejecutaron las pruebas y verificaciones del proyecto.
- **Limitaciones:** el intento fallido de la compra 57976 conserva el XML y la respuesta SOAP anteriores como evidencia. Para probar la correccion debe generarse una nueva solicitud fiscal controlada; no se debe reenviar el XML guardado.

# Tipo de operacion en reglas SUNAT vigentes (2026-11-16)

- **Alcance:** `InvoiceTypeCode` conserva los atributos del catalogo 01 y agrega `listID="0101"`, `name="Tipo de Operacion"` y `listSchemeURI` del catalogo 51. Se mantiene `ProfileID` para conservar compatibilidad con la guia UBL 2.1.
- **Motivo:** SUNAT beta devolvio la excepcion `3205`, cuya regla vigente comprueba que `/Invoice/cbc:InvoiceTypeCode@listID` exista y no este vacio. La adecuacion anterior habia interpretado `listID` como un atributo incorrecto y lo retiro.
- **Validacion:** la prueba de contrato exige en un mismo `InvoiceTypeCode` el tipo de operacion `0101`, los atributos del catalogo 51, los atributos del catalogo 01 y el tipo de comprobante `03`; pruebas y comprobaciones del proyecto aprobadas.
- **Limitaciones:** los intentos ya persistidos conservan su XML anterior. La comprobacion definitiva requiere una nueva solicitud a SUNAT beta despues de desplegar esta version.

# Local anexo del emisor en UBL vigente (2026-11-16)

- **Alcance:** el codigo de local se incorpora en `PartyLegalEntity/RegistrationAddress/AddressTypeCode`, con `listAgencyName="PE:SUNAT"` y `listName="Establecimientos anexos"`. Se conserva tambien en `PartyTaxScheme` por compatibilidad con la guia UBL anterior.
- **Motivo:** SUNAT beta devolvio `3030`; la regla vigente busca el codigo en `PartyLegalEntity`, mientras la guia historica lo mostraba dentro de `PartyTaxScheme`.
- **Validacion:** la prueba de contrato verifica la ruta completa vigente, los atributos SUNAT y el valor configurado `0000`; pruebas y comprobaciones del proyecto aprobadas.
- **Limitaciones:** `0000` representa el domicilio fiscal o un lugar de venta no determinado. En produccion debe configurarse el codigo de cuatro digitos declarado para el establecimiento real cuando corresponda.

# Ejecucion local de Comprobantes (2026-12-11)

- **Alcance:** frontend local usa /api/v1 y proxy /api/** hacia 127.0.0.1:4005 sin duplicar rutas. El entorno operativo local usa loopback, origen localhost:4205 y workers detenidos.
- **Motivo:** ejecutar el panel local conservando Boletos en desarrollo y SUNAT beta, sin consumir trabajos de una base compartida durante la revision.
- **Validacion:** se ejecutan pruebas de backend, comprobacion estatica, compilacion frontend y arranque local; resultados informados junto con la entrega.
- **Limitaciones:** Boletos remoto necesita una direccion alcanzable para enviar compras al backend local; localhost del servidor remoto no identifica esta PC. No se habilita emision productiva, no se cambia la afectacion fiscal ni se presume una tasa autorizada. La activacion de workers requiere verificar aislamiento de la base y coordinacion con el despliegue.

- **Resultados:** 26 pruebas aprobadas; npm run check aprobado (56 archivos); npm run build frontend aprobado. Frontend iniciado en localhost:4205. Backend no inicia por timeout de conexion PostgreSQL; requiere conectividad a la base configurada antes de completar el circuito. No se enviaron comprobantes a SUNAT.

# Atributos de catalogos SUNAT observados en beta (2026-12-11)

- **Alcance:** normaliza listName de tipo de documento, precio y afectacion; schemeName de identidad; y schemeName, schemeAgencyName y schemeURI de TaxScheme segun el Anexo VII de la RS 114-2019/SUNAT. Retira el schemeID UN/ECE del identificador del tributo. Fuente: https://www.sunat.gob.pe/legislacion/superin/2019/anexoVII-114-2019.pdf.
- **Motivo:** resolver las nueve observaciones beta 4252, 4255 y 4256 mediante la correccion del generador compartido.
- **Validacion:** regresion de factura y boleta con afectaciones EXONERADO, INAFECTO y GRAVADO; verifica atributos, importes, referencias e inmutabilidad del contrato. Se ejecutan npm test y npm run check.
- **Limitaciones:** solo afecta nuevos XML. No modifica documentos historicos, entorno SUNAT, impuestos ni flujo asincrono. Falta confirmar con una nueva compra beta que estas observaciones desaparezcan; no garantiza ausencia de otras observaciones. La descarga del XSL vigente fue denegada con HTTP 403; se verificaron los valores contra el anexo oficial accesible.

- **Resultado de validacion:** 27 pruebas aprobadas, incluida regresion de los seis escenarios fiscales; npm run check aprobado y git diff --check sin errores. La prueba nueva se encuentra en tests/contrato.test.js, carpeta actualmente excluida por .gitignore del proyecto.

# Preparacion de perfil fiscal alterno aislado (2026-12-12)

- **Alcance:** se prepara un perfil operativo incompleto bajo .local, excluido de Git, con puerto 4015, esquema dedicado comprobantes_edm, directorios separados, captura de correo, callbacks sin destino y workers detenidos. El emisor se prepara como entrada del contrato, sin reemplazar snapshots recibidos de Boletos.
- **Motivo:** permitir validar una empresa alterna manteniendo separados los datos y numeracion institucionales.
- **Validacion:** git check-ignore confirma exclusion de los archivos locales. No se modifican codigo de emision, credenciales actuales ni configuracion de Boletos. No se realizan envios ni cambios de base de datos.
- **Limitaciones:** faltan usuario SOL secundario, certificado y clave privada, direccion fiscal, serie y correlativo, conexion y creacion del esquema por DBA, credenciales de API/panel, afectacion tributaria y operacion real a documentar. La prueba con otro emisor no acredita habilitacion tributaria del emisor institucional.

- **Seguimiento del perfil alterno (2026-12-12):** se incorpora domicilio fiscal al perfil local y se comprueba existencia del PKCS#12 indicado por el usuario, sin abrirlo, exportar claves ni copiar contrasenas. Se documenta una serie candidata sin habilitarla; quedan pendientes verificar disponibilidad y correlativo, usuario secundario y acceso local al certificado. No se realizan envios.

# Emisor fiscal configurable en entorno (2026-12-12)

- **Alcance:** SUNAT_EMISOR_RUC, SUNAT_EMISOR_RAZON_SOCIAL y SUNAT_EMISOR_DIRECCION se cargan y validan juntos. La generacion exige coincidencia con el contrato; el envio de un XML preparado comprueba el RUC configurado. Se agregan campos a la plantilla y archivos operativos existentes sin copiar credenciales. El perfil local alterno incorpora los datos publicos proporcionados y deja de depender del JSON auxiliar.
- **Motivo:** permitir provisionar los datos por ambiente sin recompilar y evitar sustituciones de emisor entre entidades.
- **Validacion:** pruebas de configuracion completa, incompleta, RUC invalido, coincidencia y discrepancia de cada campo; suite de negocio y npm run check.
- **Limitaciones:** los tres campos vacios mantienen compatibilidad. No cambia correlativos ni crea esquemas. Boletos debe enviar el mismo emisor. Certificados y credenciales requieren provision local; no se realizan envios SUNAT. Cambios requieren reinicio o recreacion del contenedor.

- **Certificado del perfil alterno (2026-12-12):** se verifican localmente correspondencia certificado/clave privada y firma SHA-256 con Node crypto; ambas correctas. Se configuran rutas PEM en el perfil local excluido de Git y se confirma exclusion de ambos archivos. No se expone la clave ni se realizan llamadas a SUNAT. No acredita revocacion, registro del certificado ni autenticacion productiva.

# Base local aislada para perfil alterno (2026-12-12)

- **Alcance:** se crea una instancia persistente PGlite en .local/edm/data con esquema comprobantes_edm usando el SQL existente, adaptando solo el nombre del esquema y omitiendo el DROP historico. Se configura DB_DRIVER=pglite y tiempos de conexion en el perfil local; no se usa PostgreSQL institucional.
- **Motivo:** permitir la prueba local sin instalar servicios ni mezclar compras, documentos o numeracion con otra empresa.
- **Validacion:** verifyDatabaseSchema aprobado; cero compras; secuencia sunat_numero_seq con last_value=1 e is_called=false. No se consume un numero ni se contacta SUNAT.
- **Limitaciones:** la serie fiscal sigue pendiente y los workers permanecen detenidos. PGlite no valida el despliegue PostgreSQL ni concurrencia entre servidores. La base y los perfiles locales estan excluidos de Git.

# Guia operativa para TI institucional (2026-12-12)

- **Alcance:** README incorpora procedimiento de provision de PostgreSQL, esquema SQL explicito, consulta de secuencia sin consumir numeros, configuracion fiscal, certificados, coordinacion con Boletos y criterios de cierre por CDR.
- **Motivo:** convertir el registro de pruebas locales en instrucciones reproducibles para TI, sin trasladar datos ni numeracion de otra empresa.
- **Validacion:** revision contra schema.js, database.js, sunat.model.js, sql/001_esquema.sql, variables del cargador y comandos package.json. No se cambia codigo ni se requiere una nueva ejecucion de pruebas de negocio por este cambio documental.
- **Limitaciones:** despliegue PostgreSQL, habilitacion institucional y aceptacion SUNAT productiva siguen pendientes. La guia explicita las migraciones del SQL y la secuencia compartida por esquema.

- **Preparacion de acceso local alterno (2026-12-12):** se generan clave de integracion y credenciales del panel solo cuando estaban vacias en el perfil local, sin mostrarlas ni modificar las credenciales SUNAT. Se prepara un proxy local separado hacia 4015 para seleccionar desde Angular sin cambiar el destino del perfil habitual. Los workers permanecen detenidos. Serie de factura, serie de boleta requerida por el cargador y establecimiento siguen pendientes; no se inicia la API ni se envian comprobantes.

- **Serie del perfil alterno (2026-12-12):** el usuario confirma disponibilidad y uso exclusivo de F901; se configura solo SUNAT_SERIE_FACTURA del perfil local. Establecimiento pendiente de consulta. No se consume correlativo ni se habilitan workers.

- **Establecimiento del perfil alterno (2026-12-12):** a indicacion del usuario se configura SUNAT_CODIGO_LOCAL=0001 del anexo administrativo informado. Se conserva F901 y workers detenidos. El cargador aun exige serie de boleta aunque su envio productivo esta bloqueado; pendiente resolver ese requisito antes del arranque de un perfil solo de facturas. No se envia ni se crea una factura.

- **Perfil productivo solo de facturas:** SUNAT_SERIE_BOLETA puede quedar vacio en produccion; beta conserva el requisito y toda serie informada debe ser valida. No se cambia el bloqueo de envio de boletas. Se agregan pruebas de configuracion de ambos ambientes. Se verifican suite y check antes de informar arranque disponible.

- **Validacion del arranque alterno:** 29 pruebas aprobadas. Se adapta check.js para distinguir la serie opcional productiva de beta. API iniciada en loopback 4015 con workers deshabilitados y endpoint health verificado. Se completa SMTP_PORT tecnico para que MAIL_MODE=capture no falle por un campo numerico vacio. No se autentica ante SUNAT ni se emiten documentos.

## 2026-12-13 — Nomenclatura de esquema SERNANP

- Alcance y motivo: renombrar las seis tablas y sus columnas a t_ singular, PK_/FK_, var_, int_, jsn_ y tsp_fec_, siguiendo los modelos existentes de Boletos.
- Implementacion: SQL 001 para instalaciones nuevas y 002 transaccional/repetible para instalaciones existentes; verificacion de tablas al iniciar y mapeo explicito de resultados SQL al contrato anterior de los modelos.
- Conservacion: mismos tipos UUID/BIGINT/JSONB/TEXT/timestamptz, datos, restricciones, indices, secuencias, permisos, reservas y estados. Sin cambios en servicios, controladores, contratos HTTP ni frontend; sin modificaciones a Boletos.
- Validacion: pruebas existentes del circuito, idempotencia y recuperacion; pruebas adicionales con datos en las seis tablas, restricciones por OID, continuacion del correlativo, filtros, reservas/entregas, segunda ejecucion y rollback ante estructuras mezcladas. Resultado: npm test aprobado (31 pruebas); npm run check aprobado (58 archivos, configuracion SUNAT y entornos).
- Limitaciones: probado en PGlite temporal; no se ha ejecutado sobre BD operativa ni contactado SUNAT. El DBA debe respaldar, detener API/workers y ejecutar 002 antes de desplegar; adaptar el esquema si DB_SCHEMA difiere de comprobantes. Se conservan nombres anteriores de indices y restricciones para evitar cambios ajenos a tablas/campos.

## 2026-12-13 ? Nombres de secuencias tabla_campo_seq

- Alcance y motivo: completar nomenclatura de las dos secuencias de Comprobantes: t_sunat_envio_int_numero_seq y t_auditoria_PK_auditoria_seq. No hay una tercera secuencia en este esquema.
- Cambio: instalador 001, migracion 002 con renombre de la secuencia fiscal e identificacion de la secuencia real de auditoria mediante pg_get_serial_sequence; modelo SUNAT, verificador y README actualizados. Se conserva la identidad y todos los valores, limites, incrementos y dependencias; sin cambios de flujos.
- Validacion: pruebas de instalacion nueva, migracion repetida, continuidad de ambos correlativos y rollback por conflicto; npm test y npm run check.
- Limitaciones: validacion local en PGlite; no se ejecuta sobre BD operativa. El fixture historico conserva los nombres antiguos intencionalmente.

- Resultado final: npm test aprobado (33 pruebas); npm run check aprobado (58 archivos). Instalacion nueva y migracion conservan los dos correlativos, con rollback ante conflicto.

## 2026-12-13 ? Revision de usos de secuencias en codigo

- Alcance y motivo: completar la revision de referencias en backend/frontend y la validacion de nomenclatura al arrancar.
- Hallazgos: sunat.model.js.nextNumber usa t_sunat_envio_int_numero_seq; sunat.service.js consume el numero mediante el modelo. Auditoria usa IDENTITY desde los inserts de comprobantes y entregas, sin nextval manual. Nombres anteriores solo en migracion, fixture/pruebas historicas y entradas anteriores de bitacora.
- Cambio: verifyDatabaseSchema valida las dos secuencias; prueba de deteccion de cada nombre antiguo y verificacion de que el arranque no consume valores. Sin cambios a flujos, HTTP, Boletos o frontend.
- Validacion: npm test y npm run check; busqueda de referencias SQL y secuencias. Limitacion: pruebas locales en memoria, sin modificar BD operativa.

## 2026-12-13 ? Adecuacion documental de nomenclatura

- Alcance: modelo de BD, analisis/desarrollo, contratos web y arquitectura. Tablas y campos segun SQL 001/002; dos secuencias; migracion sin reinicio de correlativos.
- El consolidado del 05/11 conserva su codigo historico con advertencia y enlaces a fuentes vigentes. Los contratos HTTP y campos de integracion en Boletos no se renombraron. Sin cambios funcionales ni de BD operativa.
- Validacion: contraste de diccionario con CREATE TABLE y revision de referencias/documentacion; sin pruebas de ejecucion por tratarse de cambios documentales.

- Resultado documental: seis tablas y 58 campos/tipos coinciden con SQL 001; dos secuencias vigentes y migracion sin reajuste.

# Prevalidacion de configuracion y firma antes de prueba productiva (2026-12-15)

- **Alcance:** nuevo comando sunat:prevalidar verifica localmente emisor, formato de usuario, certificado y clave; opcionalmente contrato y firma XML en memoria. No importa transporte ni base, no emite ni consume correlativos.
- **Motivo:** facilitar la preparacion y transferencia a TI sin sustituir datos entre emisores ni exponer material privado.
- **Validacion:** ejecutado con el perfil local; certificado y configuracion correctos. Se revisa compatibilidad del esquema por separado y se ejecutan npm test y npm run check.
- **Limitaciones:** envio productivo pendiente de datos de operacion real. La prevalidacion no verifica permisos SOL, registro/revocacion ni reglas XSD/SUNAT. Se conservan cambios previos del usuario relativos a nomenclatura de base.

- **Resultado de inspeccion local:** el perfil alterno conserva el esquema anterior; faltan las tablas y secuencias con nomenclatura t_ que ahora requiere la aplicacion. No se aplico migracion ni se alteraron datos; debe respaldarse y adaptar sql/002_nomenclatura_sernanp.sql a comprobantes_edm antes de retomar el circuito. El usuario solicita recorrer Boletos con la empresa alterna; se mantiene detenido el envio productivo porque el contrato de compra institucional no constituye una venta del emisor alterno.

# Perfil de conexion local Boletos y empresa alterna (2026-12-15)

- **Alcance:** perfil local boletos.env, excluido de Git, con emisor fiscal coincidente, destino loopback 4015 y callback loopback 3010 con claves compartidas. No se modifica el .env habitual de Boletos. Se eliminan los valores de conexion a la base habitual del perfil nuevo para exigir una base local exclusiva; integracion y workers permanecen detenidos. Modos locales de pago configurados sin habilitar QR.
- **Motivo:** preparar recepcion local sin mezclar compras ni activar una emision productiva bajo un emisor diferente del vendedor.
- **Validacion:** revision de claves, coincidencia del emisor y URL versionada contra los clientes HTTP existentes. No se inicia Boletos, no se paga ni se envia a SUNAT.
- **Limitaciones:** falta base PostgreSQL local de Boletos, esquema y afectacion. El perfil Comprobantes requiere migracion de nomenclatura. No se valida una compra productiva ni se garantiza que los proveedores de pago esten disponibles.

# Seleccion de empresa alterna en archivos habituales (2026-12-15)

- **Alcance:** respaldo de ambos archivos habituales bajo .local/edm/respaldos; se aplica el perfil fiscal alterno a .env de Comprobantes conservando puerto 4005, almacenamiento y base PGlite aislados y workers detenidos. Boletos usa emisor coincidente, URL loopback, claves compartidas y fecha de captura nueva para evitar seleccionar pagos historicos. Se normalizan finales de linea de los archivos operativos para lectura consistente.
- **Validacion:** coincidencia de RUC y claves comprobada sin publicar valores. Prevalidacion local de certificado y configuracion. No se reinician servicios ni se envian comprobantes.
- **Limitaciones:** base de Boletos conserva la conexion remota existente; afectacion EXONERADO conservada, no validada para una venta de la empresa alterna. Base PGlite requiere migracion de nomenclatura antes de arrancar esta version. Reiniciar procesos para cargar los cambios. No se habilita emision productiva de entradas institucionales bajo otro vendedor.

# Conexion del perfil habitual a PostgreSQL verificado (2026-12-15)

- **Alcance:** .env vuelve a DB_DRIVER=postgres y al esquema comprobantes de la conexion previa, conservando identidad, certificado y serie del perfil alterno. Se respalda el archivo antes de editar. Workers deshabilitados.
- **Validacion:** conexion PostgreSQL y verifyDatabaseSchema aprobadas en solo lectura; t_sunat_envio sin filas al momento de revisar. No se alteran tablas, secuencias ni datos; no se contacta SUNAT.
- **Limitaciones:** cambio requiere reinicio del backend; no habilita emision. Base remota existente, no local. Las compras pendientes conservan snapshots de emisor anteriores y no se transforman por cambiar el entorno.

- **Restauracion de acceso humano (2026-12-15):** a indicacion del usuario se restauran ADMIN_USERNAME y ADMIN_PASSWORD previos desde el respaldo en .env y perfil alterno. No se modifican credenciales SUNAT, emisor, integracion ni workers. Cambio requiere reiniciar backend; no se muestran secretos.

# Exclusion de dos compras antiguas de la cola (2026-12-15)

- **Alcance:** a solicitud del usuario, compras 58077 y 58081 pasan de PENDIENTE a REQUIERE_ATENCION con motivo EXCLUIDO_MANUALMENTE y auditoria EXCLUSION_MANUAL_COLA. No se modifican payloads ni estados fiscales, no se borran datos ni se generan entregas.
- **Validacion:** transaccion unica con bloqueo de filas; se exige estado pendiente, cero intentos, ausencia de reserva, serie, numero, envio fiscal, documentos y entregas. Resultado verificado por API. Worker solo reserva PENDIENTE o PROCESANDO vencido, por lo que no selecciona estas incidencias.
- **Limitaciones:** exclusion automatica, no anulacion fiscal. El reintento manual del panel puede devolverlas a la cola; no ejecutarlo sobre estas compras. No se activa worker ni se contacta SUNAT.

# Seleccion de SUNAT beta para validacion local (2026-12-15)

- **Alcance:** ambos .env habituales pasan a emisor ficticio coincidente; URL beta, credenciales publicas MODDATOS y certificado beta separado. Series F001/B001; workers habilitados en archivo para el proximo arranque. Acceso humano y perfil alterno conservados, con respaldo previo.
- **Validacion:** prevalidacion local; no se reinician servicios ni se contacta SUNAT durante la configuracion. Las dos compras excluidas siguen fuera de la cola.
- **Limitaciones:** reiniciar ambos backends antes de comprar. La base sigue siendo PostgreSQL remoto. Para volver a produccion no basta cambiar URL: hay que seleccionar perfil completo y verificar ausencia de pendientes/reservas y coherencia del diario fiscal por ambiente.

# Beta con RUC configurable y firma de prueba separada (2026-12-15)

- **Alcance:** se retira la restriccion local al RUC ficticio historico. Beta conserva la validacion del emisor esperado; el certificado autofirmado incorpora el RUC configurado y se rechaza si pertenece a otro emisor. Produccion rechaza certificados marcados como beta. Ambos archivos operativos usan la identidad alterna, credenciales MODDATOS y carpeta beta propia, conservando perfil productivo, acceso humano y documentos historicos.
- **Motivo:** recorrer Boletos y Comprobantes con datos del emisor alterno en el servicio beta conforme a sus pautas oficiales, sin sustituir los requisitos productivos.
- **Validacion:** prevalidacion local correcta; regresion de RUC alterno, firma XML, rechazo de certificado beta en produccion y bloqueo por RUC distinto; suite y check ejecutados.
- **Limitaciones:** falta reiniciar ambos servicios y realizar una compra nueva beta para verificar SOAP/CDR y entregas. No se reintenta la compra historica ni se contacta produccion. La afectacion recibida no se modifica ni valida contablemente por este cambio.

- **Resultado:** 36 pruebas aprobadas, incluidas firma beta con emisor alterno y rechazo de certificado beta en produccion. Prevalidacion local y git diff --check correctos. No se ha ejecutado un envio fiscal nuevo por este cambio; pendiente compra beta despues del reinicio.

# Descarga autenticada de documentos desde el panel (2026-12-15)

- **Alcance:** servicio Angular descarga documentos como Blob mediante HttpClient y el interceptor de sesion; el detalle conserva enlace accesible, muestra progreso y error, genera descarga local y libera el object URL. Aplica a PDF, XML y CDR sin cambiar permisos del backend.
- **Motivo:** navegar directamente a una URL protegida no incluye la cabecera Basic guardada en memoria y devolvia SESION_REQUERIDA.
- **Validacion:** compilacion Angular y prueba de navegador de un PDF existente, verificando cabecera de autenticacion, bytes PDF y permanencia en el detalle. La prueba no crea compras ni emite comprobantes.
- **Limitaciones:** requiere sesion del panel; copiar la URL protegida fuera del panel no proporciona autenticacion. No se modifican documentos ni respuestas fiscales.

- **Resultado:** npm run build aprobado; prueba Playwright de descarga autenticada aprobada con PDF existente, firma de archivo %PDF- verificada y sin abandonar el detalle. git diff --check correcto. No se generan compras ni se contacta SUNAT en la prueba.

# Preparacion de perfil productivo alterno sin envio automatico (2026-12-15)

- **Alcance:** se seleccionan en .env habitual URL, credenciales, certificado, clave, identidad, serie F901 y local del perfil alterno productivo. Respaldo beta previo. Acceso del panel y conexion de base conservados; WORKERS_ENABLED=false en archivo.
- **Validacion:** API sin compras PENDIENTE ni PROCESANDO al revisar; prevalidacion local de configuracion, RUC, vigencia y correspondencia de claves correcta. No se inicia emision ni se contacta SUNAT.
- **Limitaciones:** proceso actual conserva su entorno hasta reiniciar. Numeracion comparte esquema con la prueba beta; no se resetea ni se acredita primer correlativo productivo. Falta afectacion tributaria validada y operacion real de la empresa alterna; las boletas productivas siguen bloqueadas.

# Recuperacion manual de Fault de permisos 0111 (2026-12-15)

- **Alcance:** al pulsar Reintentar en una incidencia sin resultado fiscal y con Fault SOAP Client.0111 persistido, se archiva la respuesta integra en solicitud.excepcionesPrevias y se devuelve el mismo envio a PREPARADO en la transaccion del reintento. Se conservan XML firmado, serie y numero; no se reserva otro correlativo. Auditoria REINTENTO_PERMISO_SUNAT.
- **Motivo:** el reintento anterior solo reprogramaba la compra y volvia a interpretar el Fault persistido, sin consultar nuevamente SUNAT tras corregir permisos.
- **Validacion:** diario productivo consultado en solo lectura: respuesta original Client.0111 de la factura F901-7 sin actualizar pese a reintentos. Pruebas aisladas verifican archivo integro, numero inalterado, no reset ante otros faults, resultado existente o respuesta invalida y rechazo de segundo reintento mientras pendiente.
- **Limitaciones:** no se cambia el permiso SOL ni se garantiza su propagacion. No se ejecuta el boton ni se envia a SUNAT durante la correccion. El siguiente reintento manual puede hacer un POST real; requiere reiniciar el backend con este cambio.

- **Resultado:** 38 pruebas aprobadas, incluidas recuperacion manual 0111 y conservacion de serie/numero/SOAP. git diff --check correcto. No se ejecuta ninguna mutacion sobre el diario productivo ni se hace un POST a SUNAT durante las pruebas.

## 2026-12-15 - Boletas asincronas por Resumen Diario sin alterar la ruta de factura

- **Alcance y motivo:** ruta exclusiva de boleta nueva por SummaryDocuments UBL 2.0 / version 1.1, firma local, sendSummary y getStatus, en lugar del bloqueo productivo previo. Factura mantiene sendBill, CDR individual y recuperacion getStatusCdr; no se modifican Boletos, contratos HTTP, credenciales ni .env.
- **Persistencia:** migracion aditiva 003 y tabla del contador RC atomico por ambiente/RUC/fecha; 001 actualizado para nuevas instalaciones. El diario existente conserva XML de boleta, resumen firmado, respuesta original de envio, ticket, ultima consulta y CDR final. Auditoria de ticket y CDR transaccional; sin transacciones durante red o firma.
- **Recuperacion:** 98 difiere sin agotar intentos. Consulta fallida conserva ticket; reintento no renumera ni reenvia. Respuesta perdida sin ticket queda incierta y exige conciliacion. Rechazo fiscal y CDR ajena no habilitan documentos. Se conservan diarios beta individuales antiguos para lectura. No se reprocesan compras historicas.
- **Validacion:** pruebas aisladas de aceptacion/rechazo, espera con maxAttempts=1, documentos y entregas, concurrencia, recuperacion tras reinicio, errores de red, HTTP 401, archivo/referencia de CDR, contador y migracion repetible; regresion de factura sendBill y recuperacion de CDR. Datos/certificado exclusivamente ficticios.
- **Prueba externa beta:** inicialmente Fault 2992 por tasa faltante en el resumen; se incorpora Percent desde el Invoice validado (0.00 sin operaciones gravadas). sendSummary devuelve ticket; getStatus responde HTTP 401 HTML de nginx. No se obtuvo CDR final externa, ni se emitio con EDM o en produccion. WSDL beta confirma SOAPAction urn:getStatus. No se cambia el protocolo para ocultar ese error.
- **Limitaciones y operacion:** README documenta migracion, serie Bxxx coordinada, contador RC, diagnostico y reintentos. Una linea por resumen; sin notas, bajas, gratuidades ni multiples tasas gravadas en una boleta. La firma de CDR SUNAT mantiene la limitacion preexistente. Boletas productivas pendientes de validacion E2E real; las pruebas locales no la sustituyen.

- **Resultado externo adicional:** prueba beta con encabezado SOAPAction entre comillas obtuvo ticket 1797395627705 y CDR codigo 0, sin observaciones, para RC-20261215-1 con RUC y certificado ficticios. Otra ejecucion con el mismo formato devolvio HTTP 401: la incidencia es intermitente, no se atribuye exclusivamente al encabezado. Se mantiene la recuperacion segura del mismo ticket; produccion de boleta sigue pendiente de validacion.

- **Cierre de validacion:** 52 pruebas aprobadas (14 nuevas de resumen/regresion), 65 archivos con sintaxis verificada y configuracion/precedencia verificadas. Se aplico 003 en el esquema configurado comprobantes: tabla de contador creada, cero contadores reservados, sin modificar compras ni enviar a produccion. No se modifico ningun .env ni se reiniciaron servicios. Queda pendiente E2E real de boleta del usuario.

## 2026-12-15 - Recuperacion autorizada de compra 58093 y validacion productiva de boleta

- Tras reinicio confirmado por usuario, se verifico compra pagada y sin recepcion local; integracion detenida por HTTP 401 anterior. Se reactivo exclusivamente 58093 a PENDIENTE_ENVIO con guarda por estado/error/comprobante_id nulo y ausencia local; se conservaron evento, payload e intentos.
- Resultado observado en API local: PROCESADO, ACEPTADO, documentos DISPONIBLES, boleta B001-9, resumen RC-20261215-1, SUNAT production codigo 0 sin observaciones, fecha de respuesta 2026-12-16T04:46:01.043Z. No se reactivaron otras compras ni se alteraron credenciales. La validacion productiva se limita a esta operacion; no garantiza configuracion tributaria de otro emisor.

## 2026-12-16 - Emisor centralizado en Comprobantes

- **Alcance y motivo:** se retira la identidad fija del emisor de Boletos. El contrato HTTP acepta compras nuevas sin emisor y conserva el bloque antiguo como opcional. Comprobantes incorpora SUNAT_EMISOR_* al recibir una compra nueva y guarda el snapshot completo, antes del 202. El contrato interno de XML/PDF sigue exigiendo emisor completo.
- **Idempotencia e historicos:** se consulta la operacion existente antes de resolver la configuracion actual. Mensajes nuevos sin emisor comparan los demas datos con el snapshot historico; mensajes antiguos completos conservan su comparacion de hash. No se recalculan hashes ni se actualizan payloads historicos. Conflictos de datos mantienen 409. La insercion concurrente conserva ON CONFLICT y relectura del ganador. Compra nueva sin configuracion y sin emisor devuelve 503; emisor antiguo nuevo incompatible devuelve 409. Un perfil antiguo sin SUNAT_EMISOR_* sigue admitiendo exclusivamente su contrato completo por compatibilidad.
- **Flujos conservados:** no se modifica sendBill, SummaryDocuments, ticket, firma, secuencias, impuestos/afectacion, documentos, correo, callback ni reintentos de procesamiento. No requiere migracion ni cambios de datos. Mantener el ambiente original para procesar snapshots pendientes de otro emisor.
- **Validacion:** npm test: 59 pruebas aprobadas, incluidas 7 nuevas de recepcion centralizada, concurrencia, snapshot, compatibilidad y circuitos controlados de factura/boleta con documentos y entregas; npm run check: 66 archivos, configuracion y precedencia correctas. Boletos: 3 pruebas nuevas aprobadas. Todas aisladas, sin emitir comprobantes ni enviar correos reales o consultar la BD compartida.
- **Limitacion previa:** npm run test:comprobantes de Boletos no inicia: tests/comprobantes-integracion.test.js importa src/models/comprobante-integracion.model.js, eliminado antes de este cambio. No se restaura codigo antiguo ni se oculta la falla. Las pruebas nuevas usan el servicio actual y dependencias inyectadas.
- **Operacion:** desplegar primero Comprobantes con SUNAT_EMISOR_* completo y despues Boletos. Se quitaron solo los tres COMPROBANTES_EMISOR_* del .env activo local de Boletos con respaldo local previo. No se tocaron credenciales, URL ni el entorno de Comprobantes; no se reiniciaron servicios. Contrato, OpenAPI, README e instrucciones de mantenimiento actualizados.

## 2026-12-16 - Afectacion centralizada en la recepcion de Comprobantes

- **Alcance:** nueva variable SUNAT_AFECTACION (EXONERADO/INAFECTO o vacio); contrato HTTP admite omitir afectacion en detalle. El contrato fiscal interno sigue exigiendola. Comprobantes completa solo campos omitidos y persiste una copia antes de confirmar recepcion. Configuracion invalida GRAVADO bloqueada para este nuevo parametro; no se implementan tasas ni reglas en BD.
- **Preservacion:** mensajes antiguos con afectacion explicita conservan su regla e impuesto; no se sobreescriben, incluidos GRAVADO y POR_DEFINIR del contrato previo. SUNAT_AFECTACION_POR_DEFINIR sigue independiente. Los precios, cantidades, descuentos, totales y el impuesto cero actual no cambian. No se toca sendBill, SummaryDocuments, firma, ticket, numeracion, generacion documental, correo o callback.
- **Idempotencia:** una compra existente se resuelve antes de leer la regla actual; la comparacion omite unicamente los campos fiscales que el mensaje nuevo no envia, por linea. Campos explicitos distintos y cambios comerciales mantienen 409. No se modifican payloads ni hashes historicos. Concurrencia conserva ON CONFLICT y relee el ganador.
- **Fallos controlados:** sin regla para una compra nueva que omite afectacion, 503 AFECTACION_NO_CONFIGURADA sin persistencia. Impuesto no cero con afectacion omitida, 422 AFECTACION_IMPUESTO_INCOMPATIBLE; no se convierte silenciosamente en cero.
- **Operacion local:** transferida la regla EXONERADO desde backend-externo/.env a SUNAT_AFECTACION en backend-comprobantes/.env, con respaldo local previo de ambos archivos. Otras variables, URL y credenciales conservadas. No se reinician servicios, modifican datos ni se emiten comprobantes/correos durante el ajuste. Desplegar/reiniciar primero Comprobantes y despues Boletos. No requiere migracion.
- **Validacion nueva:** 8 pruebas aisladas de configuracion, reglas omitidas/explicitas/mixtas, rechazo de impuesto no cero, historial/hash, concurrencia y equivalencia exacta de XML de factura, boleta y resumen antes/despues. Circuitos de factura/boleta actualizados para entrada sin emisor ni afectacion. Suite historica de Boletos sigue limitada por imports de archivos eliminados previamente, segun registro anterior.

- **Resultado final:** npm test: 67 pruebas aprobadas; npm run check: sintaxis de 67 archivos y configuracion/precedencia correctas. Boletos: 3 pruebas nuevas aprobadas. Equivalencia exacta de XML de factura, boleta y resumen comprobada con EXONERADO e INAFECTO. Sin envios SUNAT ni correos reales y sin cambios en BD.

## 2026-12-17 - Remitente SMTP local de Comprobantes

- Alcance: completar SMTP_FROM en .env activo con la cuenta SMTP_USER ya configurada y nombre SERNANP, con respaldo local previo. No se cambia codigo, destinatarios, credenciales, modo ni puerto.
- Motivo: MAIL_MODE=smtp y credenciales copiadas de Boletos, pero SMTP_FROM vacio causa SMTP_CONFIG_INCOMPLETA. La entrega anterior 58098 permanece CAPTURADO_PRUEBA y no se reenvia por reinicio.
- Validacion: se verifica configuracion y autenticacion SMTP sin enviar mensajes. No se reencola correo ni se reemite comprobante; el usuario debe reiniciar y usar Reenviar correo para probar la entrega existente.

## 2026-12-17 - Correo de comprobantes con PDF como unico adjunto

- Alcance: filtrar los adjuntos SMTP a PDF tanto en factura como en boleta; captura local refleja el mismo conjunto. Se conserva destinatario, asunto, cuerpo, transporte y reenvio.
- Motivo: solicitud del usuario de recibir exclusivamente el PDF por correo. XML y CDR siguen generandose, almacenados y disponibles para descarga; no se altera emision fiscal, documentos, callback ni entregas historicas. No se modifican Boletos ni .env.
- Validacion: pruebas aisladas de factura/boleta con origen PDF/XML/CDR, adjunto unico PDF y captura local; se verifica que la lista original no se modifica. Sin correos reales ni reenvios durante la validacion. Requiere reiniciar Comprobantes para aplicar en proximos envios y reenvios.

- **Resultado:** 71 pruebas aprobadas, incluidas cuatro verificaciones de adjunto unico para factura/boleta en SMTP/capture; formato y diff sin errores. Sin envios reales ni reenvios automaticos durante las pruebas.

## 2026-12-17 - Revision documental previa a publicar

- Alcance: README actualizado para distinguir las operaciones validadas con EDM de la habilitacion institucional pendiente de SERNANP. Se retiran afirmaciones vigentes que describian exclusivamente simulacion o captura de correo.
- Operacion: documentados los dos controles de procesos remotos al probar con BD compartida, reinicio tras cambiar entorno, perfiles beta/produccion, recuperacion con ticket existente, errores de certificado y correo capturado frente a SMTP. El usuario confirmo procesamiento y recepcion del correo; el ultimo ajuste de PDF unico conserva su validacion automatizada de 71 pruebas y requiere reinicio para aplicarse.
- Publicacion: se comprobo que .env esta versionado en ambos backends; excluir sus cambios y los certificados/claves de la publicacion. Conservar plantillas sin secretos e incluir scripts nuevos de pruebas. Esta revision no cambia codigo, datos, procesos ni envia correos o comprobantes.

## 2026-12-18 - IGV incluido con lectura de parametros existentes de Boletos

- Alcance final autorizado: codigo solo en Comprobantes y configuracion en la tabla existente t_parametros de Boletos. Se retiran la tabla tributaria propuesta y su DDL de 001. No hay cambios pendientes en backend-externo, backend-interno o frontend-interno; no se crean tablas, columnas, indices o triggers. No se aplicaron scripts anteriores en la BD compartida.
- Configuracion: BOLETOS_DB_SCHEMA opcional, validado y citado en la consulta de solo lectura; no modifica DB_SCHEMA, search_path ni DATABASE_URL. Se agrego BOLETOS_DB_SCHEMA=sgvcboletos al .env local conservando otras variables y se documento en .env.example. Confirmados los nombres de base configurados coincidentes, sin abrir conexiones ni exponer credenciales. USAGE/SELECT requeridos; no se requiere escritura para el backend.
- Formato: cada vigencia UTC YYYYMMDDTHHMMSSZ tiene dos identificadores comprobantes_igv_<VIGENCIA>_afectacion/tasa, con var_tipo=comprobantes_igv. int_valor permanece entero: afectacion 0 EXONERADO, 1 GRAVADO, 2 INAFECTO; tasa 1800 equivale a 18.00 %. La recepcion selecciona la ultima vigencia aplicable a fechaPago, valida par completo, unicidad y rangos. Valores ambiguos causan 503 antes de persistir, sin fallback silencioso. Esquema vacio o ausencia de vigencia conserva SUNAT_AFECTACION.
- SQL 004 simplificado por solicitud de LT: un INSERT INTO directo con dos filas, sin DO, variables, funciones ni bloqueos explicitos. Revisar esquema, vigencia y valores int_valor antes de ejecutar una sola vez por vigencia. La sentencia guarda el par atomicamente, pero no evita duplicados si se repite; Comprobantes conserva la validacion de duplicados y valores incompatibles. Para cambios agregar una nueva vigencia, sin editar las pasadas. El script no se ejecuta automaticamente y no se aplico a la BD compartida.
- Conservacion: total pagado invariable, desglose en enteros por boleto, porcentaje explicito para XML, regla y detalle guardados antes del 202. Recepciones tardias usan fecha de pago. Duplicados se resuelven antes de leer parametros y conservan payload/hash/estado; historicos y afectaciones explicitas o mixtas mantienen su tratamiento. No cambia sendBill, firma, numeracion, Resumen Diario, correo PDF, callback o reservas.
- Validacion: nueve pruebas IGV aisladas con replica temporal de t_parametros, vigencias por fecha y emisor desde configuracion, XML/PDF/resumen, reintentos concurrentes, duplicados, configuracion invalida, esquema alternativo, permisos e INSERT directo de exactamente dos filas sin crear objetos. Configuracion verifica carga local, produccion, precedencia, aislamiento y rechazo de esquemas invalidos. Pendiente prueba beta en linea despues de provisionar parametros; sin envios reales ni cambios en procesos del usuario.
- Limites: una linea por boleto, cantidad 1, sin descuentos ni impuesto previo; no incluye gratuidades, tasas por ANP o devoluciones. Tasa y afectacion requieren confirmacion contable. El .env esta versionado en este checkout: excluir sus credenciales de la publicacion. README, contrato e instrucciones de mantenimiento actualizados al alcance final.
- Resultado final: 80 pruebas aprobadas (71 regresiones existentes y nueve de IGV/parametros), comprobaciones de sintaxis y configuracion correctas, formato/diff sin errores. La simplificacion posterior del SQL se verifica con la suite IGV aislada; no cambia el calculo ni los flujos. Los otros tres repositorios permanecen sin diferencias. Parametros aun no registrados en BD compartida y sin envios reales SUNAT/SMTP.

## 2026-12-18 - Parametros tributarios sin duplicar RUC

- Identificadores simplificados a comprobantes_igv_<VIGENCIA>_afectacion/tasa. RUC solo desde SUNAT_EMISOR_RUC del ambiente, conservado en el snapshot fiscal como evidencia de la regla aplicada. No cambia la seleccion por fechaPago ni el total cobrado.
- SQL 004 sigue siendo un INSERT directo de dos filas, sin completar RUC. Las reglas aplican al emisor del ambiente; cambiar el emisor no cambia automaticamente la tasa. No se modifican Boletos, datos compartidos, credenciales ni procesos.
- Pruebas ajustadas para ejecutar el INSERT sin sustituciones y comprobar cambio de emisor desde configuracion sin editar parametros. README, contrato e instrucciones actualizados.
- Resultado: 80 pruebas aprobadas, comprobaciones de sintaxis/configuracion correctas y diff sin errores. Otros tres repositorios sin diferencias; sin cambios en BD compartida ni envios SUNAT/SMTP.

## 2026-12-18 - Identificadores fijos de IGV

- Se respetan los nombres del SQL editado por el usuario: var_igv_afectacion y var_igv_porcentaje. Lectura exacta de esas dos claves, sin fecha ni RUC en el identificador; SQL conserva el INSERT directo de dos filas y solo se corrigen comentarios de vigencias anteriores.
- Se retira la seleccion de reglas por fechaPago y su parser de fechas. La configuracion se toma al recibir una compra nueva y se congela antes del 202; una recepcion tardia usa los valores actuales. vigenteDesde queda opcional en el contrato interno para admitir snapshots anteriores, sin asignarlo a nuevas compras.
- Se conservan validaciones de par completo, duplicados, rangos y afectacion/tasa; importes, documentos, correo, callback e idempotencia no cambian. Actualizar ambos parametros juntos para cambios posteriores, sin insertar duplicados. No se modifican otros proyectos, .env, procesos ni BD compartida.
- README, contrato, instrucciones y pruebas adaptados a parametros fijos, cambio de configuracion entre compras y conservacion de snapshots en reintentos.
- Resultado: 80 pruebas aprobadas, comprobaciones de sintaxis/configuracion correctas y diff sin errores. SQL del usuario conservado con comentarios actualizados. No se ejecuta en BD compartida ni se emiten comprobantes o correos; otros proyectos sin diferencias.
