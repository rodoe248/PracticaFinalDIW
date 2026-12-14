// Panel del administrador
import {
  api, exigirRol, sesion, descargar, dinero, fechaCorta, hoyISO, esc, estado,
  llenarTabla, avisar, alEnviar, MESES,
} from '/js/api.js';

const s = exigirRol('ADMIN');
const $ = (id) => document.getElementById(id);
$('nombre-usuario').textContent = s.usuario.nombre_completo;
$('salir').onclick = () => sesion.cerrar();

let miembros = [];   // caché del padrón para los <select>

// ======================================================================
// Navegación por pestañas
// ======================================================================
const cargadores = {
  tablero: cargarTablero,
  miembros: cargarMiembros,
  cargos: cargarCargos,
  pagos: cargarPagos,
  egresos: cargarEgresos,
  corte: async () => {},
};

$('pestanas').addEventListener('click', (e) => {
  const boton = e.target.closest('button[data-seccion]');
  if (boton) mostrar(boton.dataset.seccion);
});

async function mostrar(seccion) {
  document.querySelectorAll('#pestanas button').forEach((b) =>
    b.classList.toggle('activa', b.dataset.seccion === seccion));
  document.querySelectorAll('main > section').forEach((sec) =>
    sec.classList.toggle('oculto', sec.id !== `s-${seccion}`));
  try {
    await cargadores[seccion]();
  } catch (err) {
    avisar(err.message, 'error');
  }
}

async function refrescarMiembros() {
  miembros = await api('/api/miembros');
  return miembros;
}

const opcionesMiembros = (soloActivos = false) => miembros
  .filter((m) => !soloActivos || m.activo)
  .map((m) => `<option value="${m.id_usuario}">${esc(m.numero_socio)} — ${esc(m.nombre_completo)}</option>`)
  .join('');

// ======================================================================
// Tablero
// ======================================================================
async function cargarTablero() {
  const d = await api('/api/dashboard');
  $('d-recaudado').textContent = dinero(d.fondo.total_recaudado);
  $('d-gastado').textContent = dinero(d.fondo.total_gastado);
  $('d-disponible').textContent = dinero(d.fondo.saldo_disponible);
  $('d-adeudo').textContent = dinero(d.cartera.adeudo_total);
  $('d-miembros').textContent = d.cartera.miembros_activos;

  llenarTabla($('d-pagos'), d.ultimos_pagos, 4, (p) => `
    <tr><td>#${p.id_pago}</td><td>${fechaCorta(p.fecha_pago)}</td>
        <td>${esc(p.nombre_completo)}</td><td class="num">${dinero(p.monto_total_recibido)}</td></tr>`);
  llenarTabla($('d-egresos'), d.ultimos_egresos, 4, (e) => `
    <tr><td>${fechaCorta(e.fecha_egreso)}</td><td>${esc(e.concepto)}</td>
        <td>${esc(e.categoria)}</td><td class="num">${dinero(e.monto)}</td></tr>`);
}

// ======================================================================
// Miembros
// ======================================================================
async function cargarMiembros() {
  await refrescarMiembros();
  llenarTabla($('t-miembros'), miembros, 7, (m) => `
    <tr>
      <td>${esc(m.numero_socio)}</td>
      <td>${esc(m.nombre_completo)}</td>
      <td>${esc(m.correo)}</td>
      <td class="num">${dinero(m.cuota_mensual_base)}</td>
      <td class="num">${dinero(m.saldo_pendiente)}</td>
      <td>${m.activo ? '<span class="etiqueta-estado LIQUIDADO">ACTIVO</span>' : '<span class="etiqueta-estado INACTIVO">INACTIVO</span>'}</td>
      <td class="acciones">
        <button class="btn chico secundario" data-editar="${m.id_usuario}">Editar</button>
        <button class="btn chico" data-estado="${m.id_usuario}">Estado de cuenta</button>
      </td>
    </tr>`);
}

const fMiembro = $('f-miembro');

function limpiarFormMiembro() {
  fMiembro.reset();
  fMiembro.id_usuario.value = '';
  fMiembro.numero_socio.disabled = false;
  fMiembro.password.required = true;
  $('m-titulo-form').textContent = 'Alta de miembro';
  $('m-label-pass').textContent = 'Contraseña (mín. 8)';
}
limpiarFormMiembro();
$('m-cancelar').onclick = limpiarFormMiembro;

