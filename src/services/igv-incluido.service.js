import { cents } from '../validators/compra.validator.js';
import { AppError } from '../utils/errors.js';
import { validateBoletosSchema, quoteSchema } from '../database/schema.js';

const money = (value) => `${value / 100n}.${String(value % 100n).padStart(2, '0')}`;

// Solo lectura de la tabla existente. Un esquema vacio conserva el flujo anterior.
export async function obtenerReglaTributaria(database, ruc, schema = '') {
  if (!schema) return null;
  const table = quoteSchema(validateBoletosSchema(schema)) + '.t_parametros';
  const identifiers = ['var_igv_afectacion', 'var_igv_porcentaje'];
  let rows;
  try {
    rows = await database.query(
      'SELECT var_identificador AS identificador, int_valor AS valor, var_tipo AS grupo ' +
        'FROM ' +
        table +
        ' WHERE var_identificador IN ($1,$2)',
      identifiers,
    );
  } catch (error) {
    const codes = [error.code, error.parent?.code, error.original?.code];
    if (codes.includes('42501'))
      throw new AppError(
        503,
        'PARAMETROS_TRIBUTARIOS_SIN_PERMISO',
        'El usuario de Comprobantes requiere USAGE del esquema de Boletos y SELECT de t_parametros.',
      );
    if (codes.includes('42P01') || codes.includes('3F000'))
      throw new AppError(
        503,
        'PARAMETROS_TRIBUTARIOS_NO_INSTALADOS',
        'Verifique BOLETOS_DB_SCHEMA y la tabla existente t_parametros en DATABASE_URL.',
      );
    throw error;
  }
  const invalid = () => {
    throw new AppError(
      503,
      'PARAMETROS_TRIBUTARIOS_INVALIDOS',
      'Los parametros IGV deben tener afectacion y porcentaje validos, sin duplicados.',
    );
  };
  if (!rows.length) return null;
  const selected = rows.map((row) => ({
    field: row.identificador === 'var_igv_afectacion' ? 'afectacion' : 'tasa',
    value: String(row.valor),
    group: row.grupo,
  }));
  if (
    selected.length !== 2 ||
    new Set(selected.map((row) => row.field)).size !== 2 ||
    selected.some(
      (row) => row.group !== 'comprobantes_igv' || !/^(0|[1-9]\d{0,4})$/.test(row.value),
    )
  )
    invalid();
  const values = Object.fromEntries(selected.map((row) => [row.field, Number(row.value)]));
  const afectacion = { 0: 'EXONERADO', 1: 'GRAVADO', 2: 'INAFECTO' }[values.afectacion];
  if (
    !afectacion ||
    values.tasa > 10000 ||
    (afectacion === 'GRAVADO' ? values.tasa === 0 : values.tasa !== 0)
  )
    invalid();
  return {
    version: 1,
    afectacion,
    tasaCentesimas: values.tasa,
    rucEmisor: ruc,
    precioIncluyeIgv: true,
  };
}

// Se desglosa solo al recibir una compra nueva; no cambia el total pagado.
export function desglosarIgvIncluido(input, rule) {
  if (!rule) return input;
  const fail = () => {
    throw new AppError(
      422,
      'IGV_INCLUIDO_INVALIDO',
      'El contrato de IGV incluido requiere una linea por boleto, sin impuesto ni descuento previos.',
    );
  };
  const rate = BigInt(rule.tasaCentesimas);
  const detalle = input.detalle.map((line) => {
    if (
      line.cantidad !== 1 ||
      line.descuento !== '0.00' ||
      line.impuesto !== '0.00' ||
      line.precioUnitario !== line.total ||
      line.afectacion !== undefined ||
      line.porcentajeIgv !== undefined
    )
      fail();
    if (rule.afectacion !== 'GRAVADO') return { ...line, afectacion: rule.afectacion };
    const total = cents(line.total);
    const denominator = 10000n + rate;
    const base = (total * 10000n + denominator / 2n) / denominator;
    if (base === 0n) fail();
    return {
      ...line,
      precioUnitario: money(base),
      impuesto: money(total - base),
      afectacion: 'GRAVADO',
      porcentajeIgv: money(rate),
    };
  });
  return { ...input, detalle, configuracionTributaria: rule };
}

// Reconstruye el mensaje comercial para comparar duplicados sin leer parametros actuales.
export function entradaComercialGuardada(payload) {
  const { configuracionTributaria: rule, ...commercial } = payload;
  if (!rule) return payload;
  if (rule.afectacion !== 'GRAVADO') return commercial;
  return {
    ...commercial,
    detalle: payload.detalle.map(({ afectacion, porcentajeIgv, ...line }) => ({
      ...line,
      precioUnitario: line.total,
      impuesto: '0.00',
    })),
  };
}
