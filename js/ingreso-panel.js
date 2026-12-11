// ============================================================
//  ingreso-panel.js  -  PANEL DEL AGENTE DE INGRESOS (progreso en vivo, DETENER, errores)  (26/09/2026)
//  Arma el HTML del bloque de progreso que se ve en la pantalla de Pedidos, a partir de ordenes.progreso (lo que escribe el agente) y de los documentos en ERROR (ingreso_documento).
//  Logica pura (sin red ni DOM): la usa index.html y se prueba con node.
// ============================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.IngresoPanel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MIN_SIN_LATIDO = 5;   // el agente da latido en cada paso: 5 min sin señales ya es raro

  function titulo(p) {
    if (!p) return '';
    if (p.fase === 'terminado') return p.errores > 0 ? '🟠 PROCESO FINALIZADO CON NOVEDADES' : '✅ PROCESO COMPLETADO';
    if (p.fase === 'detenido') return '🛑 PROCESO DETENIDO';
    return '🟢 PROCESANDO';
  }
  const porcentaje = (p) => (p && p.total > 0 ? Math.min(100, Math.round(((p.completadas + p.errores) / p.total) * 100)) : 0);

  // o = fila de ordenes (estado, detener, progreso). opciones = { puede: ¿tiene el permiso ingresos.iniciar?, ahoraMs }
  function bloqueProgreso(o, opciones) {
    opciones = opciones || {};
    const p = o && o.progreso;
    if (!p) return '';
    const activa = o.estado === 'corriendo';
    const actual = p.actual ? `<div>Actual: <b>${esc(p.actual.pedido)}</b>${p.actual.factura ? ' · Factura <b>' + esc(p.actual.factura) + '</b>' : ''}${p.actual.etapa ? ' · Etapa: <b>' + esc(p.actual.etapa) + '</b>' : ''}</div>` : '';
    const lat = p.latido ? new Date(p.latido).getTime() : 0, ahora = opciones.ahoraMs || Date.now();
    const sinSenal = activa && lat && (ahora - lat) > MIN_SIN_LATIDO * 60000
      ? `<div style="color:#b45309">⚠️ El agente no da señales hace ${Math.round((ahora - lat) / 60000)} min (¿está encendido el vigilante?).</div>` : '';
    const detener = activa && opciones.puede
      ? (o.detener ? '<span class="badge st-asignada">🛑 Deteniendo: termina el documento en curso y se para</span>' : `<button class="d" onclick="detenerIngreso(${Number(o.id)})">🛑 DETENER PROCESO</button>`) : '';
    return `<div style="margin-top:8px">
      <div style="font-weight:700">AGENTE DE INGRESOS · ${titulo(p)}</div>
      <div style="height:10px;background:#e2e8f0;border-radius:6px;overflow:hidden;margin:6px 0"><div style="height:10px;width:${porcentaje(p)}%;background:${p.errores > 0 ? '#f59e0b' : '#16a34a'}"></div></div>
      <div>Progreso: <b>${Number(p.indice) || 0} / ${Number(p.total) || 0}</b></div>${actual}
      <div>Completadas: <b>${Number(p.completadas) || 0}</b> · Con error: <b>${Number(p.errores) || 0}</b> · Pendientes: <b>${Number(p.pendientes) || 0}</b></div>
      ${p.resumen && !activa ? `<div class="mut">${esc(p.resumen)}</div>` : ''}${sinSenal}
      ${detener ? `<div class="row" style="margin-top:8px">${detener}</div>` : ''}</div>`;
  }

  // (09/11/2026) buscador de «Documentos con novedad»: texto de cada documento y comparacion sin tildes
  const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  function textoDoc(d, sede, extra) {
    return norm([d.numero, d.pedido_id, sede, d.estado, d.etapa, d.error_etapa, d.error, typeof extra === 'function' ? extra(d) : ''].join(' '));
  }
  function coincide(texto, busca) { return norm(busca).split(' ').filter(Boolean).every((p) => texto.includes(p)); }

  // docs = filas de ingreso_documento en ERROR o PENDIENTE_REINTENTO
  function bloqueErrores(docs, opciones) {
    opciones = opciones || {};
    // (27/10/2026) pedido del usuario: un documento con novedad NO se sale de esta ventana hasta que se ingrese (COMPLETADO) o alguien lo
    // saque a mano (✕ Quitar). Mientras el agente lo reintenta sigue aqui como «REINTENTANDO» (antes desaparecia y no se veia si volvia a fallar).
    const reintentando = (d) => ['PROCESANDO', 'PEDIDO_CREADO', 'FACTURANDO'].includes(d.estado) && Number(d.intentos || 0) > 1;
    const todos = (docs || []).filter((d) => d.estado === 'ERROR' || d.estado === 'PENDIENTE_REINTENTO' || reintentando(d));
    if (!todos.length) return '';
    // (25/10/2026) pedido del usuario: filtrar por sede (opciones.filtroSede = texto «marca · sede» elegido; '' = todas)
    const sedeDe = (d) => (typeof opciones.sedeDe === 'function' ? opciones.sedeDe(d) : '') || 'Sin sede';
    const conteo = new Map(); todos.forEach((d) => conteo.set(sedeDe(d), (conteo.get(sedeDe(d)) || 0) + 1));
    // (24/11/2026, pedido del usuario: «dame la opcion de seleccionar varias sedes») filtroSede puede ser una LISTA de sedes
    const elegidas = (Array.isArray(opciones.filtroSede) ? opciones.filtroSede : opciones.filtroSede ? [opciones.filtroSede] : []).filter((k) => conteo.has(k));
    const filtro = elegidas.length ? elegidas.join(' + ') : '';
    const porSede = elegidas.length ? todos.filter((d) => elegidas.includes(sedeDe(d))) : todos;
    // (09/11/2026, pedido del usuario: «crea un buscador aca») busca en pedido, sede, proveedor, factura, estado y el error.
    // Todas las palabras escritas deben aparecer (sin importar tildes ni mayusculas).
    const busca = String(opciones.buscar || '').trim();
    const l = busca ? porSede.filter((d) => coincide(textoDoc(d, sedeDe(d), opciones.textoDe), busca)) : porSede;
    const resumenSedes = !elegidas.length ? `Todas (${todos.length})` : elegidas.length === 1 ? `${elegidas[0]} (${porSede.length})` : `${elegidas.length} sedes (${porSede.length})`;
    const selector = conteo.size > 1 || filtro ? `<div class="row" style="margin:6px 0;gap:6px;align-items:center"><span class="mut">Sede:</span>
      <details id="novSedesBox" style="position:relative"${opciones.sedesAbierto ? ' open' : ''}><summary style="cursor:pointer;border:1px solid var(--line);border-radius:9px;padding:6px 12px;list-style:none;user-select:none">${esc(resumenSedes)} ▾</summary>
      <div style="position:absolute;z-index:20;background:var(--card,#fff);border:1px solid var(--line);border-radius:9px;padding:6px 12px;margin-top:4px;min-width:300px;max-height:360px;overflow:auto;box-shadow:0 6px 18px rgba(0,0,0,.12)">
        <label style="display:flex;gap:10px;align-items:center;justify-content:flex-start;text-align:left;white-space:nowrap;cursor:pointer;padding:5px 2px;font-size:14px;line-height:1.3;font-weight:700"><input type="checkbox" style="width:16px;height:16px;margin:0;padding:0;flex:0 0 16px;cursor:pointer"${elegidas.length ? '' : ' checked'} onchange="filtrarNovedadSede('')"><span>Todas (${todos.length})</span></label>
        ${[...conteo.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => `<label style="display:flex;gap:10px;align-items:center;justify-content:flex-start;text-align:left;white-space:nowrap;cursor:pointer;padding:5px 2px;font-size:14px;line-height:1.3"><input type="checkbox" style="width:16px;height:16px;margin:0;padding:0;flex:0 0 16px;cursor:pointer" data-sede="${esc(k)}"${elegidas.includes(k) ? ' checked' : ''} onchange="marcarNovedadSede(this.dataset.sede,this.checked)"><span>${esc(k)} <span class="mut">(${n})</span></span></label>`).join('')}
      </div></details></div>` : '';
    const idsFiltro = filtro || busca ? '[' + l.map((d) => Number(d.pedido_id)).filter(Boolean).join(',') + ']' : 'null';
    const errores = l.filter((d) => d.estado === 'ERROR');
    // (05/10/2026) "Quitar"/"Limpiar" = sacar de la cola (estado DESCARTADO, RPC ingreso_descartar): el agente deja de reintentarlo.
    // (24/11/2026, pedido del usuario: «no me deja borrar ... lo ingrese manual») tambien se puede quitar uno que el agente tiene TOMADO
    // («REINTENTANDO»), salvo el que esta trabajando en este momento (opciones.actual = numero del pedido actual de la corrida)
    const enCurso = (d) => reintentando(d) && opciones.actual && String(d.numero || '') === String(opciones.actual);
    const quitar = (d) => (opciones.puede && Number(d.pedido_id) && !enCurso(d) ? `<button class="d" style="padding:3px 10px;font-size:12px" title="Sacar de la cola: el agente no lo vuelve a intentar${reintentando(d) ? ' (el agente lo tenía tomado en la corrida actual)' : ''}" onclick="descartarIngreso([${Number(d.pedido_id)}])">✕ Quitar</button>` : (enCurso(d) ? '<span class="mut" style="font-size:12px">el agente lo está trabajando ahora</span>' : ''));
    // (25/10/2026) pedido del usuario: cada uno se puede lanzar SOLO (🤖 Lanzar este) y se ve de que sede es (opciones.sedeDe(d) -> texto)
    const lanzar = (d) => (opciones.puede && Number(d.pedido_id) && !reintentando(d) ? `<button class="s" style="padding:3px 10px;font-size:12px;background:#1e3a8a;border-color:#1e3a8a;color:#fff" title="Pide una orden de ingreso al ERP solo para este pedido" onclick="ingresarSoloPedido(${Number(d.pedido_id)})">🤖 Lanzar este</button>` : '');
    const sedeTxt = (d) => { const t = typeof opciones.sedeDe === 'function' ? opciones.sedeDe(d) : ''; return t ? ` · <span class="badge" style="background:#e0e7ff;color:#1e3a8a">${esc(t)}</span>` : ''; };
    const etiqueta = (d) => (d.estado === 'ERROR' ? '<span style="color:#b91c1c">ERROR</span>' : reintentando(d) ? '<span style="color:#1e3a8a">🔄 REINTENTANDO (intento ' + Number(d.intentos) + ')</span>' : '<span style="color:#b45309">PENDIENTE DE REINTENTO</span>');
    // (11/12/2026) «haz que aca me salga el numero de factura tambien»: opciones.facturaDe(d) -> numero de la factura amarrada (y proveedor)
    const facTxt = (d) => { const t = typeof opciones.facturaDe === 'function' ? opciones.facturaDe(d) : ''; return t ? ` · <span class="badge" style="background:#dcfce7;color:#166534" title="Factura amarrada a este pedido">🧾 ${esc(t)}</span>` : ''; };
    const filas = l.map((d) => `<div style="border-top:1px solid var(--line);padding:5px 0;display:flex;gap:10px;align-items:flex-start"><div style="flex:1"><b>${esc(d.numero || d.pedido_id)}</b>${sedeTxt(d)}${facTxt(d)} · ${etiqueta(d)}
      ${d.error_etapa ? ' · ' + esc(d.error_etapa) : ''}<div class="mut">${esc(d.etapa || '')}${d.error ? ' — ' + esc(d.error) : ''}</div></div><div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${lanzar(d)}${quitar(d)}</div></div>`).join('');
    const botones = [
      busca && opciones.puede && l.length ? `<button class="p" onclick="reintentarErroresIngreso(${idsFiltro})" title="Lanza solo los que muestra la busqueda (los que tienen error vuelven a la cola)">🔁 LANZAR ESTOS (${l.length})</button>`
        : filtro && opciones.puede ? `<button class="p" onclick="reintentarErroresIngreso(${idsFiltro})" title="Lanza solo los de esta sede (los que tienen error vuelven a la cola)">🔁 ${elegidas.length > 1 ? 'LANZAR ESTAS SEDES' : 'LANZAR ESTA SEDE'} (${l.length})</button>`
        : errores.length && opciones.puede ? `<button class="p" onclick="reintentarErroresIngreso()">🔁 REINTENTAR ERRORES (${errores.length})</button>` : '',
      opciones.puede && opciones.admin ? `<button onclick="descartarIngreso(${idsFiltro})" title="Solo administrador: sacar de la cola TODOS los de esta lista (el agente deja de intentarlos)">🧹 LIMPIAR VENTANA (${l.length})</button>` : '',
    ].filter(Boolean).join(' ');
    return `<div class="card" style="border-left:5px solid #b45309;margin-top:8px"><div class="row" style="gap:8px;align-items:center"><div style="font-weight:700;color:#b45309;flex:1">Documentos con novedad (${l.length}${filtro || busca ? ' de ' + todos.length : ''})</div><button onclick="excelNovedadesIngreso()" title="Baja en Excel los documentos de esta lista (con el filtro de sede elegido): pedido, factura, sede, marca, fechas y el error">⬇ Excel</button></div>
      <div class="mut">Cada documento se queda aquí hasta que entre al ERP o alguien lo saque a mano con «✕ Quitar». Corrige lo que indica y lánzalo otra vez, o quítalo si ya lo resolviste a mano. Los COMPLETADOS no se vuelven a procesar.</div>${selector}
      <div class="row" style="margin:6px 0;gap:6px;align-items:center"><input id="novBuscar" type="search" value="${esc(busca)}" placeholder="🔎 Buscar: pedido, proveedor, sede, factura, artículo o error (ej. PED-2099, IVA, LIMON, NO CUADRA)…" oninput="buscarNovedad(this.value)" style="flex:1;margin:0" autocomplete="off"></div>
      <div style="max-height:520px;overflow-y:auto">${filas || '<div class="mut" style="padding:8px 0">Ningún documento coincide con la búsqueda.</div>'}</div>
      ${botones ? `<div class="row" style="margin-top:8px">${botones}</div>` : ''}</div>`;
  }

  return { esc, titulo, porcentaje, bloqueProgreso, bloqueErrores, textoDoc, coincide, MIN_SIN_LATIDO };
});
