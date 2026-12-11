
export class HttpError extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

// "123.45" o 123.45  ->  12345 centavos
export function aCentavos(valor, campo = 'monto') {
  const n = Number(valor);
  if (valor === null || valor === '' || !Number.isFinite(n)) {
    throw new HttpError(400, `El campo "${campo}" debe ser un número`);
  }
  const centavos = Math.round(n * 100);
  if (Math.abs(n * 100 - centavos) > 1e-6) {
    throw new HttpError(400, `El campo "${campo}" admite máximo 2 decimales`);
  }
  return centavos;
}

// 12345 centavos  ->  "123.45"
export const aPesos = (centavos) => (centavos / 100).toFixed(2);

// Para ids: acepta "5" o 5, rechaza 0, negativos, decimales y texto
export function enteroPositivo(valor, campo) {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) {
    throw new HttpError(400, `El campo "${campo}" debe ser un entero positivo`);
  }
  return n;
}

// Texto obligatorio, sin espacios sobrantes y con longitud máxima
export function textoRequerido(valor, campo, max) {
  if (typeof valor !== 'string' || valor.trim() === '') {
    throw new HttpError(400, `El campo "${campo}" es obligatorio`);
  }
  const t = valor.trim();
  if (t.length > max) {
    throw new HttpError(400, `El campo "${campo}" admite máximo ${max} caracteres`);
  }
  return t;
}

// Texto opcional: si viene vacío devuelve null
export function textoOpcional(valor, campo, max) {
  if (valor === undefined || valor === null || String(valor).trim() === '') return null;
  return textoRequerido(String(valor), campo, max);
}

// Fecha 'AAAA-MM-DD' que además exista (rechaza 2026-02-31)
export function fecha(valor, campo) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    throw new HttpError(400, `El campo "${campo}" debe tener formato AAAA-MM-DD`);
  }
  const d = new Date(`${valor}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== valor) {
    throw new HttpError(400, `El campo "${campo}" no es una fecha válida`);
  }
  return valor;
}

// Fecha opcional: si viene vacía devuelve null
export function fechaOpcional(valor, campo) {
  if (valor === undefined || valor === null || valor === '') return null;
  return fecha(valor, campo);
}

// Fecha de hoy (hora local) en formato 'AAAA-MM-DD'
export function hoy() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
  'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];