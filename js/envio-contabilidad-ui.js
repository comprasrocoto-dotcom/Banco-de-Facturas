// ============================================================
//  envio-contabilidad-ui.js  -  Facturas > «📤 Por enviar a contabilidad» y «📦 Enviadas a contabilidad» (16/10/2026)
// ============================================================
// «Por enviar»: TODO lo que tiene el proceso terminado y aun no salio en un envio, sea de la fecha que sea. Un boton baja el
// ZIP de PDFs y el Excel de contabilidad de esos documentos y, si se confirma que se enviaron, los marca en un LOTE: nunca
// vuelven a salir (no hay envios repetidos ni pagos dobles). «Enviadas»: los lotes, para volver a bajar uno; un admin puede
// deshacer un lote marcado por error. Logica pura en js/envio-contabilidad.js; tablas en supabase/envio_contabilidad.sql.
var CONT_ENV = new Map(), CONT_LOTES = [], CONT_OK = false;
// (26/12/2026) «ya tienen amarrado el numero del ERP ... asi no tenga amarrada la factura de la DIAN, pasalos para enviar a contabilidad»
// Pedidos con N° de ingreso ERP (pedido_erp), sin factura DIAN amarrada y no anulados: van como documentos «PED:<id>» con la FOTO
// de la factura que subio la sede como soporte (sin foto: solo en el Excel). Enviados: tabla contabilidad_envio_pedido
// (supabase/contabilidad_envio_pedido.sql). Si despues llega su factura DIAN, esa factura se cuenta como YA ENVIADA (mismo lote).
var CONT_PEDS = [], CONT_PED_OK = false;
// (28/12/2026) solo desde diciembre: los de agosto y septiembre (1.711, la carga inicial) no se mandan ni se muestran
const CONT_PED_DESDE = '2026-12-01';
const contEsPed = (f) => !!(f && f._ped);
// (28/12/2026) «las facturas me las saques en carpeta por cada sede»: dentro del ZIP cada PDF va en la carpeta de su sede
function contNombreEnCarpeta(f) {
  const sede = String(((typeof sedes !== 'undefined' ? sedes : []).find((x) => x.id === f.sede_id) || {}).nombre || 'SIN SEDE').replace(/[<>:"\/\\|?*]/g, '').replace(/[. ]+$/, '').trim() || 'SIN SEDE';
  return sede + '/' + BancoUtils.nombreArchivoCiclo(f);
}

// documentos de la sede elegida; un analista con sedes asignadas, solo los de sus sedes (16/10/2026: el ZIP y el Excel salen de aqui)
function contBase() {
  const peds = CONT_PEDS.filter((f) => sedeOk(f.sede_id) && (typeof marcaVisible !== 'function' || marcaVisible(f._marca)));
  const l = facturas.filter((f) => sedeOk(f.sede_id)).concat(peds);
  return typeof listaParaBajar === 'function' ? listaParaBajar(l) : l;
}
// pendientes: un pedido sin factura DIAN y SIN foto tambien va (solo en el Excel), no queda en «sin PDF»
function contPend(todas) {
  const p = EnvioContabilidad.pendientes(todas, CONT_ENV, contListo);
  const pedSinFoto = p.sinPdf.filter(contEsPed);
  return pedSinFoto.length ? { lista: p.lista.concat(pedSinFoto), sinPdf: p.sinPdf.filter((f) => !contEsPed(f)) } : p;
}
// del ZIP: lo que «fallo» porque es un pedido sin foto no se desmarca (va solo en el Excel)
function contFallReal(fallCufes, docs) {
  const sinFoto = new Set((docs || []).filter((f) => contEsPed(f) && !f.archivo_recibo).map((f) => f.cufe));
  return new Set((fallCufes || []).filter((c) => !sinFoto.has(c)));
}
// marcar como enviados: facturas + pedidos sin factura DIAN en UN lote (sin pedidos: la funcion de siempre)
async function contMarcarEnviados(docs, nota, quien) {
  const cufes = docs.filter((f) => !contEsPed(f)).map((f) => f.cufe), peds = docs.filter(contEsPed).map((f) => f._pedidoId);
  if (!peds.length) return SB.rpc('contabilidad_marcar', { p_cufes: cufes, p_nota: nota, p_usuario: quien });
  return SB.rpc('contabilidad_marcar_con_pedidos', { p_cufes: cufes, p_pedidos: peds, p_nota: nota, p_usuario: quien });
}
// carga los pedidos con ingreso ERP sin factura DIAN (todos: los enviados quedan marcados en CONT_ENV con «PED:<id>»)
async function contCargarPedidosSinDian() {
  CONT_PEDS = []; CONT_PED_OK = false;
  const env = [];
  for (let i = 0; ; i += 1000) {
    const r = await SB.from('contabilidad_envio_pedido').select('pedido_id,lote_id,enviada_en').order('pedido_id').range(i, i + 999);
    if (r.error) return;   // la base aun sin la tabla: no se muestra nada nuevo (todo sigue como antes)
    env.push(...(r.data || [])); if (!r.data || r.data.length < 1000) break;
  }
  const envPed = new Map(env.map((e) => [Number(e.pedido_id), { lote: Number(e.lote_id), en: e.enviada_en || null }]));
  // pedidos enviados asi que YA tienen su factura DIAN: esa factura cuenta como enviada (mismo lote), no se manda otra vez
  const ids = [...envPed.keys()];
  for (let i = 0; i < ids.length; i += 200) {
    const r = await SB.from('pedidos').select('id,factura_cufe').in('id', ids.slice(i, i + 200)).not('factura_cufe', 'is', null);
    (r.data || []).forEach((p) => { if (!CONT_ENV.has(p.factura_cufe)) CONT_ENV.set(p.factura_cufe, envPed.get(Number(p.id))); });
  }
  const peds = [];
  for (let i = 0; i < 20000; i += 1000) {
    const r = await SB.from('pedidos').select('id,numero,fecha,sede_id,marca_id,proveedor_texto,nit_proveedor,pedido_erp,numero_factura,estado,total')
      .not('pedido_erp', 'is', null).neq('pedido_erp', '').is('factura_cufe', null).neq('estado', 'anulado').gte('fecha', CONT_PED_DESDE).order('id').range(i, i + 999);
    if (r.error) return;
    peds.push(...(r.data || [])); if (!r.data || r.data.length < 1000) break;
  }
  const fotos = new Map(), erp = new Map();
  const pIds = peds.map((p) => p.id);
  for (let i = 0; i < pIds.length; i += 200) {
    const r = await SB.from('factura_foto').select('id,pedido_id,numero,foto,recibido_por,fecha_recibido,estado,tipo_doc').in('pedido_id', pIds.slice(i, i + 200)).neq('estado', 'CANCELADA').order('id', { ascending: false });
    (r.data || []).forEach((x) => { if ((x.tipo_doc || 'factura') === 'factura' && x.foto && !fotos.has(x.pedido_id)) fotos.set(x.pedido_id, x); });
  }
  const caus = (n) => String(n || '').replace(/[\s/]+/g, '').toUpperCase();
  const cs = [...new Set(peds.map((p) => caus(p.pedido_erp)))];
  for (let i = 0; i < cs.length; i += 100) {
    const r = await SB.from('erp_documento').select('causacion,fecha,base,impuestos,neto,su_doc').in('causacion', cs.slice(i, i + 100));
    (r.data || []).forEach((d) => erp.set(caus(d.causacion), d));
  }
  const sedeMarca = (id) => { const x = (typeof sedes !== 'undefined' ? sedes : []).find((y) => y.id === id); return x ? x.marca_id : null; };
  CONT_PEDS = peds.map((p) => {
    const ft = fotos.get(p.id) || null, d = erp.get(caus(p.pedido_erp)) || null;
    // (30/12/2026) «estas no deben salir en 0, porque ya estan ingresadas, deben tener el total del ERP»: el total sale del reporte del ERP
    // (erp_documento); si el ingreso es mas nuevo que la ultima carga de ese reporte, se usa el total del pedido en la web y se dice asi.
    const neto = d ? Number(d.neto != null ? d.neto : (Number(d.base || 0) + Number(d.impuestos || 0))) : Number(p.total || 0);
    const origenTotal = d ? 'ERP (pedido sin factura DIAN)' : 'Pedido web (el ingreso aun no esta en el reporte del ERP)';
    const iva = d && Number(d.base) > 0 ? Math.round(Number(d.impuestos || 0) / Number(d.base) * 100) : 0;
    const doc = { cufe: 'PED:' + p.id, _ped: true, _pedidoId: p.id, _pedNumero: p.numero, _marca: p.marca_id != null ? p.marca_id : sedeMarca(p.sede_id), _sinFoto: !ft,
      documento: (ft && ft.numero) || p.numero_factura || ('SIN FACTURA DIAN ' + p.numero), emisor: p.proveedor_texto || '', nit_emisor: p.nit_proveedor || '',
      sede_id: p.sede_id, num_ingreso: p.pedido_erp, pedido_erp: p.pedido_erp, total: neto, _origenTotal: origenTotal, iva, tipo: 'factura', estado: 'asignada',
      fecha_ingreso: (d && d.fecha) || p.fecha, fecha_emision: (ft && ft.fecha_recibido) || p.fecha,
      archivo_recibo: ft ? ft.foto : null, archivo_pdf: ft ? ft.foto : null, recibido_por: ft ? ft.recibido_por : null };
    const e = envPed.get(Number(p.id)); if (e) CONT_ENV.set(doc.cufe, e);
    return doc;
  });
  CONT_PED_OK = true;
}

// (27/10/2026) que va a contabilidad: con ingreso al ERP (sellado o no, si ya tiene sede). Logica en EnvioContabilidad.listoParaEnviar
function contListo(f) { return contEsPed(f) ? !!f.num_ingreso : EnvioContabilidad.listoParaEnviar(f, BancoUtils.esTerminada); }

function contEnvioPuede() { return typeof perfil !== 'undefined' && perfil && (perfil.rol === 'admin' || perfil.rol === 'pagos'); }

async function cargarEnvioContabilidad() {
  if (!contEnvioPuede() || typeof EnvioContabilidad === 'undefined') return;
  try {
    // (28/10/2026) POR PAGINAS: la base entrega como mucho 1.000 filas por consulta. Al pasar de 1.000 documentos enviados (hoy 1.039)
    // los enviados mas nuevos ya no se leian y volvian a salir en «Por enviar» aunque estuvieran marcados (y al marcarlos de nuevo
    // la base respondia «ya estaban enviados»).
    const filas = [];
    for (let i = 0; ; i += 1000) {
      const r = await SB.from('contabilidad_envio').select('factura_cufe,lote_id,enviada_en').order('factura_cufe').range(i, i + 999);
      if (r.error) { CONT_OK = false; return; }   // base sin las tablas: no se muestra nada
      filas.push(...(r.data || []));
      if (!r.data || r.data.length < 1000) break;
    }
    CONT_ENV = EnvioContabilidad.indexar(filas);
    try { await contCargarPedidosSinDian(); } catch (e) { CONT_PEDS = []; CONT_PED_OK = false; }   // (26/12/2026)
    let l = await SB.from('contabilidad_lote').select('id,creado_en,creado_por,cantidad,nota,anulado,correo_para,correo_ids,referencia').order('id', { ascending: false }).limit(300);
    if (l.error) l = await SB.from('contabilidad_lote').select('id,creado_en,creado_por,cantidad,nota,anulado').order('id', { ascending: false }).limit(300);   // base sin las columnas del correo (27/10/2026)
    CONT_LOTES = (l.data || []);
    if (typeof contCargarEstadoCorreos === 'function') await contCargarEstadoCorreos();
    CONT_OK = true;
  } catch (e) { CONT_OK = false; }
  ['v-envio', 'v-enviadas'].forEach((id) => { const b = $(id); if (b) b.style.display = CONT_OK ? '' : 'none'; });
  const n = $('nEnvio');
  if (n && CONT_OK) { const p = contPend(contBase()); const c = p.lista.length + p.sinPdf.length; n.textContent = c ? '(' + c + ')' : '(0)'; n.style.color = c ? '#b91c1c' : ''; }
}

// (10/11/2026) ver UN lote: «📦 Enviadas a contabilidad» mostrando solo los documentos de ese lote (null = todos)
let CONT_LOTE_VER = null;
function verLote(n) { CONT_LOTE_VER = Number(n) || null; setVista('enviadas'); try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); } }
function verTodosLotes() { CONT_LOTE_VER = null; pintar(); }

