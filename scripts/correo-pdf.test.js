import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCorreoService } from '../src/services/correo.service.js';

for (const type of ['FACTURA', 'BOLETA']) {
  const detail = () => ({
    comprador: { nombre: 'PRUEBA', correo: 'test@example.invalid' },
    tipoComprobante: type,
    serie: type === 'FACTURA' ? 'F999' : 'B999',
    numero: '1',
    documentos: [
      { tipo: 'XML', contenido: Buffer.from('XML TEST') },
      { tipo: 'PDF', contenido: Buffer.from('%PDF-TEST') },
      { tipo: 'CDR', contenido: Buffer.from('CDR TEST') },
    ],
  });
  test(`${type}: SMTP adjunta unicamente el PDF y conserva documentos de origen`, async () => {
    let sent;
    const service = createCorreoService(
      {
        mode: 'smtp',
        smtp: {
          host: 'smtp.example.invalid',
          port: 587,
          secure: false,
          user: 'test',
          pass: 'test',
          from: 'test@example.invalid',
        },
      },
      {
        createTransport: () => ({
          sendMail: async (message) => {
            sent = message;
          },
        }),
      },
    );
    const original = detail();
    assert.equal(await service.send({ id: 'TEST' }, original), 'ENVIADO');
    assert.equal(sent.to, original.comprador.correo);
    assert.equal(sent.attachments.length, 1);
    assert.deepEqual(sent.attachments[0], {
      filename: `${type.toLowerCase()}-${original.serie}-1.pdf`,
      content: original.documentos[1].contenido,
      contentType: 'application/pdf',
    });
    assert.deepEqual(
      original.documentos.map((d) => d.tipo),
      ['XML', 'PDF', 'CDR'],
    );
  });
  test(`${type}: captura local refleja solo PDF sin enviar mensajes`, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'correo-solo-pdf-'));
    try {
      const service = createCorreoService(
        { mode: 'capture', directory },
        {
          createTransport: () => {
            throw Error('No debe enviar');
          },
        },
      );
      assert.equal(await service.send({ id: 'TEST' }, detail()), 'CAPTURADO_PRUEBA');
      const capture = JSON.parse(await readFile(join(directory, 'TEST.json'), 'utf8'));
      assert.deepEqual(capture.documentos, [
        { tipo: 'PDF', bytes: Buffer.byteLength('%PDF-TEST') },
      ]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}
