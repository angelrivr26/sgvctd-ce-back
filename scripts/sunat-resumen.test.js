import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { zipSync, unzipSync } from 'fflate';
import { SignedXml } from 'xml-crypto';
import { createDatabase } from '../src/database/database.js';
import { createComprobanteModel } from '../src/models/comprobante.model.js';
import { createSunatModel } from '../src/models/sunat.model.js';
import { createSunatResumenModel } from '../src/models/sunat-resumen.model.js';
import { createSunatProvider } from '../src/services/sunat.service.js';
import { createSunatRequest } from '../src/services/sunat-documento.service.js';
import { createSummaryRequest } from '../src/services/sunat-resumen-documento.service.js';
import { parseSummaryStatus, parseSummaryTicket } from '../src/services/sunat-resumen.service.js';
import { createProcesamientoService } from '../src/services/procesamiento.service.js';
import { createDocumentosService } from '../src/services/documentos.service.js';
import { validateEmissionResult } from '../src/validators/resultado-emision.validator.js';
import { parseXml, uniqueElement } from '../src/utils/xml.js';

// Todo es ficticio y aislado: ninguna prueba lee .env ni conecta a SUNAT/BD compartida.
const action = (options) => options.headers.SOAPAction.replaceAll(String.fromCharCode(34), '');
const config = {
  environment: 'production',
  endpoint: 'https://sunat.example.invalid/billService',
  timeoutMs: 1000,
  username: '20000000001PRUEBAS',
  password: 'solo-prueba',
  invoiceSeries: 'F999',
  receiptSeries: 'B999',
  localCode: '0000',
  undefinedTax: '',
};
const payload = (overrides = {}) => ({
  eventoId: randomUUID(),
  origen: 'BOLETOS',
  compraId: randomUUID(),
  estadoPago: 'PAGADO',
  modalidad: 'NORMAL',
  tipoComprobante: 'BOLETA',
  fechaPago: '2026-12-15T15:00:00.000Z',
  moneda: 'PEN',
  emisor: { ruc: '20000000001', razonSocial: 'EMISOR FICTICIO & PRUEBA', direccion: 'Lima' },
  comprador: {
    tipoDocumento: 'DNI',
    numeroDocumento: '00000001',
    nombre: 'PRUEBA',
    correo: 'test@example.invalid',
  },
  detalle: [
    {
      boletoIds: ['test'],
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
  ...overrides,
});
const envelope = (body) =>
  `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>${body}</s:Body></s:Envelope>`;
const ticketSoap = envelope('<sendSummaryResponse><ticket>TEST-123</ticket></sendSummaryResponse>');
const processingSoap = envelope(
  '<getStatusResponse><status><statusCode>98</statusCode></status></getStatusResponse>',
);
const fault = envelope(
  '<s:Fault><faultcode>Client.0111</faultcode><faultstring>Sin permiso de prueba</faultstring></s:Fault>',
);
function cdr(reference, file, code = '0') {
  const xml = `<ApplicationResponse xmlns="urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"><cac:DocumentResponse><cac:Response><cbc:ReferenceID>${reference}</cbc:ReferenceID><cbc:ResponseCode>${code}</cbc:ResponseCode><cbc:Description>Respuesta de prueba</cbc:Description></cac:Response></cac:DocumentResponse></ApplicationResponse>`;
  return Buffer.from(zipSync({ [`R-${file}.xml`]: Buffer.from(xml) })).toString('base64');
}
function statusSoap(summary, code = '0') {
  return envelope(
    `<getStatusResponse><status><statusCode>${code === '0' ? '0' : '99'}</statusCode><content>${cdr(summary.referencia, summary.nombreArchivo, code)}</content></status></getStatusResponse>`,
  );
}
let directory, certificate;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'sunat-resumen-test-'));
  const openssl =
    process.platform === 'win32' && existsSync('C:/Program Files/Git/usr/bin/openssl.exe')
      ? 'C:/Program Files/Git/usr/bin/openssl.exe'
      : 'openssl';
  execFileSync(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-sha256',
      '-days',
      '1',
      '-keyout',
      join(directory, 'key.pem'),
      '-out',
      join(directory, 'cert.pem'),
      '-subj',
      '/CN=SOLO PRUEBA SIN VALIDEZ',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  certificate = {
    privateKey: await readFile(join(directory, 'key.pem'), 'utf8'),
    certificate: await readFile(join(directory, 'cert.pem'), 'utf8'),
  };
});
after(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function fixture(t, fetchImpl, overrides = {}) {
  const db = await createDatabase({
    databaseDriver: 'pglite',
    dataDirectory: 'memory://',
    databaseSchema: 'comprobantes',
  });
  t.after(() => db.close());
  await db.exec(await readFile(new URL('../sql/001_esquema.sql', import.meta.url), 'utf8'));
  const model = createComprobanteModel(db);
  const data = payload(overrides);
  const { record } = await model.receive(data, 'TEST');
  const provider = createSunatProvider(db, config, {
    fetchImpl,
    credentials: async () => certificate,
  });
  return { db, model, data, record, provider, journal: createSunatModel(db) };
}
const readSummary = async (journal, id) => (await journal.get(id)).solicitud.resumen;

test('resumen usa fecha Lima, comprador, impuestos recibidos y una linea; factura no es admitida', () => {
  for (const [affectation, tax, total, instruction] of [
    ['GRAVADO', '1.80', '11.80', '01'],
    ['EXONERADO', '0.00', '10.00', '02'],
    ['INAFECTO', '0.00', '10.00', '03'],
  ]) {
    const data = payload();
    data.detalle[0] = { ...data.detalle[0], afectacion: affectation, impuesto: tax, total };
    data.total = total;
    const receipt = createSunatRequest(data, config, {
      numero: '1',
      now: new Date('2026-12-16T03:00:00Z'),
    });
    const summary = createSummaryRequest(data, receipt, '99999');
    assert.equal(summary.referencia, 'RC-20261215-99999');
    assert.match(summary.xml, /<cbc:CustomerAssignedAccountID>00000001/);
    assert.match(
      summary.xml,
      new RegExp(
        `<cbc:PaidAmount currencyID="PEN">10.00</cbc:PaidAmount><cbc:InstructionID>${instruction}`,
      ),
    );
    assert.match(summary.xml, /<cbc:RegistrationName>EMISOR FICTICIO &amp; PRUEBA/);
    assert.equal(
      parseXml(summary.xml).getElementsByTagNameNS('*', 'SummaryDocumentsLine').length,
      1,
    );
    assert.throws(() => createSummaryRequest(data, { ...receipt, tipo: 'FACTURA' }, '1'), /boleta/);
    assert.throws(() => createSummaryRequest(data, receipt, '100000'), /fuera de rango/);
  }
});

test('boleta envia sendSummary una vez, guarda ticket, espera sin agotar intentos y recupera CDR sin reenviar', async (t) => {
  const calls = [];
  let f;
  const fetchImpl = async (_url, options) => {
    calls.push(action(options));
    assert.equal(
      options.headers.SOAPAction,
      String.fromCharCode(34) + action(options) + String.fromCharCode(34),
    );
    if (action(options) === 'urn:sendSummary') {
      const body = parseXml(options.body);
      const file = uniqueElement(body, '*', 'fileName').textContent;
      const encoded = uniqueElement(body, '*', 'contentFile').textContent;
      const entries = unzipSync(Buffer.from(encoded, 'base64'));
      assert.deepEqual(Object.keys(entries), [file.replace(/zip$/, 'xml')]);
      const xml = Buffer.from(Object.values(entries)[0]).toString();
      const verifier = new SignedXml({
        publicCert: certificate.certificate,
        getCertFromKeyInfo: () => null,
      });
      verifier.loadSignature(
        uniqueElement(parseXml(xml), 'http://www.w3.org/2000/09/xmldsig#', 'Signature'),
      );
      assert.equal(verifier.checkSignature(xml), true);
      return new Response(ticketSoap);
    }
    assert.equal(uniqueElement(parseXml(options.body), '*', 'ticket').textContent, 'TEST-123');
    return new Response(
      calls.length === 2 ? processingSoap : statusSoap(await readSummary(f.journal, f.record.id)),
    );
  };
  f = await fixture(t, fetchImpl);
  const first = await f.provider.solicitarEmision(f.data, f.record.id);
  assert.deepEqual(first, { estado: 'PENDIENTE', esperaCapacidad: true });
  let row = await f.journal.get(f.record.id);
  assert.equal(row.solicitud.resumen.ticket, 'TEST-123');
  assert.equal(row.respuesta_soap, ticketSoap);
  assert.equal(row.solicitud.resumen.resultado, undefined);
  // Proveedor reconstruido: simula reinicio del proceso.
  const restarted = createSunatProvider(f.db, config, {
    fetchImpl,
    credentials: async () => {
      throw new Error('No debe volver a firmar');
    },
  });
  const accepted = await restarted.consultarResultado(f.record.id);
  validateEmissionResult(accepted, f.record.id);
  assert.equal(accepted.serie, 'B999');
  assert.match(accepted.documentos.find((d) => d.tipo === 'XML').contenido, /<Invoice /);
  assert.match(accepted.documentos.find((d) => d.tipo === 'CDR').contenido, /RC-/);
  assert.deepEqual(await restarted.solicitarEmision(f.data, f.record.id), accepted);
  assert.deepEqual(calls, ['urn:sendSummary', 'urn:getStatus', 'urn:getStatus']);
  row = await f.journal.get(f.record.id);
  assert.equal(row.numero, 1);
});

test('flujo completo boleta: 98 difiere aun con maxAttempts=1; luego PDF/XML/CDR y entregas', async (t) => {
  let count = 0,
    f;
  f = await fixture(t, async (_url, options) => {
    if (action(options) === 'urn:sendSummary') return new Response(ticketSoap);
    count++;
    return new Response(
      count === 1 ? processingSoap : statusSoap(await readSummary(f.journal, f.record.id)),
    );
  });
  const docs = createDocumentosService(join(directory, randomUUID()), {
    pdfRenderer: async () => Buffer.from('%PDF-1.4\nSOLO TEST'),
    logger: { info() {}, error() {} },
  });
  const processing = createProcesamientoService({
    model: f.model,
    provider: f.provider,
    documentos: docs,
    config: { maxAttempts: 1 },
    logger: { info() {}, error() {} },
  });
  await processing.process((await f.model.claim(1, 60))[0]);
  let record = await f.model.get(f.record.id);
  assert.equal(record.estado, 'PENDIENTE');
  assert.equal(record.intentos, 0);
  await f.db.query(
    'UPDATE t_comprobante SET "tsp_fec_proximo_intento"=$2 WHERE "PK_comprobante"=$1 RETURNING "PK_comprobante"',
    [record.id, '2000-01-01T00:00:00Z'],
  );
  await processing.process((await f.model.claim(1, 60))[0]);
  record = await f.model.get(record.id);
  assert.equal(record.estado, 'PROCESADO');
  assert.equal(record.estado_fiscal, 'ACEPTADO');
  assert.equal(record.estado_documentos, 'DISPONIBLES');
  const detail = await f.model.detail(record.id);
  assert.deepEqual(detail.documents.map((d) => d.tipo).sort(), ['CDR', 'PDF', 'XML']);
  assert.equal(detail.deliveries.length, 2);
});

test('factura conserva sendBill, CDR individual y lectura idempotente sin sendSummary', async (t) => {
  const calls = [];
  let f;
  f = await fixture(
    t,
    async (_url, options) => {
      calls.push(action(options));
      const request = (await f.journal.get(f.record.id)).solicitud;
      return new Response(
        envelope(
          `<sendBillResponse><applicationResponse>${cdr(request.referencia, request.nombreArchivo)}</applicationResponse></sendBillResponse>`,
        ),
      );
    },
    {
      tipoComprobante: 'FACTURA',
      comprador: {
        tipoDocumento: 'RUC',
        numeroDocumento: '20000000002',
        nombre: 'COMPRADOR TEST',
        direccion: 'Lima',
        correo: 'test@example.invalid',
      },
    },
  );
  const result = await f.provider.solicitarEmision(f.data, f.record.id);
  validateEmissionResult(result, f.record.id);
  assert.equal(result.serie, 'F999');
  assert.equal((await f.journal.get(f.record.id)).solicitud.resumen, undefined);
  assert.deepEqual(await f.provider.consultarResultado(f.record.id), result);
  assert.deepEqual(calls, ['urn:sendBill']);
  assert.equal(
    (await f.db.query('SELECT count(*)::int AS n FROM t_sunat_resumen_contador'))[0].n,
    0,
  );
});

test('resumen rechazado guarda CDR y no reenvia en reintentos', async (t) => {
  let sends = 0,
    f;
  f = await fixture(t, async (_url, options) => {
    if (action(options) === 'urn:sendSummary') {
      sends++;
      return new Response(ticketSoap);
    }
    return new Response(statusSoap(await readSummary(f.journal, f.record.id), '2335'));
  });
  const result = await f.provider.solicitarEmision(f.data, f.record.id);
  validateEmissionResult(result, f.record.id, 'RECHAZADO');
  assert.equal(result.estadoFiscal, 'RECHAZADO');
  assert.deepEqual(await f.provider.solicitarEmision(f.data, f.record.id), result);
  assert.equal(sends, 1);
});

test('timeout al enviar resumen queda incierto y no reenvia ni usa getStatusCdr', async (t) => {
  let calls = 0;
  const f = await fixture(t, async () => {
    calls++;
    throw new Error('timeout ficticio');
  });
  await assert.rejects(f.provider.solicitarEmision(f.data, f.record.id), /incierto/);
  await assert.rejects(f.provider.consultarResultado(f.record.id), /Conciliar/);
  await assert.rejects(f.provider.solicitarEmision(f.data, f.record.id), /Conciliar/);
  assert.equal(calls, 1);
  assert.equal((await f.journal.get(f.record.id)).estado, 'ENVIO_INICIADO');
});

test('fallo de consulta conserva ticket y XML; siguiente intento solo consulta getStatus', async (t) => {
  const calls = [];
  let f;
  f = await fixture(t, async (_url, options) => {
    calls.push(action(options));
    if (calls.length === 1) return new Response(ticketSoap);
    if (calls.length === 2) throw new Error('fallo red prueba');
    return new Response(statusSoap(await readSummary(f.journal, f.record.id)));
  });
  await assert.rejects(f.provider.solicitarEmision(f.data, f.record.id), /mismo ticket/);
  const before = await f.journal.get(f.record.id);
  const result = await f.provider.consultarResultado(f.record.id);
  validateEmissionResult(result, f.record.id);
  assert.equal((await f.journal.get(f.record.id)).solicitud.xml, before.solicitud.xml);
  assert.deepEqual(calls, ['urn:sendSummary', 'urn:getStatus', 'urn:getStatus']);
});

test('SOAP Fault y respuesta sin ticket no acreditan aceptacion ni habilitan reenvio', async (t) => {
  for (const soap of [fault, envelope('<sendSummaryResponse/>')]) {
    let calls = 0;
    const f = await fixture(t, async () => {
      calls++;
      return new Response(soap, { status: soap === fault ? 500 : 200 });
    });
    await assert.rejects(
      f.provider.solicitarEmision(f.data, f.record.id),
      /excepcion|ticket valido/,
    );
    await assert.rejects(f.provider.consultarResultado(f.record.id), /excepcion|ticket valido/);
    assert.equal(calls, 1);
    assert.equal((await f.journal.get(f.record.id)).respuesta_soap, soap);
  }
});

test('CDR ajena, ZIP incorrecto, contradiccion y estados desconocidos no se aceptan', () => {
  const summary = { referencia: 'RC-20261215-1', nombreArchivo: '20000000001-RC-20261215-1' };
  const correct = statusSoap(summary);
  assert.equal(parseSummaryStatus(processingSoap, 200, summary), null);
  assert.equal(parseSummaryStatus(correct, 200, summary).aceptado, true);
  assert.throws(
    () => parseSummaryStatus(statusSoap({ ...summary, referencia: 'RC-20261215-2' }), 200, summary),
    /no corresponde/,
  );
  assert.throws(
    () => parseSummaryStatus(statusSoap({ ...summary, nombreArchivo: 'otro' }), 200, summary),
    /no corresponde/,
  );
  assert.throws(
    () => parseSummaryStatus(correct.replace('<statusCode>0', '<statusCode>99'), 200, summary),
    /contradice/,
  );
  assert.throws(
    () => parseSummaryStatus(correct.replace('<statusCode>0', '<statusCode>77'), 200, summary),
    /no reconocido/,
  );
  assert.throws(
    () => parseSummaryTicket(ticketSoap.replace('TEST-123', '&lt;INVALIDO&gt;'), 200),
    /invalido/,
  );
});

test('contador propio es atomico, se separa por RUC, fecha y ambiente; migracion es repetible', async (t) => {
  const f = await fixture(t, () => {
    throw new Error('Sin red');
  });
  const journal = createSunatResumenModel(f.db);
  const migration = await readFile(
    new URL('../sql/003_resumen_diario.sql', import.meta.url),
    'utf8',
  );
  await f.db.exec(migration);
  const numbers = await Promise.all(
    Array.from({ length: 8 }, () => journal.nextNumber('beta', '20000000001', '2026-12-15')),
  );
  assert.equal(new Set(numbers).size, 8);
  await f.db.exec(migration);
  assert.equal(await journal.nextNumber('beta', '20000000001', '2026-12-15'), '9');
  assert.equal(await journal.nextNumber('production', '20000000001', '2026-12-15'), '1');
  assert.equal(await journal.nextNumber('beta', '20000000001', '2026-12-16'), '1');
  assert.equal(await journal.nextNumber('beta', '20000000002', '2026-12-15'), '1');
  const sequence = (
    await f.db.query('SELECT last_value,is_called FROM t_sunat_envio_int_numero_seq')
  )[0];
  assert.equal(sequence.is_called, false);
});

test('sin serie de boleta o ambiente distinto no envia; CAS conserva resultado final', async (t) => {
  let f;
  f = await fixture(t, async (_url, options) =>
    action(options) === 'urn:sendSummary'
      ? new Response(ticketSoap)
      : new Response(statusSoap(await readSummary(f.journal, f.record.id))),
  );
  const noSeries = createSunatProvider(
    f.db,
    { ...config, receiptSeries: '' },
    {
      fetchImpl: () => {
        throw new Error('No debe enviar');
      },
      credentials: async () => certificate,
    },
  );
  await assert.rejects(noSeries.solicitarEmision(f.data, f.record.id), /SUNAT_SERIE_BOLETA/);
  await f.provider.solicitarEmision(f.data, f.record.id);
  const journal = createSunatResumenModel(f.db);
  assert.equal(
    await journal.saveStatus(f.record.id, 'TEST-123', {
      text: 'respuesta tardia',
      httpStatus: 200,
    }),
    false,
  );
  const wrongEnvironment = createSunatProvider(
    f.db,
    { ...config, environment: 'beta' },
    {
      fetchImpl: () => {
        throw new Error('No debe enviar');
      },
    },
  );
  await assert.rejects(wrongEnvironment.consultarResultado(f.record.id), /restaure ese ambiente/);
});

test('dos solicitudes concurrentes conservan un solo resumen enviado y el mismo numero', async (t) => {
  let sends = 0,
    f;
  f = await fixture(t, async (_url, options) => {
    if (action(options) === 'urn:sendSummary') {
      sends++;
      return new Response(ticketSoap);
    }
    return new Response(statusSoap(await readSummary(f.journal, f.record.id)));
  });
  await Promise.all([
    f.provider.solicitarEmision(f.data, f.record.id),
    f.provider.solicitarEmision(f.data, f.record.id),
  ]);
  const row = await f.journal.get(f.record.id);
  const result = await f.provider.consultarResultado(f.record.id);
  assert.equal(sends, 1);
  assert.equal(result.numero, String(row.numero));
  assert.equal(result.estado, 'COMPLETADO');
  const audits = await f.db.query(
    'SELECT "var_accion" FROM t_auditoria WHERE "FK_comprobante"=$1',
    [f.record.id],
  );
  assert.equal(audits.filter((r) => r.var_accion === 'RESUMEN_TICKET_RECIBIDO').length, 1);
  assert.equal(audits.filter((r) => r.var_accion === 'RESUMEN_CDR_RECIBIDA').length, 1);
});

test('reintento manual tras HTTP 401 de consulta usa el ticket persistido y nunca reemite', async (t) => {
  let denied = true,
    sends = 0,
    f;
  f = await fixture(t, async (_url, options) => {
    if (action(options) === 'urn:sendSummary') {
      sends++;
      return new Response(ticketSoap);
    }
    return denied
      ? new Response('<html>401 Authorization Required</html>', { status: 401 })
      : new Response(statusSoap(await readSummary(f.journal, f.record.id)));
  });
  const processing = createProcesamientoService({
    model: f.model,
    provider: f.provider,
    documentos: {},
    config: { maxAttempts: 1 },
    logger: { info() {}, error() {} },
  });
  await processing.process((await f.model.claim(1, 60))[0]);
  assert.equal((await f.model.get(f.record.id)).estado, 'REQUIERE_ATENCION');
  const saved = await f.journal.get(f.record.id);
  assert.equal(saved.solicitud.resumen.ticket, 'TEST-123');
  assert.equal(saved.solicitud.resumen.ultimaConsulta.httpStatus, 401);
  await f.model.retry(f.record.id, 'TEST_MANUAL');
  denied = false;
  validateEmissionResult(await f.provider.consultarResultado(f.record.id), f.record.id);
  assert.equal(sends, 1);
});

test('factura incierta sigue recuperando CDR individual con getStatusCdr', async (t) => {
  const calls = [];
  let f;
  f = await fixture(
    t,
    async (_url, options) => {
      calls.push(action(options));
      if (action(options) === 'urn:sendBill') throw new Error('respuesta perdida ficticia');
      assert.equal(action(options), 'urn:getStatusCdr');
      const request = (await f.journal.get(f.record.id)).solicitud;
      return new Response(
        envelope(
          `<getStatusCdrResponse><statusCdr><statusCode>0004</statusCode><content>${cdr(request.referencia, request.nombreArchivo)}</content></statusCdr></getStatusCdrResponse>`,
        ),
      );
    },
    {
      tipoComprobante: 'FACTURA',
      comprador: {
        tipoDocumento: 'RUC',
        numeroDocumento: '20000000002',
        nombre: 'TEST',
        direccion: 'Lima',
        correo: 'test@example.invalid',
      },
    },
  );
  validateEmissionResult(await f.provider.solicitarEmision(f.data, f.record.id), f.record.id);
  assert.deepEqual(calls, ['urn:sendBill', 'urn:getStatusCdr']);
});
