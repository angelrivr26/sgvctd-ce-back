import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createDatabase } from '../src/database/database.js';
import { createComprobanteModel } from '../src/models/comprobante.model.js';
import { createComprobanteService } from '../src/services/comprobante.service.js';
import {
  desglosarIgvIncluido,
  obtenerReglaTributaria,
} from '../src/services/igv-incluido.service.js';
import { compraEntradaSchema, compraSchema, cents } from '../src/validators/compra.validator.js';
import { createSunatRequest } from '../src/services/sunat-documento.service.js';
import { createSummaryRequest } from '../src/services/sunat-resumen-documento.service.js';
import { renderComprobantePdf } from '../src/templates/comprobante.js';
import { validateBoletosSchema } from '../src/database/schema.js';

const issuer = { ruc: '20000000001', razonSocial: 'PRUEBA', direccion: 'Lima' };
const rule = (tasaCentesimas = 1800, afectacion = 'GRAVADO') => ({
  version: 1,
  afectacion,
  tasaCentesimas,
  precioIncluyeIgv: true,
  vigenteDesde: '2026-01-01T00:00:00.000Z',
  rucEmisor: issuer.ruc,
});
const purchase = (total = '12.00') => ({
  eventoId: randomUUID(),
  origen: 'BOLETOS',
  compraId: randomUUID(),
  estadoPago: 'PAGADO',
  modalidad: 'NORMAL',
  tipoComprobante: 'BOLETA',
  fechaPago: '2026-12-18T12:00:00.000Z',
  moneda: 'PEN',
  comprador: {
    tipoDocumento: 'DNI',
    numeroDocumento: '00000001',
    nombre: 'TEST',
    correo: 'test@example.invalid',
  },
  detalle: [
    {
      boletoIds: ['1'],
      descripcion: 'Ingreso',
      cantidad: 1,
      precioUnitario: total,
      descuento: '0.00',
      impuesto: '0.00',
      total,
    },
  ],
  total,
});
const config = {
  environment: 'beta',
  invoiceSeries: 'F999',
  receiptSeries: 'B999',
  localCode: '0000',
  undefinedTax: '',
};
async function fixture(t) {
  const db = await createDatabase({
    databaseDriver: 'pglite',
    dataDirectory: 'memory://',
    databaseSchema: 'comprobantes',
  });
  t.after(() => db.close());
  await db.exec(await readFile(new URL('../sql/001_esquema.sql', import.meta.url), 'utf8'));
  // Replica minima de una tabla que ya existe en Boletos, solo en la BD temporal.
  await db.exec(`CREATE SCHEMA sgvcboletos;
    CREATE TABLE sgvcboletos.t_parametros (
      "PK_parametro" serial PRIMARY KEY, var_identificador varchar(255) NOT NULL,
      var_tipo varchar(255) NOT NULL, var_nombre varchar(255) NOT NULL,
      var_descripcion varchar(255) NOT NULL, int_valor integer NOT NULL,
      tsp_fec_creacion timestamptz, tsp_fec_modificacion timestamptz);`);
  const model = createComprobanteModel(db);
  const service = createComprobanteService(
    model,
    {},
    { issuer, defaultAffectation: 'EXONERADO', boletosSchema: 'sgvcboletos' },
  );
  const addRule = (affectation, rate) => {
    return db.query(
      `INSERT INTO sgvcboletos.t_parametros
      (var_identificador,var_tipo,var_nombre,var_descripcion,int_valor)
      VALUES($1,'comprobantes_igv','TEST','TEST',$2),($3,'comprobantes_igv','TEST','TEST',$4)`,
      [
        'var_igv_afectacion',
        { EXONERADO: 0, GRAVADO: 1, INAFECTO: 2 }[affectation],
        'var_igv_porcentaje',
        rate,
      ],
    );
  };
  return { db, model, service, addRule };
}

test('IGV incluido conserva total y tasa explicita con 118, 12 y montos pequenos, sin mutar entrada', () => {
  for (const [total, base, tax] of [
    ['118.00', '100.00', '18.00'],
    ['12.00', '10.17', '1.83'],
    ['0.03', '0.03', '0.00'],
  ]) {
    const input = purchase(total),
      original = structuredClone(input);
    const payload = compraSchema.parse({ ...desglosarIgvIncluido(input, rule()), emisor: issuer });
    assert.equal(payload.detalle[0].precioUnitario, base);
    assert.equal(payload.detalle[0].impuesto, tax);
    assert.equal(payload.detalle[0].porcentajeIgv, '18.00');
    assert.equal(payload.total, total);
    assert.deepEqual(input, original);
  }
});

