import jwt from 'jsonwebtoken';
import { HttpError } from '../utils/validacion.js';

// Exige un token válido en el encabezado:  Authorization: Bearer <token>
export function requiereSesion(req, res, next) {
  const [tipo, token] = (req.headers.authorization || '').split(' ');
  if (tipo !== 'Bearer' || !token) {
    throw new HttpError(401, 'Sesión requerida');
  }

  let datos;
  try {
    datos = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw new HttpError(401, 'Sesión inválida o expirada');
  }

  // Guardamos quién es el usuario para que las siguientes funciones lo usen.
  // El id SIEMPRE sale del token firmado, nunca de la URL ni del body.
  req.usuario = { id: Number(datos.sub), rol: datos.rol, nombre: datos.nombre };
  next();
}

// Deja pasar solo a los roles indicados. Uso: requiereRol('ADMIN')
export function requiereRol(...roles) {
  return (req, res, next) => {
    if (!req.usuario || !roles.includes(req.usuario.rol)) {
      throw new HttpError(403, 'No tienes permiso para esta acción');
    }
    next();
  };
}