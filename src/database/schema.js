/** Los identificadores SQL no se pueden enviar como parametros: validarlos antes de citarlos. */
export function validateSchema(schema, { allowPublic = false } = {}) {
  if (typeof schema !== 'string' || !/^[a-z][a-z0-9_]{0,62}$/.test(schema)) {
    throw new Error(
      'DB_SCHEMA debe contener solo minusculas, numeros y guion bajo (maximo 63 caracteres).',
    );
  }
  if (
    schema.startsWith('pg_') ||
    schema === 'information_schema' ||
    schema === 'sgvcboletos' ||
    (schema === 'public' && !allowPublic)
  ) {
    throw new Error(
      'DB_SCHEMA debe ser un esquema propio de Comprobantes, separado de Boletos y de los esquemas del sistema.',
    );
  }
  return schema;
}

export function databaseSchema(config) {
  return validateSchema(
    config.databaseSchema || (config.databaseDriver === 'postgres' ? 'comprobantes' : 'public'),
    {
      allowPublic: config.databaseDriver === 'pglite',
    },
  );
}

export const quoteSchema = (schema) => `"${schema}"`;

/** Esquema externo de solo lectura; no cambia el search_path de Comprobantes. */
export function validateBoletosSchema(value = '') {
  if (value === '') return '';
  if (
    typeof value !== 'string' ||
    !/^[a-z][a-z0-9_]{0,62}$/.test(value) ||
    value.startsWith('pg_') ||
    ['public', 'information_schema'].includes(value)
  )
    throw new Error('BOLETOS_DB_SCHEMA debe ser un esquema valido de Boletos.');
  return value;
}

/** El DBA administra el esquema; la aplicacion solo comprueba que este completo. */
export async function verifyDatabaseSchema(database) {
  const requiredTables = [
    't_auditoria',
    't_comprobante',
    't_documento',
    't_entrega',
    't_sunat_control',
    't_sunat_envio',
  ];
  // information_schema oculta objetos cuando el usuario no tiene privilegios
  // sobre ellos. El catalogo permite verificar la estructura que creo el DBA.
  const tables = await database.query(
    `SELECT relation.relname AS table_name
     FROM pg_catalog.pg_class AS relation
     JOIN pg_catalog.pg_namespace AS namespace
       ON namespace.oid = relation.relnamespace
     WHERE namespace.nspname = $1
       AND relation.relkind IN ('r', 'p')`,
    [database.schema],
  );
  const existing = new Set(tables.map((row) => row.table_name));
  const missing = requiredTables.filter((table) => !existing.has(table));
  const sequences = await database.query(
    `SELECT relation.relname AS sequence_name
     FROM pg_catalog.pg_class AS relation
     JOIN pg_catalog.pg_namespace AS namespace
       ON namespace.oid = relation.relnamespace
     WHERE namespace.nspname = $1
       AND relation.relkind = 'S'`,
    [database.schema],
  );
  const existingSequences = new Set(sequences.map((row) => row.sequence_name));
  for (const name of ['t_sunat_envio_int_numero_seq', 't_auditoria_PK_auditoria_seq']) {
    if (!existingSequences.has(name)) missing.push(name);
  }
  if (missing.length) {
    const [connection] = await database.query(
      `SELECT current_database() AS database_name,
              current_user AS database_user,
              current_schema() AS active_schema`,
    );
    throw new Error(
      `Esquema ${database.schema} incompleto en base ${connection.database_name} ` +
        `(usuario ${connection.database_user}, esquema activo ${connection.active_schema || 'ninguno'}). ` +
        `Instalacion nueva: sql/001_esquema.sql; base existente: sql/002_nomenclatura_sernanp.sql. Faltan: ${missing.join(', ')}.`,
    );
  }
}
