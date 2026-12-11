import { Router } from 'express';
import { pool } from '../db.js';
import { registrarPago } from '../services/pagos.service.js';
import { HttpError, enteroPositivo, fechaOpcional } from '../utils/validacion.js';

const router = Router();

// ---------- GET /api/pagos?desde=2026-11-01&hasta=2026-11-30 ----------
router.get('/', async (req, res) => {
  const desde = fechaOpcional(req.query.desde, 'desde');
  const hasta = fechaOpcional(req.query.hasta, 'hasta');

  const condiciones = [];
  const valores = [];
  if (desde) {
    condiciones.push('p.fecha_pago >= ?');
    valores.push(desde);
  }
  if (hasta) {
    condiciones.push('p.fecha_pago < DATE_ADD(?, INTERVAL 1 DAY)');
    valores.push(hasta);
  }
  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT p.*, u.numero_socio, u.nombre_completo, a.nombre_completo AS capturado_por
       FROM pagos p
       JOIN usuarios u ON u.id_usuario = p.id_usuario
       JOIN usuarios a ON a.id_usuario = p.registrado_por
      ${where}
      ORDER BY p.fecha_pago DESC, p.id_pago DESC`,
    valores,
  );
  res.json(filas);
});

// ---------- GET /api/pagos/:id  (recibo con su desglose) ----------
router.get('/:id', async (req, res) => {
  const id = enteroPositivo(req.params.id, 'id');

  const [recibos] = await pool.query(
    `SELECT p.*, u.numero_socio, u.nombre_completo
       FROM pagos p
       JOIN usuarios u ON u.id_usuario = p.id_usuario
      WHERE p.id_pago = ?`,
    [id],
  );
  if (!recibos[0]) throw new HttpError(404, 'Recibo no encontrado');

  const [detalle] = await pool.query(
    `SELECT d.id_detalle, d.id_cargo, c.concepto, c.tipo_cargo, d.monto_abonado
       FROM detalle_pagos d
       JOIN cargos c ON c.id_cargo = d.id_cargo
      WHERE d.id_pago = ?`,
    [id],
  );

  res.json({ ...recibos[0], detalle });
});

// ---------- POST /api/pagos ----------
router.post('/', async (req, res) => {
  const resultado = await registrarPago(req.body, req.usuario.id);
  res.status(201).json(resultado);
});

export default router;