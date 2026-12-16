import { zipSync } from 'fflate';
import { createSunatResumenModel } from '../models/sunat-resumen.model.js';
import { ProviderError } from '../utils/errors.js';
import { parseXml, uniqueElement, escapeXml as x } from '../utils/xml.js';
import { createSunatRequest, signUblXml, signSummaryXml } from './sunat-documento.service.js';
import { createSummaryRequest, summaryNamespace } from './sunat-resumen-documento.service.js';
import { soapEnvelope, readResponse, parseSunatResponse } from './sunat.service.js';

const soapNS = 'http://schemas.xmlsoap.org/soap/envelope/';
const pending = () => ({ estado: 'PENDIENTE', esperaCapacidad: true });
const stop = (message, uncertain = false) =>
  new ProviderError(message, { uncertain, retryable: false });

function responseBody(text, status) {
  const document = parseXml(text, 4_000_000);
  if (
    document.documentElement.localName !== 'Envelope' ||
    document.documentElement.namespaceURI !== soapNS
  )
    throw new Error('SUNAT no devolvio el sobre SOAP esperado.');
  const body = uniqueElement(document, soapNS, 'Body');
  if (body.getElementsByTagNameNS(soapNS, 'Fault').length) {
    const fault = parseSunatResponse(text, status);
    throw stop(`SUNAT devolvio una excepcion: ${fault.descripcion}`);
  }
  if (status < 200 || status >= 300) throw new Error(`SUNAT respondio HTTP ${status}.`);
  return body;
}

/** Unicamente transporte asincrono de boletas; nunca utiliza sendBill. */
export function createSunatResumenTransport({ config, fetchImpl = fetch }) {
  const post = async (action, body) => {
    const response = await fetchImpl(config.endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(config.timeoutMs),
      // Formato del encabezado SOAPAction para SOAP 1.1: URI entre comillas.
      headers: { 'content-type': 'text/xml; charset=utf-8', SOAPAction: `"urn:${action}"` },
      body: soapEnvelope(config, body),
    });
    return { text: await readResponse(response), httpStatus: response.status };
  };
  return {
    zip(request) {
      if (!/^\d{11}-RC-\d{8}-[1-9]\d{0,4}$/.test(request.nombreArchivo))
        throw new Error('Nombre del resumen SUNAT invalido.');
      const document = parseXml(request.xml);
      if (
        document.documentElement.localName !== 'SummaryDocuments' ||
        document.documentElement.namespaceURI !== summaryNamespace
      )
        throw new Error('Se requiere SummaryDocuments.');
      uniqueElement(document, 'http://www.w3.org/2000/09/xmldsig#', 'Signature');
      return Buffer.from(
        zipSync({ [`${request.nombreArchivo}.xml`]: new Uint8Array(Buffer.from(request.xml)) }),
      );
    },
    send(request, zip) {
      return post(
        'sendSummary',
        `<ser:sendSummary><fileName>${x(request.nombreArchivo)}.zip</fileName><contentFile>${zip.toString('base64')}</contentFile></ser:sendSummary>`,
      );
    },
    status(ticket) {
      if (!/^[A-Za-z0-9-]{1,100}$/.test(ticket)) throw new Error('Ticket SUNAT invalido.');
      return post('getStatus', `<ser:getStatus><ticket>${x(ticket)}</ticket></ser:getStatus>`);
    },
  };
}

export function parseSummaryTicket(text, status) {
  const body = responseBody(text, status);
  const ticket = uniqueElement(
    uniqueElement(body, '*', 'sendSummaryResponse'),
    '*',
    'ticket',
  ).textContent.trim();
  if (!/^[A-Za-z0-9-]{1,100}$/.test(ticket)) throw new Error('SUNAT devolvio un ticket invalido.');
  return ticket;
}

export function parseSummaryStatus(text, status, summary) {
  const body = responseBody(text, status);
  const result = uniqueElement(uniqueElement(body, '*', 'getStatusResponse'), '*', 'status');
  const code = uniqueElement(result, '*', 'statusCode').textContent.trim();
  if (code === '98') return null;
  if (!['0', '99'].includes(code))
    throw new Error(`Estado de ticket SUNAT no reconocido: ${code}.`);
  const content = uniqueElement(result, '*', 'content').textContent.replace(/\s/g, '');
  // Reutiliza todas las validaciones de ZIP, limites, nombre y referencia de CDR.
  const soap = `<s:Envelope xmlns:s="${soapNS}"><s:Body><applicationResponse>${x(content)}</applicationResponse></s:Body></s:Envelope>`;
  const parsed = parseSunatResponse(soap, 200, summary.referencia, summary.nombreArchivo);
  if ((code === '0') !== parsed.aceptado)
    throw new Error('El estado del ticket contradice la CDR del resumen.');
  return parsed;
}

