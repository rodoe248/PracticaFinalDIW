import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db.js';
import { obtenerEstadoCuenta } from '../services/estadoCuenta.service.js';
import {
  HttpError, aCentavos, aPesos, enteroPositivo, textoRequerido, textoOpcional,
} from '../utils/validacion.js';

const router = Router();

// ---------- Validaciones propias de este módulo ----------
const FORMATO_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validarCorreo(valor) {
  const correo = textoRequerido(valor, 'correo', 100).toLowerCase();
  if (!FORMATO_CORREO.test(correo)) {
    throw new HttpError(400, 'El correo no tiene un formato válido');
  }
  return correo;
}

function validarPassword(valor) {
  if (typeof valor !== 'string' || valor.length < 8) {
    throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres');
  }
  if (valor.length > 72) {
    throw new HttpError(400, 'La contraseña admite máximo 72 caracteres');
  }
  return valor;
}

function validarCuota(valor) {
  const centavos = aCentavos(valor, 'cuota_mensual_base');
  if (centavos < 0) {
    throw new HttpError(400, 'La cuota no puede ser negativa');
  }
  return aPesos(centavos);
}

// ---------- GET /api/miembros ----------
router.get('/', async (req, res) => {
  const [filas] = await pool.query(
    `SELECT u.id_usuario, u.numero_socio, u.nombre_completo, u.correo,
            u.cuota_mensual_base, u.activo, u.fecha_registro,
            COALESCE(SUM(c.saldo_pendiente), 0) AS saldo_pendiente
       FROM usuarios u
       LEFT JOIN cargos c ON c.id_usuario = u.id_usuario
      WHERE u.rol = 'MIEMBRO'
      GROUP BY u.id_usuario
      ORDER BY u.numero_socio`,
  );
  res.json(filas);
});

// ---------- POST /api/miembros ----------
router.post('/', async (req, res) => {
  const b = req.body ?? {};
  const numeroSocio = textoRequerido(b.numero_socio, 'numero_socio', 20);
  const nombre = textoRequerido(b.nombre_completo, 'nombre_completo', 120);
  const correo = validarCorreo(b.correo);
  const password = validarPassword(b.password);
  const cuota = validarCuota(b.cuota_mensual_base ?? 0);

  const hash = await bcrypt.hash(password, 10);

  const [resultado] = await pool.query(
    `INSERT INTO usuarios (numero_socio, nombre_completo, correo, password_hash, rol, cuota_mensual_base)
     VALUES (?, ?, ?, ?, 'MIEMBRO', ?)`,
    [numeroSocio, nombre, correo, hash, cuota],
  );
  res.status(201).json({ id_usuario: resultado.insertId });
});

// ---------- PATCH /api/miembros/:id ----------
router.patch('/:id', async (req, res) => {
  const id = enteroPositivo(req.params.id, 'id');
  const b = req.body ?? {};

  const nombre = textoOpcional(b.nombre_completo, 'nombre_completo', 120);
  const correo = b.correo === undefined ? null : validarCorreo(b.correo);
  const cuota = b.cuota_mensual_base === undefined ? null : validarCuota(b.cuota_mensual_base);

  if (b.activo !== undefined && typeof b.activo !== 'boolean') {
    throw new HttpError(400, 'El campo "activo" debe ser true o false');
  }
  const activo = b.activo === undefined ? null : b.activo;

  const hash = b.password === undefined
    ? null
    : await bcrypt.hash(validarPassword(b.password), 10);

  const [resultado] = await pool.query(
    `UPDATE usuarios
        SET nombre_completo    = COALESCE(?, nombre_completo),
            correo             = COALESCE(?, correo),
            cuota_mensual_base = COALESCE(?, cuota_mensual_base),
            activo             = COALESCE(?, activo),
            password_hash      = COALESCE(?, password_hash)
      WHERE id_usuario = ? AND rol = 'MIEMBRO'`,
    [nombre, correo, cuota, activo, hash, id],
  );
  if (resultado.affectedRows === 0) {
    throw new HttpError(404, 'Miembro no encontrado');
  }
  res.json({ mensaje: 'Miembro actualizado' });
});

// ---------- GET /api/miembros/:id/estado-cuenta ----------
router.get('/:id/estado-cuenta', async (req, res) => {
  const id = enteroPositivo(req.params.id, 'id');
  res.json(await obtenerEstadoCuenta(id));
});

export default router;