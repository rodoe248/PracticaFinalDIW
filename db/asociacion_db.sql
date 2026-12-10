-- =====================================================================
--  Sistema Web de Control Financiero y Cuotas de Asociación
--  Entregable 1: Script DDL + datos semilla
--  Motor: MySQL 8.0.16+ (o MariaDB 10.4+)  — necesario para CHECK
-- =====================================================================

DROP DATABASE IF EXISTS asociacion_db;
CREATE DATABASE asociacion_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE asociacion_db;

-- ---------------------------------------------------------------------
-- Tabla 1: usuarios
-- ---------------------------------------------------------------------
CREATE TABLE usuarios (
    id_usuario          INT AUTO_INCREMENT PRIMARY KEY,
    numero_socio        VARCHAR(20)  NULL UNIQUE,
    nombre_completo     VARCHAR(120) NOT NULL,
    correo              VARCHAR(100) NOT NULL UNIQUE,
    password_hash       VARCHAR(255) NOT NULL,
    rol                 ENUM('ADMIN','MIEMBRO') NOT NULL DEFAULT 'MIEMBRO',
    cuota_mensual_base  DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    activo              BOOLEAN NOT NULL DEFAULT TRUE,
    fecha_registro      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_usr_cuota CHECK (cuota_mensual_base >= 0),
    -- Todo MIEMBRO debe tener número de socio
    CONSTRAINT chk_usr_socio CHECK (rol = 'ADMIN' OR numero_socio IS NOT NULL)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Tabla 2: cargos (cuotas mensuales y extraordinarios)
-- ---------------------------------------------------------------------
CREATE TABLE cargos (
    id_cargo           INT AUTO_INCREMENT PRIMARY KEY,
    id_usuario         INT NOT NULL,
    tipo_cargo         ENUM('CUOTA_MENSUAL','EXTRAORDINARIO') NOT NULL,
    concepto           VARCHAR(150) NOT NULL,
    periodo_mes        TINYINT  NULL,
    periodo_anio       SMALLINT NULL,
    monto_total        DECIMAL(10,2) NOT NULL,
    monto_pagado       DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    saldo_pendiente    DECIMAL(10,2) NOT NULL,
    estatus            ENUM('PENDIENTE','PARCIAL','LIQUIDADO') NOT NULL DEFAULT 'PENDIENTE',
    fecha_emision      DATE NOT NULL,
    fecha_vencimiento  DATE NULL,
    CONSTRAINT fk_cargo_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios(id_usuario)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_cargo_monto      CHECK (monto_total > 0),
    CONSTRAINT chk_cargo_pagado     CHECK (monto_pagado >= 0 AND monto_pagado <= monto_total),
    CONSTRAINT chk_cargo_saldo      CHECK (saldo_pendiente = monto_total - monto_pagado),
    CONSTRAINT chk_cargo_estatus    CHECK (
        (estatus = 'PENDIENTE' AND monto_pagado = 0) OR
        (estatus = 'PARCIAL'   AND monto_pagado > 0 AND monto_pagado < monto_total) OR
        (estatus = 'LIQUIDADO' AND monto_pagado = monto_total)
    ),
    -- Una cuota mensual necesita mes/año; un extraordinario no los usa
    CONSTRAINT chk_cargo_periodo    CHECK (
        (tipo_cargo = 'CUOTA_MENSUAL'  AND periodo_mes BETWEEN 1 AND 12 AND periodo_anio BETWEEN 2000 AND 2100) OR
        (tipo_cargo = 'EXTRAORDINARIO' AND periodo_mes IS NULL AND periodo_anio IS NULL)
    ),
    CONSTRAINT chk_cargo_venc       CHECK (fecha_vencimiento IS NULL OR fecha_vencimiento >= fecha_emision),
    -- Evita generar dos veces la cuota del mismo mes al mismo socio
    CONSTRAINT uq_cuota_periodo UNIQUE (id_usuario, tipo_cargo, periodo_anio, periodo_mes)
) ENGINE=InnoDB;

CREATE INDEX idx_cargos_usuario_estatus ON cargos (id_usuario, estatus);

-- ---------------------------------------------------------------------
-- Tabla 3: pagos (encabezado del recibo)
-- ---------------------------------------------------------------------
CREATE TABLE pagos (
    id_pago               INT AUTO_INCREMENT PRIMARY KEY,
    id_usuario            INT NOT NULL,
    registrado_por        INT NOT NULL,
    fecha_pago            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    monto_total_recibido  DECIMAL(10,2) NOT NULL,
    metodo_pago           ENUM('EFECTIVO','TRANSFERENCIA','TARJETA') NOT NULL,
    referencia            VARCHAR(80) NULL,
    CONSTRAINT fk_pago_usuario  FOREIGN KEY (id_usuario)     REFERENCES usuarios(id_usuario),
    CONSTRAINT fk_pago_admin    FOREIGN KEY (registrado_por) REFERENCES usuarios(id_usuario),
    CONSTRAINT chk_pago_monto   CHECK (monto_total_recibido > 0)
) ENGINE=InnoDB;

CREATE INDEX idx_pagos_fecha ON pagos (fecha_pago);

-- ---------------------------------------------------------------------
-- Tabla 4: detalle_pagos (aplicación de parcialidades a cargos)
-- ---------------------------------------------------------------------
CREATE TABLE detalle_pagos (
    id_detalle     INT AUTO_INCREMENT PRIMARY KEY,
    id_pago        INT NOT NULL,
    id_cargo       INT NOT NULL,
    monto_abonado  DECIMAL(10,2) NOT NULL,
    CONSTRAINT fk_det_pago  FOREIGN KEY (id_pago)  REFERENCES pagos(id_pago),
    CONSTRAINT fk_det_cargo FOREIGN KEY (id_cargo) REFERENCES cargos(id_cargo),
    CONSTRAINT chk_det_monto CHECK (monto_abonado > 0),
    CONSTRAINT uq_det_pago_cargo UNIQUE (id_pago, id_cargo)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Tabla 5: egresos
-- ---------------------------------------------------------------------
CREATE TABLE egresos (
    id_egreso        INT AUTO_INCREMENT PRIMARY KEY,
    registrado_por   INT NOT NULL,
    concepto         VARCHAR(150) NOT NULL,
    categoria        VARCHAR(60)  NOT NULL,
    monto            DECIMAL(10,2) NOT NULL,
    fecha_egreso     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    comprobante_ref  VARCHAR(100) NULL,
    CONSTRAINT fk_egreso_admin FOREIGN KEY (registrado_por) REFERENCES usuarios(id_usuario),
    CONSTRAINT chk_egreso_monto CHECK (monto > 0)
) ENGINE=InnoDB;

CREATE INDEX idx_egresos_fecha ON egresos (fecha_egreso);

-- ---------------------------------------------------------------------
-- Tabla 6 (opcional): cortes_caja — bitácora de cortes ejecutados
-- ---------------------------------------------------------------------
CREATE TABLE cortes_caja (
    id_corte          INT AUTO_INCREMENT PRIMARY KEY,
    generado_por      INT NOT NULL,
    fecha_generacion  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    fecha_inicio      DATE NOT NULL,
    fecha_fin         DATE NOT NULL,
    saldo_inicial     DECIMAL(12,2) NOT NULL,
    total_ingresos    DECIMAL(12,2) NOT NULL,
    total_egresos     DECIMAL(12,2) NOT NULL,
    saldo_final       DECIMAL(12,2) NOT NULL,
    CONSTRAINT fk_corte_admin FOREIGN KEY (generado_por) REFERENCES usuarios(id_usuario),
    CONSTRAINT chk_corte_rango CHECK (fecha_fin >= fecha_inicio),
    CONSTRAINT chk_corte_cuadre CHECK (saldo_final = saldo_inicial + total_ingresos - total_egresos)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Inmutabilidad del historial de abonos (requisito 3.2)
-- Un abono registrado no se edita ni se borra; un error se corrige
-- con un movimiento nuevo.
-- ---------------------------------------------------------------------
DELIMITER $$
CREATE TRIGGER trg_detalle_no_update BEFORE UPDATE ON detalle_pagos
FOR EACH ROW
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Los abonos son inmutables: no se pueden modificar';
$$
CREATE TRIGGER trg_detalle_no_delete BEFORE DELETE ON detalle_pagos
FOR EACH ROW
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Los abonos son inmutables: no se pueden eliminar';
$$
CREATE TRIGGER trg_pagos_no_update BEFORE UPDATE ON pagos
FOR EACH ROW
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Los recibos de pago son inmutables';
$$
CREATE TRIGGER trg_pagos_no_delete BEFORE DELETE ON pagos
FOR EACH ROW
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Los recibos de pago son inmutables';
$$
DELIMITER ;

-- ---------------------------------------------------------------------
-- Vista: fondo disponible (tablero principal, requisito 3.3)
-- ---------------------------------------------------------------------
CREATE VIEW v_fondo_disponible AS
SELECT
    (SELECT COALESCE(SUM(monto_total_recibido),0) FROM pagos)   AS total_recaudado,
    (SELECT COALESCE(SUM(monto),0)                FROM egresos) AS total_gastado,
    (SELECT COALESCE(SUM(monto_total_recibido),0) FROM pagos)
  - (SELECT COALESCE(SUM(monto),0)                FROM egresos) AS saldo_disponible;

-- ---------------------------------------------------------------------
-- Procedimiento: corte de caja (reglas de la sección 5.1)
-- Se usa "< fin + 1 día" en lugar de DATE() BETWEEN: mismo resultado,
-- pero permite usar los índices de fecha.
-- ---------------------------------------------------------------------
DELIMITER $$
CREATE PROCEDURE sp_corte_caja(IN p_inicio DATE, IN p_fin DATE)
BEGIN
    DECLARE v_ing_prev DECIMAL(12,2);
    DECLARE v_egr_prev DECIMAL(12,2);
    DECLARE v_ing      DECIMAL(12,2);
    DECLARE v_egr      DECIMAL(12,2);

    IF p_fin < p_inicio THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La fecha final debe ser mayor o igual a la inicial';
    END IF;

    SELECT COALESCE(SUM(monto_total_recibido),0) INTO v_ing_prev FROM pagos   WHERE fecha_pago   < p_inicio;
    SELECT COALESCE(SUM(monto),0)                INTO v_egr_prev FROM egresos WHERE fecha_egreso < p_inicio;
    SELECT COALESCE(SUM(monto_total_recibido),0) INTO v_ing FROM pagos
        WHERE fecha_pago >= p_inicio AND fecha_pago < p_fin + INTERVAL 1 DAY;
    SELECT COALESCE(SUM(monto),0) INTO v_egr FROM egresos
        WHERE fecha_egreso >= p_inicio AND fecha_egreso < p_fin + INTERVAL 1 DAY;

    -- 1) Resumen
    SELECT p_inicio                        AS fecha_inicio,
           p_fin                           AS fecha_fin,
           v_ing_prev - v_egr_prev         AS saldo_inicial,
           v_ing                           AS total_ingresos,
           v_egr                           AS total_egresos,
           v_ing - v_egr                   AS flujo_neto,
           v_ing_prev - v_egr_prev + v_ing - v_egr AS saldo_final;

    -- 2) Detalle de ingresos por miembro, concepto y método
    SELECT p.id_pago, p.fecha_pago, u.numero_socio, u.nombre_completo,
           c.concepto, d.monto_abonado, p.metodo_pago, p.referencia
    FROM pagos p
    JOIN usuarios u       ON u.id_usuario = p.id_usuario
    JOIN detalle_pagos d  ON d.id_pago    = p.id_pago
    JOIN cargos c         ON c.id_cargo   = d.id_cargo
    WHERE p.fecha_pago >= p_inicio AND p.fecha_pago < p_fin + INTERVAL 1 DAY
    ORDER BY p.fecha_pago, p.id_pago;

    -- 3) Detalle de egresos
    SELECT id_egreso, fecha_egreso, categoria, concepto, monto, comprobante_ref
    FROM egresos
    WHERE fecha_egreso >= p_inicio AND fecha_egreso < p_fin + INTERVAL 1 DAY
    ORDER BY fecha_egreso;
