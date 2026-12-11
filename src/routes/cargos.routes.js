import { Router } from 'express';
import { pool } from '../db.js';
import {
  HttpError, MESES, aCentavos, aPesos, enteroPositivo, fechaOpcional, textoRequerido, hoy,
} from '../utils/validacion.js';

const router = Router();
const ESTATUS = ['PENDIENTE', 'PARCIAL', 'LIQUIDADO'];
const TIPOS = ['CUOTA_MENSUAL', 'EXTRAORDINARIO'];

// La fecha de vencimiento es opcional, pero si viene no puede ser anterior a hoy
function validarVencimiento(valor) {
  const venc = fechaOpcional(valor, 'fecha_vencimiento');
  if (venc && venc < hoy()) {
    throw new HttpError(400, 'La fecha de vencimiento no puede ser anterior a hoy');
  }
  return venc;
}

// ---------- GET /api/cargos?id_usuario=3&estatus=PENDIENTE&tipo=EXTRAORDINARIO ----------
router.get('/', async (req, res) => {
  const condiciones = [];
  const valores = [];

  if (req.query.id_usuario !== undefined) {
    condiciones.push('c.id_usuario = ?');
    valores.push(enteroPositivo(req.query.id_usuario, 'id_usuario'));
  }
  if (req.query.estatus !== undefined) {
    if (!ESTATUS.includes(req.query.estatus)) {
      throw new HttpError(400, `estatus debe ser uno de: ${ESTATUS.join(', ')}`);
    }
    condiciones.push('c.estatus = ?');
    valores.push(req.query.estatus);
  }
  if (req.query.tipo !== undefined) {
    if (!TIPOS.includes(req.query.tipo)) {
      throw new HttpError(400, `tipo debe ser uno de: ${TIPOS.join(', ')}`);
    }
    condiciones.push('c.tipo_cargo = ?');
    valores.push(req.query.tipo);
  }

  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT c.*, u.numero_socio, u.nombre_completo
       FROM cargos c
       JOIN usuarios u ON u.id_usuario = c.id_usuario
      ${where}
      ORDER BY c.fecha_emision DESC, c.id_cargo DESC`,
    valores,
  );
  res.json(filas);
});

// ---------- POST /api/cargos/mensuales ----------
// body: { "mes": 12, "anio": 2026, "fecha_vencimiento": "2026-12-20" }
router.post('/mensuales', async (req, res) => {
  const mes = enteroPositivo(req.body?.mes, 'mes');
  const anio = enteroPositivo(req.body?.anio, 'anio');
  if (mes > 12) throw new HttpError(400, 'El mes debe estar entre 1 y 12');
  if (anio < 2000 || anio > 2100) throw new HttpError(400, 'El año está fuera de rango');
  const venc = validarVencimiento(req.body?.fecha_vencimiento);

  const concepto = `Cuota Ordinaria ${MESES[mes - 1]} ${anio}`;

  const [resultado] = await pool.query(
    `INSERT INTO cargos (id_usuario, tipo_cargo, concepto, periodo_mes, periodo_anio,
                         monto_total, monto_pagado, saldo_pendiente, estatus,
                         fecha_emision, fecha_vencimiento)
     SELECT u.id_usuario, 'CUOTA_MENSUAL', ?, ?, ?,
            u.cuota_mensual_base, 0, u.cuota_mensual_base, 'PENDIENTE',
            CURDATE(), ?
       FROM usuarios u
      WHERE u.rol = 'MIEMBRO'
        AND u.activo
        AND u.cuota_mensual_base > 0
        AND NOT EXISTS (
              SELECT 1 FROM cargos c
               WHERE c.id_usuario = u.id_usuario
                 AND c.tipo_cargo = 'CUOTA_MENSUAL'
                 AND c.periodo_mes = ?
                 AND c.periodo_anio = ?
            )`,
    [concepto, mes, anio, venc, mes, anio],
  );

  res.status(201).json({ concepto, cargos_generados: resultado.affectedRows });
});

// ---------- POST /api/cargos/extraordinarios ----------
// A un socio:      { "concepto": "...", "monto": 100, "id_usuario": 3 }
// A todo el padrón: { "concepto": "...", "monto": 200, "todos": true }
router.post('/extraordinarios', async (req, res) => {
  const b = req.body ?? {};
  const concepto = textoRequerido(b.concepto, 'concepto', 150);
  const centavos = aCentavos(b.monto, 'monto');
  if (centavos <= 0) throw new HttpError(400, 'El monto debe ser mayor a cero');
  const monto = aPesos(centavos);
  const venc = validarVencimiento(b.fecha_vencimiento);

  // Caso 1: a todos los socios activos
  if (b.todos === true) {
    const [resultado] = await pool.query(
      `INSERT INTO cargos (id_usuario, tipo_cargo, concepto, monto_total, monto_pagado,
                           saldo_pendiente, estatus, fecha_emision, fecha_vencimiento)
       SELECT id_usuario, 'EXTRAORDINARIO', ?, ?, 0, ?, 'PENDIENTE', CURDATE(), ?
         FROM usuarios
        WHERE rol = 'MIEMBRO' AND activo`,
      [concepto, monto, monto, venc],
    );
    return res.status(201).json({ cargos_generados: resultado.affectedRows });
  }

  // Caso 2: a un socio en particular
  const idUsuario = enteroPositivo(b.id_usuario, 'id_usuario');
  const [socios] = await pool.query(
    `SELECT id_usuario FROM usuarios WHERE id_usuario = ? AND rol = 'MIEMBRO' AND activo`,
    [idUsuario],
  );
  if (!socios[0]) throw new HttpError(404, 'Miembro activo no encontrado');

  const [resultado] = await pool.query(
    `INSERT INTO cargos (id_usuario, tipo_cargo, concepto, monto_total, monto_pagado,
                         saldo_pendiente, estatus, fecha_emision, fecha_vencimiento)
     VALUES (?, 'EXTRAORDINARIO', ?, ?, 0, ?, 'PENDIENTE', CURDATE(), ?)`,
    [idUsuario, concepto, monto, monto, venc],
  );
  res.status(201).json({ id_cargo: resultado.insertId, cargos_generados: 1 });
});

export default router;