function envioBadge(f) {
  if (!CONT_OK || !f) return '';
  const e = CONT_ENV.get(f.cufe);
  // (10/11/2026, pedido del usuario: «que al darle click en lote me muestre ese lote de facturas»)
  if (e) return `<span class="badge" role="button" tabindex="0" style="color:#1e3a8a;background:#eff6ff;border-color:#93c5fd;font-weight:700;cursor:pointer" title="Ver todos los documentos del lote ${Number(e.lote)}" onclick="verLote(${Number(e.lote)})">${escAg(EnvioContabilidad.etiqueta(e))}</span>`;
  if (vista === 'envio' && contListo(f)) {
    const d = EnvioContabilidad.diasSinEnviar(f, BancoUtils.hoyColombia());
    return `<span class="badge" style="${d >= 2 ? 'color:#991b1b;background:#fee2e2;border-color:#fca5a5' : 'color:#92400e;background:#fffbeb;border-color:#fcd34d'};font-weight:700">⏰ Por enviar${d ? ' · ' + d + ' día(s) desde el ingreso' : ' · ingresada hoy'}${EnvioContabilidad.sinSellar(f, BancoUtils.esTerminada) ? ' · sin sellar' : ''}${(f.archivo_pdf || f.archivo_pdf_sellado) ? '' : ' · SIN PDF'}</span>`;
  }
  return '';
}

