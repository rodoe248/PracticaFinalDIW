import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

// ---------- GET /api/dashboard ----------
router.get('/', async (req, res) => {
  const [
    [fondo],
    [cartera],
    [ultimosPagos],
    [ultimosEgresos],
  ] = await Promise.all([
    pool.query('SELECT * FROM v_fondo_disponible'),
    pool.query(
      `SELECT
         (SELECT COUNT(*) FROM usuarios WHERE rol = 'MIEMBRO' AND activo) AS miembros_activos,
         (SELECT COUNT(*) FROM cargos WHERE estatus <> 'LIQUIDADO')        AS cargos_abiertos,
         (SELECT COALESCE(SUM(saldo_pendiente), 0) FROM cargos)            AS adeudo_total`,
    ),
    pool.query(
      `SELECT p.id_pago, p.fecha_pago, u.nombre_completo, p.monto_total_recibido, p.metodo_pago
         FROM pagos p
         JOIN usuarios u ON u.id_usuario = p.id_usuario
        ORDER BY p.fecha_pago DESC, p.id_pago DESC
        LIMIT 5`,
    ),
    pool.query(
      `SELECT id_egreso, fecha_egreso, concepto, categoria, monto
         FROM egresos
        ORDER BY fecha_egreso DESC, id_egreso DESC
        LIMIT 5`,
    ),
  ]);

  res.json({
    fondo: fondo[0],
    cartera: cartera[0],
    ultimos_pagos: ultimosPagos,
    ultimos_egresos: ultimosEgresos,
  });
});

export default router;