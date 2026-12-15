-- Ejecutar con API y workers detenidos y respaldo previo. Conserva datos y valores de secuencias.
BEGIN;
SET LOCAL search_path TO comprobantes, pg_catalog;
DO $migracion$
BEGIN
  IF to_regclass('comprobantes.comprobantes') IS NOT NULL THEN
    IF to_regclass('comprobantes.t_comprobante') IS NOT NULL THEN
      RAISE EXCEPTION 'Existen ambas tablas: comprobantes y t_comprobante';
    END IF;
    ALTER TABLE comprobantes RENAME TO t_comprobante;
  END IF;
  IF to_regclass('comprobantes.t_comprobante') IS NULL THEN
    RAISE EXCEPTION 'Falta tabla t_comprobante';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='id') THEN
    ALTER TABLE t_comprobante RENAME COLUMN id TO "PK_comprobante";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='PK_comprobante') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.PK_comprobante';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='evento_id') THEN
    ALTER TABLE t_comprobante RENAME COLUMN evento_id TO "var_evento_id";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='var_evento_id') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.var_evento_id';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='origen') THEN
    ALTER TABLE t_comprobante RENAME COLUMN origen TO "var_origen";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='var_origen') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.var_origen';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='compra_id') THEN
    ALTER TABLE t_comprobante RENAME COLUMN compra_id TO "var_compra_id";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='var_compra_id') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.var_compra_id';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='payload') THEN
    ALTER TABLE t_comprobante RENAME COLUMN payload TO "jsn_payload";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='jsn_payload') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.jsn_payload';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='payload_hash') THEN
    ALTER TABLE t_comprobante RENAME COLUMN payload_hash TO "var_payload_hash";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='var_payload_hash') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.var_payload_hash';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='estado') THEN
    ALTER TABLE t_comprobante RENAME COLUMN estado TO "var_estado";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='var_estado') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.var_estado';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='estado_fiscal') THEN
    ALTER TABLE t_comprobante RENAME COLUMN estado_fiscal TO "var_estado_fiscal";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='var_estado_fiscal') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.var_estado_fiscal';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='estado_documentos') THEN
    ALTER TABLE t_comprobante RENAME COLUMN estado_documentos TO "var_estado_documentos";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='var_estado_documentos') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.var_estado_documentos';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='resultado_emision') THEN
    ALTER TABLE t_comprobante RENAME COLUMN resultado_emision TO "jsn_resultado_emision";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='jsn_resultado_emision') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.jsn_resultado_emision';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='version_plantilla') THEN
    ALTER TABLE t_comprobante RENAME COLUMN version_plantilla TO "var_version_plantilla";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='var_version_plantilla') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.var_version_plantilla';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='serie') THEN
    ALTER TABLE t_comprobante RENAME COLUMN serie TO "var_serie";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='var_serie') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.var_serie';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='numero') THEN
    ALTER TABLE t_comprobante RENAME COLUMN numero TO "int_numero";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='int_numero') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.int_numero';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='intentos') THEN
    ALTER TABLE t_comprobante RENAME COLUMN intentos TO "int_intentos";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='int_intentos') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.int_intentos';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='proximo_intento') THEN
    ALTER TABLE t_comprobante RENAME COLUMN proximo_intento TO "tsp_fec_proximo_intento";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='tsp_fec_proximo_intento') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.tsp_fec_proximo_intento';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='reserva_hasta') THEN
    ALTER TABLE t_comprobante RENAME COLUMN reserva_hasta TO "tsp_fec_reserva_hasta";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='tsp_fec_reserva_hasta') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.tsp_fec_reserva_hasta';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='reserva_token') THEN
    ALTER TABLE t_comprobante RENAME COLUMN reserva_token TO "var_reserva_token";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='var_reserva_token') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.var_reserva_token';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='ultimo_error') THEN
    ALTER TABLE t_comprobante RENAME COLUMN ultimo_error TO "var_ultimo_error";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='var_ultimo_error') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.var_ultimo_error';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='creado_en') THEN
    ALTER TABLE t_comprobante RENAME COLUMN creado_en TO "tsp_fec_creacion";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='tsp_fec_creacion') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.tsp_fec_creacion';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='actualizado_en') THEN
    ALTER TABLE t_comprobante RENAME COLUMN actualizado_en TO "tsp_fec_modificacion";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_comprobante' AND column_name='tsp_fec_modificacion') THEN
    RAISE EXCEPTION 'Falta columna t_comprobante.tsp_fec_modificacion';
  END IF;
  IF to_regclass('comprobantes.documentos') IS NOT NULL THEN
    IF to_regclass('comprobantes.t_documento') IS NOT NULL THEN
      RAISE EXCEPTION 'Existen ambas tablas: documentos y t_documento';
    END IF;
    ALTER TABLE documentos RENAME TO t_documento;
  END IF;
  IF to_regclass('comprobantes.t_documento') IS NULL THEN
    RAISE EXCEPTION 'Falta tabla t_documento';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_documento' AND column_name='id') THEN
    ALTER TABLE t_documento RENAME COLUMN id TO "PK_documento";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_documento' AND column_name='PK_documento') THEN
    RAISE EXCEPTION 'Falta columna t_documento.PK_documento';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_documento' AND column_name='comprobante_id') THEN
    ALTER TABLE t_documento RENAME COLUMN comprobante_id TO "FK_comprobante";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_documento' AND column_name='FK_comprobante') THEN
    RAISE EXCEPTION 'Falta columna t_documento.FK_comprobante';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_documento' AND column_name='tipo') THEN
    ALTER TABLE t_documento RENAME COLUMN tipo TO "var_tipo";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_documento' AND column_name='var_tipo') THEN
    RAISE EXCEPTION 'Falta columna t_documento.var_tipo';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_documento' AND column_name='clave') THEN
    ALTER TABLE t_documento RENAME COLUMN clave TO "var_clave";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_documento' AND column_name='var_clave') THEN
    RAISE EXCEPTION 'Falta columna t_documento.var_clave';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_documento' AND column_name='sha256') THEN
    ALTER TABLE t_documento RENAME COLUMN sha256 TO "var_sha256";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_documento' AND column_name='var_sha256') THEN
    RAISE EXCEPTION 'Falta columna t_documento.var_sha256';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_documento' AND column_name='bytes') THEN
    ALTER TABLE t_documento RENAME COLUMN bytes TO "int_bytes";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_documento' AND column_name='int_bytes') THEN
    RAISE EXCEPTION 'Falta columna t_documento.int_bytes';
  END IF;
  IF to_regclass('comprobantes.entregas') IS NOT NULL THEN
    IF to_regclass('comprobantes.t_entrega') IS NOT NULL THEN
      RAISE EXCEPTION 'Existen ambas tablas: entregas y t_entrega';
    END IF;
    ALTER TABLE entregas RENAME TO t_entrega;
  END IF;
  IF to_regclass('comprobantes.t_entrega') IS NULL THEN
    RAISE EXCEPTION 'Falta tabla t_entrega';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='id') THEN
    ALTER TABLE t_entrega RENAME COLUMN id TO "PK_entrega";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='PK_entrega') THEN
    RAISE EXCEPTION 'Falta columna t_entrega.PK_entrega';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='comprobante_id') THEN
    ALTER TABLE t_entrega RENAME COLUMN comprobante_id TO "FK_comprobante";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='FK_comprobante') THEN
    RAISE EXCEPTION 'Falta columna t_entrega.FK_comprobante';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='tipo') THEN
    ALTER TABLE t_entrega RENAME COLUMN tipo TO "var_tipo";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='var_tipo') THEN
    RAISE EXCEPTION 'Falta columna t_entrega.var_tipo';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='estado') THEN
    ALTER TABLE t_entrega RENAME COLUMN estado TO "var_estado";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='var_estado') THEN
    RAISE EXCEPTION 'Falta columna t_entrega.var_estado';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='intentos') THEN
    ALTER TABLE t_entrega RENAME COLUMN intentos TO "int_intentos";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='int_intentos') THEN
    RAISE EXCEPTION 'Falta columna t_entrega.int_intentos';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='proximo_intento') THEN
    ALTER TABLE t_entrega RENAME COLUMN proximo_intento TO "tsp_fec_proximo_intento";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='tsp_fec_proximo_intento') THEN
    RAISE EXCEPTION 'Falta columna t_entrega.tsp_fec_proximo_intento';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='reserva_hasta') THEN
    ALTER TABLE t_entrega RENAME COLUMN reserva_hasta TO "tsp_fec_reserva_hasta";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='tsp_fec_reserva_hasta') THEN
    RAISE EXCEPTION 'Falta columna t_entrega.tsp_fec_reserva_hasta';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='reserva_token') THEN
    ALTER TABLE t_entrega RENAME COLUMN reserva_token TO "var_reserva_token";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='var_reserva_token') THEN
    RAISE EXCEPTION 'Falta columna t_entrega.var_reserva_token';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='ultimo_error') THEN
    ALTER TABLE t_entrega RENAME COLUMN ultimo_error TO "var_ultimo_error";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='var_ultimo_error') THEN
    RAISE EXCEPTION 'Falta columna t_entrega.var_ultimo_error';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='creado_en') THEN
    ALTER TABLE t_entrega RENAME COLUMN creado_en TO "tsp_fec_creacion";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='tsp_fec_creacion') THEN
    RAISE EXCEPTION 'Falta columna t_entrega.tsp_fec_creacion';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='actualizado_en') THEN
    ALTER TABLE t_entrega RENAME COLUMN actualizado_en TO "tsp_fec_modificacion";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_entrega' AND column_name='tsp_fec_modificacion') THEN
    RAISE EXCEPTION 'Falta columna t_entrega.tsp_fec_modificacion';
  END IF;
  IF to_regclass('comprobantes.auditoria') IS NOT NULL THEN
    IF to_regclass('comprobantes.t_auditoria') IS NOT NULL THEN
      RAISE EXCEPTION 'Existen ambas tablas: auditoria y t_auditoria';
    END IF;
    ALTER TABLE auditoria RENAME TO t_auditoria;
  END IF;
  IF to_regclass('comprobantes.t_auditoria') IS NULL THEN
    RAISE EXCEPTION 'Falta tabla t_auditoria';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_auditoria' AND column_name='id') THEN
    ALTER TABLE t_auditoria RENAME COLUMN id TO "PK_auditoria";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_auditoria' AND column_name='PK_auditoria') THEN
    RAISE EXCEPTION 'Falta columna t_auditoria.PK_auditoria';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_auditoria' AND column_name='comprobante_id') THEN
    ALTER TABLE t_auditoria RENAME COLUMN comprobante_id TO "FK_comprobante";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_auditoria' AND column_name='FK_comprobante') THEN
    RAISE EXCEPTION 'Falta columna t_auditoria.FK_comprobante';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_auditoria' AND column_name='accion') THEN
    ALTER TABLE t_auditoria RENAME COLUMN accion TO "var_accion";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_auditoria' AND column_name='var_accion') THEN
    RAISE EXCEPTION 'Falta columna t_auditoria.var_accion';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_auditoria' AND column_name='actor') THEN
    ALTER TABLE t_auditoria RENAME COLUMN actor TO "var_actor";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_auditoria' AND column_name='var_actor') THEN
    RAISE EXCEPTION 'Falta columna t_auditoria.var_actor';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_auditoria' AND column_name='detalle') THEN
    ALTER TABLE t_auditoria RENAME COLUMN detalle TO "var_detalle";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_auditoria' AND column_name='var_detalle') THEN
    RAISE EXCEPTION 'Falta columna t_auditoria.var_detalle';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_auditoria' AND column_name='creado_en') THEN
    ALTER TABLE t_auditoria RENAME COLUMN creado_en TO "tsp_fec_creacion";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_auditoria' AND column_name='tsp_fec_creacion') THEN
    RAISE EXCEPTION 'Falta columna t_auditoria.tsp_fec_creacion';
  END IF;
  IF to_regclass('comprobantes.sunat_envios') IS NOT NULL THEN
    IF to_regclass('comprobantes.t_sunat_envio') IS NOT NULL THEN
      RAISE EXCEPTION 'Existen ambas tablas: sunat_envios y t_sunat_envio';
    END IF;
    ALTER TABLE sunat_envios RENAME TO t_sunat_envio;
  END IF;
  IF to_regclass('comprobantes.t_sunat_envio') IS NULL THEN
    RAISE EXCEPTION 'Falta tabla t_sunat_envio';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='comprobante_id') THEN
    ALTER TABLE t_sunat_envio RENAME COLUMN comprobante_id TO "PK_comprobante";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='PK_comprobante') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_envio.PK_comprobante';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='ambiente') THEN
    ALTER TABLE t_sunat_envio RENAME COLUMN ambiente TO "var_ambiente";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='var_ambiente') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_envio.var_ambiente';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='serie') THEN
    ALTER TABLE t_sunat_envio RENAME COLUMN serie TO "var_serie";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='var_serie') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_envio.var_serie';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='numero') THEN
    ALTER TABLE t_sunat_envio RENAME COLUMN numero TO "int_numero";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='int_numero') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_envio.int_numero';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='solicitud') THEN
    ALTER TABLE t_sunat_envio RENAME COLUMN solicitud TO "jsn_solicitud";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='jsn_solicitud') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_envio.jsn_solicitud';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='estado') THEN
    ALTER TABLE t_sunat_envio RENAME COLUMN estado TO "var_estado";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='var_estado') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_envio.var_estado';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='zip_base64') THEN
    ALTER TABLE t_sunat_envio RENAME COLUMN zip_base64 TO "var_zip_base64";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='var_zip_base64') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_envio.var_zip_base64';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='respuesta_soap') THEN
    ALTER TABLE t_sunat_envio RENAME COLUMN respuesta_soap TO "var_respuesta_soap";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='var_respuesta_soap') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_envio.var_respuesta_soap';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='http_status') THEN
    ALTER TABLE t_sunat_envio RENAME COLUMN http_status TO "int_http_status";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='int_http_status') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_envio.int_http_status';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='fecha_respuesta') THEN
    ALTER TABLE t_sunat_envio RENAME COLUMN fecha_respuesta TO "tsp_fec_respuesta";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='tsp_fec_respuesta') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_envio.tsp_fec_respuesta';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='error_transporte') THEN
    ALTER TABLE t_sunat_envio RENAME COLUMN error_transporte TO "var_error_transporte";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='var_error_transporte') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_envio.var_error_transporte';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='creado_en') THEN
    ALTER TABLE t_sunat_envio RENAME COLUMN creado_en TO "tsp_fec_creacion";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_envio' AND column_name='tsp_fec_creacion') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_envio.tsp_fec_creacion';
  END IF;
  IF to_regclass('comprobantes.sunat_control') IS NOT NULL THEN
    IF to_regclass('comprobantes.t_sunat_control') IS NOT NULL THEN
      RAISE EXCEPTION 'Existen ambas tablas: sunat_control y t_sunat_control';
    END IF;
    ALTER TABLE sunat_control RENAME TO t_sunat_control;
  END IF;
  IF to_regclass('comprobantes.t_sunat_control') IS NULL THEN
    RAISE EXCEPTION 'Falta tabla t_sunat_control';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_control' AND column_name='id') THEN
    ALTER TABLE t_sunat_control RENAME COLUMN id TO "PK_sunat_control";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_control' AND column_name='PK_sunat_control') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_control.PK_sunat_control';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_control' AND column_name='operacion_id') THEN
    ALTER TABLE t_sunat_control RENAME COLUMN operacion_id TO "var_operacion_id";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_control' AND column_name='var_operacion_id') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_control.var_operacion_id';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_control' AND column_name='disponible_desde') THEN
    ALTER TABLE t_sunat_control RENAME COLUMN disponible_desde TO "tsp_fec_disponible_desde";
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='comprobantes' AND table_name='t_sunat_control' AND column_name='tsp_fec_disponible_desde') THEN
    RAISE EXCEPTION 'Falta columna t_sunat_control.tsp_fec_disponible_desde';
  END IF;
