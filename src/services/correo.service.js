import { mkdir, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import nodemailer from 'nodemailer';

const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );

/** Envia el comprobante por SMTP o lo captura localmente para desarrollo y pruebas. */
export function createCorreoService(config, { createTransport = nodemailer.createTransport } = {}) {
  const { mode, directory, smtp = {} } = config;
  let transporter;

  function validateSmtp() {
    const required = [
      ['SMTP_HOST', smtp.host],
      ['SMTP_USER', smtp.user],
      ['SMTP_PASS', smtp.pass],
      ['SMTP_FROM', smtp.from],
    ];
    const missing = required.filter(([, value]) => !value).map(([name]) => name);
    if (!missing.length) return;

    const error = new Error(`Falta configurar ${missing.join(', ')} para MAIL_MODE=smtp.`);
    error.code = 'SMTP_CONFIG_INCOMPLETA';
    throw error;
  }

  function getTransporter() {
    validateSmtp();
    transporter ??= createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: { user: smtp.user, pass: smtp.pass },
    });
    return transporter;
  }

  function message(detail) {
    const documentNumber = `${detail.serie}-${detail.numero}`;
    const type = detail.tipoComprobante.toLowerCase();
    const attachments = detail.documentos
      .filter((document) => document.tipo === 'PDF')
      .map((document) => ({
        filename: `${type}-${documentNumber}.${document.tipo.toLowerCase()}`,
        content: document.contenido,
        contentType: 'application/pdf',
      }));
    return {
      to: detail.comprador.correo,
      subject: `${detail.tipoComprobante} electronica ${documentNumber}`,
      text: `Hola ${detail.comprador.nombre}. Adjuntamos su ${type} electronica ${documentNumber}.`,
      html: `<p>Hola ${escapeHtml(detail.comprador.nombre)}.</p><p>Adjuntamos su ${escapeHtml(type)} electronica <strong>${escapeHtml(documentNumber)}</strong>.</p>`,
      attachments,
    };
  }

  return {
    async verify() {
      if (mode === 'capture') return 'CAPTURA_LOCAL';
      await getTransporter().verify();
      return 'SMTP_VERIFICADO';
    },
    async send(job, detail) {
      // FASE 5/6, entrega de correo independiente de la emision fiscal.
      // LLAMADO POR: entrega.service.js -> process(), cuando el trabajo es tipo CORREO.
      // HACE: captura un JSON en modo capture o envia solo PDF en modo smtp.
      // CONTINUA EN: entrega.model.js -> complete(), con el estado devuelto.
      const mail = message(detail);
      if (mode === 'capture') {
        await mkdir(directory, { recursive: true });
        const path = join(directory, `${job.id}.json`);
        const content = {
          idEntrega: job.id,
          modo: 'CAPTURADO_PRUEBA',
          destinatario: mail.to,
          asunto: mail.subject,
          mensaje: 'El adaptador de correo captura la entrega localmente; no se envio correo real.',
          documentos: mail.attachments.map((attachment) => ({
            tipo: 'PDF',
            bytes: attachment.content.length,
          })),
        };
        await writeFile(`${path}.tmp`, JSON.stringify(content, null, 2));
        await rename(`${path}.tmp`, path);
        return 'CAPTURADO_PRUEBA';
      }

      await getTransporter().sendMail({ from: smtp.from, ...mail });
      return 'ENVIADO';
    },
  };
}