$('t-miembros').addEventListener('click', async (e) => {
  const idEditar = e.target.dataset.editar;
  const idEstado = e.target.dataset.estado;
  if (idEditar) {
    const m = miembros.find((x) => String(x.id_usuario) === idEditar);
    fMiembro.id_usuario.value = m.id_usuario;
    fMiembro.numero_socio.value = m.numero_socio;
    fMiembro.numero_socio.disabled = true;
    fMiembro.nombre_completo.value = m.nombre_completo;
    fMiembro.correo.value = m.correo;
    fMiembro.cuota_mensual_base.value = m.cuota_mensual_base;
    fMiembro.activo.checked = Boolean(m.activo);
    fMiembro.password.value = '';
    fMiembro.password.required = false;
    $('m-titulo-form').textContent = `Editar miembro ${m.numero_socio}`;
    $('m-label-pass').textContent = 'Nueva contraseña (vacío = no cambiar)';
    fMiembro.scrollIntoView({ behavior: 'smooth' });
  }
  if (idEstado) {
    try { await verEstadoCuenta(idEstado); } catch (err) { avisar(err.message, 'error'); }
  }
});

alEnviar(fMiembro, async () => {
  const id = fMiembro.id_usuario.value;
  const body = {
    nombre_completo: fMiembro.nombre_completo.value,
    correo: fMiembro.correo.value,
    cuota_mensual_base: fMiembro.cuota_mensual_base.value,
    activo: fMiembro.activo.checked,
  };
  if (fMiembro.password.value) body.password = fMiembro.password.value;

  if (id) {
    await api(`/api/miembros/${id}`, { metodo: 'PATCH', body });
    avisar('Miembro actualizado');
  } else {
    body.numero_socio = fMiembro.numero_socio.value;
    await api('/api/miembros', { metodo: 'POST', body });
    avisar('Miembro registrado');
  }
  limpiarFormMiembro();
  await cargarMiembros();
});

async function verEstadoCuenta(id) {
  const ec = await api(`/api/miembros/${id}/estado-cuenta`);
  $('m-estado').classList.remove('oculto');
  $('m-estado-titulo').textContent = `Estado de cuenta: ${ec.socio.numero_socio} — ${ec.socio.nombre_completo}`;
  $('m-estado-resumen').innerHTML = `
    <div class="indicador"><div class="etiqueta">Total cargado</div><div class="valor">${dinero(ec.resumen.total_cargado)}</div></div>
    <div class="indicador"><div class="etiqueta">Total pagado</div><div class="valor positivo">${dinero(ec.resumen.total_pagado)}</div></div>
    <div class="indicador destacado"><div class="etiqueta">Saldo pendiente</div><div class="valor">${dinero(ec.resumen.saldo_pendiente)}</div></div>`;
  llenarTabla($('m-estado-cargos'), ec.cargos, 7, (c) => `
    <tr><td>${c.id_cargo}</td><td>${esc(c.concepto)}</td><td>${fechaCorta(c.fecha_emision)}</td>
        <td class="num">${dinero(c.monto_total)}</td><td class="num">${dinero(c.monto_pagado)}</td>
        <td class="num">${dinero(c.saldo_pendiente)}</td><td>${estado(c.estatus)}</td></tr>`);
  llenarTabla($('m-estado-abonos'), ec.abonos, 6, (a) => `
    <tr><td>#${a.id_pago}</td><td>${fechaCorta(a.fecha_pago)}</td><td>${esc(a.concepto)}</td>
        <td class="num">${dinero(a.monto_abonado)}</td><td>${esc(a.metodo_pago)}</td><td>${esc(a.referencia ?? '—')}</td></tr>`);
  $('m-estado').scrollIntoView({ behavior: 'smooth' });
}
$('m-estado-cerrar').onclick = () => $('m-estado').classList.add('oculto');

// ======================================================================
// Cargos
// ======================================================================
$('c-mes').innerHTML = MESES.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
$('c-mes').value = String(new Date().getMonth() + 1);
$('c-anio').value = new Date().getFullYear();

