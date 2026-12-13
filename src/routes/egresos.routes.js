import { Router } from 'express';
import { pool, enTransaccion } from '../db.js';
import {
  HttpError, aCentavos, aPesos, fechaOpcional, textoOpcional, textoRequerido, hoy,
} from '../utils/validacion.js';

const router = Router();

// ---------- GET /api/egresos?desde=...&hasta=...&categoria=... ----------
router.get('/', async (req, res) => {
  const desde = fechaOpcional(req.query.desde, 'desde');
  const hasta = fechaOpcional(req.query.hasta, 'hasta');

  const condiciones = [];
  const valores = [];
  if (desde) {
    condiciones.push('e.fecha_egreso >= ?');
    valores.push(desde);
  }
  if (hasta) {
    condiciones.push('e.fecha_egreso < DATE_ADD(?, INTERVAL 1 DAY)');
    valores.push(hasta);
  }
  if (req.query.categoria) {
    condiciones.push('e.categoria = ?');
    valores.push(String(req.query.categoria));
  }
  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT e.*, u.nombre_completo AS capturado_por
       FROM egresos e
       JOIN usuarios u ON u.id_usuario = e.registrado_por
      ${where}
      ORDER BY e.fecha_egreso DESC, e.id_egreso DESC`,
    valores,
  );
  res.json(filas);
});

// ---------- POST /api/egresos ----------
// body: { concepto, categoria, monto, fecha_egreso?: 'AAAA-MM-DD', comprobante_ref? }
router.post('/', async (req, res) => {
  const b = req.body ?? {};
  const concepto = textoRequerido(b.concepto, 'concepto', 150);
  const categoria = textoRequerido(b.categoria, 'categoria', 60);
  const centavos = aCentavos(b.monto, 'monto');
  if (centavos <= 0) {
    throw new HttpError(400, 'El monto debe ser mayor a cero');
  }
  const comprobante = textoOpcional(b.comprobante_ref, 'comprobante_ref', 100);

  const fecha = fechaOpcional(b.fecha_egreso, 'fecha_egreso');
  if (fecha && fecha > hoy()) {
    throw new HttpError(400, 'La fecha del egreso no puede ser futura');
  }
  // Sin fecha o con la de hoy → hora exacta actual. Con fecha pasada → mediodía de ese día.
  const fechaHora = fecha && fecha !== hoy() ? `${fecha} 12:00:00` : null;

  const resultado = await enTransaccion(async (conn) => {
    const [insercion] = await conn.query(
      `INSERT INTO egresos (registrado_por, concepto, categoria, monto, fecha_egreso, comprobante_ref)
       VALUES (?, ?, ?, ?, COALESCE(?, NOW()), ?)`,
      [req.usuario.id, concepto, categoria, aPesos(centavos), fechaHora, comprobante],
    );
    const [fondo] = await conn.query('SELECT * FROM v_fondo_disponible');
    return { id_egreso: insercion.insertId, fondo: fondo[0] };
  });

  res.status(201).json(resultado);
});

export default router;