END;
$migracion$;
-- Renombrar las secuencias sin recrearlas ni consumir/reiniciar valores.
DO $secuencias$
DECLARE
  auditoria_secuencia regclass;
  destino regclass;
BEGIN
  IF to_regclass('comprobantes.sunat_numero_seq') IS NOT NULL THEN
    IF to_regclass('comprobantes.t_sunat_envio_int_numero_seq') IS NOT NULL THEN
      RAISE EXCEPTION 'Existen ambas secuencias fiscales; revisar antes de migrar';
    END IF;
    ALTER SEQUENCE comprobantes.sunat_numero_seq RENAME TO t_sunat_envio_int_numero_seq;
  ELSIF to_regclass('comprobantes.t_sunat_envio_int_numero_seq') IS NULL THEN
    RAISE EXCEPTION 'Falta secuencia fiscal';
  END IF;

  -- Obtener la secuencia realmente vinculada a la identidad, incluso tras renombrar la tabla.
  auditoria_secuencia := pg_get_serial_sequence('comprobantes.t_auditoria', 'PK_auditoria')::regclass;
  IF auditoria_secuencia IS NULL THEN
    RAISE EXCEPTION 'Falta secuencia de identidad de t_auditoria.PK_auditoria';
  END IF;
  destino := to_regclass('comprobantes."t_auditoria_PK_auditoria_seq"');
  IF destino IS NOT NULL AND destino <> auditoria_secuencia THEN
    RAISE EXCEPTION 'El nombre de secuencia de auditoria esta ocupado por otro objeto';
  END IF;
  IF destino IS NULL THEN
    EXECUTE format('ALTER SEQUENCE %s RENAME TO %I', auditoria_secuencia, 't_auditoria_PK_auditoria_seq');
  END IF;
END;
$secuencias$;
COMMIT;