export function createSunatResumenProvider({ database, config, fetchImpl, credentials, model }) {
  const journal = createSunatResumenModel(database);
  const transport = createSunatResumenTransport({ config, fetchImpl });
  function validate(row) {
    if (row.ambiente !== config.environment)
      throw stop(
        `La operacion pertenece a SUNAT ${row.ambiente}; restaure ese ambiente para continuar.`,
        true,
      );
    if (config.issuer && row.solicitud.ruc !== config.issuer.ruc)
      throw stop('El RUC del resumen preparado no coincide con SUNAT_EMISOR_RUC.', true);
  }
  function result(row, parsed, date) {
    const request = row.solicitud;
    return {
      estado: parsed.aceptado ? 'COMPLETADO' : 'RECHAZADO',
      estadoFiscal: parsed.estado,
      simulado: false,
      operacionId: row.comprobante_id,
      serie: request.serie,
      numero: request.numero,
      fechaEmision: request.fechaEmision,
      perfilTributario: request.perfilTributario,
      respuestaSunat: {
        ambiente: row.ambiente,
        codigo: parsed.codigo.slice(0, 20),
        descripcion: parsed.descripcion.slice(0, 2000),
        fechaRespuesta: date,
        observaciones: parsed.observaciones,
      },
      documentos: [
        { tipo: 'XML', contenido: request.xml },
        { tipo: 'CDR', contenido: parsed.cdrXml },
      ],
    };
  }
  async function consultarResultado(row, id) {
    validate(row);
    if (row.estado === 'PREPARADO') return null;
    if (row.estado === 'ENVIO_INICIADO')
      throw stop(
        'El envio del Resumen Diario quedo incierto y no hay ticket persistido. Conciliar con SUNAT; no reenviar automaticamente.',
        true,
      );
    const summary = row.solicitud.resumen;
    if (summary.resultado) {
      const saved = summary.resultado;
      const parsed = parseSummaryStatus(saved.text, saved.httpStatus, summary);
      if (!parsed) throw stop('El diario del resumen no contiene una CDR final.', true);
      return result(row, parsed, saved.fechaRespuesta);
    }
    let ticket = summary.ticket;
    if (!ticket) {
      try {
        ticket = parseSummaryTicket(row.respuesta_soap, row.http_status);
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        throw stop(
          'La respuesta guardada del Resumen Diario no acredita un ticket valido. Conciliar sin reenviar.',
          true,
        );
      }
      await journal.saveTicket(id, ticket);
    }
    let response;
    try {
      response = await transport.status(ticket);
    } catch {
      throw new ProviderError(
        'No se pudo consultar el ticket del Resumen Diario. El reintento consultara el mismo ticket.',
        { uncertain: true, retryable: true },
      );
    }
    await journal.savePoll(id, ticket, response);
    let parsed;
    try {
      parsed = parseSummaryStatus(response.text, response.httpStatus, summary);
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw stop(
        'La consulta del ticket no acredita una CDR valida. Se conserva el ticket para conciliar sin reenviar.',
        true,
      );
    }
    if (!parsed) {
      if (Date.now() - Date.parse(row.fecha_respuesta) > 24 * 60 * 60 * 1000)
        throw stop(
          'SUNAT mantiene el resumen en proceso por mas de 24 horas. Revise el ticket; reintentar solo lo consultara.',
          true,
        );
      return pending();
    }
    await journal.saveStatus(id, ticket, response);
    const saved = await model.get(id);
    return consultarResultado(saved, id);
  }
  return {
    consultarResultado,
    async solicitarEmision(payload, id) {
      let row = await model.get(id);
      if (!row) {
        if (!/^B[A-Z0-9]{3}$/.test(config.receiptSeries))
          throw stop('Configure SUNAT_SERIE_BOLETA antes de procesar boletas.');
        // Toda validacion fiscal ocurre antes de consumir correlativo de resumen.
        const receipt = createSunatRequest(payload, config, { numero: await model.nextNumber() });
        const date = uniqueElement(
          parseXml(receipt.xml).documentElement,
          'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
          'IssueDate',
        ).textContent;
        let summaryNumber;
        try {
          summaryNumber = await journal.nextNumber(config.environment, receipt.ruc, date);
        } catch {
          throw stop(
            'No se pudo reservar el Resumen Diario. Verifique sql/003_resumen_diario.sql y el contador diario.',
          );
        }
        const summary = createSummaryRequest(payload, receipt, summaryNumber);
        const certificate = await credentials();
        row = await model.prepare(id, {
          ...receipt,
          xml: signUblXml(receipt.xml, certificate).xml,
          resumen: { ...summary, xml: signSummaryXml(summary.xml, certificate).xml },
        });
      }
      validate(row);
      const previous = await consultarResultado(row, id);
      if (previous) return previous;
      const zip = transport.zip(row.solicitud.resumen);
      if (!(await model.beginSend(id, zip, config.timeoutMs))) return pending();
      try {
        const response = await transport.send(row.solicitud.resumen, zip);
        await model.saveResponse(id, response, new Date().toISOString());
      } catch (error) {
        await model.saveTransportError(id, error.cause?.code || error.code || error.name);
        throw stop(
          'No se confirmo el ticket del Resumen Diario. El envio queda incierto; no se repetira automaticamente.',
          true,
        );
      }
      return consultarResultado(await model.get(id), id);
    },
  };
}