END $$
DELIMITER ;

-- =====================================================================
--  DATOS SEMILLA
--  Contraseñas (BCrypt, costo 10):
--    admin@asociacion.mx   -> Admin123*
--    socios                -> Socio123*
-- =====================================================================
INSERT INTO usuarios (id_usuario, numero_socio, nombre_completo, correo, password_hash, rol, cuota_mensual_base) VALUES
(1, NULL,     'Administrador General', 'admin@asociacion.mx', '$2b$10$2I74oSDJFOL.DiSmvlwxZeiPWoEm19cXvakt8aa88B0BYM12miqNO', 'ADMIN',   0.00),
(2, 'SOC-001','Ana López Ruiz',        'ana@correo.mx',       '$2b$10$zcGIJP/fYJcuslawvVk3cuIRL53jC23QewmYb/SX27Y7U974I0jta', 'MIEMBRO', 500.00),
(3, 'SOC-002','Bruno Méndez Soto',     'bruno@correo.mx',     '$2b$10$zcGIJP/fYJcuslawvVk3cuIRL53jC23QewmYb/SX27Y7U974I0jta', 'MIEMBRO', 500.00),
(4, 'SOC-003','Carla Vega Torres',     'carla@correo.mx',     '$2b$10$zcGIJP/fYJcuslawvVk3cuIRL53jC23QewmYb/SX27Y7U974I0jta', 'MIEMBRO', 350.00);

