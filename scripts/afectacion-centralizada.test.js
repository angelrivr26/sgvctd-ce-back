import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createDatabase } from '../src/database/database.js';
import { createComprobanteModel } from '../src/models/comprobante.model.js';
import { createComprobanteService } from '../src/services/comprobante.service.js';
import { compraSchema, compraEntradaSchema } from '../src/validators/compra.validator.js';
import { createSunatRequest } from '../src/services/sunat-documento.service.js';
import { createSummaryRequest } from '../src/services/sunat-resumen-documento.service.js';
import { parseSunatConfig } from '../src/config/sunat.js';
import { openApiDocument } from '../src/routes/openapi.js';

const issuer = { ruc: '20000000001', razonSocial: 'EMISOR FICTICIO', direccion: 'Lima' };
const purchase = () => ({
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
    nombre: 'TEST',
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
    },
  ],
  total: '10.00',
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
  const service = (defaultAffectation = 'EXONERADO') =>
    createComprobanteService(model, {}, { issuer, defaultAffectation });
  return { db, model, service };
}

test('afectacion solo es opcional en HTTP: conserva validaciones de dinero, campos y contrato fiscal interno', () => {
  const data = purchase();
  assert.equal(compraEntradaSchema.safeParse(data).success, true);
  assert.equal(compraSchema.safeParse({ ...data, emisor: issuer }).success, false);
  assert.equal(compraEntradaSchema.safeParse({ ...data, total: '11.00' }).success, false);
  data.detalle[0].afectacion = null;
  assert.equal(compraEntradaSchema.safeParse(data).success, false);
  assert.equal(
    openApiDocument.components.schemas.Compra.properties.detalle.items.required.includes(
      'afectacion',
    ),
    false,
  );
});

test('EXONERADO e INAFECTO se congelan al recibir, sin alterar importes, base ni impuesto cero', async (t) => {
  const f = await fixture(t);
  for (const affectation of ['EXONERADO', 'INAFECTO']) {
    const input = purchase();
    const received = await f.service(affectation).receive(input, 'TEST');
    const stored = await f.model.get(received.comprobante.id);
    assert.deepEqual(stored.payload, {
      ...input,
      emisor: issuer,
      detalle: input.detalle.map((line) => ({ ...line, afectacion: affectation })),
    });
    assert.equal(input.detalle[0].afectacion, undefined);
    assert.equal(
      (await f.service(affectation === 'EXONERADO' ? 'INAFECTO' : '').receive(input, 'TEST'))
        .duplicado,
      true,
    );
    assert.equal((await f.model.get(stored.id)).payload_hash, stored.payload_hash);
  }
});

test('falta de regla o impuesto no cero se rechazan sin persistencia ni conversion silenciosa', async (t) => {
  const f = await fixture(t);
  for (const invalid of ['', 'GRAVADO', 'POR_DEFINIR'])
    await assert.rejects(
      f.service(invalid).receive(purchase(), 'TEST'),
      (e) => e.code === 'AFECTACION_NO_CONFIGURADA' && e.status === 503,
    );
  const input = purchase();
  input.detalle[0].impuesto = '1.80';
  input.detalle[0].total = '11.80';
  input.total = '11.80';
  await assert.rejects(
    f.service().receive(input, 'TEST'),
    (e) => e.code === 'AFECTACION_IMPUESTO_INCOMPATIBLE' && e.status === 422,
  );
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM t_comprobante'))[0].n, 0);
});

test('mensajes antiguos y mixtos conservan sus afectaciones explicitas, incluidos gravados previos', async (t) => {
  const f = await fixture(t);
  for (const afectacion of ['EXONERADO', 'INAFECTO', 'POR_DEFINIR', 'GRAVADO']) {
    const input = purchase();
    input.emisor = issuer;
    input.detalle[0].afectacion = afectacion;
    if (afectacion === 'GRAVADO') {
      input.detalle[0].impuesto = '1.80';
      input.detalle[0].total = '11.80';
      input.total = '11.80';
    }
    const received = await f.service().receive(input, 'TEST');
    assert.deepEqual((await f.model.get(received.comprobante.id)).payload, input);
  }
  const mixed = purchase();
  mixed.detalle.push({ ...mixed.detalle[0], boletoIds: ['TEST-2'], afectacion: 'INAFECTO' });
  mixed.total = '20.00';
  const received = await f.service().receive(mixed, 'TEST');
  assert.deepEqual(
    (await f.model.get(received.comprobante.id)).payload.detalle.map((line) => line.afectacion),
    ['EXONERADO', 'INAFECTO'],
  );
});

