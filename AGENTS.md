# Instrucciones del proyecto Comprobantes

- Mantener Node.js / Express con JavaScript ESM y las carpetas routes, controllers, services, models y database.
- Toda modificacion de backend-comprobantes o frontend-comprobantes debe registrar alcance, motivo, validacion y limitaciones en backend-comprobantes/BITACORA.md en el mismo cambio.
- No modificar los proyectos existentes de Boletos sin una tarea especifica. Integrarse mediante contratos HTTP versionados.
- El proveedor fiscal inicial es un simulador. No declarar emision SUNAT real ni documentos fiscalmente validos.
- Tributacion y calculo permanecen en Comprobantes. BOLETOS_DB_SCHEMA habilita solo lectura de t_parametros existente en la misma DATABASE_URL, sin cambiar DB_SCHEMA/search_path. Leer solo var_igv_afectacion y var_igv_porcentaje, con valores actuales al recibir una compra nueva. Validar par completo sin duplicados; guardar la regla en el snapshot para no recalcular. No hay vigencias por fechaPago. Esquema vacio o ambos parametros ausentes conserva SUNAT_AFECTACION. Guardar regla y desglose antes del 202; no releer parametros en duplicados ni recalcular historicos. No crear tablas ni modificar codigo de Boletos. configuracionTributaria y porcentajeIgv son internos, no enviados por Boletos. No inferir la tasa nueva de importes redondeados ni aumentar el total cobrado.
- Mantener separados recepcion, emision, documentos, correo y notificacion a Boletos.
- Guardar trabajos antes de responder que fueron recibidos. Idempotencia, reservas con vencimiento y reintentos deben conservarse.
- No mantener transacciones de BD durante llamadas de red o generacion de archivos.
- Usar pruebas de negocio, contratos, concurrencia y recuperacion; ejecutar npm test y npm run check. Ejecutar auditoria al cambiar dependencias.
- Mantener package-lock.json. No usar npm audit fix --force ni overrides sin justificar y verificar compatibilidad.
- No almacenar credenciales, documentos ni datos reales en archivos versionados.