-- Cargos (montos ya consistentes con los abonos de abajo)
INSERT INTO cargos (id_cargo, id_usuario, tipo_cargo, concepto, periodo_mes, periodo_anio, monto_total, monto_pagado, saldo_pendiente, estatus, fecha_emision, fecha_vencimiento) VALUES
(1, 2, 'CUOTA_MENSUAL',  'Cuota Ordinaria Octubre 2026',   10, 2026, 500.00, 500.00,   0.00, 'LIQUIDADO', '2026-10-01', '2026-10-15'),
(2, 2, 'CUOTA_MENSUAL',  'Cuota Ordinaria Noviembre 2026', 11, 2026, 500.00, 500.00,   0.00, 'LIQUIDADO', '2026-11-01', '2026-11-15'),
(3, 3, 'CUOTA_MENSUAL',  'Cuota Ordinaria Octubre 2026',   10, 2026, 500.00, 250.00, 250.00, 'PARCIAL',   '2026-10-01', '2026-10-15'),
(4, 3, 'CUOTA_MENSUAL',  'Cuota Ordinaria Noviembre 2026', 11, 2026, 500.00,   0.00, 500.00, 'PENDIENTE', '2026-11-01', '2026-11-15'),
(5, 4, 'CUOTA_MENSUAL',  'Cuota Ordinaria Octubre 2026',   10, 2026, 350.00, 350.00,   0.00, 'LIQUIDADO', '2026-10-01', '2026-10-15'),
(6, 4, 'CUOTA_MENSUAL',  'Cuota Ordinaria Noviembre 2026', 11, 2026, 350.00,   0.00, 350.00, 'PENDIENTE', '2026-11-01', '2026-11-15'),
(7, 2, 'EXTRAORDINARIO', 'Cooperación Evento Anual 2026', NULL, NULL, 300.00,   0.00, 300.00, 'PENDIENTE', '2026-10-20', '2026-12-15'),
(8, 3, 'EXTRAORDINARIO', 'Cooperación Evento Anual 2026', NULL, NULL, 300.00,   0.00, 300.00, 'PENDIENTE', '2026-10-20', '2026-12-15'),
(9, 4, 'EXTRAORDINARIO', 'Cooperación Evento Anual 2026', NULL, NULL, 300.00, 300.00,   0.00, 'LIQUIDADO', '2026-10-20', '2026-12-15');