async function cargarCargos() {
  await refrescarMiembros();
  $('c-destino').innerHTML = `<option value="todos">Todo el padrón activo</option>${opcionesMiembros(true)}`;
  const filtro = $('c-filtro-miembro').value;
  $('c-filtro-miembro').innerHTML = `<option value="">Todos los miembros</option>${opcionesMiembros()}`;
  $('c-filtro-miembro').value = filtro;
  await listarCargos();
}

async function listarCargos() {
  const q = new URLSearchParams();
  if ($('c-filtro-miembro').value) q.set('id_usuario', $('c-filtro-miembro').value);
  if ($('c-filtro-estatus').value) q.set('estatus', $('c-filtro-estatus').value);
  const cargos = await api(`/api/cargos?${q}`);
  llenarTabla($('t-cargos'), cargos, 8, (c) => `
    <tr>
      <td>${c.id_cargo}</td>
      <td>${esc(c.numero_socio)} — ${esc(c.nombre_completo)}</td>
      <td>${esc(c.concepto)}</td>
      <td>${fechaCorta(c.fecha_emision)}</td>
      <td class="num">${dinero(c.monto_total)}</td>
      <td class="num">${dinero(c.monto_pagado)}</td>
      <td class="num">${dinero(c.saldo_pendiente)}</td>
      <td>${estado(c.estatus)}</td>
    </tr>`);
}
$('c-filtro-miembro').onchange = () => listarCargos().catch((e) => avisar(e.message, 'error'));
$('c-filtro-estatus').onchange = () => listarCargos().catch((e) => avisar(e.message, 'error'));

alEnviar($('f-mensuales'), async (fd) => {
  const r = await api('/api/cargos/mensuales', {
    metodo: 'POST',
    body: {
      mes: Number(fd.get('mes')),
      anio: Number(fd.get('anio')),
      fecha_vencimiento: fd.get('fecha_vencimiento') || null,
    },
  });
  avisar(r.cargos_generados
    ? `${r.concepto}: ${r.cargos_generados} cuota(s) generada(s)`
    : `${r.concepto}: todos los miembros activos ya la tenían`);
  await listarCargos();
});

alEnviar($('f-extra'), async (fd) => {
  const destino = fd.get('destino');
  const body = {
    concepto: fd.get('concepto'),
    monto: fd.get('monto'),
    fecha_vencimiento: fd.get('fecha_vencimiento') || null,
    ...(destino === 'todos' ? { todos: true } : { id_usuario: Number(destino) }),
  };
  const r = await api('/api/cargos/extraordinarios', { metodo: 'POST', body });
  avisar(`Cargo emitido a ${r.cargos_generados} miembro(s)`);
  $('f-extra').reset();
  await listarCargos();
});

// ======================================================================
// Pagos
// ======================================================================
async function cargarPagos() {
  await refrescarMiembros();
  const sel = $('p-miembro');
  const previo = sel.value;
  sel.innerHTML = `<option value="">Selecciona…</option>${opcionesMiembros()}`;
  sel.value = previo;
  if (sel.value) await cargarCargosDelMiembro(sel.value);
  await listarPagos();
}

async function listarPagos() {
  const pagos = await api('/api/pagos');
  llenarTabla($('t-pagos'), pagos.slice(0, 20), 7, (p) => `
    <tr><td>#${p.id_pago}</td><td>${fechaCorta(p.fecha_pago)}</td>
        <td>${esc(p.numero_socio)} — ${esc(p.nombre_completo)}</td><td>${esc(p.metodo_pago)}</td>
        <td>${esc(p.referencia ?? '—')}</td><td class="num">${dinero(p.monto_total_recibido)}</td>
        <td>${esc(p.capturado_por)}</td></tr>`);
}

