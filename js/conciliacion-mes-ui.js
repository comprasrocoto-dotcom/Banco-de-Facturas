// ============================================================
//  conciliacion-mes-ui.js  -  pantalla «📆 Conciliación del mes» (DIAN vs ERP)   (02/12/2026)
//  Pedido del usuario: «revisa esta pagina (CruceDIAN Pro) y anexa algo similar al banco de facturas» -> modulo completo.
//  Fase 1: cargar el Excel de la DIAN (uno o varios: la empresa sale del NIT receptor), tomar el ERP de la base (o un CSV de Hiopos),
//  cruzar (js/conciliacion-mes.js: logica pura y probada), ver por pestañas, filtrar y bajar el Excel (una hoja por estado).
//  Nada se guarda en la base en esta fase: solo se lee. Sin IA. Usa las globales de index.html: SB, $, escAg, money, XLSX, Conciliacion.
// ============================================================
const CM = { dian: [], archivos: [], erpCsv: null, erpCsvNombre: '', fuenteErp: 'base', res: null, tab: '', filtro: { q: '', desde: '', hasta: '', min: '', max: '', almacen: '', sede: '', formaPago: '', conIva: '', orden: 'total' },
  ocupado: false, msg: '', detalle: null, tolerancia: 1000, diasMesSiguiente: 10, erpInfo: null, cargadoErp: 0 };

// Empresa de cada documento del ERP (el reporte de Hiopos no trae nuestro NIT): primero la SERIE, si no el ALMACÉN.
// El orden importa: «ROCOTO LAURELES» es Rocoto aunque contenga «LAURELES» (123 wok).
const CM_REGLAS_EMPRESA = [
  { nit: '900838083', nombre: 'Rocoto', series: ['FCRC', 'ARC'], almacenes: ['ROCOTO', 'PLANTA PRODUCCION ROCOTO', 'PLANTA PRODUCCIÓN ROCOTO'] },
  { nit: '901363438', nombre: 'Arrebatao', series: ['FCAR', 'AAR'], almacenes: ['MALANGA'] },
  { nit: '902040799', nombre: 'Sin Par', series: [], almacenes: ['SINPAR', 'SIN PAR'] },
  { nit: '901873079', nombre: 'Casa de Nadie', series: [], almacenes: ['CASA DE NADIE'] },
  { nit: '900428387', nombre: '123 wok', series: [], almacenes: ['CENTRO DE PRODUCCION', 'INTERPLAZA', 'LAURELES', 'OVIEDO', 'TESORO'] },
];

// ---------------------------------------------------------------- abrir / pintar
function cmAbrir() { cmPintar(); }
function cmMsg(t) { CM.msg = t || ''; const el = $('cmMsg'); if (el) el.textContent = CM.msg; }

