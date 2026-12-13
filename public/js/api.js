// Utilidades compartidas del frontend: sesión, llamadas a la API y formato.

const CLAVE_SESION = 'asociacion_sesion';

export const sesion = {
  guardar(datos) { sessionStorage.setItem(CLAVE_SESION, JSON.stringify(datos)); },
  obtener() {
    try { return JSON.parse(sessionStorage.getItem(CLAVE_SESION)); } catch { return null; }
  },
  cerrar() {
    sessionStorage.removeItem(CLAVE_SESION);
    location.href = '/';
  },
};

/** Redirige al login si no hay sesión o si el rol no corresponde a esta página. */
export function exigirRol(rol) {
  const s = sesion.obtener();
  if (!s?.token || s.usuario?.rol !== rol) {
    location.href = '/';
    throw new Error('Sin sesión');
  }
  return s;
}

/** fetch con token y manejo de errores. Devuelve el JSON o lanza Error(mensaje). */
export async function api(ruta, { metodo = 'GET', body } = {}) {
  const s = sesion.obtener();
  const res = await fetch(ruta, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      ...(s?.token ? { Authorization: `Bearer ${s.token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && ruta !== '/api/auth/login') {
    sesion.cerrar();
    throw new Error('Tu sesión expiró');
  }
  const datos = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(datos.error ?? `Error ${res.status}`);
  return datos;
}

/** Descarga un archivo protegido (p. ej. el CSV) usando el token. */
export async function descargar(ruta, nombre) {
  const s = sesion.obtener();
  const res = await fetch(ruta, { headers: { Authorization: `Bearer ${s.token}` } });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error ?? `Error ${res.status}`);
  }
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: nombre });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------- Formato ----------
const fmtMoneda = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
export const dinero = (v) => fmtMoneda.format(Number(v ?? 0));

export function fechaCorta(v) {
  if (!v) return '—';
  const [f, h] = String(v).split(' ');
  const [a, m, d] = f.split('-');
  return h ? `${d}/${m}/${a} ${h.slice(0, 5)}` : `${d}/${m}/${a}`;
}

export function hoyISO() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Escapa texto antes de insertarlo como HTML (previene XSS). */
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

export const estado = (e) => `<span class="etiqueta-estado ${esc(e)}">${esc(e)}</span>`;

/** Llena un <tbody> con filas, o con un mensaje si no hay datos. */
export function llenarTabla(tbody, filas, columnas, render) {
  tbody.innerHTML = filas.length
    ? filas.map(render).join('')
    : `<tr class="vacio"><td colspan="${columnas}">Sin registros</td></tr>`;
}

// ---------- Avisos ----------
let temporizador;
export function avisar(mensaje, tipo = 'ok') {
  let el = document.getElementById('aviso');
  if (!el) {
    el = document.createElement('div');
    el.id = 'aviso';
    document.body.append(el);
  }
  el.textContent = mensaje;
  el.className = tipo;
  el.classList.remove('oculto');
  clearTimeout(temporizador);
  temporizador = setTimeout(() => el.classList.add('oculto'), 4500);
}

/** Envuelve el submit de un formulario: deshabilita el botón y muestra errores. */
export function alEnviar(form, fn) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const boton = form.querySelector('button[type="submit"]');
    if (boton) boton.disabled = true;
    try {
      await fn(new FormData(form));
    } catch (err) {
      avisar(err.message, 'error');
    } finally {
      if (boton) boton.disabled = false;
    }
  });
}

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
  'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];