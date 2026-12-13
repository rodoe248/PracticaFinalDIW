import { pool } from '../db.js';
import { HttpError, aCentavos, aPesos, fecha, hoy } from '../utils/validacion.js';

// Calcula el corte de caja del rango [inicio, fin], ambos días completos.
export async function calcularCorte(inicioTxt, finTxt) {
  const inicio = fecha(inicioTxt, 'inicio');
  const fin = finTxt ? fecha(finTxt, 'fin') : hoy();
  if (fin < inicio) {
    throw new HttpError(400, 'La fecha final debe ser mayor o igual a la inicial');
  }

  const [
    [previos],
    [periodo],
    [detalleIngresos],
    [ingresosPorMetodo],
    [detalleEgresos],
    [egresosPorCategoria],
  ] = await Promise.all([
    // a) Lo que había ANTES de la fecha inicial
    pool.query(
      `SELECT
         (SELECT COALESCE(SUM(monto_total_recibido), 0) FROM pagos   WHERE fecha_pago   < ?) AS ingresos_previos,
         (SELECT COALESCE(SUM(monto), 0)                FROM egresos WHERE fecha_egreso < ?) AS egresos_previos`,
      [inicio, inicio],
    ),
    // b) y c) Totales DENTRO del periodo
    pool.query(
      `SELECT
         (SELECT COALESCE(SUM(monto_total_recibido), 0) FROM pagos
           WHERE fecha_pago >= ? AND fecha_pago < DATE_ADD(?, INTERVAL 1 DAY)) AS ingresos,
         (SELECT COALESCE(SUM(monto), 0) FROM egresos
           WHERE fecha_egreso >= ? AND fecha_egreso < DATE_ADD(?, INTERVAL 1 DAY)) AS egresos`,
      [inicio, fin, inicio, fin],
    ),
    // b) Ingresos desglosados por miembro, concepto y método
    pool.query(
      `SELECT p.id_pago, p.fecha_pago, u.numero_socio, u.nombre_completo,
              c.concepto, c.tipo_cargo, d.monto_abonado, p.metodo_pago, p.referencia
         FROM pagos p
         JOIN usuarios u      ON u.id_usuario = p.id_usuario
         JOIN detalle_pagos d ON d.id_pago    = p.id_pago
         JOIN cargos c        ON c.id_cargo   = d.id_cargo
        WHERE p.fecha_pago >= ? AND p.fecha_pago < DATE_ADD(?, INTERVAL 1 DAY)
        ORDER BY p.fecha_pago, p.id_pago, d.id_detalle`,
      [inicio, fin],
    ),
    pool.query(
      `SELECT metodo_pago, COUNT(*) AS recibos, SUM(monto_total_recibido) AS total
         FROM pagos
        WHERE fecha_pago >= ? AND fecha_pago < DATE_ADD(?, INTERVAL 1 DAY)
        GROUP BY metodo_pago
        ORDER BY metodo_pago`,
      [inicio, fin],
    ),
    // c) Egresos del periodo
    pool.query(
      `SELECT e.id_egreso, e.fecha_egreso, e.categoria, e.concepto, e.monto,
              e.comprobante_ref, u.nombre_completo AS registrado_por
         FROM egresos e
         JOIN usuarios u ON u.id_usuario = e.registrado_por
        WHERE e.fecha_egreso >= ? AND e.fecha_egreso < DATE_ADD(?, INTERVAL 1 DAY)
        ORDER BY e.fecha_egreso, e.id_egreso`,
      [inicio, fin],
    ),
    pool.query(
      `SELECT categoria, COUNT(*) AS movimientos, SUM(monto) AS total
         FROM egresos
        WHERE fecha_egreso >= ? AND fecha_egreso < DATE_ADD(?, INTERVAL 1 DAY)
        GROUP BY categoria
        ORDER BY categoria`,
      [inicio, fin],
    ),
  ]);

  // Cálculos en centavos
  const saldoInicial = aCentavos(previos[0].ingresos_previos) - aCentavos(previos[0].egresos_previos);
  const ingresos = aCentavos(periodo[0].ingresos);
  const egresos = aCentavos(periodo[0].egresos);
  const flujoNeto = ingresos - egresos;
  const saldoFinal = saldoInicial + flujoNeto;

  return {
    fecha_inicio: inicio,
    fecha_fin: fin,
    resumen: {
      saldo_inicial: aPesos(saldoInicial),
      total_ingresos: aPesos(ingresos),
      total_egresos: aPesos(egresos),
      flujo_neto: aPesos(flujoNeto),
      saldo_final: aPesos(saldoFinal),
    },
    ingresos: { por_metodo: ingresosPorMetodo, detalle: detalleIngresos },
    egresos: { por_categoria: egresosPorCategoria, detalle: detalleEgresos },
  };
}

// Guarda el corte en la bitácora cortes_caja
export async function guardarCorte(corte, idAdmin) {
  const r = corte.resumen;
  const [resultado] = await pool.query(
    `INSERT INTO cortes_caja
       (generado_por, fecha_inicio, fecha_fin, saldo_inicial, total_ingresos, total_egresos, saldo_final)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [idAdmin, corte.fecha_inicio, corte.fecha_fin,
      r.saldo_inicial, r.total_ingresos, r.total_egresos, r.saldo_final],
  );
  return resultado.insertId;
}

// Convierte el corte a texto CSV
export function corteACsv(corte) {
  const escapar = (valor) => {
    const s = valor === null || valor === undefined ? '' : String(valor);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const fila = (...columnas) => columnas.map(escapar).join(',');
  const r = corte.resumen;

  const lineas = [
    fila('CORTE DE CAJA'),
    fila('Periodo', `${corte.fecha_inicio} a ${corte.fecha_fin}`),
    '',
    fila('a) Saldo inicial', r.saldo_inicial),
    fila('b) Total ingresos', r.total_ingresos),
    fila('c) Total egresos', r.total_egresos),
    fila('d) Flujo neto', r.flujo_neto),
    fila('Saldo final', r.saldo_final),
    '',
    fila('INGRESOS POR MÉTODO'),
    fila('Método', 'Recibos', 'Total'),
    ...corte.ingresos.por_metodo.map((m) => fila(m.metodo_pago, m.recibos, m.total)),
    '',
    fila('DETALLE DE INGRESOS'),
    fila('Recibo', 'Fecha', 'No. socio', 'Miembro', 'Concepto', 'Monto abonado', 'Método', 'Referencia'),
    ...corte.ingresos.detalle.map((d) => fila(d.id_pago, d.fecha_pago, d.numero_socio,
      d.nombre_completo, d.concepto, d.monto_abonado, d.metodo_pago, d.referencia)),
    '',
    fila('EGRESOS POR CATEGORÍA'),
    fila('Categoría', 'Movimientos', 'Total'),
    ...corte.egresos.por_categoria.map((c) => fila(c.categoria, c.movimientos, c.total)),
    '',
    fila('DETALLE DE EGRESOS'),
    fila('Folio', 'Fecha', 'Categoría', 'Concepto', 'Monto', 'Comprobante', 'Registró'),
    ...corte.egresos.detalle.map((e) => fila(e.id_egreso, e.fecha_egreso, e.categoria,
      e.concepto, e.monto, e.comprobante_ref, e.registrado_por)),
  ];

  return `\uFEFF${lineas.join('\r\n')}\r\n`;
}