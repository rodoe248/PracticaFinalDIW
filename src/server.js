import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';
import { rutaNoEncontrada, manejadorErrores } from './middleware/errores.js';
import { requiereSesion, requiereRol } from './middleware/auth.js';
import authRoutes from './routes/auth.routes.js';
import portalRoutes from './routes/portal.routes.js';
import miembrosRoutes from './routes/miembros.routes.js';
import cargosRoutes from './routes/cargos.routes.js';
import pagosRoutes from './routes/pagos.routes.js';
import egresosRoutes from './routes/egresos.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import corteRoutes from './routes/corte.routes.js';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('Falta JWT_SECRET en .env (mínimo 32 caracteres).');
  process.exit(1);
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Ruta absoluta de la carpeta public/ (está un nivel arriba de src/)
const carpetaPublic = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(express.static(carpetaPublic));

// ---------- Rutas públicas ----------
app.get('/api/salud', async (req, res) => {
  try {
    const [filas] = await pool.query(
      `SELECT VERSION() AS version_mysql,
              NOW() AS hora_bd,
              (SELECT COUNT(*) FROM usuarios) AS total_usuarios`
    );
    res.json({ estado: 'ok', base_de_datos: filas[0] });
  } catch (err) {
    console.error('Error en /api/salud:', err.message);
    res.status(503).json({ estado: 'error', mensaje: 'La base de datos no responde' });
  }
});

app.use('/api/auth', authRoutes);

// ---------- Rutas del MIEMBRO ----------
app.use('/api/portal', requiereSesion, requiereRol('MIEMBRO'), portalRoutes);

// ---------- Rutas del ADMIN ----------
const soloAdmin = [requiereSesion, requiereRol('ADMIN')];
app.use('/api/dashboard', soloAdmin, dashboardRoutes);
app.use('/api/miembros', soloAdmin, miembrosRoutes);
app.use('/api/cargos', soloAdmin, cargosRoutes);
app.use('/api/pagos', soloAdmin, pagosRoutes);
app.use('/api/egresos', soloAdmin, egresosRoutes);
app.use('/api/corte', soloAdmin, corteRoutes);

// ---------- Siempre al final: 404 y errores ----------
app.use('/api', rutaNoEncontrada);
app.use(manejadorErrores);

// ---------- Arranque ----------
try {
  await pool.query('SELECT 1');
  app.listen(PORT, () => {
    console.log(`Servidor listo en http://localhost:${PORT}`);
  });
} catch (err) {
  console.error('No se pudo conectar a MySQL:', err.message);
  console.error('Revisa los datos de conexión en tu archivo .env');
  process.exit(1);
}