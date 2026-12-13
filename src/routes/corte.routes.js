import { Router } from 'express';
import { pool } from '../db.js';
import { calcularCorte, corteACsv, guardarCorte } from '../services/corte.service.js';

const router = Router();

// GET /api/corte?inicio=2026-11-01&fin=2026-11-30
router.get('/', async (req, res) => {
  res.json(await calcularCorte(req.query.inicio, req.query.fin));
});

// GET /api/corte/csv?inicio=...&fin=...
router.get('/csv', async (req, res) => {
  const corte = await calcularCorte(req.query.inicio, req.query.fin);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="corte_${corte.fecha_inicio}_a_${corte.fecha_fin}.csv"`,
  );
  res.send(corteACsv(corte));
});

// POST /api/corte   body: { "inicio": "...", "fin": "..." }
router.post('/', async (req, res) => {
  const corte = await calcularCorte(req.body?.inicio, req.body?.fin);
  const idCorte = await guardarCorte(corte, req.usuario.id);
  res.status(201).json({ id_corte: idCorte, ...corte });
});

// GET /api/corte/historial
router.get('/historial', async (req, res) => {
  const [filas] = await pool.query(
    `SELECT k.*, u.nombre_completo AS generado_por_nombre
       FROM cortes_caja k
       JOIN usuarios u ON u.id_usuario = k.generado_por
      ORDER BY k.fecha_generacion DESC`,
  );
  res.json(filas);
});

export default router;