-- Pagos (recibos)
INSERT INTO pagos (id_pago, id_usuario, registrado_por, fecha_pago, monto_total_recibido, metodo_pago, referencia) VALUES
(1, 2, 1, '2026-10-05 10:15:00', 500.00, 'EFECTIVO',      NULL),
(2, 2, 1, '2026-11-03 09:40:00', 200.00, 'TRANSFERENCIA', 'SPEI-883201'),
(3, 2, 1, '2026-11-20 17:05:00', 300.00, 'EFECTIVO',      NULL),
(4, 3, 1, '2026-10-10 12:30:00', 250.00, 'TARJETA',       'AUT-552910'),
(5, 4, 1, '2026-11-15 11:00:00', 650.00, 'TRANSFERENCIA', 'SPEI-990417');

-- Aplicación de los pagos a los cargos
--  * Ana liquida noviembre en 2 parcialidades (pagos 2 y 3)
--  * Carla cubre 2 cargos con un solo recibo (pago 5)
INSERT INTO detalle_pagos (id_pago, id_cargo, monto_abonado) VALUES
(1, 1, 500.00),
(2, 2, 200.00),
(3, 2, 300.00),
(4, 3, 250.00),
(5, 5, 350.00),
(5, 9, 300.00);

-- Egresos
INSERT INTO egresos (registrado_por, concepto, categoria, monto, fecha_egreso, comprobante_ref) VALUES
(1, 'Hojas, tóner y carpetas',         'Papelería',      150.00, '2026-10-20 13:00:00', 'NOTA-0045'),
(1, 'Reparación de puerta del salón',  'Mantenimiento',  400.00, '2026-11-10 16:20:00', 'FAC-A1290'),
(1, 'Pago de internet noviembre',      'Servicios',      200.00, '2026-11-25 09:00:00', 'FAC-TEL-7781');