function pintarPanelEnvio(v) {
  const caja = $('panelEnvio'); if (!caja) return;
  if (!v || !CONT_OK) { caja.innerHTML = ''; return; }
  const todas = contBase();
  if (v === 'envio') {
    const p = contPend(todas);
    if (CONT_PREP === null) contPrepLeer();
    // (28/10/2026) un envio preparado cuyos documentos YA NO estan pendientes en NINGUNA sede (se enviaron por otro lado) se cierra
    // solo: antes se quedaba guardado en el navegador y tapaba la lista (Arrebatao: 153 pendientes ocultos detras de un envio vacio)
    if (CONT_PREP && !contPrepVivo()) { CONT_PREP = null; contPrepGuardar(); }
    if (CONT_PREP) { caja.innerHTML = contPrepHtml(p); return; }   // si aun tiene pendientes: solo se cierra al confirmar o descartar
    const viejos = p.lista.filter((f) => EnvioContabilidad.diasSinEnviar(f, BancoUtils.hoyColombia()) >= 2).length;
    caja.innerHTML = `<div class="card" style="border-left:5px solid #1e3a8a;margin-bottom:12px">
      <div class="row" style="gap:10px;align-items:center">
        <div style="flex:1 1 300px"><div style="font-weight:700;color:#1e3a8a">📤 ${p.lista.length} documento(s) por enviar a contabilidad</div>
          <div class="mut">Todo lo que ya tiene ingreso al ERP (sellado o todavía sin sellar, y las notas crédito) y aún no se ha enviado, sea de la fecha que sea.${p.lista.filter((f) => EnvioContabilidad.sinSellar(f, BancoUtils.esTerminada)).length ? ` ${p.lista.filter((f) => EnvioContabilidad.sinSellar(f, BancoUtils.esTerminada)).length} aún sin sellar.` : ''}${viejos ? ` <b style="color:#b91c1c">${viejos} llevan 2 días o más sin enviar.</b>` : ''}${p.sinPdf.length ? ` <b style="color:#b45309">${p.sinPdf.length} sin PDF en la web (no entran al ZIP).</b>` : ''}</div></div>
        ${p.lista.filter(contEsPed).length ? `<div class="mut" style="flex-basis:100%;color:#7c2d12">🧾 Incluye <b>${p.lista.filter(contEsPed).length}</b> pedido(s) con N° de ingreso ERP que todavía no tienen la factura de la DIAN: van con la foto de la factura que subió la sede${p.lista.filter((f) => contEsPed(f) && f._sinFoto).length ? ' (' + p.lista.filter((f) => contEsPed(f) && f._sinFoto).length + ' sin foto: van solo en el Excel)' : ''}.</div>` : ''}
        <button onclick="contExcelTodos()" title="Todos los documentos del banco con su ingreso ERP y si ya se enviaron a contabilidad (lote, fecha, correo)">📊 Excel de TODOS los documentos</button>
        ${p.lista.length ? `<button class="p" id="btnEnviarCont" onclick="contPrepIniciar()" title="Saca la lista FIJA de lo que se va a enviar; cada documento con su casilla">📋 Preparar envío (${p.lista.length})</button>` : '<span class="badge st-sellada">✅ Nada pendiente</span>'}
      </div><div class="mut" id="envioRes" style="margin-top:6px"></div></div>`;
    return;
  }
  const grupos = EnvioContabilidad.porLote(todas, CONT_ENV);
  const info = new Map(CONT_LOTES.map((l) => [Number(l.id), l]));
  const esAdmin = perfil && perfil.rol === 'admin';
  const gv = CONT_LOTE_VER ? grupos.find((g) => g.lote === CONT_LOTE_VER) : null, lv = gv ? (info.get(gv.lote) || {}) : {};
  const feV = lv.creado_en ? new Date(lv.creado_en).toLocaleString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const verUno = CONT_LOTE_VER ? `<div class="card" style="border-left:5px solid #1e3a8a;background:#eff6ff;margin-bottom:12px"><div class="row" style="gap:8px;align-items:center">
      <div style="flex:1"><b style="color:#1e3a8a">📦 Viendo el lote ${CONT_LOTE_VER}</b> <span class="mut">${gv ? gv.docs.length + ' documento(s)' + (feV ? ' · enviado ' + escAg(feV) : '') + (lv.creado_por ? ' · ' + escAg(lv.creado_por) : '') : 'no hay documentos de este lote en las sedes que estás viendo'}</span></div>
      ${gv ? `<button onclick="rebajarLote(${CONT_LOTE_VER})">⬇ Volver a bajar</button>` : ''}<button class="p" onclick="verTodosLotes()">✕ Ver todos los lotes</button></div></div>` : '';
  caja.innerHTML = verUno + `<div class="card" style="border-left:5px solid #15803d;margin-bottom:12px">
    <div class="row" style="gap:8px;align-items:center"><div style="font-weight:700;color:#166534;flex:1">📦 Envíos a contabilidad (${grupos.length} lote(s))</div><button onclick="contExcelTodos()" title="Todos los documentos del banco con su ingreso ERP y si ya se enviaron a contabilidad (lote, fecha, correo)">📊 Excel de TODOS los documentos</button></div>
    ${grupos.length ? grupos.slice(0, 40).map((g) => { const l = info.get(g.lote) || {}; const fe = l.creado_en ? new Date(l.creado_en).toLocaleString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; return `<div class="row" style="gap:8px;padding:6px 0;border-bottom:1px solid var(--line)">
      <b>Lote ${g.lote}</b>${CONT_LOTE_VER === g.lote ? '<span class="badge" style="color:#1e3a8a;background:#dbeafe;border-color:#93c5fd">viendo</span>' : `<button onclick="verLote(${g.lote})" title="Muestra abajo solo los documentos de este lote">👁 Ver</button>`}<span class="mut">${escAg(fe)}${l.creado_por ? ' · ' + escAg(l.creado_por) : ''} · ${g.docs.length} documento(s)${l.nota ? ' · ' + escAg(l.nota) : ''}</span>${typeof contCorreoLoteHtml === 'function' ? contCorreoLoteHtml(l) : ''}<span class="sp"></span>
      <button onclick="rebajarLote(${g.lote})">⬇ Volver a bajar</button>
      ${typeof contReenviarLote === 'function' ? `<button onclick="contReenviarLote(${g.lote})" title="Manda otra vez el Excel y el ZIP de este lote al correo de contabilidad (no cambia nada)">📧 Enviar por correo</button>` : ''}
      ${esAdmin ? `<button class="d" title="Se marcó por error: los documentos vuelven a «Por enviar»" onclick="deshacerLote(${g.lote})">↩ Deshacer</button>` : ''}</div>`; }).join('') : '<div class="mut">Todavía no hay envíos.</div>'}
    <div class="mut" id="envioRes" style="margin-top:6px"></div></div>`;
}