async function cmLeerArchivo(file) {
  const n = file.name.toLowerCase();
  if (n.endsWith('.xlsx') || n.endsWith('.xls')) { const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' }); return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false }); }
  const buf = await file.arrayBuffer(); let txt;
  try { txt = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { txt = new TextDecoder('windows-1252').decode(buf); }
  return Conciliacion.csvATabla(txt);
}
async function cmCargarDian(ev) {
  const files = [...(ev.target.files || [])]; ev.target.value = ''; if (!files.length) return;
  for (const f of files) {
    try {
      const L = ConciliacionMes.leerDian(await cmLeerArchivo(f), f.name);
      if (L.error) { alert(f.name + ': ' + L.error); continue; }
      CM.archivos = CM.archivos.filter((a) => a.nombre !== f.name).concat([{ nombre: f.name, n: L.docs.length, receptores: [...new Set(L.docs.map((d) => d.receptor || d.nitReceptor))].join(', ') }]);
      CM.dian = CM.dian.filter((d) => d.archivo !== f.name).concat(L.docs);
    } catch (e) { alert('No se pudo leer ' + f.name + ': ' + e.message); }
  }
  CM.res = null; cmPintar();
}
function cmQuitarArchivo(nombre) { CM.archivos = CM.archivos.filter((a) => a.nombre !== nombre); CM.dian = CM.dian.filter((d) => d.archivo !== nombre); CM.res = null; cmPintar(); }
async function cmCargarErpCsv(ev) {
  const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
  try {
    const t = Conciliacion.interpretarTablaErp(await cmLeerArchivo(f));
    if (t.error) { alert(t.error); return; }
    CM.erpCsv = t.docs.map((d) => ({ causacion: d.causacion, serie: d.serie, numero: d.numero, fecha: d.fecha, su_doc: d.su_doc, contacto: d.contacto, almacen: d.almacen, base: d.base, impuestos: d.impuestos, neto: d.neto, tipo: d.tipo }));
    CM.erpCsvNombre = f.name; CM.fuenteErp = 'csv'; CM.res = null; cmPintar();
  } catch (e) { alert('No se pudo leer el CSV del ERP: ' + e.message); }
}
function cmFuenteErp(v) { CM.fuenteErp = v; CM.res = null; cmPintar(); }

// rango de fechas que hay que traer del ERP: desde el mes de contexto hasta unos dias del mes siguiente
function cmVentanaErp() {
  const meses = [...new Set(CM.dian.map((d) => (d.fecha || '').slice(0, 7)).filter(Boolean))].sort();
  if (!meses.length) return null;
  const ini = meses[Math.max(0, meses.length - 2)] + '-01';
  const fin = new Date(ConciliacionMes.finDeMes(meses[meses.length - 1]) + 'T00:00:00Z'); fin.setUTCDate(fin.getUTCDate() + Number(CM.diasMesSiguiente || 10));
  return [ini, fin.toISOString().slice(0, 10)];
}
async function cmTraerErpBase(ini, fin) {
  const out = []; const cols = 'causacion,serie,numero,fecha,su_doc,contacto,almacen,base,impuestos,neto,tipo';
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await SB.from('erp_documento').select(cols).gte('fecha', ini).lte('fecha', fin).order('causacion').range(desde, desde + 999);
    if (error) throw error;
    out.push(...(data || []));
    cmMsg('Trayendo el ERP de la base… ' + out.length + ' documentos');
    if (!data || data.length < 1000) break;
  }
  return out;
}
// (02/12/2026) Datos del banco para el cruce (solo LECTURA): sedes (nombre y direccion), almacen del ERP -> sede, la sede asignada a cada
// factura DIAN (por CUFE), la lista de proveedores de pedidos (= los que se manejan en el banco para ingresar al ERP: insumos, empaque,
// aseo, menaje) y las cuentas de cobro subidas en la web. Si algo no se puede leer, el cruce sigue sin eso y lo avisa.
async function cmPaginado(armar) {
  const out = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await armar().range(desde, desde + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}
async function cmDatosBanco(ini, fin) {
  const opciones = {}, avisos = [];
  const nitBase = (n) => String(n || '').split('-')[0].replace(/\D/g, '');
  try {
    const s = await SB.from('sedes').select('id,nombre,direccion,marca_id');
    if (s.error) throw s.error;
    opciones.sedes = {}; (s.data || []).forEach((x) => { opciones.sedes[x.id] = { nombre: x.nombre, direccion: x.direccion || '', marca: x.marca_id }; });
  } catch (e) { avisos.push('No pude leer las sedes: ' + (e.message || e)); }
  try {
    const a = await SB.from('sede_almacen').select('almacen_norm,sede_id');
    if (a.error) throw a.error;
    opciones.almacenSede = {}; (a.data || []).forEach((x) => { opciones.almacenSede[ConciliacionMes.normTexto(x.almacen_norm)] = x.sede_id; });
  } catch (e) { avisos.push('No pude leer los almacenes de cada sede: ' + (e.message || e)); }
  try {
    const f = await cmPaginado(() => SB.from('facturas').select('cufe,sede_id').in('tipo', ['factura', 'nota_credito']).not('sede_id', 'is', null).gte('fecha_emision', ini).lte('fecha_emision', fin).order('cufe'));
    opciones.sedePorCufe = {}; f.forEach((x) => { opciones.sedePorCufe[String(x.cufe).toLowerCase()] = x.sede_id; });
  } catch (e) { avisos.push('No pude leer la sede asignada a las facturas: ' + (e.message || e)); }
  try {
    const p = await cmPaginado(() => SB.from('proveedores').select('nit').order('id'));
    opciones.comprasNits = p.map((x) => x.nit).filter(Boolean);
    if (!opciones.comprasNits.length) delete opciones.comprasNits;   // lista vacia = no se aparta nada
  } catch (e) { avisos.push('No pude leer la lista de proveedores: no se apartaron los de servicios. ' + (e.message || e)); }
  try {
    const m = await SB.from('marcas').select('id,nit');
    const nitMarca = {}; (m.data || []).forEach((x) => { nitMarca[x.id] = nitBase(x.nit); });
    const c = await cmPaginado(() => SB.from('facturas').select('cufe,documento,folio,emisor,nit_emisor,total,fecha_emision,sede_id,marca_id,estado').eq('tipo', 'cuenta_cobro').neq('estado', 'rechazada').gte('fecha_emision', ini).lte('fecha_emision', fin).order('cufe'));
    opciones.cuentasCobro = c.map((x) => ({ numero: x.documento || x.folio || '', emisor: x.emisor || '', nit: nitBase(x.nit_emisor), total: Number(x.total) || 0,
      fecha: String(x.fecha_emision || '').slice(0, 10), sedeId: x.sede_id, empresa: nitMarca[x.marca_id] || '' }));
  } catch (e) { avisos.push('No pude leer las cuentas de cobro de la web: ' + (e.message || e)); }
  return { opciones, avisos };
}
async function cmCruzar() {
  if (!CM.dian.length) { alert('Primero carga el Excel de la DIAN (Documentos recibidos del mes).'); return; }
  if (CM.ocupado) return; CM.ocupado = true;
  try {
    const v = cmVentanaErp(); if (!v) { alert('El Excel de la DIAN no trae fechas de emisión.'); return; }
    let erp;
    if (CM.fuenteErp === 'csv') { if (!CM.erpCsv) { alert('Sube el CSV del ERP o elige «de la base».'); return; } erp = CM.erpCsv; }
    else {
      cmMsg('Trayendo el ERP de la base…');
      erp = await cmTraerErpBase(v[0], v[1]);
      try { const c = await SB.from('erp_carga').select('cargado_en,corte,hasta,cargado_por,archivo').not('total', 'is', null).order('id', { ascending: false }).limit(1); CM.erpInfo = (c.data || [])[0] || null; } catch (e) { CM.erpInfo = null; }
    }
    CM.cargadoErp = erp.length;
    let excluidos = [];
    try { const x = await SB.from('proveedor_excluido').select('nit,nombre,motivo').eq('activo', true); excluidos = x.data || []; } catch (e) {}
    const empresas = {}; CM_REGLAS_EMPRESA.forEach((r) => { empresas[r.nit] = r.nombre; });
    let marcas = {};
    try { marcas = JSON.parse(localStorage.getItem('cm_marcas') || '{}') || {}; } catch (e) { marcas = {}; }
    cmMsg('Trayendo sedes, proveedores y cuentas de cobro…');
    const extra = await cmDatosBanco(v[0], v[1]);
    cmMsg('Cruzando…');
    CM.res = ConciliacionMes.conciliar({ dian: CM.dian, erp, opciones: Object.assign({ tolerancia: Number(CM.tolerancia) || 0, diasMesSiguiente: Number(CM.diasMesSiguiente) || 10, reglasEmpresa: CM_REGLAS_EMPRESA, empresas, excluidos, marcas }, extra.opciones) });
    CM.avisosCarga = extra.avisos;
    const r = CM.res.resumen; CM.tab = (r.NUMERO_ERRADO.n ? 'NUMERO_ERRADO' : r.DIFERENCIA_VALOR.n ? 'DIFERENCIA_VALOR' : '_POR');
    CM.detalle = null; cmMsg('');
  } catch (e) { alert('No se pudo hacer el cruce: ' + (e.message || e)); cmMsg(''); }
  finally { CM.ocupado = false; cmPintar(); }
}

// ---------------------------------------------------------------- pantalla
const cmMoney = (n) => (n == null ? '' : money(Math.round(n)));
function cmEstadoChip(id, n, color) {
  const on = CM.tab === id;
  return `<button class="chip${on ? ' on' : ''}" style="${on ? `background:${color};border-color:${color}` : `border-color:${color}55`}" onclick="cmTab('${id}')">${escAg(id === '_POR' ? '🧰 Por conciliar' : ConciliacionMes.NOMBRE[id])} (${n})</button>`;
}
function cmTab(t) { CM.tab = t; CM.detalle = null; cmPintar(); }
function cmFiltro(k, v) { CM.filtro[k] = v; cmPintarTabla(); }
function cmLimpiar() { CM.filtro = { q: '', desde: '', hasta: '', min: '', max: '', almacen: '', sede: '', formaPago: '', conIva: '', orden: 'total' }; cmPintar(); }
function cmListaTab() {
  if (!CM.res) return [];
  const base = CM.tab === '_POR' ? CM.res.filas.filter((f) => ConciliacionMes.POR_CONCILIAR.includes(f.estado)) : CM.res.filas.filter((f) => f.estado === CM.tab);
  return ConciliacionMes.filtrar(base, CM.filtro);
}
function cmPintar() {
  const raiz = $('cmRaiz'); if (!raiz) return;
  const archivos = CM.archivos.map((a) => `<span class="badge" style="margin:2px">📄 ${escAg(a.nombre)} · ${a.n} doc. · ${escAg(a.receptores)} <a href="#" onclick="cmQuitarArchivo(${escAg(JSON.stringify(a.nombre))});return false" title="Quitar">✕</a></span>`).join('');
  const r = CM.res;
  let h = `<div class="card">
    <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:240px"><b style="font-size:16px">📆 Conciliación fiscal del mes · DIAN vs ERP</b>
      <div class="mut">Regla doble: el <b>número</b> (Prefijo+Folio de la DIAN vs «Su Doc» del ERP) y el <b>valor</b> (Total DIAN vs Neto ERP). Solo con las dos la factura queda Conciliada. Los archivos se leen en tu navegador; en esta pantalla no se cambia nada en la base.</div></div>
      <button onclick="cmAyuda()">📖 Cómo se hace</button></div>
    <div class="row" style="gap:16px;margin-top:10px;flex-wrap:wrap;align-items:flex-start">
      <div style="flex:1;min-width:260px"><b>1. Reportes DIAN</b><div class="mut">Excel de «Documentos recibidos» del mes (puedes subir varios: Rocoto y Arrebatao a la vez; y el del mes anterior como contexto).</div>
        <button style="margin-top:6px" onclick="$('cmFileDian').click()">📤 Cargar Excel DIAN</button><div style="margin-top:4px">${archivos || '<span class="mut">Ninguno cargado.</span>'}</div></div>
      <div style="flex:1;min-width:260px"><b>2. Relación ERP (Hiopos)</b>
        <label style="display:flex;gap:6px;align-items:center;margin-top:6px;cursor:pointer"><input type="radio" name="cmFuente" style="width:auto;margin:0" ${CM.fuenteErp === 'base' ? 'checked' : ''} onchange="cmFuenteErp('base')"> De la base (los reportes «Documentos» que ya se cargan en Cruce DIAN)</label>
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="radio" name="cmFuente" style="width:auto;margin:0" ${CM.fuenteErp === 'csv' ? 'checked' : ''} onchange="cmFuenteErp('csv')"> Subir un CSV ${CM.erpCsvNombre ? '· <b>' + escAg(CM.erpCsvNombre) + '</b> (' + CM.erpCsv.length + ')' : ''}</label>
        ${CM.fuenteErp === 'csv' ? `<button style="margin-top:4px" onclick="$('cmFileErp').click()">📤 Elegir CSV del ERP</button>` : ''}</div>
      <div style="min-width:220px"><b>⚙️ Configuración</b>
        <div class="row" style="gap:6px;align-items:center;margin-top:6px"><span class="mut">Tolerancia $</span><input type="number" min="0" step="100" value="${escAg(CM.tolerancia)}" style="width:110px;margin:0" onchange="CM.tolerancia=this.value;CM.res=null;cmPintar()"></div>
        <div class="row" style="gap:6px;align-items:center;margin-top:4px"><span class="mut">Días del mes siguiente</span><input type="number" min="0" max="31" value="${escAg(CM.diasMesSiguiente)}" style="width:70px;margin:0" onchange="CM.diasMesSiguiente=this.value;CM.res=null;cmPintar()"></div></div>
    </div>
    <div class="row" style="margin-top:12px;gap:10px;align-items:center"><button class="p" ${CM.ocupado ? 'disabled' : ''} onclick="cmCruzar()">🔎 Realizar cruce</button><span class="mut" id="cmMsg">${escAg(CM.msg)}</span></div>
  </div>`;
  if (r) h += cmResumenHtml() + `<div class="card" id="cmTablaCard"></div>`;
  raiz.innerHTML = h;
  if (r) cmPintarTabla();
}
function cmResumenHtml() {
  const R = CM.res.resumen, E = ConciliacionMes.ESTADOS;
  const total = E.reduce((s, e) => s + R[e.id].n, 0) || 1;
  const barra = E.filter((e) => R[e.id].n).map((e) => `<div title="${escAg(e.nombre)}: ${R[e.id].n}" style="flex:${R[e.id].n};background:${e.color};height:14px"></div>`).join('');
  const emp = CM.res.empresas.map((x) => `<div><b>${escAg(x.nombre)}</b> · período <b>${escAg(x.periodo)}</b>${x.contexto ? ' (contexto ' + escAg(x.contexto) + ')' : ''} · ${x.nDian} doc. DIAN · ${x.nErp} doc. ERP del mes</div>`).join('');
  const erpI = CM.fuenteErp === 'base' && CM.erpInfo ? `<div class="mut">ERP de la base: ${CM.cargadoErp} documentos en la ventana · último reporte cargado ${escAg(String(CM.erpInfo.cargado_en || '').slice(0, 16).replace('T', ' '))} por ${escAg(CM.erpInfo.cargado_por || '')}, con datos hasta ${escAg(String(CM.erpInfo.corte || CM.erpInfo.hasta || '').slice(0, 16).replace('T', ' '))}. Lo registrado en Hiopos después no se ve: carga un reporte nuevo en Cruce DIAN si hace falta.</div>` : '';
  const adv = CM.res.advertencias.map((a) => `<div style="margin:3px 0">${a.tipo === 'SUGERENCIA' ? '💡' : '⚠️'} <b>${escAg(a.empresa)}:</b> ${escAg(a.texto)}${a.detalle ? `<details><summary class="mut" style="cursor:pointer">ver</summary><div class="mut">${a.detalle.slice(0, 30).map(escAg).join('<br>')}</div></details>` : ''}</div>`).join('');
  const kpi = (t, v, sub, color) => `<div class="card" style="flex:1;min-width:150px;margin:0;border-left:5px solid ${color}"><div class="mut">${t}</div><div style="font-size:22px;font-weight:800;color:${color}">${v}</div><div class="mut">${sub || ''}</div></div>`;
  const chips = ['_POR'].concat(E.map((e) => e.id)).filter((id) => id === '_POR' ? R._porConciliar : R[id].n)
    .map((id) => cmEstadoChip(id, id === '_POR' ? R._porConciliar : R[id].n, id === '_POR' ? '#0f172a' : E.find((e) => e.id === id).color)).join(' ');
  return `<div class="card">${emp}${erpI}
    <div style="display:flex;border-radius:7px;overflow:hidden;margin:10px 0 4px">${barra}</div>
    <div class="mut" style="display:flex;flex-wrap:wrap;gap:10px">${E.filter((e) => R[e.id].n).map((e) => `<span><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${e.color}"></span> ${escAg(e.nombre)} ${R[e.id].n}</span>`).join('')}</div>
    <div class="row" style="gap:10px;margin-top:10px;flex-wrap:wrap">
      ${kpi('Avance de la conciliación', R._avance + ' %', 'de las facturas DIAN de compras del mes', '#15803d')}
      ${kpi('Por conciliar', R._porConciliar, 'faltantes + NC sin enlazar + ERP sin DIAN + cuentas de cobro pendientes', '#0f172a')}
      ${kpi('Faltantes en el ERP', R.FALTANTE.n, cmMoney(R.FALTANTE.totalDian), '#b91c1c')}
      ${kpi('Número errado / dif. valor', R.NUMERO_ERRADO.n + R.DIFERENCIA_VALOR.n, cmMoney(R.DIFERENCIA_VALOR.totalDian - R.DIFERENCIA_VALOR.totalErp) + ' de diferencia', '#c2410c')}
    </div>
    ${cmCuentasHtml(R)}
    ${R.NO_COMPRAS.n ? `<div class="mut" style="margin-top:8px">🚫 Se apartaron <b>${R.NO_COMPRAS.n}</b> factura(s) de proveedores que no se manejan en el banco (servicios, arriendos, software…) por ${cmMoney(R.NO_COMPRAS.totalDian)}: no cuentan como faltantes. Están en la pestaña «${escAg(ConciliacionMes.NOMBRE.NO_COMPRAS)}». Si alguno sí es de compras, agrégalo en Admin › Proveedores.</div>` : ''}
    ${(CM.avisosCarga || []).length ? `<div style="margin-top:8px;color:#b45309">${CM.avisosCarga.map((a) => '⚠️ ' + escAg(a)).join('<br>')}</div>` : ''}
    ${adv ? `<div style="margin-top:10px;padding:8px 10px;background:#fffbeb;border:1px solid #fde68a;border-radius:9px">${adv}</div>` : ''}
    <div class="row" style="gap:6px;margin-top:12px;flex-wrap:wrap">${chips}</div>
    <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><button onclick="cmExcel()">⬇ Excel (una hoja por estado)</button><button onclick="cmFaltantesCsv()">⬇ Faltantes + CUFE</button></div>
    <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap;align-items:center"><b style="color:#1e3a8a">📄 PDF:</b>
      <button onclick="cmPdfSedes()" title="Por marca y sede: lo que hay que corregir en cada sede">🏪 Por marca y sede (por corregir)</button>
      <button onclick="cmPdfConciliadas()" title="Las que cruzan en número y valor, por marca y sede, con totales">✅ Conciliadas 100% (contabilidad)</button>
      <button onclick="cmPdfProveedores()" title="Un PDF por proveedor (en un ZIP) con lo que nos tiene que enviar">📨 Proveedores: qué nos deben enviar</button></div>
  </div>`;
}
// (02/12/2026) etiqueta de cuentas de cobro: total subidas en la web, cuantas ya estan en el ERP y cuantas faltan
function cmCuentasHtml(R) {
  const c = R._cuentas; if (!c || !(c.n || c.sinWeb)) return '';
  const pill = (txt, color, tab) => `<span onclick="cmTab('${tab}')" style="cursor:pointer;display:inline-block;padding:3px 10px;border-radius:999px;border:1px solid ${color}55;color:${color};font-weight:700;margin:2px 4px 2px 0">${txt}</span>`;
  return `<div style="margin-top:10px;padding:8px 10px;border:1px solid #bae6fd;background:#f0f9ff;border-radius:9px">
    <b>🧾 Cuentas de cobro del mes (web vs Hiopos):</b> ${c.n} subidas en la web · ${cmMoney(c.total)}<br>
    ${pill('✅ ' + c.ingresadas + ' ingresadas · ' + cmMoney(c.totalIngresadas), '#0369a1', 'CC_INGRESADA')}
    ${pill('⏳ ' + c.porIngresar + ' por ingresar · ' + cmMoney(c.totalPorIngresar), '#be185d', 'CC_POR_INGRESAR')}
    ${c.sinWeb ? pill('⚠️ ' + c.sinWeb + ' en el ERP sin soporte en la web · ' + cmMoney(c.totalSinWeb), '#a21caf', 'CC_SIN_WEB') : ''}
    ${c.conDiferencia ? `<span class="mut">· ${c.conDiferencia} ingresada(s) con valor distinto al de la web</span>` : ''}</div>`;
}
function cmPintarTabla() {
  const card = $('cmTablaCard'); if (!card || !CM.res) return;
  const F = CM.filtro, lista = cmListaTab();
  const almacenes = [...new Set(CM.res.filas.filter((f) => f.erp && f.erp.almacen).map((f) => f.erp.almacen))].sort();
  const pagos = [...new Set(CM.res.filas.filter((f) => f.dian && f.dian.formaPago).map((f) => f.dian.formaPago))].sort();
  const sedesF = [...new Set(CM.res.filas.map((f) => f.sede).filter(Boolean))].sort();
  const ayuda = CM.tab === '_POR' ? 'La mesa del conciliador: facturas DIAN faltantes, documentos del ERP sin DIAN, notas crédito sin enlazar y cuentas de cobro pendientes (por ingresar o sin soporte en la web).' : ((ConciliacionMes.ESTADOS.find((e) => e.id === CM.tab) || {}).ayuda || '');
  const inp = (k, ph, w, tipo) => `<input ${tipo ? 'type="' + tipo + '"' : ''} placeholder="${ph}" value="${escAg(F[k])}" style="width:${w};margin:0" onchange="cmFiltro('${k}',this.value)">`;
  const sel = (k, ops) => `<select style="width:auto;margin:0" onchange="cmFiltro('${k}',this.value)">${ops.map(([v, t]) => `<option value="${escAg(v)}"${String(F[k]) === String(v) ? ' selected' : ''}>${escAg(t)}</option>`).join('')}</select>`;
  const sumD = lista.reduce((s, f) => s + (f.dian ? Math.abs(f.dian.total) : f.cc ? Math.abs(f.cc.total) : 0), 0), sumE = lista.reduce((s, f) => s + (f.erp ? Math.abs(f.erp.neto) : 0), 0);
  card.innerHTML = `<div class="mut" style="margin-bottom:8px">${escAg(ayuda)}</div>
    <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
      <input type="search" placeholder="🔎 Número, proveedor, NIT, Su Doc, causación, CUFE…" value="${escAg(F.q)}" style="flex:1;min-width:220px;margin:0" oninput="clearTimeout(window.__cmT);window.__cmT=setTimeout(()=>cmFiltro('q',this.value),250)">
      <span class="mut">Fecha</span>${inp('desde', '', '140px', 'date')}${inp('hasta', '', '140px', 'date')}
      <span class="mut">Valor</span>${inp('min', 'mín.', '100px', 'number')}${inp('max', 'máx.', '100px', 'number')}
      ${sel('sede', [['', 'Todas las sedes']].concat(sedesF.map((a) => [a, a])))}
      ${sel('almacen', [['', 'Todos los almacenes']].concat(almacenes.map((a) => [a, a])))}
      ${sel('formaPago', [['', 'Forma de pago']].concat(pagos.map((a) => [a, a])))}
      ${sel('conIva', [['', 'IVA: todos'], ['si', 'Con IVA'], ['no', 'Sin IVA']])}
      ${sel('orden', [['total', 'Mayor valor primero'], ['fecha', 'Por fecha'], ['', 'Sin ordenar']])}
      <button onclick="cmLimpiar()">limpiar</button></div>
    <div class="mut" style="margin:8px 0">${lista.length} documento(s) · DIAN / web ${cmMoney(sumD)} · ERP ${cmMoney(sumE)}</div>
    ${cmDetalleHtml()}
    <div style="overflow-x:auto"><table><thead><tr><th>Estado</th><th>Sede</th><th>Fecha</th><th>N° DIAN / cuenta</th><th>Proveedor</th><th class="num">Total DIAN / web</th><th>ERP (causación · Su Doc)</th><th>Almacén</th><th class="num">Neto ERP</th><th class="num">Diferencia</th><th>Nota</th></tr></thead>
    <tbody>${lista.slice(0, 400).map((f, i) => cmFila(f, i)).join('') || '<tr><td colspan="11" class="mut">Nada con esos filtros.</td></tr>'}</tbody></table></div>
    ${lista.length > 400 ? `<div class="mut">… y ${lista.length - 400} más: afina los filtros o baja el Excel.</div>` : ''}`;
  CM._vista = lista;
}
function cmNota(f) {
  if (f.estado === 'NUMERO_ERRADO' || (f.digitado !== undefined && f.debiaSer !== undefined)) return `En el ERP digitaron <b>${escAg(f.digitado || '(vacío)')}</b>; debía ser <b>${escAg(f.debiaSer)}</b>` + (f.aviso ? ' · ' + escAg(f.aviso) : '');
  if (f.enlace) return 'Enlazada con ' + escAg(f.enlace) + ' <span class="mut">(' + escAg(f.origenEnlace || '') + ')</span>';
  if (f.estado === 'MES_SIGUIENTE') return 'Registrada en el ERP el ' + escAg(f.erp.fecha);
  if (f.estado === 'MES_ANTERIOR') return f.marcaManual ? 'Marcada a mano como factura del mes anterior' : 'Factura DIAN del ' + escAg((f.dian || {}).fecha || '');
  return escAg(f.aviso || f.motivo || (f.dian && /cr[eé]dito/i.test(f.dian.formaPago) ? 'A crédito' : ''));
}
function cmFila(f, i) {
  const d = f.dian || {}, e = f.erp || {}, c = f.cc || {}, est = ConciliacionMes.ESTADOS.find((x) => x.id === f.estado) || {};
  const dif = f.diferencia ? `<b style="color:${Math.abs(f.diferencia) > 0 ? '#c2410c' : ''}">${cmMoney(f.diferencia)}</b>` : '';
  return `<tr style="cursor:pointer" onclick="cmVer(${i})"><td style="white-space:nowrap"><span class="badge" style="color:${est.color};border-color:${est.color}55">${escAg(est.nombre || f.estado)}</span>${f.tipo === 'nota_credito' ? ' <span class="badge">NC</span>' : f.tipo === 'cuenta_cobro' ? ' <span class="badge">CC</span>' : ''}</td>
    <td title="${escAg(f.sedeDireccion || '')}">${escAg(f.sede || '')}</td>
    <td style="white-space:nowrap">${escAg(d.fecha || c.fecha || e.fecha || '')}</td><td style="white-space:nowrap"><b>${escAg(d.numero || c.numero || '')}</b></td><td>${escAg(d.emisor || c.emisor || e.contacto || '')}${d.nit ? `<div class="mut">NIT ${escAg(d.nit)}</div>` : ''}${f.cc && f.erp && f.erp.contacto && f.erp.contacto !== c.emisor ? `<div class="mut">ERP: ${escAg(f.erp.contacto)}</div>` : ''}</td>
    <td class="num" style="white-space:nowrap">${f.dian ? cmMoney(d.total) : f.cc ? cmMoney(c.total) : ''}</td><td>${f.erp ? `<b>${escAg(e.causacion)}</b> · ${escAg(e.suDoc || '—')}${f.dian || f.cc ? '' : `<div class="mut">${escAg(e.contacto)}</div>`}` : '<span class="mut">—</span>'}</td>
    <td class="mut">${escAg(e.almacen || '')}</td><td class="num" style="white-space:nowrap">${f.erp ? cmMoney(e.neto) : ''}</td><td class="num" style="white-space:nowrap">${dif}</td><td>${cmNota(f)}</td></tr>`;
}
function cmVer(i) { CM.detalle = (CM._vista || [])[i] || null; cmPintarTabla(); const el = $('cmDetalle'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
function cmCerrarDetalle() { CM.detalle = null; cmPintarTabla(); }
function cmDetalleHtml() {
  const f = CM.detalle; if (!f) return '';
  const d = f.dian, e = f.erp;
  const lado = (t, x, campos) => `<div style="flex:1;min-width:260px;align-self:flex-start"><b>${t}</b>${x ? `<div style="display:grid;grid-template-columns:120px 1fr;gap:2px 10px;margin-top:4px;font-size:13px">${campos.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<span class="mut">${k}</span><span style="word-break:break-all">${escAg(v)}</span>`).join('')}</div>` : '<div class="mut">No hay documento de este lado.</div>'}</div>`;
  const pedir = d && d.cufe && d.cufe.length > 20 ? `<a href="${escAg(BancoUtils.urlDian(d.cufe))}" target="_blank" rel="noopener">Abrir en el portal DIAN (CUFE) ↗</a>` : '';
  return `<div id="cmDetalle" style="border:1px solid var(--line);border-radius:10px;padding:10px;margin-bottom:10px;background:#f8fafc">
    <div class="row" style="align-items:center"><b style="flex:1">${escAg(ConciliacionMes.NOMBRE[f.estado] || f.estado)}${f.como ? ' · unida por ' + escAg(f.como) : ''}</b><button onclick="cmCerrarDetalle()">✕</button></div>
    <div class="row" style="gap:14px;flex-wrap:wrap;margin-top:6px">
      ${f.cc && !d ? '' : lado('DIAN', d, d ? [['Número', d.numero], ['Tipo', d.tipoTexto], ['Proveedor', d.emisor], ['NIT', d.nit], ['Fecha emisión', d.fecha], ['Fecha recepción', d.fechaRecepcion], ['Total', cmMoney(d.total)], ['IVA', cmMoney(d.iva)], ['Forma de pago', d.formaPago], ['Estado', d.estado], ['Empresa', d.receptor], ['CUFE', d.cufe]] : [])}
      ${f.cc ? lado('Cuenta de cobro (web)', f.cc, [['Número', f.cc.numero], ['Proveedor', f.cc.emisor], ['Fecha', f.cc.fecha], ['Total', cmMoney(f.cc.total)]]) : ''}
      ${lado('ERP (Hiopos)', e, e ? [['Causación', e.causacion], ['Su Doc', e.suDoc], ['Contacto', e.contacto], ['Fecha', e.fecha], ['Almacén', e.almacen], ['Base', cmMoney(e.base)], ['Impuestos', cmMoney(e.impuestos)], ['Neto', cmMoney(e.neto)]] : [])}
    </div>
    <div style="margin-top:6px">${f.sede ? '📍 <b>' + escAg(f.sede) + '</b>' + (f.sedeDireccion ? ' · ' + escAg(f.sedeDireccion) : '') + '<br>' : ''}${cmNota(f)} ${pedir}</div></div>`;
}

// ---------------------------------------------------------------- exportar
function cmExcel() {
  if (!CM.res) return;
  const wb = XLSX.utils.book_new(), COLS = ConciliacionMes.COLUMNAS_EXCEL, R = CM.res.resumen;
  const numCols = ['TOTAL DIAN', 'IVA DIAN', 'TOTAL CUENTA WEB', 'NETO ERP', 'DIFERENCIA'].map((c) => COLS.indexOf(c));
  const fechaCols = ['FECHA DIAN', 'FECHA CUENTA WEB', 'FECHA ERP'].map((c) => COLS.indexOf(c));
  const hoja = (filas) => {
    const aoa = [COLS].concat(filas.map((f) => ConciliacionMes.filaExcel(f)));
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const n = filas.length;
    for (let r = 1; r <= n; r++) {
      for (const c of numCols) { const a = XLSX.utils.encode_cell({ r, c }); if (ws[a] && ws[a].v !== '' && ws[a].v != null) { ws[a].t = 'n'; ws[a].z = '#,##0.00'; } }
      for (const c of fechaCols) { const a = XLSX.utils.encode_cell({ r, c }); if (ws[a] && /^\d{4}-\d{2}-\d{2}$/.test(ws[a].v)) { const [y, m, d] = ws[a].v.split('-').map(Number); ws[a] = { t: 'n', v: (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000, z: 'dd/mm/yyyy' }; }   /* fecha real de Excel (serial), sin corrimiento por zona horaria */ }
    }
    // fila de totales que se recalcula al filtrar (SUBTOTAL 109 = suma de lo visible)
    const tr = n + 1; ws[XLSX.utils.encode_cell({ r: tr, c: 0 })] = { t: 's', v: 'TOTAL (visible)' };
    for (const c of numCols) { const col = XLSX.utils.encode_col(c); ws[XLSX.utils.encode_cell({ r: tr, c })] = { t: 'n', f: `SUBTOTAL(109,${col}2:${col}${n + 1})`, z: '#,##0.00' }; }
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: tr, c: COLS.length - 1 } });
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(1, n), c: COLS.length - 1 } }) };
    ws['!cols'] = COLS.map((c) => ({ wch: c === 'CUFE' ? 40 : /PROVEEDOR|CONTACTO|ENLACE|DIRECCI/.test(c) ? 32 : 14 }));
    return ws;
  };
  const res = [['ESTADO', 'DOCUMENTOS', 'TOTAL DIAN', 'TOTAL ERP']].concat(ConciliacionMes.ESTADOS.map((e) => [e.nombre, R[e.id].n, R[e.id].totalDian, R[e.id].totalErp]));
  res.push([], ['Avance de la conciliación (%)', R._avance], ['Por conciliar', R._porConciliar], []);
  const cc = R._cuentas || {};
  res.push(['CUENTAS DE COBRO (web vs Hiopos)', 'CANTIDAD', 'VALOR'], ['Subidas en la web', cc.n || 0, cc.total || 0], ['Ingresadas en el ERP', cc.ingresadas || 0, cc.totalIngresadas || 0],
    ['Por ingresar', cc.porIngresar || 0, cc.totalPorIngresar || 0], ['En el ERP sin soporte en la web', cc.sinWeb || 0, cc.totalSinWeb || 0], ['Ingresadas con valor distinto', cc.conDiferencia || 0, ''], []);
  // resumen por sede (lo que se puede trabajar con cada sede)
  const porSede = {};
  for (const f of CM.res.filas) { const k = f.sede || '(sin sede)'; const x = porSede[k] || (porSede[k] = { dir: f.sedeDireccion || '', n: 0, falt: 0, cc: 0, sinWeb: 0, erp: 0 }); x.n++; if (f.estado === 'FALTANTE') x.falt++; if (f.estado === 'CC_POR_INGRESAR') x.cc++; if (f.estado === 'CC_SIN_WEB') x.sinWeb++; if (f.estado === 'ERP_SIN_DIAN') x.erp++; }
  res.push(['SEDE', 'DIRECCIÓN', 'DOCUMENTOS', 'FALTANTES EN EL ERP', 'CUENTAS POR INGRESAR', 'CUENTAS SIN SOPORTE WEB', 'ERP SIN DIAN']);
  Object.keys(porSede).sort().forEach((k) => { const x = porSede[k]; res.push([k, x.dir, x.n, x.falt, x.cc, x.sinWeb, x.erp]); });
  res.push([]);
  CM.res.empresas.forEach((x) => res.push(['Empresa', x.nombre, 'Período', x.periodo, 'Contexto', x.contexto || '']));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(res), 'RESUMEN');
  for (const e of ConciliacionMes.ESTADOS) { const l = CM.res.filas.filter((f) => f.estado === e.id); if (l.length) XLSX.utils.book_append_sheet(wb, hoja(l), e.nombre.replace(/[\\/?*[\]:]/g, '').slice(0, 31)); }
  const adv = [['EMPRESA', 'TIPO', 'CANTIDAD', 'DETALLE']].concat(CM.res.advertencias.map((a) => [a.empresa, a.tipo, a.n, a.texto]));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(adv), 'ADVERTENCIAS');
  const sug = CM.res.advertencias.filter((a) => a.tipo === 'SUGERENCIA').flatMap((a) => a.proveedores.map((p) => [a.empresa, p.nit, p.nombre, p.faltan, p.total]));
  if (sug.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['EMPRESA', 'NIT', 'PROVEEDOR', 'FALTANTES', 'TOTAL']].concat(sug)), 'SUGERENCIAS_DIC');
  const per = (CM.res.empresas[0] || {}).periodo || BancoUtils.hoyColombia();
  XLSX.writeFile(wb, 'Conciliacion_DIAN_ERP_' + per + '.xlsx');
}
function cmFaltantesCsv() {
  if (!CM.res) return;
  const l = CM.res.filas.filter((f) => f.estado === 'FALTANTE' || f.estado === 'NC_SIN_ENLAZAR');
  const q = (s) => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
  const csv = ['EMPRESA;SEDE;DIRECCION SEDE;TIPO;FECHA;NUMERO;NIT;PROVEEDOR;TOTAL;CUFE;ENLACE DIAN'].concat(l.map((f) => [f.empresaNombre, f.sede || '', f.sedeDireccion || '', f.tipo === 'nota_credito' ? 'Nota crédito' : 'Factura', f.dian.fecha, f.dian.numero, f.dian.nit, f.dian.emisor, Math.round(f.dian.total), f.dian.cufe, f.dian.cufe ? BancoUtils.urlDian(f.dian.cufe) : ''].map(q).join(';'))).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'Faltantes_DIAN_' + ((CM.res.empresas[0] || {}).periodo || '') + '.csv'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
function cmAyuda() {
  alert('CÓMO HACER LA CONCILIACIÓN DEL MES\n\n' +
    '1. Portal DIAN → Facturación electrónica → Documentos recibidos → exporta el Excel del mes (uno por empresa: Rocoto y Arrebatao tienen NIT receptor distinto). Si quieres depurar los registros del ERP del día 1 que son facturas del mes pasado, sube también el Excel del mes anterior: el mes a conciliar es el más reciente.\n\n' +
    '2. El ERP se toma de la base (los reportes «Documentos» de Hiopos que se cargan en Cruce DIAN). Carga uno reciente que incluya los primeros días del mes siguiente. También puedes subir un CSV.\n\n' +
    '3. «Realizar cruce». Empieza por «Número errado» (te dice qué digitaron y qué debía ser) y «Diferencia de valor». Usa los filtros (fecha, valor, IVA, forma de pago, almacén, mayor valor primero).\n\n' +
    '4. «Por conciliar» reúne los faltantes, los documentos del ERP sin DIAN, las notas crédito sin enlazar y las cuentas de cobro pendientes.\n\n' +
    '   Solo cuentan los proveedores que se manejan en el banco (lista de proveedores de pedidos: insumos, empaque, aseo, menaje) o que tienen documentos en el ERP; los de servicios quedan en «No es de compras».\n\n' +
    '   Las cuentas de cobro se cruzan con las que la sede subió en la web, por número y valor: ingresadas, por ingresar y las del ERP sin soporte en la web.\n\n' +
    '   Cada fila trae la SEDE y su dirección (por el almacén del ERP o la sede asignada en el banco); filtra por sede para trabajar con cada una.\n\n' +
    '5. «Sin valor ($0)» no se corrige cambiando un valor: hay que completar o anular el documento en Hiopos.\n\n' +
    '6. Revisa las advertencias: duplicados en el ERP (riesgo de doble pago), facturas rechazadas por la DIAN y facturas a crédito (acuse de recibo, art. 616-1 E.T.).\n\n' +
    '7. Baja el Excel (una hoja por estado, con totales que se recalculan al filtrar) y «Faltantes + CUFE» para descargar los PDF en el portal DIAN.');
}
