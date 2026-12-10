import express from 'express';
import { pool } from './db.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());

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