import { HttpError } from '../utils/validacion.js';

// Cualquier ruta /api que no exista responde 404 en JSON
export function rutaNoEncontrada(req, res) {
  res.status(404).json({ error: 'Ruta no encontrada' });
}

// Todos los errores del servidor terminan aquí y se convierten en JSON.
// Debe tener 4 parámetros para que Express sepa que es un manejador de errores.
export function manejadorErrores(err, req, res, next) {
  // Errores que lanzamos nosotros con HttpError
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }

  // Errores al leer el cuerpo JSON de la petición
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'El cuerpo de la petición no es JSON válido' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'La petición es demasiado grande' });
  }

  // Errores de MySQL causados por datos inválidos
  switch (err.code) {
    case 'ER_DUP_ENTRY':
      return res.status(409).json({ error: 'Ya existe un registro con ese valor' });
    case 'ER_CHECK_CONSTRAINT_VIOLATED':
      return res.status(400).json({ error: 'Los datos no cumplen las reglas de la base de datos' });
    case 'ER_NO_REFERENCED_ROW_2':
    case 'ER_ROW_IS_REFERENCED_2':
      return res.status(400).json({ error: 'Referencia inválida a otro registro' });
    case 'ER_SIGNAL_EXCEPTION':
      return res.status(400).json({ error: err.sqlMessage });
  }

  // Cualquier otro error: detalle en la terminal, mensaje genérico al cliente
  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor' });
}