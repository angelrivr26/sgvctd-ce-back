-- Script unico para el DBA. Ejecutar conectado a la base de datos de Comprobantes.
CREATE SCHEMA IF NOT EXISTS comprobantes;
SET search_path TO comprobantes, pg_catalog;

-- La instalacion no debe crear tablas paralelas a una base pendiente de migrar.
DO $verificar_instalacion$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='comprobantes' AND c.relkind IN ('r','p')
      AND c.relname IN ('comprobantes','documentos','entregas','auditoria','sunat_envios','sunat_control')) THEN
    RAISE EXCEPTION 'Base existente: ejecutar sql/002_nomenclatura_sernanp.sql en lugar de 001_esquema.sql';
  END IF;
END;
$verificar_instalacion$;

CREATE TABLE IF NOT EXISTS t_comprobante (
  "PK_comprobante" uuid PRIMARY KEY,
  "var_evento_id" varchar(100) NOT NULL UNIQUE,
  "var_origen" varchar(30) NOT NULL,
  "var_compra_id" varchar(64) NOT NULL,
  "jsn_payload" jsonb NOT NULL,
  "var_payload_hash" varchar(64) NOT NULL,
  "var_estado" varchar(30) NOT NULL DEFAULT 'PENDIENTE'
    CHECK ("var_estado" IN ('PENDIENTE','PROCESANDO','PROCESADO','REQUIERE_ATENCION')),
  "var_estado_fiscal" varchar(40) NOT NULL DEFAULT 'PENDIENTE',
  "var_estado_documentos" varchar(25) NOT NULL DEFAULT 'NO_HABILITADOS'
    CHECK ("var_estado_documentos" IN ('NO_HABILITADOS','PENDIENTES','GENERANDO','DISPONIBLES','ERROR')),
  "jsn_resultado_emision" jsonb,
  "var_version_plantilla" varchar(40),
  "var_serie" varchar(20),
  "int_numero" bigint,
  "int_intentos" integer NOT NULL DEFAULT 0,
  "tsp_fec_proximo_intento" timestamptz NOT NULL DEFAULT now(),
  "tsp_fec_reserva_hasta" timestamptz,
  "var_reserva_token" uuid,
  "var_ultimo_error" varchar(500),
  "tsp_fec_creacion" timestamptz NOT NULL DEFAULT now(),
  "tsp_fec_modificacion" timestamptz NOT NULL DEFAULT now(),
  UNIQUE("var_origen", "var_compra_id")
);

CREATE INDEX IF NOT EXISTS comprobantes_pendientes ON t_comprobante("tsp_fec_proximo_intento", "tsp_fec_creacion")
  WHERE "var_estado" IN ('PENDIENTE','PROCESANDO');
CREATE INDEX IF NOT EXISTS comprobantes_fecha ON t_comprobante("tsp_fec_creacion" DESC, "PK_comprobante" DESC);

CREATE TABLE IF NOT EXISTS t_documento (
  "PK_documento" uuid PRIMARY KEY,
  "FK_comprobante" uuid NOT NULL REFERENCES t_comprobante("PK_comprobante"),
  "var_tipo" varchar(10) NOT NULL CHECK("var_tipo" IN ('PDF','XML','CDR')),
  "var_clave" varchar(150) NOT NULL,
  "var_sha256" varchar(64) NOT NULL,
  "int_bytes" bigint NOT NULL,
  UNIQUE("FK_comprobante","var_tipo")
);

CREATE TABLE IF NOT EXISTS t_entrega (
  "PK_entrega" uuid PRIMARY KEY,
  "FK_comprobante" uuid NOT NULL REFERENCES t_comprobante("PK_comprobante"),
  "var_tipo" varchar(15) NOT NULL CHECK("var_tipo" IN ('BOLETOS','CORREO')),
  "var_estado" varchar(30) NOT NULL DEFAULT 'PENDIENTE'
    CHECK("var_estado" IN ('PENDIENTE','PROCESANDO','ENVIADO','CAPTURADO_PRUEBA','REQUIERE_ATENCION')),
  "int_intentos" integer NOT NULL DEFAULT 0,
  "tsp_fec_proximo_intento" timestamptz NOT NULL DEFAULT now(),
  "tsp_fec_reserva_hasta" timestamptz,
  "var_reserva_token" uuid,
  "var_ultimo_error" varchar(500),
  "tsp_fec_creacion" timestamptz NOT NULL DEFAULT now(),
  "tsp_fec_modificacion" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS entregas_pendientes ON t_entrega("tsp_fec_proximo_intento","tsp_fec_creacion")
  WHERE "var_estado" IN ('PENDIENTE','PROCESANDO');

CREATE TABLE IF NOT EXISTS t_auditoria (
  -- La identidad crea la secuencia "t_auditoria_PK_auditoria_seq".
  "PK_auditoria" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "FK_comprobante" uuid REFERENCES t_comprobante("PK_comprobante"),
  "var_accion" varchar(80) NOT NULL,
  "var_actor" varchar(100) NOT NULL,
  "var_detalle" varchar(500),
  "tsp_fec_creacion" timestamptz NOT NULL DEFAULT now()
);

CREATE SEQUENCE IF NOT EXISTS t_sunat_envio_int_numero_seq MINVALUE 1 MAXVALUE 99999999 NO CYCLE;
CREATE TABLE IF NOT EXISTS t_sunat_envio (
  "PK_comprobante" uuid PRIMARY KEY REFERENCES t_comprobante("PK_comprobante"),
  "var_ambiente" varchar(10) NOT NULL CHECK ("var_ambiente" IN ('beta','production')),
  "var_serie" varchar(4) NOT NULL,
  "int_numero" bigint NOT NULL CHECK ("int_numero" BETWEEN 1 AND 99999999),
  "jsn_solicitud" jsonb NOT NULL,
  "var_estado" varchar(20) NOT NULL DEFAULT 'PREPARADO'
    CHECK ("var_estado" IN ('PREPARADO','ENVIO_INICIADO','RESPONDIDO')),
  "var_zip_base64" text,
  "var_respuesta_soap" text,
  "int_http_status" integer,
  "tsp_fec_respuesta" timestamptz,
  "var_error_transporte" varchar(80),
  "tsp_fec_creacion" timestamptz NOT NULL DEFAULT now(),
  UNIQUE("var_serie","int_numero")
);

CREATE TABLE IF NOT EXISTS t_sunat_control (
  "PK_sunat_control" integer PRIMARY KEY CHECK ("PK_sunat_control"=1),
  "var_operacion_id" uuid,
  "tsp_fec_disponible_desde" timestamptz NOT NULL DEFAULT now()
);
INSERT INTO t_sunat_control("PK_sunat_control") VALUES(1) ON CONFLICT("PK_sunat_control") DO NOTHING;

-- Contador propio del Resumen Diario: independiente de las series de comprobantes.
CREATE TABLE IF NOT EXISTS t_sunat_resumen_contador (
  var_ambiente varchar(10) NOT NULL CHECK (var_ambiente IN ('beta','production')),
  var_ruc varchar(11) NOT NULL CHECK (var_ruc ~ '^[0-9]{11}$'),
  dat_fecha date NOT NULL,
  int_numero integer NOT NULL CHECK (int_numero BETWEEN 1 AND 99999),
  PRIMARY KEY (var_ambiente,var_ruc,dat_fecha)
);