// ---------------------------------------------------------------- ENVIO PREPARADO (16/10/2026, pedido del usuario)
// Antes: un solo boton bajaba todo y un confirm() marcaba; si se cancelaba, al volver salian mas documentos (el agente seguia
// terminando) y no se podia sacar uno que no debia ir. Ahora: «📋 Preparar envío» CONGELA la lista; cada documento tiene su
// casilla; se baja el ZIP + Excel de los marcados y solo esos se marcan como enviados. La lista se queda abierta (se recuerda
// en este navegador) hasta confirmar o descartar. Logica pura en EnvioContabilidad.preparar / vigentes / puedeConfirmar.
var CONT_PREP = null;
function contPrepClave() { return 'bf_envio_prep_' + ((typeof usuario !== 'undefined' && usuario && usuario.id) || 'x'); }
function contPrepLeer() { try { const s = localStorage.getItem(contPrepClave()); CONT_PREP = s ? JSON.parse(s) : null; } catch (e) { /* sin storage: solo no se recuerda */ } }
function contPrepGuardar() { try { if (CONT_PREP) localStorage.setItem(contPrepClave(), JSON.stringify(CONT_PREP)); else localStorage.removeItem(contPrepClave()); } catch (e) { /* sin storage */ } }
function contPendientes() { return contPend(contBase()); }
// (19/10/2026) al marcar / desmarcar, la lista se vuelve a pintar: se guarda y se repone donde iba el scroll
// (antes saltaba al inicio de la lista con cada casilla)
function contPrepRefrescar() {
  if (typeof pintarPanelEnvio !== 'function') return;
  const l = document.getElementById('envioLista'), arriba = l ? l.scrollTop : 0, lado = l ? l.scrollLeft : 0, y = window.scrollY;
  pintarPanelEnvio('envio');
  const n = document.getElementById('envioLista'); if (n) { n.scrollTop = arriba; n.scrollLeft = lado; }
  if (Math.abs(window.scrollY - y) > 1) window.scrollTo(window.scrollX, y);
}

