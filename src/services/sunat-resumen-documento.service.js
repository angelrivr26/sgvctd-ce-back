import { parseXml, uniqueElement, escapeXml as x } from '../utils/xml.js';

export const summaryNamespace =
  'urn:sunat:names:specification:ubl:peru:schema:xsd:SummaryDocuments-1';
const cbc = 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2';
const cac = 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2';
const children = (node, ns, name) =>
  Array.from(node.childNodes).filter(
    (child) => child.namespaceURI === ns && child.localName === name,
  );
const child = (node, ns, name) => {
  const found = children(node, ns, name);
  if (found.length !== 1) throw new Error(`Se esperaba un unico ${name}.`);
  return found[0];
};

/** Resumen complementario de una boleta. Los importes proceden del Invoice ya validado. */
export function createSummaryRequest(payload, receipt, number) {
  if (receipt.tipo !== 'BOLETA' || !/^B[A-Z0-9]{3}$/.test(receipt.serie))
    throw new Error('El resumen requiere una boleta con SUNAT_SERIE_BOLETA valida.');
  if (!/^[1-9]\d{0,4}$/.test(number)) throw new Error('Correlativo del resumen fuera de rango.');
  const invoice = parseXml(receipt.xml).documentElement;
  if (
    invoice.localName !== 'Invoice' ||
    child(invoice, cbc, 'ID').textContent !== receipt.referencia
  )
    throw new Error('El XML no corresponde a la boleta del resumen.');
  const date = child(invoice, cbc, 'IssueDate').textContent;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Fecha de boleta invalida.');
  const reference = `RC-${date.replaceAll('-', '')}-${number}`;
  const taxTotal = child(invoice, cac, 'TaxTotal');
  const bases = { 1000: '0.00', 9997: '0.00', 9998: '0.00' };
  for (const subtotal of children(taxTotal, cac, 'TaxSubtotal')) {
    const id = uniqueElement(subtotal, cac, 'TaxScheme');
    const tax = uniqueElement(id, cbc, 'ID').textContent;
    if (!(tax in bases)) throw new Error('Tributo no soportado por el resumen.');
    bases[tax] = child(subtotal, cbc, 'TaxableAmount').textContent;
  }
  const total = child(child(invoice, cac, 'LegalMonetaryTotal'), cbc, 'PayableAmount').textContent;
  const igv = child(taxTotal, cbc, 'TaxAmount').textContent;
  const rates = new Set();
  for (const line of children(invoice, cac, 'InvoiceLine')) {
    const category = uniqueElement(child(line, cac, 'TaxTotal'), cac, 'TaxCategory');
    if (uniqueElement(uniqueElement(category, cac, 'TaxScheme'), cbc, 'ID').textContent === '1000')
      rates.add(child(category, cbc, 'Percent').textContent);
  }
  if (rates.size > 1) throw new Error('El resumen requiere una unica tasa de IGV para la boleta.');
  const percent = [...rates][0] || '0.00';
  const type = { DNI: '1', RUC: '6', CE: '4', PASAPORTE: '7', OTRO: '0' }[
    payload.comprador.tipoDocumento
  ];
  const signature = child(invoice, cac, 'Signature').toString();
  const payments = ['1000', '9997', '9998']
    .map(
      (tax, index) =>
        `<sac:BillingPayment><cbc:PaidAmount currencyID="PEN">${x(bases[tax])}</cbc:PaidAmount><cbc:InstructionID>0${index + 1}</cbc:InstructionID></sac:BillingPayment>`,
    )
    .join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<SummaryDocuments xmlns="${summaryNamespace}" xmlns:cbc="${cbc}" xmlns:cac="${cac}" xmlns:sac="urn:sunat:names:specification:ubl:peru:schema:xsd:SunatAggregateComponents-1" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2" xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent/></ext:UBLExtension></ext:UBLExtensions>
<cbc:UBLVersionID>2.0</cbc:UBLVersionID><cbc:CustomizationID>1.1</cbc:CustomizationID>
<cbc:ID>${reference}</cbc:ID><cbc:ReferenceDate>${date}</cbc:ReferenceDate><cbc:IssueDate>${date}</cbc:IssueDate>
${signature}
<cac:AccountingSupplierParty><cbc:CustomerAssignedAccountID>${x(payload.emisor.ruc)}</cbc:CustomerAssignedAccountID><cbc:AdditionalAccountID>6</cbc:AdditionalAccountID><cac:Party><cac:PartyLegalEntity><cbc:RegistrationName>${x(payload.emisor.razonSocial)}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>
<sac:SummaryDocumentsLine><cbc:LineID>1</cbc:LineID><cbc:DocumentTypeCode>03</cbc:DocumentTypeCode><cbc:ID>${x(receipt.referencia)}</cbc:ID>
<cac:AccountingCustomerParty><cbc:CustomerAssignedAccountID>${x(payload.comprador.numeroDocumento)}</cbc:CustomerAssignedAccountID><cbc:AdditionalAccountID>${type}</cbc:AdditionalAccountID></cac:AccountingCustomerParty>
<cac:Status><cbc:ConditionCode>1</cbc:ConditionCode></cac:Status><sac:TotalAmount currencyID="PEN">${x(total)}</sac:TotalAmount>${payments}
<cac:TaxTotal><cbc:TaxAmount currencyID="PEN">${x(igv)}</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount currencyID="PEN">${x(bases['1000'])}</cbc:TaxableAmount><cbc:TaxAmount currencyID="PEN">${x(igv)}</cbc:TaxAmount><cac:TaxCategory><cbc:Percent>${x(percent)}</cbc:Percent><cac:TaxScheme><cbc:ID>1000</cbc:ID><cbc:Name>IGV</cbc:Name><cbc:TaxTypeCode>VAT</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
</sac:SummaryDocumentsLine></SummaryDocuments>`;
  return { referencia: reference, nombreArchivo: `${receipt.ruc}-${reference}`, xml };
}
