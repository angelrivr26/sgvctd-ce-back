-- Migracion aditiva: no modifica comprobantes, diarios, series ni secuencias existentes.
-- Ejecutar en el esquema de Comprobantes seleccionado por search_path (DB_SCHEMA).
DO $verificar$
BEGIN
  IF to_regclass(format('%I.t_sunat_envio', current_schema())) IS NULL THEN
    RAISE EXCEPTION 'Seleccione el esquema actual de Comprobantes en search_path antes de ejecutar 003';
  END IF;
END;
$verificar$;
CREATE TABLE IF NOT EXISTS t_sunat_resumen_contador (
  var_ambiente varchar(10) NOT NULL CHECK (var_ambiente IN ('beta','production')),
  var_ruc varchar(11) NOT NULL CHECK (var_ruc ~ '^[0-9]{11}$'),
  dat_fecha date NOT NULL,
  int_numero integer NOT NULL CHECK (int_numero BETWEEN 1 AND 99999),
  PRIMARY KEY (var_ambiente,var_ruc,dat_fecha)
);
