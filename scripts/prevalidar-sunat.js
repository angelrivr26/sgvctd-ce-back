import { readFile } from 'node:fs/promises';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { loadSunatConfig } from '../src/config/sunat.js';
import {
  createSunatRequest,
  loadSunatCertificate,
  signUblXml,
} from '../src/services/sunat-documento.service.js';

// Diagnostico exclusivamente local: no importa transporte, BD ni workers.
// No reserva correlativos y no guarda XML ni claves en la salida.
try {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--compra'))
    throw new Error('Uso: node scripts/prevalidar-sunat.js [--compra archivo.json]');
  const config = loadSunatConfig();
  if (!config.issuer) throw new Error('Complete los tres campos SUNAT_EMISOR_*.');
  if (!config.username.startsWith(config.issuer.ruc) || config.username.length <= 11)
    throw new Error('SUNAT_USERNAME debe contener el RUC del emisor seguido del usuario SOL.');
  const credentials = await loadSunatCertificate(config);
  const certificate = new X509Certificate(credentials.certificate);
  if (Date.parse(certificate.validFrom) > Date.now())
    throw new Error('El certificado todavia no esta vigente.');
  if (!new RegExp(`\\b${config.issuer.ruc}\\b`).test(certificate.subject))
    throw new Error('El certificado no identifica al RUC configurado.');
  if (!certificate.checkPrivateKey(createPrivateKey(credentials.privateKey)))
    throw new Error('La clave privada no corresponde al certificado.');
  console.log(
    'Configuracion, RUC del certificado, vigencia y correspondencia de claves: correctos.',
  );
  if (args.length) {
    const compra = JSON.parse(await readFile(args[1], 'utf8'));
    // Numero 1 solo de previsualizacion en memoria; nunca se persiste ni se envia.
    const request = createSunatRequest(compra, config, { numero: '1' });
    signUblXml(request.xml, credentials); // Incluye verificacion criptografica del XML firmado.
    console.log('Contrato, construccion UBL y firma XML verificada: correctos (solo memoria).');
  } else {
    console.log('Pendiente: contrato de la venta para verificar la construccion y firma del XML.');
  }
  console.log(
    'Sin conexion a SUNAT, sin reserva de numero y sin emision. No verifica permisos SOL, registro ni revocacion.',
  );
} catch (error) {
  // No imprimir payloads ni errores completos que puedan contener datos personales.
  if (error.name === 'ZodError' || error instanceof SyntaxError)
    console.error('Contrato JSON invalido: revisar estructura e importes.');
  else if (error.code === 'ENOENT')
    console.error('No se encuentra un archivo requerido. Revise las rutas.');
  else console.error(error.message);
  process.exitCode = 1;
}