test('snapshot historico conserva hash, estado y datos ante todos los formatos de reenvio', async (t) => {
  const f = await fixture(t),
    input = purchase();
  const legacy = {
    ...input,
    emisor: issuer,
    detalle: input.detalle.map((line) => ({ ...line, afectacion: 'EXONERADO' })),
  };
  const { record } = await f.model.receive(legacy, 'ANTERIOR');
  for (const withIssuer of [false, true])
    for (const withAffectation of [false, true]) {
      const resend = {
        ...input,
        ...(withIssuer ? { emisor: issuer } : {}),
        detalle: withAffectation ? legacy.detalle : input.detalle,
      };
      const repeated = await f.service('INAFECTO').receive(resend, 'TEST');
      assert.equal(repeated.duplicado, true);
      assert.equal(repeated.comprobante.id, record.id);
    }
  assert.deepEqual(await f.model.get(record.id), record);
  const conflict = {
    ...input,
    detalle: input.detalle.map((line) => ({ ...line, afectacion: 'INAFECTO' })),
  };
  await assert.rejects(
    f.service().receive(conflict, 'TEST'),
    (e) => e.code === 'CONFLICTO_IDEMPOTENCIA',
  );
  await assert.rejects(
    f.service().receive({ ...input, comprador: { ...input.comprador, nombre: 'CAMBIO' } }, 'TEST'),
    (e) => e.code === 'CONFLICTO_IDEMPOTENCIA',
  );
});

test('recepciones concurrentes con y sin afectacion no duplican compra ni auditoria', async (t) => {
  const f = await fixture(t),
    input = purchase();
  const results = await Promise.all(
    Array.from({ length: 8 }, (_, n) =>
      f.service().receive(
        n % 2
          ? {
              ...input,
              detalle: input.detalle.map((line) => ({ ...line, afectacion: 'EXONERADO' })),
            }
          : input,
        'TEST',
      ),
    ),
  );
  assert.equal(results.filter((r) => !r.duplicado).length, 1);
  assert.equal(new Set(results.map((r) => r.comprobante.id)).size, 1);
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM t_auditoria'))[0].n, 1);
});

test('factura, boleta y resumen producen el mismo XML con contrato antiguo y afectacion centralizada', async (t) => {
  const f = await fixture(t);
  for (const afectacion of ['EXONERADO', 'INAFECTO'])
    for (const tipo of ['FACTURA', 'BOLETA']) {
      const input = purchase();
      input.tipoComprobante = tipo;
      if (tipo === 'FACTURA')
        input.comprador = {
          ...input.comprador,
          tipoDocumento: 'RUC',
          numeroDocumento: '20000000003',
          direccion: 'Lima',
        };
      const legacy = {
        ...input,
        emisor: issuer,
        detalle: input.detalle.map((line) => ({ ...line, afectacion })),
      };
      const received = await f.service(afectacion).receive(input, 'TEST');
      const stored = (await f.model.get(received.comprobante.id)).payload;
      const config = {
        environment: 'beta',
        issuer,
        invoiceSeries: 'F999',
        receiptSeries: 'B999',
        localCode: '0000',
        undefinedTax: '',
      };
      const options = { numero: '7', now: new Date('2026-12-16T12:00:00.000Z') };
      const before = createSunatRequest(legacy, config, options),
        after = createSunatRequest(stored, config, options);
      assert.deepEqual(after, before);
      if (tipo === 'BOLETA')
        assert.deepEqual(
          createSummaryRequest(stored, after, '1'),
          createSummaryRequest(legacy, before, '1'),
        );
    }
});

test('configuracion acepta solo reglas sin calculo nuevo y no modifica el fallback historico', () => {
  const env = {
    SUNAT_URL: 'https://e-beta.sunat.gob.pe/ol-ti-itcpfegem-beta/billService',
    SUNAT_USERNAME: 'TEST',
    SUNAT_PASSWORD: 'TEST',
    SUNAT_SERIE_FACTURA: 'F999',
    SUNAT_SERIE_BOLETA: 'B999',
    SUNAT_CODIGO_LOCAL: '0000',
  };
  for (const rule of ['', 'EXONERADO', 'INAFECTO']) {
    const parsed = parseSunatConfig({
      ...env,
      SUNAT_AFECTACION: rule,
      SUNAT_AFECTACION_POR_DEFINIR: 'INAFECTO',
    });
    assert.equal(parsed.defaultAffectation, rule);
    assert.equal(parsed.undefinedTax, 'INAFECTO');
  }
  assert.throws(
    () => parseSunatConfig({ ...env, SUNAT_AFECTACION: 'GRAVADO' }),
    /calculo del impuesto/,
  );
});