async function cargarCargosDelMiembro(id) {
  const tbody = $('p-cargos');
  if (!id) {
    tbody.innerHTML = '<tr class="vacio"><td colspan="6">Selecciona un miembro</td></tr>';
    actualizarTotal();
    return;
  }
  const cargos = (await api(`/api/cargos?id_usuario=${id}`))
    .filter((c) => c.estatus !== 'LIQUIDADO')
    .sort((a, b) => a.fecha_emision.localeCompare(b.fecha_emision) || a.id_cargo - b.id_cargo);
  llenarTabla(tbody, cargos, 6, (c) => `
    <tr>
      <td>${c.id_cargo}</td>
      <td>${esc(c.concepto)}</td>
      <td>${estado(c.estatus)}</td>
      <td class="num">${dinero(c.saldo_pendiente)}</td>
      <td class="num"><input type="number" min="0" step="0.01" max="${c.saldo_pendiente}"
           data-cargo="${c.id_cargo}" placeholder="0.00" class="abono"></td>
      <td><button type="button" class="btn chico secundario" data-liquidar="${c.saldo_pendiente}">Liquidar</button></td>
    </tr>`);
  if (!cargos.length) tbody.innerHTML = '<tr class="vacio"><td colspan="6">Este miembro no tiene adeudos 🎉</td></tr>';
  actualizarTotal();
}

const aCent = (v) => Math.round(Number(v || 0) * 100);

function actualizarTotal() {
  const total = [...document.querySelectorAll('#p-cargos input.abono')]
    .reduce((suma, inp) => suma + aCent(inp.value), 0);
  $('p-total').textContent = dinero(total / 100);
}

$('p-miembro').onchange = (e) => {
  $('p-recibo').classList.add('oculto');
  cargarCargosDelMiembro(e.target.value).catch((err) => avisar(err.message, 'error'));
};
$('p-cargos').addEventListener('input', actualizarTotal);
$('p-cargos').addEventListener('click', (e) => {
  const monto = e.target.dataset.liquidar;
  if (monto) {
    e.target.closest('tr').querySelector('input.abono').value = monto;
    actualizarTotal();
  }
});

alEnviar($('f-pago'), async (fd) => {
  const abonos = [...document.querySelectorAll('#p-cargos input.abono')]
    .filter((inp) => aCent(inp.value) > 0)
    .map((inp) => ({ id_cargo: Number(inp.dataset.cargo), monto: inp.value }));
  if (!abonos.length) throw new Error('Escribe el monto a abonar en al menos un cargo');

  const r = await api('/api/pagos', {
    metodo: 'POST',
    body: {
      id_usuario: Number(fd.get('id_usuario')),
      metodo_pago: fd.get('metodo_pago'),
      referencia: fd.get('referencia') || null,
      abonos,
    },
  });

  $('p-recibo').classList.remove('oculto');
  $('p-recibo').innerHTML = `
    <h3>Recibo #${r.pago.id_pago} registrado ✅</h3>
    <p class="suave">${fechaCorta(r.pago.fecha_pago)} · ${esc(r.pago.metodo_pago)}
       ${r.pago.referencia ? `· Ref. ${esc(r.pago.referencia)}` : ''}</p>
    <table>
      <thead><tr><th>Cargo</th><th class="num">Abonado</th><th class="num">Saldo restante</th><th>Nuevo estatus</th></tr></thead>
      <tbody>${r.aplicado_a.map((a) => `
        <tr><td>${esc(a.concepto)}</td><td class="num">${dinero(a.monto_abonado)}</td>
            <td class="num">${dinero(a.saldo_pendiente)}</td><td>${estado(a.estatus)}</td></tr>`).join('')}
      </tbody>
      <tfoot><tr><td>Total recibido</td><td class="num">${dinero(r.pago.monto_total_recibido)}</td><td colspan="2"></td></tr></tfoot>
    </table>`;
  avisar(`Pago registrado por ${dinero(r.pago.monto_total_recibido)}`);
  $('f-pago').referencia.value = '';
  await cargarCargosDelMiembro(fd.get('id_usuario'));
  await listarPagos();
});

// ======================================================================
// Egresos
// ======================================================================
async function cargarEgresos() {
  const [egresos, d] = await Promise.all([api('/api/egresos'), api('/api/dashboard')]);
  $('e-fondo').textContent = dinero(d.fondo.saldo_disponible);
  llenarTabla($('t-egresos'), egresos, 6, (e) => `
    <tr><td>${e.id_egreso}</td><td>${fechaCorta(e.fecha_egreso)}</td><td>${esc(e.categoria)}</td>
        <td>${esc(e.concepto)}</td><td>${esc(e.comprobante_ref ?? '—')}</td><td class="num">${dinero(e.monto)}</td></tr>`);
}