function contPrepHtml(p) {
  const v = EnvioContabilidad.vigentes(CONT_PREP, p.lista), sel = EnvioContabilidad.seleccion(CONT_PREP, v.docs);
  const total = sel.reduce((a, f) => a + Number(f.total || 0), 0);
  const ok = EnvioContabilidad.puedeConfirmar(CONT_PREP, sel);
  const nombreSede = (id) => { const s = (typeof sedes !== 'undefined' ? sedes : []).find((x) => x.id === id); return s ? s.nombre : 'Sin sede'; };
  const prep = new Date(CONT_PREP.creado).toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const filas = v.docs.map((f) => `<tr style="border-bottom:1px solid var(--line)${CONT_PREP.marcados[f.cufe] ? '' : ';opacity:.5'}">
      <td style="width:28px"><input type="checkbox" style="width:auto;margin:0" ${CONT_PREP.marcados[f.cufe] ? 'checked' : ''} onchange="contPrepMarcar('${f.cufe}',this.checked)"></td>
      <td><b>${escAg((f.prefijo || '') + (f.folio || '') || f.documento || '')}</b>${f.tipo === 'nota_credito' ? ' <span class="badge">NC</span>' : ''}${contEsPed(f) ? ` <span class="badge" style="color:#7c2d12;background:#ffedd5;border-color:#fdba74" title="Pedido ${escAg(f._pedNumero)} con ingreso ERP; la factura de la DIAN aún no está amarrada">🧾 ${escAg(f._pedNumero)} · sin factura DIAN${f._sinFoto ? ' · sin foto' : ''}</span>` : ''}</td>
      <td>${escAg(f.emisor || '')}</td><td>${escAg(nombreSede(f.sede_id))}</td><td>${escAg(f.num_ingreso || '')}</td>
      <td style="text-align:right">${typeof money === 'function' ? money(f.total) : escAg(f.total)}</td>
      <td>${contEsPed(f) ? (f.archivo_recibo ? `<button class="s" style="padding:2px 8px" title="Foto de la factura que subió la sede" onclick="verPdfArchivo('${escAg(f.archivo_recibo)}')">📸</button>` : '') : `<button class="s" style="padding:2px 8px" onclick="verPdf('${f.cufe}')">📄</button>`}</td></tr>`).join('');
  return `<div class="card" style="border-left:5px solid #1e3a8a;margin-bottom:12px">
    <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap">
      <div style="flex:1 1 280px"><div style="font-weight:700;color:#1e3a8a">📋 Envío preparado (${prep}) · ${sel.length} de ${v.docs.length} marcado(s) · ${typeof money === 'function' ? money(total) : total}</div>
        <div class="mut">Esta lista quedó FIJA: lo que el agente termine después no entra. Desmarca lo que NO debe ir: sigue pendiente para otro envío.
          ${v.nuevos.length ? `<b style="color:#b45309">${v.nuevos.length} documento(s) nuevos quedaron para el próximo envío.</b>` : ''}${v.salieron ? ` ${v.salieron} no se ven con este filtro de sede o ya no están pendientes.` : ''}</div></div>
      <button onclick="contPrepTodos(true)">☑ Todos</button><button onclick="contPrepTodos(false)">☐ Ninguno</button>
    </div>
    ${v.docs.length ? `<div id="envioLista" style="overflow-x:auto;max-height:420px;overflow-y:auto;margin-top:8px"><table style="width:100%;font-size:13px;border-collapse:collapse">
      <tr class="mut" style="text-align:left"><th></th><th>Documento</th><th>Proveedor</th><th>Sede</th><th>Ingreso ERP</th><th style="text-align:right">Total</th><th></th></tr>${filas}</table></div>`
    : `<div class="mut" style="margin-top:8px">Ninguno de los ${CONT_PREP.cufes.length} documento(s) de este envío es de la sede que estás viendo: cambia a «Todas las sedes» para verlos.${p.lista.length ? ` <button class="p" style="margin-left:6px" onclick="contPrepNuevo()">📋 Dejar este y preparar los ${p.lista.length} de esta sede</button>` : ''}</div>`}
    <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap;align-items:center">
      <button class="p" id="btnEnvioBajar" onclick="contPrepBajar()" ${sel.length ? '' : 'disabled'}>⬇ 1. Bajar ZIP + Excel de los marcados (${sel.length})</button>
      <button class="p" id="btnEnvioConfirmar" style="background:#15803d;border-color:#15803d" onclick="contPrepConfirmar()" ${ok.ok ? '' : 'disabled'} title="${escAg(ok.motivo)}">✅ 2. Ya los envié: marcar ${sel.length} como enviados</button>
    </div>
    ${typeof contCorreoCajaHtml === 'function' ? contCorreoCajaHtml(sel.length) : ''}
    <div class="row" style="gap:8px;margin-top:6px;flex-wrap:wrap;align-items:center">
      <span class="sp"></span><button class="d" onclick="contPrepDescartar()">✖ Descartar este envío</button>
    </div>
    <div class="mut" id="envioRes" style="margin-top:6px">${ok.ok ? '✅ Lo bajado coincide con lo marcado: cuando lo envíes, confirma con el botón verde.' : escAg(ok.motivo)}</div></div>`;
}

