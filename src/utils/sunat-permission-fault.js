import { parseXml, uniqueElement } from './xml.js';

/** Solo el Fault de permisos 0111 permite recuperar manualmente el mismo envio. */
export function isSunatPermissionFault(text) {
  if (typeof text !== 'string' || text.length > 2 * 1024 * 1024) return false;
  try {
    const ns = 'http://schemas.xmlsoap.org/soap/envelope/';
    const doc = parseXml(text);
    if (doc.documentElement.localName !== 'Envelope' || doc.documentElement.namespaceURI !== ns)
      return false;
    const body = uniqueElement(doc, ns, 'Body');
    const fault = uniqueElement(body, ns, 'Fault');
    if (body.getElementsByTagNameNS('*', 'applicationResponse').length) return false;
    const codes = fault.getElementsByTagName('faultcode');
    return (
      codes.length === 1 && /^(?:[A-Za-z_][\w.-]*:)?Client\.0111$/.test(codes[0].textContent.trim())
    );
  } catch {
    return false;
  }
}
