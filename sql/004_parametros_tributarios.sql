-- Afectacion: 0 EXONERADO, 1 GRAVADO (aplica IGV), 2 INAFECTO.
-- Tasa: 0 si no aplica; 1800 = 18.00 %, 600 = 6.00 %.

INSERT INTO sgvcboletos.t_parametros
    (var_identificador, var_tipo, var_nombre, var_descripcion, int_valor, tsp_fec_creacion, tsp_fec_modificacion)
VALUES
    ('var_igv_afectacion', 'comprobantes_igv', 'Afectacion del comprobante', '0 EXONERADO; 1 GRAVADO; 2 INAFECTO', 0, now(), now()),
    ('var_igv_porcentaje', 'comprobantes_igv', 'Porcentaje de IGV incluido', 'Centesimas de porcentaje:1800 = 18.00 %', 0, now(), now());