function contPrepIniciar() {
  if (!CONT_OK) { alert('Aún se está cargando lo que ya se envió a contabilidad. Espera un momento y vuelve a intentar.'); return; }   // sin eso, saldrian tambien los ya enviados
  const p = contPendientes(); if (!p.lista.length) return;
  CONT_PREP = EnvioContabilidad.preparar(p.lista); contPrepGuardar(); contPrepRefrescar();
}
// (compatibilidad: el boton viejo llamaba asi)
function enviarAContabilidad() { contPrepIniciar(); }
function contPrepMarcar(cufe, valor) { if (!CONT_PREP) return; CONT_PREP = EnvioContabilidad.marcar(CONT_PREP, cufe, valor); contPrepGuardar(); contPrepRefrescar(); }
function contPrepTodos(valor) { if (!CONT_PREP) return; const v = EnvioContabilidad.vigentes(CONT_PREP, contPendientes().lista); CONT_PREP = EnvioContabilidad.marcarTodos(CONT_PREP, v.docs, valor); contPrepGuardar(); contPrepRefrescar(); }
// ¿al envio preparado le queda algun documento pendiente (en cualquier sede, sin el filtro de sede)?
function contPrepVivo() {
  if (!CONT_PREP || !CONT_PREP.cufes || !CONT_PREP.cufes.length) return false;
  const base = facturas.concat(CONT_PEDS), todas = typeof listaParaBajar === 'function' ? listaParaBajar(base) : base;
  const pend = new Set(contPend(todas).lista.map((f) => f.cufe));
  return CONT_PREP.cufes.some((c) => pend.has(c));
}
// el envio preparado es de otra sede: se cierra y se prepara uno nuevo con lo de la sede que se ve (el anterior
// sigue pendiente y vuelve a salir en «Por enviar» de su sede, nada se pierde ni se marca)
function contPrepNuevo() {
  if (!confirm('¿Preparar un envío nuevo con los pendientes de la sede que estás viendo?\n\nEl envío preparado anterior se cierra SIN marcar nada: sus documentos siguen pendientes en su sede.')) return;
  CONT_PREP = null; contPrepGuardar(); contPrepIniciar();
}
function contPrepDescartar() { if (!confirm('¿Descartar este envío preparado? No se marca nada: todo sigue pendiente.')) return; CONT_PREP = null; contPrepGuardar(); contPrepRefrescar(); }

async function contPrepBajar() {
  if (!CONT_PREP) return;
  const v = EnvioContabilidad.vigentes(CONT_PREP, contPendientes().lista), sel = EnvioContabilidad.seleccion(CONT_PREP, v.docs);
  if (!sel.length) return;
  const res = $('envioRes') || $('resdesc'), b = $('btnEnvioBajar'); if (b) b.disabled = true;
  try {
    const hoy = BancoUtils.hoyColombia();
    const r = await bajarPdfsEnZip(sel, contNombreEnCarpeta, 'envio_contabilidad_' + hoy + '.zip', res, { foto: true,
      extras: (ok) => (typeof excelesPorSede === 'function' ? excelesPorSede(sel, new Set([...ok, ...sel.filter((f) => contEsPed(f) && !f.archivo_recibo).map((f) => f.cufe)]), 'envio_contabilidad_' + hoy) : []), zipPorSede: true });   // (28/12/2026) el Excel de cada sede en su carpeta   // (28/12/2026) una carpeta por sede   // (19/10/2026) foto del pedido
    const fall = contFallReal(r.fallCufes, sel);
    if (fall.size) fall.forEach((c) => { CONT_PREP = EnvioContabilidad.marcar(CONT_PREP, c, false); });   // sin PDF: se desmarca (sigue pendiente)
    const enZip = sel.filter((f) => !fall.has(f.cufe));
    if (!enZip.length) { contPrepGuardar(); contPrepRefrescar(); const rr = $('envioRes'); if (rr) rr.textContent = 'No pude bajar ningún PDF: no hay nada para marcar.'; return; }
    await descargarContabilidad(enZip, 'envio_contabilidad_' + hoy + '.xlsx', { porProveedor: true });
    CONT_PREP = Object.assign({}, CONT_PREP, { bajado: true, firmaBajada: EnvioContabilidad.firma(enZip.map((f) => f.cufe)) });
    contPrepGuardar(); contPrepRefrescar();
    await contOrganizadoAviso(enZip, 'envio_contabilidad_' + hoy);   // (19/10/2026) + el Excel ORGANIZADO de Hiopos (sin doble trabajo)
    if (fall.size) alert('⚠️ ' + fall.size + ' PDF no se pudieron bajar: quedaron DESMARCADOS y siguen pendientes.');
  } finally { const bb = $('btnEnvioBajar'); if (bb) bb.disabled = false; }
}

