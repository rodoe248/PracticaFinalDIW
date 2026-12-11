import { enTransaccion } from '../db.js';
import {
  HttpError, aCentavos, aPesos, enteroPositivo, textoOpcional,
} from '../utils/validacion.js';

const METODOS = ['EFECTIVO', 'TRANSFERENCIA', 'TARJETA'];

/*
  Registra un recibo y lo aplica a uno o varios cargos del mismo socio.

  body = {
    "id_usuario": 3,
    "metodo_pago": "TRANSFERENCIA",
    "referencia": "SPEI-123",                  (opcional)
    "abonos": [
      { "id_cargo": 3, "monto": 250 },
      { "id_cargo": 4, "monto": 100 }
    ]
  }
*/
export async function registrarPago(body, idAdmin) {
  // ================= 1. Validar la entrada (antes de tocar la BD) =================
  const idUsuario = enteroPositivo(body?.id_usuario, 'id_usuario');

  const metodo = body?.metodo_pago;
  if (!METODOS.includes(metodo)) {
    throw new HttpError(400, `metodo_pago debe ser uno de: ${METODOS.join(', ')}`);
  }

  const referencia = textoOpcional(body?.referencia, 'referencia', 80);

  if (!Array.isArray(body?.abonos) || body.abonos.length === 0) {
    throw new HttpError(400, 'Debes indicar al menos un abono');
  }
  if (body.abonos.length > 50) {
    throw new HttpError(400, 'Máximo 50 abonos por recibo');
  }

  const abonos = body.abonos.map((a, i) => ({
    idCargo: enteroPositivo(a?.id_cargo, `abonos[${i}].id_cargo`),
    centavos: aCentavos(a?.monto, `abonos[${i}].monto`),
  }));

  for (const a of abonos) {
    if (a.centavos <= 0) {
      throw new HttpError(400, 'Cada abono debe ser mayor a cero');
    }
  }

  const ids = abonos.map((a) => a.idCargo);
  if (new Set(ids).size !== ids.length) {
    throw new HttpError(400, 'Un mismo cargo no puede aparecer dos veces en el recibo');
  }

  // ================= 2. Transacción =================
  return enTransaccion(async (conn) => {
    // 2.1 El socio existe
    const [socios] = await conn.query(
      `SELECT id_usuario FROM usuarios WHERE id_usuario = ? AND rol = 'MIEMBRO'`,
      [idUsuario],
    );
    if (!socios[0]) throw new HttpError(404, 'Miembro no encontrado');

    // 2.2 Leer y BLOQUEAR los cargos hasta el COMMIT
    const [filas] = await conn.query(
      `SELECT id_cargo, id_usuario, concepto, monto_total, monto_pagado, saldo_pendiente
         FROM cargos
        WHERE id_cargo IN (?)
        ORDER BY id_cargo
        FOR UPDATE`,
      [ids],
    );
    const cargos = new Map(filas.map((c) => [c.id_cargo, c]));

    // 2.3 Validar cada abono contra el saldo REAL y calcular el nuevo estado
    let totalCentavos = 0;
    const cambios = [];

    for (const a of abonos) {
      const c = cargos.get(a.idCargo);
      if (!c) {
        throw new HttpError(404, `El cargo ${a.idCargo} no existe`);
      }
      if (c.id_usuario !== idUsuario) {
        throw new HttpError(400, `El cargo ${a.idCargo} no pertenece a este miembro`);
      }

      const totalC = aCentavos(c.monto_total);
      const pagadoC = aCentavos(c.monto_pagado);
      const saldoC = aCentavos(c.saldo_pendiente);

      if (saldoC === 0) {
        throw new HttpError(400, `El cargo ${a.idCargo} (${c.concepto}) ya está liquidado`);
      }
      if (a.centavos > saldoC) {
        throw new HttpError(400,
          `El abono de $${aPesos(a.centavos)} excede el saldo pendiente de $${aPesos(saldoC)} `
          + `del cargo ${a.idCargo} (${c.concepto})`);
      }

      const nuevoPagado = pagadoC + a.centavos;
      const nuevoSaldo = totalC - nuevoPagado;

      cambios.push({
        idCargo: a.idCargo,
        concepto: c.concepto,
        abonado: a.centavos,
        nuevoPagado,
        nuevoSaldo,
        estatus: nuevoSaldo === 0 ? 'LIQUIDADO' : 'PARCIAL',
      });
      totalCentavos += a.centavos;
    }

    // 2.4 Encabezado del recibo (fecha_pago = NOW() por defecto en la BD)
    const [resPago] = await conn.query(
      `INSERT INTO pagos (id_usuario, registrado_por, monto_total_recibido, metodo_pago, referencia)
       VALUES (?, ?, ?, ?, ?)`,
      [idUsuario, idAdmin, aPesos(totalCentavos), metodo, referencia],
    );
    const idPago = resPago.insertId;

    // 2.5 Detalle de cada parcialidad + actualización del cargo
    for (const ch of cambios) {
      await conn.query(
        'INSERT INTO detalle_pagos (id_pago, id_cargo, monto_abonado) VALUES (?, ?, ?)',
        [idPago, ch.idCargo, aPesos(ch.abonado)],
      );
      await conn.query(
        `UPDATE cargos
            SET monto_pagado = ?, saldo_pendiente = ?, estatus = ?
          WHERE id_cargo = ?`,
        [aPesos(ch.nuevoPagado), aPesos(ch.nuevoSaldo), ch.estatus, ch.idCargo],
      );
    }

    // 2.6 Devolver el recibo como quedó guardado
    const [recibos] = await conn.query('SELECT * FROM pagos WHERE id_pago = ?', [idPago]);
    return {
      pago: recibos[0],
      aplicado_a: cambios.map((ch) => ({
        id_cargo: ch.idCargo,
        concepto: ch.concepto,
        monto_abonado: aPesos(ch.abonado),
        saldo_pendiente: aPesos(ch.nuevoSaldo),
        estatus: ch.estatus,
      })),
    };
  });
}