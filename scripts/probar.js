// Pruebas de aceptación de la matriz:
//   (a) bloqueo de acceso cruzado y RBAC
//   (b) liquidación de cargos en múltiples parcialidades
//   (c) descuento de egresos sobre el fondo acumulado
//   (d) cuadre exacto del corte de caja
//
// Requisitos: base recién cargada (ejecuta db/asociacion_db.sql) y servidor encendido.
// Uso: npm run probar
import { mkdir, writeFile } from 'node:fs/promises';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const resultados = [];

async function api(metodo, ruta, { token, body } = {}) {
  const res = await fetch(BASE + ruta, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const datos = await res.json().catch(() => null);
  return { status: res.status, datos };
}

function caso(inciso, descripcion, esperado, obtenido) {
  const ok = String(esperado) === String(obtenido);
  resultados.push({
    inciso,
    caso: descripcion,
    esperado: String(esperado),
    obtenido: String(obtenido),
    resultado: ok ? 'PASA' : 'FALLA',
  });
}

const cent = (v) => Math.round(Number(v) * 100);
const pesos = (c) => (c / 100).toFixed(2);

function hoyISO() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function login(correo, password) {
  const r = await api('POST', '/api/auth/login', { body: { correo, password } });
  if (r.status !== 200) throw new Error(`No se pudo iniciar sesión como ${correo} (${r.status})`);
  return r.datos.token;
}

const admin = await login('admin@asociacion.mx', 'Admin123*');
const ana = await login('ana@correo.mx', 'Socio123*');
const bruno = await login('bruno@correo.mx', 'Socio123*');

// ---------- Precondición: base en su estado inicial ----------
const pre = await api('GET', '/api/cargos?id_usuario=3', { token: admin });
const cargo8 = pre.datos?.find((c) => c.id_cargo === 8);
if (!cargo8 || cargo8.estatus !== 'PENDIENTE') {
  console.error('La base no está en su estado inicial.');
  console.error('Ejecuta db/asociacion_db.sql en Workbench y vuelve a correr: npm run probar');
  process.exit(1);
}

// =====================================================================
// (a) Seguridad: autenticación, RBAC e IDOR
// =====================================================================
let r = await api('GET', '/api/dashboard');
caso('a', 'Petición sin token', 401, r.status);

const [cab, carga, firma] = ana.split('.');
const datosFalsos = JSON.parse(Buffer.from(carga, 'base64url').toString());
datosFalsos.rol = 'ADMIN';
const tokenFalso = `${cab}.${Buffer.from(JSON.stringify(datosFalsos)).toString('base64url')}.${firma}`;
r = await api('GET', '/api/dashboard', { token: tokenFalso });
caso('a', 'Token de Ana manipulado (rol cambiado a ADMIN)', 401, r.status);

r = await api('POST', '/api/auth/login', { body: { correo: 'ana@correo.mx', password: 'incorrecta' } });
caso('a', 'Login con contraseña incorrecta', 401, r.status);

r = await api('GET', '/api/portal/estado-cuenta', { token: ana });
caso('a', 'Ana consulta SU estado de cuenta', 'SOC-001', r.datos?.socio?.numero_socio);

r = await api('GET', '/api/portal/estado-cuenta?id_usuario=3', { token: ana });
caso('a', 'Ana pide la cuenta de Bruno con ?id_usuario=3 (IDOR)', 'SOC-001', r.datos?.socio?.numero_socio);

r = await api('GET', '/api/miembros/3/estado-cuenta', { token: ana });
caso('a', 'Ana usa la ruta del admin para ver a Bruno (IDOR)', 403, r.status);

const intentosDeAna = [
  ['GET', '/api/miembros', null, 'Ana intenta listar el padrón'],
  ['POST', '/api/pagos', { id_usuario: 2, metodo_pago: 'EFECTIVO', abonos: [{ id_cargo: 7, monto: 300 }] }, 'Ana intenta registrarse un pago'],
  ['POST', '/api/cargos/extraordinarios', { concepto: 'x', monto: 1, todos: true }, 'Ana intenta crear un cargo'],
  ['POST', '/api/egresos', { concepto: 'x', categoria: 'x', monto: 1 }, 'Ana intenta registrar un egreso'],
  ['GET', '/api/corte?inicio=2026-11-01&fin=2026-11-30', null, 'Ana intenta ver el corte de caja'],
];
for (const [metodo, ruta, body, descripcion] of intentosDeAna) {
  r = await api(metodo, ruta, { token: ana, body });
  caso('a', descripcion, 403, r.status);
}

r = await api('GET', '/api/portal/estado-cuenta', { token: admin });
caso('a', 'El admin intenta entrar al portal de socios', 403, r.status);

// =====================================================================
// (b) Parcialidades (Bruno: cargo 8 de $300 PENDIENTE; cargos 3 y 4)
// =====================================================================
const pagar = (abonos, metodo = 'EFECTIVO') => api('POST', '/api/pagos', {
  token: admin,
  body: { id_usuario: 3, metodo_pago: metodo, referencia: 'PRUEBA-MATRIZ', abonos },
});

r = await pagar([{ id_cargo: 8, monto: 500 }]);
caso('b', 'Abono de $500 a un cargo que debe $300', 400, r.status);

r = await pagar([{ id_cargo: 8, monto: 100 }, { id_cargo: 7, monto: 50 }]);
caso('b', 'Recibo con un abono a un cargo de otro socio (se rechaza completo)', 400, r.status);

r = await pagar([{ id_cargo: 8, monto: 100 }], 'TRANSFERENCIA');
caso('b', '1.ª parcialidad: $100 al cargo 8', 'PARCIAL / 200.00',
  `${r.datos?.aplicado_a?.[0]?.estatus} / ${r.datos?.aplicado_a?.[0]?.saldo_pendiente}`);

r = await pagar([{ id_cargo: 8, monto: 200 }]);
caso('b', '2.ª parcialidad: $200 al cargo 8', 'LIQUIDADO / 0.00',
  `${r.datos?.aplicado_a?.[0]?.estatus} / ${r.datos?.aplicado_a?.[0]?.saldo_pendiente}`);

r = await pagar([{ id_cargo: 8, monto: 10 }]);
caso('b', 'Abono a un cargo ya liquidado', 400, r.status);

r = await pagar([{ id_cargo: 3, monto: 250 }, { id_cargo: 4, monto: 100 }]);
caso('b', 'Un recibo repartido en 2 cargos ($250 + $100)', '350.00 / LIQUIDADO, PARCIAL',
  `${r.datos?.pago?.monto_total_recibido} / ${r.datos?.aplicado_a?.map((a) => a.estatus).join(', ')}`);

r = await api('GET', '/api/portal/estado-cuenta', { token: bruno });
const c8 = r.datos?.cargos?.find((c) => c.id_cargo === 8);
const abonosC8 = r.datos?.abonos?.filter((a) => a.id_cargo === 8).length;
caso('b', 'Bruno ve el cargo 8 liquidado con 2 abonos en su portal', 'LIQUIDADO / 300.00 / 2',
  `${c8?.estatus} / ${c8?.monto_pagado} / ${abonosC8}`);

// =====================================================================
// (c) Egresos descontados del fondo
// =====================================================================
const antes = (await api('GET', '/api/dashboard', { token: admin })).datos.fondo;

r = await api('POST', '/api/egresos', {
  token: admin,
  body: { concepto: 'Prueba de matriz: garrafones de agua', categoria: 'Servicios', monto: 150, comprobante_ref: 'PRUEBA-EGR' },
});
caso('c', 'Registrar un egreso de $150', 201, r.status);
caso('c', 'El fondo devuelto es el anterior menos $150',
  pesos(cent(antes.saldo_disponible) - 15000), r.datos?.fondo?.saldo_disponible);

const despues = (await api('GET', '/api/dashboard', { token: admin })).datos.fondo;
caso('c', 'El total gastado del tablero aumenta $150',
  pesos(cent(antes.total_gastado) + 15000), despues.total_gastado);
caso('c', 'El total recaudado no cambia', antes.total_recaudado, despues.total_recaudado);

// =====================================================================
// (d) Cuadre del corte de caja
// =====================================================================
r = await api('GET', '/api/corte?inicio=2026-11-01&fin=2026-11-30', { token: admin });
const nov = r.datos;
caso('d', 'Corte nov-2026: inicial / ingresos / egresos / final',
  '600.00 / 1150.00 / 600.00 / 1150.00',
  `${nov.resumen.saldo_inicial} / ${nov.resumen.total_ingresos} / ${nov.resumen.total_egresos} / ${nov.resumen.saldo_final}`);

const sumaDetalle = nov.ingresos.detalle.reduce((s, d) => s + cent(d.monto_abonado), 0);
caso('d', 'Suma del detalle de ingresos = total de ingresos', nov.resumen.total_ingresos, pesos(sumaDetalle));

const sumaMetodos = nov.ingresos.por_metodo.reduce((s, m) => s + cent(m.total), 0);
caso('d', 'Suma por método de pago = total de ingresos', nov.resumen.total_ingresos, pesos(sumaMetodos));

r = await api('GET', '/api/corte?inicio=2026-10-01&fin=2026-10-31', { token: admin });
caso('d', 'Saldo final de octubre = saldo inicial de noviembre', nov.resumen.saldo_inicial, r.datos?.resumen?.saldo_final);

r = await api('GET', `/api/corte?inicio=2000-01-01&fin=${hoyISO()}`, { token: admin });
caso('d', 'Saldo final del corte histórico = fondo disponible del tablero', despues.saldo_disponible, r.datos?.resumen?.saldo_final);

r = await api('GET', '/api/corte?inicio=2026-11-30&fin=2026-11-01', { token: admin });
caso('d', 'Rango invertido (fin antes que inicio)', 400, r.status);

const csv = await fetch(`${BASE}/api/corte/csv?inicio=2026-11-01&fin=2026-11-30`, {
  headers: { Authorization: `Bearer ${admin}` },
});
caso('d', 'Exportación del corte a CSV', 'text/csv', (csv.headers.get('content-type') ?? '').split(';')[0]);

// =====================================================================
// Reporte
// =====================================================================
console.table(resultados);
const fallas = resultados.filter((x) => x.resultado === 'FALLA').length;

const fila = (x) => `| ${x.inciso} | ${x.caso} | ${x.esperado} | ${x.obtenido} | ${x.resultado === 'PASA' ? '✅ PASA' : '❌ FALLA'} |`;
const md = [
  '# Matriz de pruebas de seguridad y cuadre financiero',
  '',
  `Ejecutada el ${new Date().toLocaleString('es-MX')} con \`npm run probar\`, sobre la base recién cargada con \`db/asociacion_db.sql\`.`,
  '',
  '- **(a)** Bloqueo de acceso cruzado entre miembros (RBAC / IDOR)',
  '- **(b)** Liquidación de cargos en múltiples parcialidades',
  '- **(c)** Descuento de egresos sobre el fondo acumulado',
  '- **(d)** Cuadre exacto del corte de caja en un rango de fechas',
  '',
  '| Inciso | Caso | Esperado | Obtenido | Resultado |',
  '|---|---|---|---|---|',
  ...resultados.map(fila),
  '',
  `**Total:** ${resultados.length} pruebas, ${resultados.length - fallas} pasan, ${fallas} fallan.`,
  '',
];
await mkdir('docs', { recursive: true });
await writeFile('docs/matriz-pruebas.md', md.join('\n'), 'utf8');

console.log(fallas === 0
  ? `\nTodas las pruebas pasaron (${resultados.length}). Reporte: docs/matriz-pruebas.md`
  : `\n${fallas} prueba(s) fallaron. Reporte: docs/matriz-pruebas.md`);
process.exit(fallas === 0 ? 0 : 1);