test('XML factura/boleta, Resumen Diario y PDF conservan importes y tasas con varios boletos', () => {
  for (const tasa of [600, 1000, 1050, 1800])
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
      input.detalle.push({ ...input.detalle[0], boletoIds: ['2'] });
      input.total = '24.00';
      const payload = { ...desglosarIgvIncluido(input, rule(tasa)), emisor: issuer };
      for (const line of payload.detalle)
        assert.equal(cents(line.precioUnitario) + cents(line.impuesto), cents(line.total));
      const receipt = createSunatRequest(payload, config, {
        numero: '1',
        now: new Date(input.fechaPago),
      });
      assert.ok(receipt.xml.includes(`<cbc:Percent>${(tasa / 100).toFixed(2)}</cbc:Percent>`));
      assert.ok(
        receipt.xml.includes('<cbc:PayableAmount currencyID="PEN">24.00</cbc:PayableAmount>'),
      );
      if (tipo === 'BOLETA')
        assert.ok(
          createSummaryRequest(payload, receipt, '1').xml.includes(
            `<cbc:Percent>${(tasa / 100).toFixed(2)}</cbc:Percent>`,
          ),
        );
      const pdf = renderComprobantePdf({
        payload,
        resultado_emision: {
          serie: receipt.serie,
          numero: '1',
          fechaEmision: input.fechaPago,
          respuestaSunat: { ambiente: 'beta' },
        },
      });
      const totals = Object.fromEntries(pdf.content.totals);
      assert.equal(totals['Importe total'], '24.00');
      assert.equal(cents(totals['Valor venta']) + cents(totals.IGV), 2400n);
    }
});

test('HTTP conserva contrato de Boletos: no admite reglas ni porcentajes enviados por el cliente', async () => {
  const input = purchase();
  assert.equal(compraEntradaSchema.safeParse(input).success, true);
  assert.equal(
    compraEntradaSchema.safeParse({ ...input, configuracionTributaria: rule() }).success,
    false,
  );
  assert.equal(
    compraEntradaSchema.safeParse({
      ...input,
      detalle: [{ ...input.detalle[0], porcentajeIgv: '18.00' }],
    }).success,
    false,
  );
  assert.equal(desglosarIgvIncluido(input, null), input);
  await assert.rejects(
    obtenerReglaTributaria(
      {
        query: async () => {
          throw { code: '42501' };
        },
      },
      issuer.ruc,
      'sgvcboletos',
    ),
    (e) => e.code === 'PARAMETROS_TRIBUTARIOS_SIN_PERMISO' && e.status === 503,
  );
  assert.equal(desglosarIgvIncluido(input, rule(0, 'EXONERADO')).detalle[0].impuesto, '0.00');
  for (const changed of [
    { cantidad: 2 },
    { descuento: '1.00' },
    { impuesto: '1.00' },
    { afectacion: 'GRAVADO' },
  ]) {
    const invalid = purchase();
    Object.assign(invalid.detalle[0], changed);
    assert.throws(
      () => desglosarIgvIncluido(invalid, rule()),
      (e) => e.code === 'IGV_INCLUIDO_INVALIDO',
    );
  }
});

test('parametros fijos se aplican al recibir y cambios posteriores no recalculan compras existentes', async (t) => {
  const f = await fixture(t);
  await f.addRule('EXONERADO', 0);
  const input = purchase('118.00');
  const first = await f.service.receive(input);
  const saved = await f.model.get(first.comprobante.id);
  assert.equal(saved.payload.detalle[0].impuesto, '0.00');
  await f.db.exec(
    "UPDATE sgvcboletos.t_parametros SET int_valor=CASE WHEN var_identificador='var_igv_afectacion' THEN 1 ELSE 1800 END",
  );
  const delayed = purchase('118.00');
  delayed.fechaPago = '2026-01-01T00:00:00Z';
  const second = await f.service.receive(delayed);
  const payload = (await f.model.get(second.comprobante.id)).payload;
  assert.equal(payload.detalle[0].impuesto, '18.00');
  assert.equal(payload.configuracionTributaria.vigenteDesde, undefined);
  assert.equal((await f.service.receive(input)).duplicado, true);
  assert.deepEqual(await f.model.get(saved.id), saved);
  const otherIssuer = { ...issuer, ruc: '20000000002' };
  const otherService = createComprobanteService(
    f.model,
    {},
    { issuer: otherIssuer, defaultAffectation: 'EXONERADO', boletosSchema: 'sgvcboletos' },
  );
  const other = await otherService.receive(purchase('118.00'));
  const otherPayload = (await f.model.get(other.comprobante.id)).payload;
  assert.equal(otherPayload.emisor.ruc, otherIssuer.ruc);
  assert.equal(otherPayload.configuracionTributaria.rucEmisor, otherIssuer.ruc);
  assert.equal(otherPayload.detalle[0].impuesto, '18.00');
});

