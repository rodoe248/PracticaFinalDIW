import mysql from 'mysql2/promise';

const esLocal = ['localhost', '127.0.0.1'].includes(process.env.DB_HOST);

export const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true,
  // MySQL 8 (caching_sha2_password) necesita la llave RSA del servidor en la primera
  // conexión. Solo se permite en conexiones locales, donde no hay red que interceptar.
  allowPublicKeyRetrieval: esLocal,
});

// Ejecuta fn(conn) dentro de una transacción.
// Si todo sale bien → COMMIT (se guarda todo).
// Si algo lanza un error → ROLLBACK (no se guarda nada).
export async function enTransaccion(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const resultado = await fn(conn);
    await conn.commit();
    return resultado;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}