async function contPrepConfirmar() {
  if (!CONT_PREP) return;
  const v = EnvioContabilidad.vigentes(CONT_PREP, contPendientes().lista), sel = EnvioContabilidad.seleccion(CONT_PREP, v.docs);
  const ok = EnvioContabilidad.puedeConfirmar(CONT_PREP, sel);
  if (!ok.ok) { alert(ok.motivo); return; }
  if (!confirm('¿Marcar como ENVIADOS a contabilidad estos ' + sel.length + ' documento(s)?\n\nNo vuelven a salir en «Por enviar». Los desmarcados (' + (v.docs.length - sel.length) + ') siguen pendientes.')) return;
  const rr = await contMarcarEnviados(sel, null, (perfil && perfil.nombre) || (usuario && usuario.email) || null);
  if (rr.error) { const res = $('envioRes'); if (res) res.textContent = 'No se pudieron marcar: ' + rr.error.message; return; }
  const d = rr.data || {};
  CONT_PREP = null; contPrepGuardar();
  await cargarEnvioContabilidad(); pintar();
  alert('✅ Lote ' + d.lote + ': ' + d.marcadas + ' documento(s) marcados como enviados a contabilidad.' + (d.ya_estaban ? ' (' + d.ya_estaban + ' ya estaban enviados)' : ''));
}

async function rebajarLote(lote) {
  const docs = facturas.concat(CONT_PEDS).filter((f) => { const e = CONT_ENV.get(f.cufe); return e && e.lote === lote; });
  if (!docs.length) return;
  const res = $('envioRes') || $('resdesc');
  const r = await bajarPdfsEnZip(docs, contNombreEnCarpeta, 'envio_contabilidad_lote_' + lote + '.zip', res, { foto: true,
    extras: (ok) => (typeof excelesPorSede === 'function' ? excelesPorSede(docs, new Set([...ok, ...docs.filter((f) => contEsPed(f) && !f.archivo_recibo).map((f) => f.cufe)]), 'envio_contabilidad_lote_' + lote) : []), zipPorSede: true });
  await descargarContabilidad(docs, 'envio_contabilidad_lote_' + lote + '.xlsx', { porProveedor: true });
  res.textContent = msgZip(r, ' Lote ' + lote + ' (solo para volver a mirarlo: no cambia nada).');
  await contOrganizadoAviso(docs, 'envio_contabilidad_lote_' + lote);
}

async function deshacerLote(lote) {
  if (!confirm('¿Deshacer el lote ' + lote + '?\n\nSus documentos vuelven a «Por enviar a contabilidad». Úsalo solo si se marcó por error y NO se envió.')) return;
  const r = await SB.rpc('contabilidad_anular_lote', { p_lote: lote, p_usuario: (perfil && perfil.nombre) || null });
  if (r.error) { alert('No se pudo: ' + r.error.message); return; }
  await cargarEnvioContabilidad(); pintar();
  alert('Lote ' + lote + ' deshecho: ' + r.data + ' documento(s) vuelven a «Por enviar».');
}