alEnviar($('f-egreso'), async (fd) => {
  const r = await api('/api/egresos', {
    metodo: 'POST',
    body: {
      concepto: fd.get('concepto'),
      categoria: fd.get('categoria'),
      monto: fd.get('monto'),
      fecha_egreso: fd.get('fecha_egreso') || null,
      comprobante_ref: fd.get('comprobante_ref') || null,
    },
  });
  avisar(`Egreso registrado. Fondo disponible: ${dinero(r.fondo.saldo_disponible)}`);
  $('f-egreso').reset();
  await cargarEgresos();
});

// ======================================================================
// Corte de caja
// ======================================================================
const fCorte = $('f-corte');
const hoy = hoyISO();
fCorte.fin.value = hoy;
fCorte.inicio.value = `${hoy.slice(0, 8)}01`;   // primer día del mes actual
let corteActual = null;

alEnviar(fCorte, async (fd) => {
  const q = new URLSearchParams({ inicio: fd.get('inicio'), fin: fd.get('fin') });
  const c = await api(`/api/corte?${q}`);
  corteActual = c;
  pintarCorte(c);
  ['k-csv', 'k-pdf', 'k-guardar'].forEach((id) => { $(id).disabled = false; });
});

function pintarCorte(c) {
  const r = c.resumen;
  $('k-reporte').classList.remove('oculto');
  $('k-titulo').textContent = `Periodo del ${fechaCorta(c.fecha_inicio)} al ${fechaCorta(c.fecha_fin)}`;
  $('k-impreso').textContent = `Generado el ${new Date().toLocaleString('es-MX')} por ${s.usuario.nombre_completo}`;
  $('k-inicial').textContent = dinero(r.saldo_inicial);
  $('k-ingresos').textContent = dinero(r.total_ingresos);
  $('k-egresos').textContent = dinero(r.total_egresos);
  $('k-flujo').textContent = dinero(r.flujo_neto);
  $('k-final').textContent = dinero(r.saldo_final);
  $('k-tot-ingresos').textContent = dinero(r.total_ingresos);
  $('k-tot-egresos').textContent = dinero(r.total_egresos);

  llenarTabla($('k-metodos'), c.ingresos.por_metodo, 3, (m) => `
    <tr><td>${esc(m.metodo_pago)}</td><td class="num">${m.recibos}</td><td class="num">${dinero(m.total)}</td></tr>`);
  llenarTabla($('k-categorias'), c.egresos.por_categoria, 3, (x) => `
    <tr><td>${esc(x.categoria)}</td><td class="num">${x.movimientos}</td><td class="num">${dinero(x.total)}</td></tr>`);
  llenarTabla($('k-det-ingresos'), c.ingresos.detalle, 7, (d) => `
    <tr><td>#${d.id_pago}</td><td>${fechaCorta(d.fecha_pago)}</td><td>${esc(d.numero_socio)}</td>
        <td>${esc(d.nombre_completo)}</td><td>${esc(d.concepto)}</td><td>${esc(d.metodo_pago)}</td>
        <td class="num">${dinero(d.monto_abonado)}</td></tr>`);
  llenarTabla($('k-det-egresos'), c.egresos.detalle, 6, (e) => `
    <tr><td>${e.id_egreso}</td><td>${fechaCorta(e.fecha_egreso)}</td><td>${esc(e.categoria)}</td>
        <td>${esc(e.concepto)}</td><td>${esc(e.comprobante_ref ?? '—')}</td><td class="num">${dinero(e.monto)}</td></tr>`);
}

$('k-csv').onclick = async () => {
  try {
    const q = new URLSearchParams({ inicio: corteActual.fecha_inicio, fin: corteActual.fecha_fin });
    await descargar(`/api/corte/csv?${q}`, `corte_${corteActual.fecha_inicio}_a_${corteActual.fecha_fin}.csv`);
  } catch (err) { avisar(err.message, 'error'); }
};

// El navegador ofrece "Guardar como PDF" en el diálogo de impresión
$('k-pdf').onclick = () => window.print();

$('k-guardar').onclick = async () => {
  try {
    const r = await api('/api/corte', {
      metodo: 'POST',
      body: { inicio: corteActual.fecha_inicio, fin: corteActual.fecha_fin },
    });
    avisar(`Corte #${r.id_corte} guardado en la bitácora`);
  } catch (err) { avisar(err.message, 'error'); }
};

// Carga inicial
mostrar('tablero');