import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../db.js';
import { HttpError } from '../utils/validacion.js';
import { requiereSesion } from '../middleware/auth.js';

const router = Router();

// POST /api/auth/login   body: { "correo": "...", "password": "..." }
router.post('/login', async (req, res) => {
  const correo = typeof req.body?.correo === 'string' ? req.body.correo.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!correo || !password) {
    throw new HttpError(400, 'Correo y contraseña son obligatorios');
  }

  const [filas] = await pool.query(
    `SELECT id_usuario, numero_socio, nombre_completo, correo, password_hash, rol, activo
       FROM usuarios
      WHERE correo = ?`,
    [correo],
  );
  const usuario = filas[0];

  const passwordCorrecta = usuario
    ? await bcrypt.compare(password, usuario.password_hash)
    : false;

  if (!usuario || !usuario.activo || !passwordCorrecta) {
    throw new HttpError(401, 'Correo o contraseña incorrectos');
  }

  const token = jwt.sign(
    {
      sub: String(usuario.id_usuario),
      rol: usuario.rol,
      nombre: usuario.nombre_completo,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRA || '8h' },
  );

  res.json({
    token,
    usuario: {
      id_usuario: usuario.id_usuario,
      numero_socio: usuario.numero_socio,
      nombre_completo: usuario.nombre_completo,
      correo: usuario.correo,
      rol: usuario.rol,
    },
  });
});

// GET /api/auth/yo   → datos del usuario dueño del token
router.get('/yo', requiereSesion, async (req, res) => {
  const [filas] = await pool.query(
    `SELECT id_usuario, numero_socio, nombre_completo, correo, rol
       FROM usuarios
      WHERE id_usuario = ? AND activo`,
    [req.usuario.id],
  );
  if (!filas[0]) {
    throw new HttpError(401, 'Usuario inactivo o inexistente');
  }
  res.json(filas[0]);
});

export default router;