import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HttpError, aCentavos, aPesos, enteroPositivo, textoRequerido, textoOpcional, fecha,
} from '../src/utils/validacion.js';

test('HttpError guarda el código de estado', () => {
  const err = new HttpError(404, 'No encontrado');
  assert.ok(err instanceof Error);
  assert.equal(err.status, 404);
  assert.equal(err.message, 'No encontrado');
});

test('aCentavos convierte pesos a centavos enteros', () => {
  assert.equal(aCentavos('500.00'), 50000);
  assert.equal(aCentavos(19.99), 1999);
  assert.equal(aCentavos('0.1'), 10);
  assert.equal(aCentavos(250), 25000);
});

test('aCentavos rechaza valores inválidos', () => {
  assert.throws(() => aCentavos('10.555'), HttpError);
  assert.throws(() => aCentavos('abc'), HttpError);
  assert.throws(() => aCentavos(''), HttpError);
  assert.throws(() => aCentavos(undefined), HttpError);
});

test('sumar en centavos evita el error de punto flotante', () => {
  assert.notEqual(0.1 + 0.2, 0.3);
  assert.equal(aPesos(aCentavos(0.1) + aCentavos(0.2)), '0.30');
});

test('aPesos da el formato que espera DECIMAL(10,2)', () => {
  assert.equal(aPesos(50000), '500.00');
  assert.equal(aPesos(1999), '19.99');
  assert.equal(aPesos(5), '0.05');
});

test('enteroPositivo acepta enteros mayores a cero', () => {
  assert.equal(enteroPositivo('7', 'id'), 7);
  assert.throws(() => enteroPositivo('0', 'id'), HttpError);
  assert.throws(() => enteroPositivo('-3', 'id'), HttpError);
  assert.throws(() => enteroPositivo('2.5', 'id'), HttpError);
  assert.throws(() => enteroPositivo('abc', 'id'), HttpError);
});

test('textoRequerido recorta espacios y valida longitud', () => {
  assert.equal(textoRequerido('  Ana  ', 'nombre', 10), 'Ana');
  assert.throws(() => textoRequerido('   ', 'nombre', 10), HttpError);
  assert.throws(() => textoRequerido('demasiado largo', 'nombre', 5), HttpError);
  assert.throws(() => textoRequerido(123, 'nombre', 10), HttpError);
});

test('textoOpcional devuelve null si viene vacío', () => {
  assert.equal(textoOpcional('', 'ref', 10), null);
  assert.equal(textoOpcional(undefined, 'ref', 10), null);
  assert.equal(textoOpcional(' SPEI-1 ', 'ref', 10), 'SPEI-1');
});

test('fecha valida formato y que el día exista', () => {
  assert.equal(fecha('2026-11-30', 'fin'), '2026-11-30');
  assert.equal(fecha('2028-02-29', 'fin'), '2028-02-29');
  assert.throws(() => fecha('2026-02-29', 'fin'), HttpError);
  assert.throws(() => fecha('2026-02-31', 'fin'), HttpError);
  assert.throws(() => fecha('30/11/2026', 'fin'), HttpError);
  assert.throws(() => fecha('2026-13-01', 'fin'), HttpError);
});