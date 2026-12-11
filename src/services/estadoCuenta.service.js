import { pool } from '../db.js';
import { HttpError } from '../utils/validacion.js';

// Devuelve todo el estado de cuenta de un miembro:
// sus datos, totales, cargos y abonos.
export async function obtenerEstadoCuenta(idUsuario) {
  // 1. Datos del socio
  const [socios] = await pool.query(
    `SELECT id_usuario, numero_socio, nombre_completo, correo, cuota_mensual_base, activo
       FROM usuarios
      WHERE id_usuario = ? AND rol = 'MIEMBRO'`,
    [idUsuario],
  );
  const socio = socios[0];
  if (!socio) {
    throw new HttpError(404, 'Miembro no encontrado');
  }

  // 2. Totales
  const [totales] = await pool.query(
    `SELECT COALESCE(SUM(monto_total), 0)     AS total_cargado,
            COALESCE(SUM(monto_pagado), 0)    AS total_pagado,
            COALESCE(SUM(saldo_pendiente), 0) AS saldo_pendiente
       FROM cargos
      WHERE id_usuario = ?`,
    [idUsuario],
  );

  // 3. Cargos (cuotas mensuales y extraordinarios)
  const [cargos] = await pool.query(
    `SELECT id_cargo, tipo_cargo, concepto, periodo_mes, periodo_anio,
            monto_total, monto_pagado, saldo_pendiente, estatus,
            fecha_emision, fecha_vencimiento
       FROM cargos
      WHERE id_usuario = ?
      ORDER BY fecha_emision, id_cargo`,
    [idUsuario],
  );

  // 4. Abonos: cada parcialidad con su recibo y el cargo al que se aplicó
  const [abonos] = await pool.query(
    `SELECT p.id_pago, p.fecha_pago, p.metodo_pago, p.referencia,
            d.id_cargo, c.concepto, d.monto_abonado
       FROM pagos p
       JOIN detalle_pagos d ON d.id_pago = p.id_pago
       JOIN cargos c        ON c.id_cargo = d.id_cargo
      WHERE p.id_usuario = ?
      ORDER BY p.fecha_pago DESC, p.id_pago DESC`,
    [idUsuario],
  );

  return { socio, resumen: totales[0], cargos, abonos };
}