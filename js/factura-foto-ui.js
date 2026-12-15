// ============================================================
//  factura-foto-ui.js  -  ventana "📸 Foto de la factura" del pedido (14/10/2026)
// ============================================================
// La sede toma la foto de la factura desde el pedido. El N° sale del codigo QR (si se puede leer) o lo escribe. Se sube la
// foto y factura_foto_registrar busca ESA factura en el banco (mismo proveedor + mismo numero, o el CUFE del QR) y la
// amarra al pedido. Si aun no esta en el banco, queda esperando y la base la amarra sola cuando llegue (trigger).
// Logica pura en js/factura-foto.js. El QR se lee con el lector del navegador (BarcodeDetector) o con jsQR (sin IA).
// (15/10/2026) tambien NOTA CREDITO, DEVOLUCION u OTRO documento (tipo) y la NOVEDAD al recibir (devolucion, faltante...)
const FF = { pedido: null, foto: null, fotoUrl: null, cufe: null, guardando: false, porPedido: {}, tipo: 'factura' };

function ffModal() {
  let m = document.getElementById('modalFF');
  if (m) return m;
  m = document.createElement('div');
  m.id = 'modalFF'; m.className = 'modal';
  m.innerHTML = `<div class="card" style="max-width:560px">
    <h1 id="ffTitulo">📸 Foto de la factura</h1>
    <div class="mut" id="ffAyuda" style="margin-bottom:8px">Toma la foto de la factura donde se vean el número y el código QR. El sistema busca esa factura en el banco y la amarra a este pedido. Si todavía no está en el banco, se amarra sola cuando llegue.</div>
    <label id="ffTipoLbl" style="font-weight:700;display:block">Tipo de documento</label>
    <select id="ffTipo" style="margin:4px 0 8px" onchange="ffCambiarTipo(this.value)"></select>
    <label style="font-weight:700">1. Foto del documento <span style="color:#b91c1c">*</span></label>
    <div class="row" style="gap:8px;margin:4px 0">
      <button type="button" class="s" onclick="$('ffFotoCam').click()">📷 Tomar foto</button>
      <button type="button" onclick="$('ffFoto').click()">📎 Subir foto</button></div>
    <input type="file" id="ffFotoCam" accept="image/*" capture="environment" style="display:none" onchange="ffElegirFoto(this)">
    <input type="file" id="ffFoto" accept="image/*" style="display:none" onchange="ffElegirFoto(this)">
    <div id="ffFotoVista" style="margin:6px 0"></div>
    <div id="ffQR" class="mut" style="margin:4px 0"></div>
    <input type="file" id="ffQRCam" accept="image/*" capture="environment" style="display:none" onchange="ffFotoSoloQR(this)">
    <label id="ffSinQRBox" style="display:none;margin:4px 0;font-size:13px;color:#7f1d1d"><input type="checkbox" id="ffSinQR" style="width:auto;margin:0 6px 0 0">Autorizo guardar este documento SIN leer el código QR (lo reviso yo)</label>
    <div class="row" style="gap:12px;align-items:flex-end;flex-wrap:wrap">
      <div><label style="font-weight:700">2. <span id="ffNumLbl">N° de la factura</span> <span id="ffNumReq" style="color:#b91c1c">*</span></label><input id="ffNumero" placeholder="Ej. FE38865" style="width:160px;margin:4px 0" autocomplete="off" oninput="ffNumeroCambio()"></div>
      <div><label style="font-weight:700">3. <span id="ffFechaLbl">Fecha Recibido</span> <span style="color:#b91c1c">*</span></label><input type="date" id="ffFecha" style="width:auto;margin:4px 0"></div>
    </div>
    <div><label style="font-weight:700">4. Recibido por <span style="color:#b91c1c">*</span></label><input id="ffRecibe" placeholder="Nombre de quien recibe" style="margin:4px 0" autocomplete="off"></div>
    <div id="ffCentroBox" style="display:none;margin:4px 0"><label style="font-weight:700">Centro de costo <span style="color:#b91c1c">*</span></label><div id="ffCentroSel"></div></div>
    <div id="ffNovBox" style="margin-top:8px;padding:10px 12px;border:1px solid #fde68a;background:#fffbeb;border-radius:10px">
      <label style="font-weight:700">5. ¿Llegó todo bien? (novedad)</label>
      <select id="ffNovTipo" style="margin:4px 0" onchange="ffCambiarNovedad()"></select>
      <textarea id="ffNovTexto" placeholder="Cuenta qué pasó: producto, cantidad y motivo (ej. devolví 2 cajas de Coca-Cola por golpeadas)" style="display:none;min-height:64px;margin:4px 0"></textarea>
      <div class="mut" style="font-size:12px">La novedad le llega al analista en la factura de este pedido.</div>
    </div>
    <div id="ffRevisar"></div>
    <div class="err" id="ffErr"></div>
    <div class="row" style="margin-top:8px"><span class="sp"></span>
      <button onclick="ffCerrar()">Cancelar</button>
      <button class="p" id="ffGuardar" onclick="ffGuardar()">Guardar y buscar factura</button></div>
  </div>`;
  document.body.appendChild(m);
  return m;
}

