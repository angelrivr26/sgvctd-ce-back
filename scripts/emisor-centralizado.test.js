import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase } from '../src/database/database.js';
import { createComprobanteModel } from '../src/models/comprobante.model.js';
import { createComprobanteService } from '../src/services/comprobante.service.js';
import { createApplication } from '../src/composition.js';
import { compraSchema, compraEntradaSchema } from '../src/validators/compra.validator.js';
import { openApiDocument } from '../src/routes/openapi.js';

const issuer = { ruc: '20000000001', razonSocial: 'EMISOR DE PRUEBA', direccion: 'Lima' };
const otherIssuer = {
  ruc: '20000000002',
  razonSocial: 'OTRO EMISOR DE PRUEBA',
  direccion: 'Otra direccion',
};
const purchase = (changes = {}) => ({
  eventoId: randomUUID(),
  origen: 'BOLETOS',
  compraId: randomUUID(),
  estadoPago: 'PAGADO',
  modalidad: 'NORMAL',
  tipoComprobante: 'BOLETA',
  fechaPago: '2026-12-16T12:00:00.000Z',
  moneda: 'PEN',
  comprador: {
    tipoDocumento: 'DNI',
    numeroDocumento: '00000001',
    nombre: 'COMPRADOR TEST',
    correo: 'test@example.invalid',
  },
  detalle: [
    {
      boletoIds: ['TEST-1'],
      descripcion: 'Ingreso',
      cantidad: 1,
      precioUnitario: '10.00',
      descuento: '0.00',
      impuesto: '0.00',
      total: '10.00',
      afectacion: 'EXONERADO',
    },
  ],
  total: '10.00',
  ...changes,
});
async function fixture(t) {
  const db = await createDatabase({
    databaseDriver: 'pglite',
    dataDirectory: 'memory://',
    databaseSchema: 'comprobantes',
  });
  t.after(() => db.close());
  await db.exec(await readFile(new URL('../sql/001_esquema.sql', import.meta.url), 'utf8'));
  const model = createComprobanteModel(db);
  const service = (configured = issuer) =>
    createComprobanteService(model, {}, { issuer: configured });
  return { db, model, service };
}
test('contrato HTTP permite omitir emisor; contrato fiscal interno y validaciones de compra siguen estrictos', () => {
  const data = purchase();
  assert.equal(compraEntradaSchema.safeParse(data).success, true);
  assert.equal(compraSchema.safeParse(data).success, false);
  assert.equal(compraSchema.safeParse({ ...data, emisor: issuer }).success, true);
  assert.equal(compraEntradaSchema.safeParse({ ...data, emisor: null }).success, false);
  assert.equal(compraEntradaSchema.safeParse({ ...data, total: '11.00' }).success, false);
  assert.equal(
    compraEntradaSchema.safeParse({ ...data, tipoComprobante: 'FACTURA' }).success,
    false,
  );
  assert.equal(compraEntradaSchema.safeParse({ ...data, desconocido: true }).success, false);
  assert.equal(openApiDocument.components.schemas.Compra.required.includes('emisor'), false);
});
test('recepcion incorpora emisor y congela snapshot antes de devolver confirmacion', async (t) => {
  const f = await fixture(t),
    data = purchase();
  const received = await f.service().receive(data, 'TEST');
  assert.equal(received.duplicado, false);
  const stored = await f.model.get(received.comprobante.id);
  assert.deepEqual(stored.payload, { ...data, emisor: issuer });
  assert.equal(stored.estado, 'PENDIENTE');
  assert.equal(data.emisor, undefined);
  const repeated = await f.service(otherIssuer).receive(data, 'TEST');
  assert.equal(repeated.duplicado, true);
  assert.equal(repeated.comprobante.id, stored.id);
  assert.deepEqual((await f.model.get(stored.id)).payload.emisor, issuer);
  const [count] = await f.db.query('SELECT count(*)::int AS n FROM t_auditoria');
  assert.equal(count.n, 1);
});
test('nuevo mensaje no depende de config para recuperar una compra historica; sin config nueva compra falla sin persistir', async (t) => {
  const f = await fixture(t),
    data = purchase();
  const old = await f.model.receive({ ...data, emisor: issuer }, 'ANTERIOR');
  const repeated = await f.service(null).receive(data, 'TEST');
  assert.equal(repeated.duplicado, true);
  assert.equal(repeated.comprobante.id, old.record.id);
  await assert.rejects(
    f.service(null).receive(purchase(), 'TEST'),
    (e) => e.status === 503 && e.code === 'EMISOR_NO_CONFIGURADO',
  );
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM t_comprobante'))[0].n, 1);
});
test('compatibilidad antigua valida emisor de compras nuevas; reintento antiguo conserva emisor historico', async (t) => {
  const f = await fixture(t),
    data = purchase({ emisor: issuer });
  const received = await f.service().receive(data, 'TEST');
  const before = await f.model.get(received.comprobante.id);
  assert.equal((await f.service(otherIssuer).receive(data, 'TEST')).duplicado, true);
  assert.equal((await f.model.get(before.id)).payload_hash, before.payload_hash);
  await assert.rejects(
    f.service().receive(purchase({ emisor: otherIssuer }), 'TEST'),
    (e) => e.status === 409 && e.code === 'EMISOR_NO_COINCIDE',
  );
  await assert.rejects(
    f.service().receive({ ...data, emisor: otherIssuer }, 'TEST'),
    (e) => e.code === 'CONFLICTO_IDEMPOTENCIA',
  );
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM t_comprobante'))[0].n, 1);
});
test('concurrencia de mensajes nuevos y antiguos crea una sola compra sin cambiar hash historico', async (t) => {
  const f = await fixture(t),
    data = purchase();
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, n) =>
      f.service().receive(n % 2 ? { ...data, emisor: issuer } : data, 'TEST'),
    ),
  );
  assert.equal(results.filter((r) => !r.duplicado).length, 1);
  assert.equal(new Set(results.map((r) => r.comprobante.id)).size, 1);
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM t_comprobante'))[0].n, 1);
  await assert.rejects(
    f.service().receive({ ...data, comprador: { ...data.comprador, nombre: 'CAMBIO' } }, 'TEST'),
    (e) => e.code === 'CONFLICTO_IDEMPOTENCIA',
  );
  await assert.rejects(
    f.service().receive({ ...data, compraId: randomUUID() }, 'TEST'),
    (e) => e.code === 'CONFLICTO_IDEMPOTENCIA',
  );
  assert.equal(
    (await f.service().receive({ ...data, eventoId: randomUUID() }, 'TEST')).duplicado,
    true,
  );
});

