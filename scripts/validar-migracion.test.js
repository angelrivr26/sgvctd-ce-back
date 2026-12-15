import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDatabase } from '../src/database/database.js';
import { verifyDatabaseSchema, databaseSchema } from '../src/database/schema.js';
import { createComprobanteModel } from '../src/models/comprobante.model.js';
import { createSunatModel } from '../src/models/sunat.model.js';
import { createEntregaModel } from '../src/models/entrega.model.js';

const sql = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const id = '11111111-1111-4111-8111-111111111111';
const payload = {
  eventoId: 'evento',
  origen: 'BOLETOS',
  compraId: '100',
  fechaPago: '2026-11-08T15:00:00Z',
  modalidad: 'NORMAL',
  tipoComprobante: 'BOLETA',
  comprador: { nombre: 'PRUEBA', numeroDocumento: '00000000' },
};

test('migracion conserva filas, restricciones, secuencia, reservas y contrato de modelos', async () => {
  assert.equal(databaseSchema({ databaseDriver: 'postgres' }), 'comprobantes');
  const db = await createDatabase({
    databaseDriver: 'pglite',
    dataDirectory: 'memory://',
    databaseSchema: 'comprobantes',
  });
  try {
    await db.exec(await sql('./fixtures/esquema-anterior.sql'));
    await db.query(
      `INSERT INTO comprobantes(id,evento_id,origen,compra_id,payload,payload_hash) VALUES($1,'evento','BOLETOS','100',$2::jsonb,'hash')`,
      [id, JSON.stringify(payload)],
    );
    await db.query(`INSERT INTO documentos VALUES($1,$1,'PDF','clave','hash',123)`, [id]);
    await db.query(`INSERT INTO entregas(id,comprobante_id,tipo) VALUES($1,$1,'BOLETOS')`, [id]);
    await db.query(
      `INSERT INTO auditoria(comprobante_id,accion,actor) VALUES($1,'HISTORICO','TEST')`,
      [id],
    );
    await db.query(
      `INSERT INTO sunat_envios(comprobante_id,ambiente,serie,numero,solicitud,estado,respuesta_soap) VALUES($1,'beta','B001',99,'{}','RESPONDIDO','SOAP HISTORICO')`,
      [id],
    );
    await db.query(`SELECT setval('sunat_numero_seq',500,true)`);
    const constraints = await db.query(
      `SELECT oid,conrelid,confrelid,contype FROM pg_constraint WHERE connamespace='comprobantes'::regnamespace ORDER BY oid`,
    );
    const [auditBefore] = await db.query(
      "SELECT pg_get_serial_sequence('comprobantes.auditoria','id')::regclass::oid AS oid",
    );
    const [fiscalBefore] = await db.query(
      "SELECT 'comprobantes.sunat_numero_seq'::regclass::oid AS oid",
    );
    const migration = await sql('../sql/002_nomenclatura_sernanp.sql');
    await db.exec(migration);
    await db.exec(migration); // Repetible sin reiniciar secuencias ni alterar datos.
    await verifyDatabaseSchema(db);
    const [auditAfter] = await db.query(
      `SELECT pg_get_serial_sequence('comprobantes.t_auditoria','PK_auditoria')::regclass::oid AS oid`,
    );
    assert.equal(auditAfter.oid, auditBefore.oid);
    const [fiscalAfter] = await db.query(
      "SELECT 'comprobantes.t_sunat_envio_int_numero_seq'::regclass::oid AS oid",
    );
    assert.equal(fiscalAfter.oid, fiscalBefore.oid);
    const [auditValue] = await db.query(
      'SELECT last_value,is_called FROM "t_auditoria_PK_auditoria_seq"',
    );
    assert.equal(auditValue.last_value, 1);
    assert.equal(auditValue.is_called, true);
    const [nextAudit] = await db.query(
      `INSERT INTO t_auditoria(var_accion,var_actor) VALUES('PRUEBA','TEST') RETURNING "PK_auditoria"`,
    );
    assert.equal(nextAudit.PK_auditoria, 2);
    assert.deepEqual(
      await db.query(
        `SELECT oid,conrelid,confrelid,contype FROM pg_constraint WHERE connamespace='comprobantes'::regnamespace ORDER BY oid`,
      ),
      constraints,
    );
    const model = createComprobanteModel(db);
    const detail = await model.detail(id);
    assert.deepEqual(detail.record.payload, payload);
    assert.equal(detail.documents[0].bytes, 123);
    assert.equal(detail.deliveries[0].estado, 'PENDIENTE');
    assert.equal(detail.history[0].accion, 'HISTORICO');
    assert.equal(
      (
        await model.list({
          pagina: 1,
          limite: 10,
          fecha: '2026-11-08',
          estado: 'PENDIENTE',
          modalidad: 'NORMAL',
          tipo: 'BOLETA',
          buscar: 'PRUEBA',
        })
      ).rows.length,
      1,
    );
    assert.equal((await model.claim(1, 60))[0].id, id);
    const deliveries = createEntregaModel(db);
    const [job] = await deliveries.claim(1, 60);
    assert.equal(job.comprobante_id, id);
    await deliveries.complete(job, 'ENVIADO');
    const sunat = createSunatModel(db);
    assert.equal((await sunat.get(id)).respuesta_soap, 'SOAP HISTORICO');
    assert.equal((await sunat.get(id)).comprobante_id, id);
    assert.equal(await sunat.nextNumber(), '501');
    await assert.rejects(
      db.query(
        `INSERT INTO t_documento("PK_documento","FK_comprobante",var_tipo,var_clave,var_sha256,int_bytes) VALUES('22222222-2222-4222-8222-222222222222',$1,'PDF','otra','hash',1)`,
        [id],
      ),
    );
  } finally {
    await db.close();
  }
});