const FF_AYUDA = {
  factura: 'Toma la foto de la factura donde se vean el número y el código QR. El sistema busca esa factura en el banco y la amarra a este pedido. Si todavía no está en el banco, se amarra sola cuando llegue.',
  nota_credito: 'Toma la foto de la nota crédito (número y código QR). El sistema la busca en el banco y la amarra a la factura de este pedido. Si todavía no está en el banco, o el pedido aún no tiene factura, se amarra sola después.',
  devolucion: 'Toma la foto del papel de la devolución. Queda guardada como soporte de este pedido. Si devolviste algo, cuéntalo abajo en la novedad.',
  otro: 'Toma la foto del documento (remisión, acta, etc.). Queda guardado como soporte de este pedido.',
};
// cambia textos y campos segun el tipo de documento (js/factura-foto.js -> requisitos)
function ffCambiarTipo(tipo) {
  FF.tipo = tipo || 'factura';
  const rq = FacturaFoto.requisitos(FF.tipo), nom = FacturaFoto.nombreTipo(FF.tipo);
  const p = FF.pedido || {};
  $('ffAyuda').textContent = FF_AYUDA[FF.tipo] || FF_AYUDA.factura;
  $('ffTitulo').textContent = '📸 ' + nom + ' — pedido ' + (p.numero || '') + ' · ' + (p.proveedor_texto || p.proveedor || '');
  $('ffNumLbl').textContent = 'N° de ' + (FF.tipo === 'nota_credito' ? 'la nota crédito' : FF.tipo === 'factura' ? 'la factura' : 'el documento (si tiene)');
  $('ffNumReq').style.display = rq.numero ? '' : 'none';
  $('ffNumero').placeholder = FF.tipo === 'nota_credito' ? 'Ej. NC1234' : FF.tipo === 'factura' ? 'Ej. FE38865' : 'opcional';
  $('ffFechaLbl').textContent = FF.tipo === 'factura' ? 'Fecha Recibido' : 'Fecha del documento';
  if (rq.fechaPedido && p.fecha) $('ffFecha').min = String(p.fecha).slice(0, 10); else $('ffFecha').removeAttribute && $('ffFecha').removeAttribute('min');
  $('ffCentroBox').style.display = rq.centro && $('ffCentroSel').innerHTML ? '' : 'none';
  $('ffGuardar').textContent = FF.tipo === 'factura' || FF.tipo === 'nota_credito' ? 'Guardar y buscar ' + (FF.tipo === 'factura' ? 'factura' : 'nota crédito') : 'Guardar';
  if (!rq.qr) { FF.cufe = null; FF.qrNum = null; ffBloquearNumero(false); $('ffQR').innerHTML = ''; if ($('ffSinQRBox')) $('ffSinQRBox').style.display = 'none'; }
}
function ffCambiarNovedad() {
  const hay = !!$('ffNovTipo').value;
  $('ffNovTexto').style.display = hay ? '' : 'none';
  if (hay) setTimeout(() => { try { $('ffNovTexto').focus(); } catch (e) {} }, 30);
}