-- =====================================================================
--  CONSULTAS DE VERIFICACIÓN (resultados esperados en comentarios)
-- =====================================================================
-- Fondo: recaudado 1900.00, gastado 750.00, disponible 1150.00
-- SELECT * FROM v_fondo_disponible;

-- Corte de noviembre: saldo inicial 600.00 (750 - 150), ingresos 1150.00,
-- egresos 600.00, flujo 550.00, saldo final 1150.00
-- CALL sp_corte_caja('2026-11-01', '2026-11-30');

-- Cada cargo cuadra con la suma de sus abonos (debe devolver 0 filas)
-- SELECT c.id_cargo, c.monto_pagado, COALESCE(SUM(d.monto_abonado),0) AS suma_abonos
-- FROM cargos c LEFT JOIN detalle_pagos d ON d.id_cargo = c.id_cargo
-- GROUP BY c.id_cargo, c.monto_pagado HAVING c.monto_pagado <> suma_abonos;

-- Cada recibo cuadra con su desglose (debe devolver 0 filas)
-- SELECT p.id_pago, p.monto_total_recibido, SUM(d.monto_abonado) AS suma_detalle
-- FROM pagos p JOIN detalle_pagos d ON d.id_pago = p.id_pago
-- GROUP BY p.id_pago, p.monto_total_recibido HAVING p.monto_total_recibido <> suma_detalle;