test('migracion revierte renombres si encuentra estructuras mezcladas', async () => {
  const db = await createDatabase({ databaseDriver: 'pglite', dataDirectory: 'memory://' });
  try {
    await db.exec(await sql('./fixtures/esquema-anterior.sql'));
    await db.exec('CREATE TABLE t_documento(id integer)');
    await assert.rejects(
      db.exec(await sql('../sql/002_nomenclatura_sernanp.sql')),
      /Existen ambas tablas/,
    );
    await db.exec('ROLLBACK');
    const [row] = await db.query(
      "SELECT to_regclass('comprobantes.comprobantes')::text AS antigua, to_regclass('comprobantes.t_comprobante')::text AS nueva",
    );
    assert.ok(row.antigua);
    assert.equal(row.nueva, null);
  } finally {
    await db.close();
  }
});

test('instalacion nueva crea exactamente las dos secuencias tabla_campo_seq', async () => {
  const db = await createDatabase({
    databaseDriver: 'pglite',
    dataDirectory: 'memory://',
    databaseSchema: 'comprobantes',
  });
  try {
    await db.exec(await sql('../sql/001_esquema.sql'));
    await verifyDatabaseSchema(db);
    const sequences = await db.query(
      "SELECT sequencename FROM pg_sequences WHERE schemaname='comprobantes' ORDER BY sequencename",
    );
    assert.deepEqual(
      sequences.map((row) => row.sequencename),
      ['t_auditoria_PK_auditoria_seq', 't_sunat_envio_int_numero_seq'],
    );
    const [identity] = await db.query(
      `SELECT pg_get_serial_sequence('comprobantes.t_auditoria','PK_auditoria') AS name`,
    );
    assert.equal(identity.name, 'comprobantes."t_auditoria_PK_auditoria_seq"');
    await db.exec(await sql('../sql/002_nomenclatura_sernanp.sql'));
    assert.equal(await createSunatModel(db).nextNumber(), '1');
  } finally {
    await db.close();
  }
});

test('conflicto de secuencias revierte toda la migracion', async () => {
  const db = await createDatabase({ databaseDriver: 'pglite', dataDirectory: 'memory://' });
  try {
    await db.exec(await sql('./fixtures/esquema-anterior.sql'));
    await db.exec('CREATE SEQUENCE t_sunat_envio_int_numero_seq');
    await assert.rejects(
      db.exec(await sql('../sql/002_nomenclatura_sernanp.sql')),
      /ambas secuencias fiscales/,
    );
    await db.exec('ROLLBACK');
    const [row] = await db.query(
      "SELECT to_regclass('comprobantes.comprobantes')::text AS antigua,to_regclass('comprobantes.t_comprobante')::text AS nueva",
    );
    assert.ok(row.antigua);
    assert.equal(row.nueva, null);
  } finally {
    await db.close();
  }
});

test('arranque detecta cualquiera de las dos secuencias con nomenclatura anterior sin consumir valores', async () => {
  const db = await createDatabase({
    databaseDriver: 'pglite',
    dataDirectory: 'memory://',
    databaseSchema: 'comprobantes',
  });
  try {
    await db.exec(await sql('../sql/001_esquema.sql'));
    for (const name of ['t_sunat_envio_int_numero_seq', 't_auditoria_PK_auditoria_seq']) {
      const [before] = await db.query(`SELECT last_value,is_called FROM "${name}"`);
      await db.exec(`ALTER SEQUENCE "${name}" RENAME TO secuencia_anterior`);
      await assert.rejects(verifyDatabaseSchema(db), (error) => error.message.includes(name));
      await db.exec(`ALTER SEQUENCE secuencia_anterior RENAME TO "${name}"`);
      await verifyDatabaseSchema(db);
      const [after] = await db.query(`SELECT last_value,is_called FROM "${name}"`);
      assert.deepEqual(after, before);
    }
  } finally {
    await db.close();
  }
});