// soloSoportes: proveedor de cuenta de cobro -> solo devolucion / otro documento
async function abrirFotoFactura(pedidoId, soloSoportes) {
  const p = (typeof pedidos !== 'undefined' ? pedidos : []).find((x) => x.id === pedidoId);
  if (!p) return;
  let tipos = FacturaFoto.tiposOfrecidos(p, !!soloSoportes);
  if (FF.baseNueva === false) tipos = tipos.filter(([t]) => t === 'factura');   // base sin factura_foto_documentos.sql
  if (!tipos.length) { alert('Esta opción todavía no está activa: falta actualizar la base de datos.'); return; }
  const m = ffModal();
  FF.pedido = p; FF.foto = null; FF.cufe = null; FF.guardando = false;
  if (FF.fotoUrl) { try { URL.revokeObjectURL(FF.fotoUrl); } catch (e) {} FF.fotoUrl = null; }
  $('ffFoto').value = ''; $('ffFotoCam').value = ''; $('ffFotoVista').innerHTML = ''; $('ffQR').innerHTML = ''; $('ffNumero').value = ''; $('ffErr').textContent = '';
  FF.qrNum = null; ffBloquearNumero(false); if ($('ffSinQR')) $('ffSinQR').checked = false;
  FF.numOk = null; if ($('ffRevisar')) { $('ffRevisar').innerHTML = ''; $('ffRevisar').dataset.fijo = ''; $('ffRevisar').dataset.num = ''; }
  $('ffRecibe').value = (typeof perfil !== 'undefined' && perfil && perfil.nombre) || '';
  $('ffTipo').innerHTML = tipos.map(([v, t]) => `<option value="${v}">${escAg(t)}</option>`).join('');
  $('ffNovTipo').innerHTML = FacturaFoto.NOVEDADES.map(([v, t]) => `<option value="${v}">${escAg(t)}</option>`).join('');
  $('ffNovTipo').value = ''; $('ffNovTexto').value = ''; $('ffNovTexto').style.display = 'none';
  if ($('ffNovBox')) $('ffNovBox').style.display = FF.baseNueva === false ? 'none' : '';
  if ($('ffTipo')) $('ffTipo').style.display = tipos.length > 1 ? '' : 'none';
  if ($('ffTipoLbl')) $('ffTipoLbl').style.display = tipos.length > 1 ? 'block' : 'none';
  const hoy = FechaRecibido.hoyCO();
  $('ffFecha').value = hoy; $('ffFecha').max = hoy;
  let htmlCC = '';
  try { if (typeof cargarCentrosCosto === 'function') await cargarCentrosCosto(); htmlCC = CentroCosto.selectHtml(centrosCosto, p.marca_id, 'ffCentro', ''); } catch (e) { htmlCC = ''; }
  $('ffCentroSel').innerHTML = htmlCC;
  $('ffTipo').value = tipos[0][0];
  ffCambiarTipo(tipos[0][0]);
  m.classList.add('on');
}

