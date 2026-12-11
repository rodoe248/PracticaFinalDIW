import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../db.js';
import { HttpError } from '../utils/validacion.js';

const router = Router();

// POST /api/auth/login   body: { "correo": "...", "password": "..." }
router.post('/login', async (req, res) => {
  // 1. Leer y limpiar los datos recibidos
  const correo = typeof req.body?.correo === 'string' ? req.body.correo.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!correo || !password) {
    throw new HttpError(400, 'Correo y contraseña son obligatorios');
  }

  // 2. Buscar al usuario por correo
  const [filas] = await pool.query(
    `SELECT id_usuario, numero_socio, nombre_completo, correo, password_hash, rol, activo
       FROM usuarios
      WHERE correo = ?`,
    [correo],
  );
  const usuario = filas[0];

  // 3. Comparar la contraseña escrita con el hash guardado
  const passwordCorrecta = usuario
    ? await bcrypt.compare(password, usuario.password_hash)
    : false;

  // Mismo mensaje si el correo no existe o si la contraseña está mal
  if (!usuario || !usuario.activo || !passwordCorrecta) {
    throw new HttpError(401, 'Correo o contraseña incorrectos');
  }

  // 4. Crear el token de sesión
  const token = jwt.sign(
    {
      sub: String(usuario.id_usuario),
      rol: usuario.rol,
      nombre: usuario.nombre_completo,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRA || '8h' },
  );

  // 5. Responder con el token y los datos públicos del usuario (sin el hash)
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

export default router;