test('duplicados concurrentes conservan snapshot y hash sin consultar configuracion actual', async (t) => {
  const f = await fixture(t);
  await f.addRule('GRAVADO', 1800);
  const input = purchase();
  const results = await Promise.all(
    Array.from({ length: 4 }, () => f.service.receive(input, 'TEST')),
  );
  assert.equal(results.filter((r) => !r.duplicado).length, 1);
  const saved = await f.model.get(results[0].comprobante.id);
  assert.equal(saved.payload.detalle[0].impuesto, '1.83');
  await f.db.exec('DROP TABLE sgvcboletos.t_parametros');
  const changed = createComprobanteService(f.model, {}, { issuer: null, defaultAffectation: '' });
  assert.equal(
    (await changed.receive({ ...input, eventoId: randomUUID() }, 'TEST')).duplicado,
    true,
  );
  assert.deepEqual(await f.model.get(saved.id), saved);
  const other = purchase('13.00');
  other.compraId = input.compraId;
  await assert.rejects(f.service.receive(other), (e) => e.code === 'CONFLICTO_IDEMPOTENCIA');
  await assert.rejects(
    f.service.receive(purchase()),
    (e) => e.code === 'PARAMETROS_TRIBUTARIOS_NO_INSTALADOS',
  );
});

test('sin reglas conserva fallback; mensajes explicitos historicos conservan importes aunque exista regla', async (t) => {
  const f = await fixture(t);
  const input = purchase();
  const first = await f.service.receive(input);
  const historical = await f.model.get(first.comprobante.id);
  assert.equal(historical.payload.detalle[0].afectacion, 'EXONERADO');
  assert.equal(historical.payload.configuracionTributaria, undefined);
  await f.addRule('GRAVADO', 1800);
  assert.equal((await f.service.receive(input)).duplicado, true);
  assert.deepEqual(await f.model.get(historical.id), historical);
  const legacy = purchase();
  legacy.emisor = issuer;
  legacy.detalle[0].afectacion = 'INAFECTO';
  const received = await f.service.receive(legacy);
  assert.deepEqual((await f.model.get(received.comprobante.id)).payload, legacy);
});

test('INSERT directo agrega exactamente dos parametros sin crear objetos', async (t) => {
  const f = await fixture(t);
  const template = await readFile(
    new URL('../sql/004_parametros_tributarios.sql', import.meta.url),
    'utf8',
  );
  const sql = template;
  const objects = () =>
    f.db.query(
      "SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('comprobantes','sgvcboletos') ORDER BY 1,2",
    );
  const before = await objects();
  await f.db.exec(sql);
  assert.deepEqual(await objects(), before);
  assert.equal(
    (await f.db.query('SELECT count(*)::int AS n FROM sgvcboletos.t_parametros'))[0].n,
    2,
  );
  const baseline = await obtenerReglaTributaria(f.db, issuer.ruc, 'sgvcboletos');
  assert.equal(baseline.afectacion, 'EXONERADO');
  assert.equal(baseline.tasaCentesimas, 0);
});

test('parametros incompletos, duplicados o incompatibles fallan antes de guardar la compra', async (t) => {
  const f = await fixture(t);
  for (const [affectation, rate, mode] of [
    ['GRAVADO', 0, 'normal'],
    ['EXONERADO', 1800, 'normal'],
    ['GRAVADO', 10001, 'normal'],
    ['GRAVADO', 1800, 'duplicado'],
    ['GRAVADO', 1800, 'incompleto'],
  ]) {
    await f.db.exec('DELETE FROM sgvcboletos.t_parametros');
    await f.addRule(affectation, rate);
    if (mode === 'duplicado') await f.addRule(affectation, rate);
    if (mode === 'incompleto')
      await f.db.exec(
        "DELETE FROM sgvcboletos.t_parametros WHERE var_identificador='var_igv_porcentaje'",
      );
    await assert.rejects(
      f.service.receive(purchase()),
      (e) => e.code === 'PARAMETROS_TRIBUTARIOS_INVALIDOS',
    );
  }
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM t_comprobante'))[0].n, 0);
});

test('esquema opcional seguro y configurable; vacio conserva flujo anterior sin consultar Boletos', async (t) => {
  assert.equal(validateBoletosSchema('sgvcboletos'), 'sgvcboletos');
  assert.equal(validateBoletosSchema('boletos_test'), 'boletos_test');
  for (const invalid of [
    'public',
    'information_schema',
    'pg_catalog',
    'a.b',
    'sgvcboletos; DROP TABLE x',
  ])
    assert.throws(() => validateBoletosSchema(invalid), /BOLETOS_DB_SCHEMA/);
  assert.equal(
    await obtenerReglaTributaria(
      {
        query: () => {
          throw Error('No consultar');
        },
      },
      issuer.ruc,
      '',
    ),
    null,
  );
  const f = await fixture(t);
  await f.addRule('GRAVADO', 1800);
  await f.db.exec('ALTER SCHEMA sgvcboletos RENAME TO boletos_test');
  const service = createComprobanteService(
    f.model,
    {},
    { issuer, defaultAffectation: 'EXONERADO', boletosSchema: 'boletos_test' },
  );
  const received = await service.receive(purchase());
  assert.equal((await f.model.get(received.comprobante.id)).payload.detalle[0].impuesto, '1.83');
});