for (const type of ['FACTURA', 'BOLETA'])
  test(`${type}: compra sin emisor ni afectacion conserva procesamiento, documentos, correo y callback`, async (t) => {
    const f = await fixture(t);
    const directory = await mkdtemp(join(tmpdir(), 'emisor-centralizado-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    let emissions = 0,
      snapshot;
    const config = {
      sunat: { environment: 'beta', issuer, defaultAffectation: 'EXONERADO' },
      documentDirectory: join(directory, 'docs'),
      mailMode: 'capture',
      mailDirectory: join(directory, 'mail'),
      callbackDirectory: join(directory, 'callbacks'),
      callbackUrl: '',
      callbackKey: '',
      workerConcurrency: 2,
      workerIntervalMs: 1000,
      leaseSeconds: 60,
      maxAttempts: 3,
    };
    const application = createApplication(f.db, config, {
      logger: { info() {}, error() {} },
      pdfRenderer: async () => Buffer.from('%PDF-1.4\nSOLO TEST'),
      provider: {
        async consultarResultado() {
          return null;
        },
        async solicitarEmision(payload, id) {
          emissions++;
          snapshot = payload;
          return {
            estado: 'COMPLETADO',
            estadoFiscal: 'ACEPTADO',
            simulado: false,
            operacionId: id,
            serie: type === 'FACTURA' ? 'F999' : 'B999',
            numero: '1',
            fechaEmision: '2026-12-16T12:00:00.000Z',
            perfilTributario: null,
            respuestaSunat: {
              ambiente: 'beta',
              codigo: '0',
              descripcion: 'SOLO RESPUESTA CONTROLADA',
              fechaRespuesta: '2026-12-16T12:00:01.000Z',
              observaciones: [],
            },
            documentos: [
              { tipo: 'XML', contenido: '<Invoice>PRUEBA</Invoice>' },
              { tipo: 'CDR', contenido: '<ApplicationResponse>PRUEBA</ApplicationResponse>' },
            ],
          };
        },
      },
    });
    const data = purchase({
      tipoComprobante: type,
      ...(type === 'FACTURA'
        ? {
            comprador: {
              tipoDocumento: 'RUC',
              numeroDocumento: '20000000003',
              nombre: 'COMPRADOR TEST',
              direccion: 'Lima',
              correo: 'test@example.invalid',
            },
          }
        : {}),
    });
    data.detalle = data.detalle.map(({ afectacion, ...line }) => line);
    const received = await application.comprobantes.receive(data, 'TEST');
    await application.worker.tick();
    const detail = await application.comprobantes.detail(received.comprobante.id);
    assert.deepEqual(snapshot.emisor, issuer);
    assert.equal(snapshot.detalle[0].afectacion, 'EXONERADO');
    assert.equal(detail.estado, 'PROCESADO');
    assert.equal(detail.estadoFiscal, 'ACEPTADO');
    assert.equal(detail.estadoDocumentos, 'DISPONIBLES');
    assert.deepEqual(detail.documentos.map((d) => d.tipo).sort(), ['CDR', 'PDF', 'XML']);
    assert.equal(detail.entregas.length, 2);
    assert.ok(detail.entregas.every((d) => d.estado === 'CAPTURADO_PRUEBA'));
    assert.equal((await application.comprobantes.receive(data, 'TEST')).duplicado, true);
    await application.worker.tick();
    assert.equal(emissions, 1);
  });