// la foto se reduce (lado mayor 1600 px, JPG) para subir rapido; el QR se busca en una copia mas grande (hasta 2400 px)
async function ffElegirFoto(input) {
  const f = input.files && input.files[0];
  FF.foto = null; FF.cufe = null; FF.qrNum = null; ffBloquearNumero(false); $('ffFotoVista').innerHTML = ''; $('ffQR').innerHTML = '';
  if (!f) return;
  if (!/^image\//.test(f.type)) { $('ffErr').textContent = 'El archivo no es una foto.'; return; }
  if (FF.fotoUrl) { try { URL.revokeObjectURL(FF.fotoUrl); } catch (e) {} FF.fotoUrl = null; }
  // (19/10/2026) ESCANEAR: la sede marca las 4 esquinas y la hoja queda derecha y en blanco y negro (js/escaner-ui.js).
  // El QR se sigue leyendo de la foto original (mas detalle).
  let escaneada = null;
  if (typeof escanearFoto === 'function') {
    const r = await escanearFoto(f);
    if (r === null) { input.value = ''; return; }   // cancelo
    if (r && r.blob) escaneada = r.blob;
  }
  try { FF.foto = escaneada || await ccComprimir(f); } catch (e) { FF.foto = f; }
  FF.fotoUrl = URL.createObjectURL(FF.foto);
  $('ffFotoVista').innerHTML = `<img src="${FF.fotoUrl}" alt="Foto de la factura" style="max-width:100%;max-height:220px;border:1px solid var(--line);border-radius:8px">`;
  $('ffErr').textContent = '';
  if (!FacturaFoto.requisitos(FF.tipo).qr) return;   // devolucion / otro: no traen QR de la DIAN
  const doc = FF.tipo === 'nota_credito' ? 'nota crédito' : 'factura';
  $('ffQR').textContent = 'Buscando el código QR...';
  let texto = null;
  try { texto = await ffLeerQR(f); } catch (e) { texto = null; }
  ffAplicarQR(FacturaFoto.leerQR(texto), doc);
}

// (15/12/2026) «tiene que ser obligatorio que lo que ellos escriban manual sea igual a la foto» -> QR OBLIGATORIO en factura y
// nota credito: el numero sale del codigo QR de la DIAN (lectura exacta, sin IA) y queda BLOQUEADO (no se puede cambiar).
// Si la foto no deja leer el QR, se pide otra foto SOLO del QR, de cerca (no se guarda: solo se lee). Sin QR no se guarda;
// unicamente el administrador o un analista pueden autorizar un documento sin QR (casilla), y ahi aplica la revision del numero.
function ffBloquearNumero(si) { const i = $('ffNumero'); if (!i) return; i.readOnly = !!si; i.style.background = si ? '#f0fdf4' : ''; i.title = si ? 'Este número lo leyó el código QR de la foto: no se puede cambiar' : ''; }
function ffPuedeSinQR() { return typeof perfil !== 'undefined' && perfil && (perfil.rol === 'admin' || perfil.rol === 'pagos'); }
function ffAplicarQR(qr, doc) {
  const box = $('ffSinQRBox');
  if (qr && (qr.numero || qr.cufe)) {
    FF.cufe = qr.cufe || null; FF.qrNum = qr.numero || null;
    if (qr.numero) { $('ffNumero').value = qr.numero; ffBloquearNumero(true); } else ffBloquearNumero(false);
    if (box) box.style.display = 'none';
    $('ffQR').innerHTML = '<span style="color:#166534;font-weight:700">✅ Leí el código QR' + (qr.numero ? ': ' + doc + ' ' + escAg(qr.numero) + ' (el número queda fijo)' : '') + '</span>' +
      (qr.numero ? '' : ' <span class="mut">(el QR trae el código de la factura; escribe el número como sale en el papel)</span>');
    try { ffNumeroCambio(); } catch (e) {}
    return true;
  }
  FF.cufe = null; FF.qrNum = null; ffBloquearNumero(false);
  $('ffQR').innerHTML = '<div style="margin:4px 0;padding:8px 10px;border:1px solid #fecaca;background:#fef2f2;border-radius:10px;color:#7f1d1d">⛔ <b>No pude leer el código QR</b> de la ' + doc + '. Sin el QR no se puede guardar.'
    + '<div class="row" style="gap:8px;margin-top:6px;align-items:center"><button type="button" class="p" onclick="$(\'ffQRCam\').click()">🔳 Tomar foto de cerca al QR</button>'
    + '<span class="mut" style="font-size:12px">Acerca el celular hasta que el cuadrito del QR llene la foto, con buena luz y sin sombra.</span></div></div>';
  if (box) box.style.display = ffPuedeSinQR() ? '' : 'none';
  return false;
}
// foto SOLO para leer el QR (no se sube ni se guarda)
async function ffFotoSoloQR(input) {
  const f = input.files && input.files[0]; input.value = '';
  if (!f) return;
  const doc = FF.tipo === 'nota_credito' ? 'nota crédito' : 'factura';
  $('ffQR').textContent = 'Buscando el código QR...';
  let texto = null;
  try { texto = await ffLeerQR(f); } catch (e) { texto = null; }
  ffAplicarQR(FacturaFoto.leerQR(texto), doc);
}

// texto del QR de la foto, o null. Primero el lector del navegador; si no hay, jsQR (se carga solo cuando hace falta)
async function ffLeerQR(file) {
  const img = await new Promise((ok, mal) => { const i = new Image(), u = URL.createObjectURL(file); i.onload = () => { URL.revokeObjectURL(u); ok(i); }; i.onerror = () => { URL.revokeObjectURL(u); mal(new Error('foto')); }; i.src = u; });
  const tamanos = [4000, 2400, 1400, 900];   // primero casi tal cual (QR pequeño en la foto), luego mas chica (QR grande o borroso)
  if (typeof BarcodeDetector !== 'undefined') {
    try {
      const det = new BarcodeDetector({ formats: ['qr_code'] });
      const r = await det.detect(img);
      if (r && r.length && r[0].rawValue) return r[0].rawValue;
    } catch (e) { /* sigue con jsQR */ }
  }
  if (typeof jsQR === 'undefined') {
    await new Promise((ok) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js'; s.onload = ok; s.onerror = ok; document.head.appendChild(s); });
  }
  if (typeof jsQR === 'undefined') return null;
  for (const lado of tamanos) {
    const k = Math.min(1, lado / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height);
    const r = jsQR(d.data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
    if (r && r.data) return r.data;
  }
  return null;
}

function ffCerrar() { const m = $('modalFF'); if (m) m.classList.remove('on'); }

async function ffGuardar() {
  if (FF.guardando || !FF.pedido) return;
  const p = FF.pedido, err = $('ffErr'); err.textContent = '';
  const tipo = FF.tipo || 'factura', rq = FacturaFoto.requisitos(tipo), nom = ({ factura: 'factura', nota_credito: 'nota crédito', devolucion: 'devolución', otro: 'documento' })[tipo] || 'factura';
  const errores = [];
  if (!FF.foto) errores.push('Toma la foto del documento.');
  const num = FacturaFoto.numeroLimpio($('ffNumero').value);
  if (rq.numero && (!num || !/\d/.test(num))) errores.push('Escribe el número de la ' + nom + ' (como sale en el papel).');
  const vf = FechaRecibido.validar($('ffFecha').value, rq.fechaPedido ? p.fecha : null, FechaRecibido.hoyCO()); if (!vf.ok) errores.push(vf.error);
  const recibe = ($('ffRecibe').value || '').trim(); if (recibe.length < 3) errores.push('Escribe el nombre de quien recibe.');
  let cc = null;
  if (rq.centro && $('ffCentro')) { const vc = CentroCosto.validar(centrosCosto, p.marca_id, $('ffCentro').value); if (!vc.ok) errores.push(vc.error); else cc = vc.serie; }
  const vn = FacturaFoto.validarNovedad($('ffNovTipo').value, $('ffNovTexto').value); if (!vn.ok) errores.push(vn.error);
  // (15/12/2026) QR obligatorio en factura y nota credito (ver ffAplicarQR)
  if (rq.qr && FF.foto && !FF.cufe && !FF.qrNum && !(ffPuedeSinQR() && $('ffSinQR') && $('ffSinQR').checked))
    errores.push('Falta leer el código QR de la ' + nom + ': toca «Tomar foto de cerca al QR». Sin el QR no se puede guardar' + (ffPuedeSinQR() ? ' (o marca la casilla para autorizarlo tú).' : '; si la ' + nom + ' no trae QR, pídele a un analista que la suba.'));
  if (rq.qr && FF.qrNum && num !== FF.qrNum) errores.push('El número debe ser el del código QR de la foto: ' + FF.qrNum + '.');
  if (errores.length) { err.innerHTML = errores.map(escAg).join('<br>'); return; }
  if (!(await ffRevisarNumero(p, tipo, num, rq))) return;
  FF.guardando = true; $('ffGuardar').disabled = true; $('ffGuardar').textContent = 'Guardando...';
  const ruta = FacturaFoto.rutaFoto(p, Date.now(), 'jpg');
  try {
    const up = await SB.storage.from('facturas').upload(ruta, FF.foto, { contentType: 'image/jpeg', upsert: false });
    if (up.error) throw new Error('No pude subir la foto: ' + up.error.message);
    const base = { p_pedido_id: p.id, p_numero: num, p_foto: ruta, p_fecha_recibido: vf.fecha, p_cufe_qr: rq.qr ? FF.cufe : null, p_centro_costo: cc, p_recibido_por: recibe };
    let r = await SB.rpc('factura_foto_registrar', Object.assign({}, base, { p_tipo: tipo, p_novedad_tipo: vn.tipo, p_novedad: vn.texto }));
    // la base aun sin supabase/factura_foto_documentos.sql (funcion de 7 datos): la factura sin novedad se guarda como antes;
    // lo nuevo (nota credito, devolucion, otro, novedad) avisa que falta actualizar la base
    if (r.error && FacturaFoto.baseSinDocumentos(r.error)) {
      if (tipo === 'factura' && !vn.tipo) r = await SB.rpc('factura_foto_registrar', base);
      else { try { await SB.storage.from('facturas').remove([ruta]); } catch (e) {} throw new Error('Esta opción (' + FacturaFoto.nombreTipo(tipo).toLowerCase() + (vn.tipo ? ' / novedad' : '') + ') todavía no está activa: falta actualizar la base de datos. Por ahora usa «Factura electrónica» sin novedad, o reporta la novedad desde Facturas → «Novedad».'); }
    }
    if (r.error) { try { await SB.storage.from('facturas').remove([ruta]); } catch (e) {} throw new Error(r.error.message); }
    const d = r.data || {};
    ffCerrar();
    const nov = vn.tipo ? (d.novedad_registrada ? '\n\n📣 La novedad quedó registrada en la factura del pedido (el analista la ve en «Con novedad»).' : '\n\n📣 La novedad se registra en cuanto el pedido tenga su factura.') : '';
    if (d.estado === 'AMARRADA') alert('✅ Encontré la ' + nom + ' ' + (d.documento || num) + ' en el banco y quedó amarrada ' + (tipo === 'nota_credito' ? 'a la factura del pedido ' : 'al pedido ') + (p.numero || '') + '.' + (tipo === 'factura' ? '\nEl agente la ingresa al ERP en la próxima orden de ingresos.' : '') + nov);
    else if (d.estado === 'ESPERANDO') alert('📸 Foto guardada. ' + (d.motivo ? 'La ' + nom + ' ' + num + ': ' + d.motivo + '.' : 'La ' + nom + ' ' + num + ' todavía no está en el banco: apenas llegue se amarra sola a este pedido.') + nov);
    else if (d.estado === 'GUARDADA') alert('📎 ' + FacturaFoto.nombreTipo(tipo) + ' guardada como soporte del pedido ' + (p.numero || '') + '.' + nov);
    else alert('⚠️ Foto guardada, pero no se pudo amarrar sola: ' + (d.motivo || 'revisar') + '.' + nov);
    try { if (typeof cargar === 'function') await cargar(); } catch (e) {}
    try { if (typeof cargarPedidos === 'function') { pedidosCargados = false; await cargarPedidos(); } } catch (e) {}
  } catch (e) {
    err.textContent = e.message;
  } finally {
    FF.guardando = false; const b = $('ffGuardar'); if (b) b.disabled = false; try { ffCambiarTipo(FF.tipo); } catch (e) {}
  }
}

// (14/12/2026) «Obligalos a que si el numero que digitan no es igual al de la factura no los deje avanzar».
// Antes de guardar, la base compara el numero con las facturas de ESE proveedor que llegaron al banco
// (supabase/factura_foto_revisar_numero.sql, reglas fijas, sin IA):
//   ok -> sigue · formato / rango -> NO deja seguir (muestra como son las ultimas facturas y las que llegaron sin pedido)
//   no_esta / sin_historial -> la factura aun no llega: hay que escribir el numero OTRA VEZ (y puede elegir una de las que llegaron).
// Si el QR ya identifico la factura, no se pregunta. Si la base aun no tiene la funcion, se guarda como antes.
function ffNumeroCambio() { FF.numOk = null; const r = $('ffRevisar'); if (r && !r.dataset.fijo) r.innerHTML = ''; }
function ffUsarNumero(n) { const i = $('ffNumero'); if (i) i.value = n; FF.numOk = null; const r = $('ffRevisar'); if (r) { r.dataset.fijo = ''; r.innerHTML = ''; } ffGuardar(); }
async function ffRevisarNumero(p, tipo, num, rq) {
  if (!rq.numero || (tipo !== 'factura' && tipo !== 'nota_credito') || FF.cufe || FF.qrNum) return true;   // con QR el numero es exacto
  if (FF.numOk === num) return true;
  const caja = $('ffRevisar'), err = $('ffErr');
  // 2a vez: si ya se pidio confirmar, el numero repetido debe ser igual
  const c2 = $('ffNumero2');
  if (c2 && caja && caja.dataset.num === num) {
    const otra = FacturaFoto.numeroLimpio(c2.value);
    if (!otra) { err.textContent = 'Escribe el número otra vez en la casilla de confirmación.'; c2.focus(); return false; }
    if (otra !== num) { err.textContent = 'Los dos números no son iguales (' + num + ' y ' + otra + '). Míralo bien en el papel y escríbelo igual en las dos casillas.'; c2.focus(); return false; }
    FF.numOk = num; return true;
  }
  let r;
  try { r = await SB.rpc('factura_foto_revisar_numero', { p_pedido_id: p.id, p_numero: num, p_tipo: tipo }); } catch (e) { return true; }
  if (r.error) return true;   // la base aun sin la funcion: se guarda como antes
  const d = r.data || {};
  if (d.estado === 'ok') { FF.numOk = num; return true; }
  const prov = d.proveedor ? '<b>' + escAg(String(d.proveedor).replace(/\.+$/, '')) + '</b>' : 'este proveedor';
  const ult = (d.ultimas || []).length ? ' Las últimas que llegaron al banco son: <b>' + d.ultimas.map(escAg).join('</b>, <b>') + '</b>.' : '';
  const libres = (d.libres || []).length ? '<div style="margin-top:6px">¿Es alguna de estas? (llegaron al banco y no tienen pedido):<div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap">'
    + d.libres.map((x) => `<button type="button" class="s" style="padding:4px 10px;font-size:13px" onclick="ffUsarNumero('${escAg(x.numero)}')">Es ${escAg(x.numero)}${x.fecha ? ' · ' + escAg(String(x.fecha).slice(0, 10)) : ''}${x.total != null && typeof money === 'function' ? ' · ' + money(x.total) : ''}</button>`).join('') + '</div></div>' : '';
  if (d.estado === 'formato' || d.estado === 'rango') {
    caja.dataset.fijo = ''; caja.dataset.num = '';
    caja.innerHTML = `<div style="margin:8px 0;padding:10px 12px;border:1px solid #fecaca;background:#fef2f2;border-radius:10px;color:#7f1d1d">⛔ <b>El número ${escAg(num)} no corresponde a las facturas de ${prov}.</b>`
      + (d.estado === 'formato' ? ' Ese proveedor escribe sus facturas con otras letras al inicio' + (d.prefijo ? ' (<b>' + escAg(d.prefijo) + '</b>…)' : '') + '.' : ' El consecutivo está muy lejos de las facturas de ese proveedor.')
      + ult + '<br>Míralo bien en el papel y escríbelo <b>igual</b>: no se puede guardar con un número que no es.' + libres + '</div>';
    err.textContent = ''; return false;
  }
  // no_esta / sin_historial: confirmar escribiendolo otra vez
  caja.dataset.fijo = '1'; caja.dataset.num = num;
  caja.innerHTML = `<div style="margin:8px 0;padding:10px 12px;border:1px solid #fde68a;background:#fffbeb;border-radius:10px;color:#78350f">🔎 La factura <b>${escAg(num)}</b> de ${prov} todavía no está en el banco.${ult}
    <div style="margin-top:6px"><label style="font-weight:700">Para confirmar, escribe el número otra vez (mirando el papel):</label>
    <input id="ffNumero2" style="width:180px;margin:4px 0" autocomplete="off" placeholder="otra vez el número"></div>${libres}</div>`;
  err.textContent = '';
  try { $('ffNumero2').focus(); } catch (e) {}
  return false;
}

// (15/10/2026) DOCUMENTOS DEL PEDIDO: las fotos que se tomaron (factura, nota credito, devolucion, otro), su estado y su novedad
async function pintarDocsPedido(pedidoId) {
  const caja = $('docs_' + pedidoId); if (!caja) return;
  let l = [];
  try {
    let r = await SB.from('factura_foto').select('id,tipo_doc,numero,estado,motivo,foto,novedad_tipo,novedad,creado_en,numero_original').eq('pedido_id', pedidoId).neq('estado', 'CANCELADA').order('creado_en', { ascending: false });
    if (r.error) r = await SB.from('factura_foto').select('id,tipo_doc,numero,estado,motivo,foto,novedad_tipo,novedad,creado_en').eq('pedido_id', pedidoId).neq('estado', 'CANCELADA').order('creado_en', { ascending: false });   // base sin factura_foto_corregir_numero.sql
    if (r.error) return; l = r.data || [];
  } catch (e) { return; }
  if (!l.length) { caja.innerHTML = ''; return; }
  const nov = (t) => (FacturaFoto.NOVEDADES.find((x) => x[0] === t) || [, ''])[1];
  caja.innerHTML = `<div style="border:1px solid var(--line);border-radius:12px;padding:12px 16px;margin-top:16px">
    <div style="font-weight:700;color:#1e3a8a">📎 DOCUMENTOS DEL PEDIDO (fotos)</div>
    ${l.map((x) => `<div class="row" style="gap:8px;padding:6px 0;border-bottom:1px solid var(--line)">
      <span class="badge">${escAg(FacturaFoto.nombreTipo(x.tipo_doc || 'factura'))}${x.numero && x.numero !== 'SN' ? ' ' + escAg(x.numero) : ''}</span>
      <span class="mut" style="flex:1 1 200px">${escAg(FacturaFoto.aviso(x))}${x.numero_original ? `<div>✏️ Número corregido (la sede había escrito ${escAg(x.numero_original)})</div>` : ''}${x.novedad_tipo ? `<div style="color:#92400e">📣 ${escAg(nov(x.novedad_tipo))}: ${escAg(x.novedad || '')}</div>` : ''}</span>
      ${ffPuedeCorregir(x) ? `<button title="La sede escribió mal el número: corrígelo y se intenta amarrar otra vez" onclick="ffCorregirNumero(${Number(x.id)},${Number(pedidoId)},'${escAg(x.numero || '')}')">✏️ Corregir número</button>` : ''}
      ${x.foto ? `<button onclick="verPdfArchivo('${escAg(x.foto)}')">👁 Ver foto</button>` : ''}</div>`).join('')}
  </div>`;
}

// fotos que esperan o tienen novedad, por pedido (para la etiqueta en la lista de pedidos)
async function cargarFotosFactura() {
  try {
    let r = await SB.from('factura_foto').select('pedido_id,numero,estado,motivo,tipo_doc').in('estado', ['ESPERANDO', 'NOVEDAD']).limit(1000);
    FF.baseNueva = !r.error;   // false: la base aun sin factura_foto_documentos.sql -> solo la foto de factura de siempre
    if (r.error) r = await SB.from('factura_foto').select('pedido_id,numero,estado,motivo').in('estado', ['ESPERANDO', 'NOVEDAD']).limit(1000);   // base sin tipo_doc
    FF.porPedido = {};
    (r.data || []).forEach((x) => { const y = FF.porPedido[x.pedido_id]; if (!y || x.estado === 'NOVEDAD') FF.porPedido[x.pedido_id] = x; });
  } catch (e) { FF.porPedido = {}; }
}
function fotoFacturaBadge(p) {
  const x = p && FF.porPedido[p.id];
  if (!x || (p.factura_cufe && (x.tipo_doc || 'factura') === 'factura')) return '';
  const nov = x.estado === 'NOVEDAD', nc = x.tipo_doc === 'nota_credito';
  return '<span class="badge" style="' + (nov ? 'background:#fef3c7;color:#92400e' : 'background:#e0f2fe;color:#075985') + '" title="' + escAg(FacturaFoto.aviso(x)) + '">' +
    (nov ? '⚠️ Foto ' : '📸 Esperando ') + (nc ? 'NC ' : '') + escAg(x.numero) + '</span>';
}

// (02/12/2026) «Dame la opcion de modificar este campo, ya que algunas sedes las ponen mal en ocasiones»: el admin o el analista corrige
// el numero de una foto que esta esperando o con novedad (ej. DVDM7811720 -> FVDM7811720) y se vuelve a intentar amarrar en el momento.
// La base guarda lo que habia escrito la sede (numero_original), quien y cuando (supabase/factura_foto_corregir_numero.sql).
function ffPuedeCorregir(x) {
  return !!x && ['ESPERANDO', 'NOVEDAD'].includes(x.estado) && ['factura', 'nota_credito'].includes(x.tipo_doc || 'factura')
    && typeof perfil !== 'undefined' && perfil && (perfil.rol === 'admin' || perfil.rol === 'pagos');
}
async function ffCorregirNumero(id, pedidoId, actual) {
  const nuevo = prompt('Número del documento como sale en el papel (la sede escribió: ' + actual + '):', actual);
  if (nuevo == null) return;
  const limpio = String(nuevo).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!limpio || limpio === actual) return;
  let lanzar = false;
  try {
    const r = await SB.rpc('factura_foto_corregir_numero', { p_id: id, p_numero: limpio });
    if (r.error) throw r.error;
    const d = r.data || {};
    if (d.estado === 'AMARRADA') {
      // (03/12/2026) «al corregir el numero de factura deberia dejarme lanzar el Agente»: si quedo amarrada la FACTURA, se ofrece la orden
      // solo para este pedido (la misma de «🤖 Ingresar solo este»). Las notas credito no se ingresan solas, asi que ahi solo se avisa.
      const msg = '✅ Número corregido a ' + d.numero + '. Encontré el documento ' + (d.documento || d.numero) + ' en el banco y quedó amarrado al pedido.';
      const puedeLanzar = typeof can !== 'function' ? (perfil && perfil.rol === 'admin') : can('ingresos.iniciar');
      if ((d.tipo || 'factura') === 'factura' && typeof ingresarSoloPedido === 'function' && puedeLanzar) {
        if (confirm(msg + '\n\n🤖 ¿Lanzar el agente ahora para ingresar SOLO este pedido al ERP?')) lanzar = true;
      } else alert(msg);
    }
    else if (d.estado === 'ESPERANDO') alert('✏️ Número corregido a ' + d.numero + '. ' + (d.motivo ? d.motivo + '.' : 'Todavía no está en el banco: apenas llegue se amarra solo.'));
    else alert('✏️ Número corregido a ' + d.numero + ', pero no se pudo amarrar solo: ' + (d.motivo || 'revisar') + '.');
  } catch (e) { alert('No se pudo corregir el número: ' + (e.message || e)); return; }
  try { await pintarDocsPedido(pedidoId); } catch (e) {}
  try { if (typeof cargar === 'function') await cargar(); } catch (e) {}
  try { if (typeof cargarPedidos === 'function') { pedidosCargados = false; await cargarPedidos(); } } catch (e) {}
  if (lanzar) { try { await ingresarSoloPedido(pedidoId, true); } catch (e) { alert('No se pudo pedir la orden al agente: ' + (e.message || e)); } }
}