// ============================================================
//  (19/10/2026) EXCEL ORGANIZADO DE HIOPOS JUNTO CON EL ENVIO (pedido del usuario: no hacer doble trabajo)
// ============================================================
// Con el ZIP y el Excel del envio baja tambien «<nombre> - ORGANIZADO HIOPOS.xlsx»: el mismo libro del modulo
// «📊 Organizador Hiopos» (Documentos, Caja menor, Por revisar, Clasificacion, Resumen) con las mismas reglas por proveedor,
// pero solo con los documentos del envio. Los datos salen de la copia del reporte «Documentos» de Hiopos que se carga en
// Conciliacion (erp_documento); lo que no este ahi sale con los datos de la web y la Nota lo marca para verificar en Hiopos.
// No toca Hiopos ni crea nada: solo arma el Excel (y deja el registro en hiopos_organizador_ejecucion, igual que el modulo).
async function contOrganizadoHiopos(docs, nombre, opc) {   // (27/10/2026) opc.devolver: devuelve el Excel (Blob) para el correo, sin descargarlo
  if (typeof OrganizadorHiopos === 'undefined' || typeof orgHCargarExcelJS !== 'function') throw new Error('el Organizador Hiopos no está cargado en esta página');
  const lista = (docs || []).filter((f) => f && f.num_ingreso);
  if (!lista.length) return null;
  const causacion = (n) => String(n || '').replace(/[\s/]+/g, '').toUpperCase();
  const ingresos = [...new Set(lista.map((f) => causacion(f.num_ingreso)))];
  const erp = [];
  for (let i = 0; i < ingresos.length; i += 100) {
    const { data, error } = await SB.from('erp_documento').select('causacion,serie,numero,fecha,hora,su_doc,contacto,almacen,base,impuestos,neto,procesado').in('causacion', ingresos.slice(i, i + 100));
    if (error) throw new Error('no pude leer la copia del reporte de Hiopos: ' + error.message);
    erp.push(...(data || []));
  }
  const centro = new Map(), cufes = lista.map((f) => f.cufe).filter(Boolean);
  for (let i = 0; i < cufes.length; i += 100) {
    const { data } = await SB.from('pedidos').select('factura_cufe,centro_costo').in('factura_cufe', cufes.slice(i, i + 100)).not('centro_costo', 'is', null);
    (data || []).forEach((p) => centro.set(p.factura_cufe, p.centro_costo));
  }
  const sedeDe = (id) => { const x = (typeof sedes !== 'undefined' ? sedes : []).find((y) => y.id === id); return x ? x.nombre : ''; };
  const t = OrganizadorHiopos.tablaDesdeEnvio(lista.map((f) => ({ num_ingreso: f.num_ingreso, documento: f.documento || ((f.prefijo || '') + (f.folio || '')), emisor: f.emisor,
    almacen: sedeDe(f.sede_id), fecha: f.fecha_ingreso || f.fecha_emision || '', total: f.total, iva_pct: f.iva, centro_costo: centro.get(f.cufe) || null })), erp);
  const lectura = OrganizadorHiopos.leerTabla(t.aoa);
  await orgHCargarReglas();                       // reglas confirmadas por proveedor (cuenta de cobro / caja menor)
  orgH.banco = null; const banco = await orgHCargarBanco();   // evidencia fresca del Banco de Facturas
  const evidencia = OrganizadorHiopos.armarEvidencia({ facturas: banco.facturas, proveedores: banco.proveedores });
  const cl = OrganizadorHiopos.clasificar(lectura.filas, [...orgH.reglas.values()], evidencia, new Map());
  const ExcelJS = await orgHCargarExcelJS();
  const wb = OrganizadorHiopos.armarLibro(ExcelJS, { lectura, clasificacion: cl, nombreArchivo: nombre + '.xlsx', ahora: new Date().toLocaleString('es-CO'), comparacion: null });
  if (opc && opc.numeros) contNumerarHojas(wb, lista, opc.numeros);   // (27/10/2026) columna «N° PDF», igual al numero del PDF en el ZIP
  const buf = await wb.xlsx.writeBuffer();
  const xlsx = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  if (!(opc && opc.devolver)) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(xlsx);
    a.download = nombre + ' - ORGANIZADO HIOPOS.xlsx';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  const R = OrganizadorHiopos.resumen(lectura, cl);
  try {
    await SB.from('hiopos_organizador_ejecucion').insert({ huella: 'envio:' + EnvioContabilidad.firma(cufes), archivo: nombre + ' (envío a contabilidad)', documentos: R.validos, neto: R.neto.total, usuario: orgHUsuario(),
      resumen: { cuentasCobro: R.cuentasCobro, cajaMenor: R.cajaMenor, porRevisar: R.revision, errores: R.errores, porTipo: R.porTipo, deWeb: t.deWeb.length } });
  } catch (e) { /* el Excel ya se descargo: el registro es solo informativo */ }
  return { documentos: R.validos, deWeb: t.deWeb, revision: R.revision, cuentasCobro: R.cuentasCobro, cajaMenor: R.cajaMenor, blob: xlsx };
}
// lo llama el envio: nunca rompe el ZIP ni el Excel de contabilidad (ya bajaron); solo avisa
async function contOrganizadoAviso(docs, nombre) {
  const res = $('envioRes') || $('resdesc');
  try {
    const r = await contOrganizadoHiopos(docs, nombre);
    if (!r) return;
    const txt = '📊 Excel ORGANIZADO de Hiopos: ' + r.documentos + ' documento(s) (' + r.cuentasCobro + ' cuenta(s) de cobro, ' + r.cajaMenor + ' caja menor' + (r.revision ? ', ' + r.revision + ' por revisar' : '') + ').' +
      (r.deWeb.length ? ' ⚠️ ' + r.deWeb.length + ' no estaban en el último reporte de Hiopos cargado en Conciliación: salen con datos de la web y la Nota dice «VERIFICAR EN HIOPOS».' : '');
    if (res) res.textContent = ((res.textContent || '') + ' ' + txt).trim();
  } catch (e) { alert('El ZIP y el Excel de contabilidad sí bajaron, pero no pude armar el Excel organizado de Hiopos: ' + e.message + '\n\nPuedes hacerlo como antes en «📊 Organizador Hiopos».'); }
}

// (27/10/2026) Excel organizado de Hiopos del envio: en las hojas con documentos (Documentos, Caja menor, Por revisar, Clasificacion) se
// agrega al principio la columna «N° PDF» = el numero con que empieza el PDF de ese documento en el ZIP (por INGRESO o, si no, por Su Doc).
function contNumerarHojas(wb, lista, numeros) {
  const al = (t) => String(t == null ? '' : (t && t.richText ? t.richText.map((x) => x.text).join('') : t)).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const porIngreso = new Map(), porDoc = new Map();
  (lista || []).forEach((f) => { const n = numeros.get(f.cufe); if (!n) return; if (f.num_ingreso) porIngreso.set(al(f.num_ingreso), n); porDoc.set(al(f.documento || ((f.prefijo || '') + (f.folio || ''))), n); });
  const ancho = Math.max(3, String(numeros.size).length);
  wb.worksheets.forEach((ws) => {
    const enc = ws.getRow(1).values.map((v) => String(v || '').trim());
    const ci = enc.findIndex((v) => v === 'INGRESO' || v === 'Serie / Número'), cd = enc.indexOf('Su Doc');
    if (ci < 0 && cd < 0) return;
    const filas = [];
    ws.eachRow((r, i) => { if (i === 1) return; const n = (ci > 0 && porIngreso.get(al(r.getCell(ci).value))) || (cd > 0 && porDoc.get(al(r.getCell(cd).value))) || ''; filas.push([i, n]); });
    ws.spliceColumns(1, 0, []);
    const h = ws.getRow(1).getCell(1); h.value = 'N° PDF'; h.font = Object.assign({}, ws.getRow(1).getCell(2).font || {}); h.fill = ws.getRow(1).getCell(2).fill; h.alignment = { horizontal: 'center' };
    filas.forEach(([i, n]) => { const c = ws.getRow(i).getCell(1); c.value = n ? String(n).padStart(ancho, '0') : ''; c.alignment = { horizontal: 'center' }; });
    ws.getColumn(1).width = 9;
  });
}
