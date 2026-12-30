// ============================================================
//  conciliacion-mes-pdf.js  -  PDFs de la «📆 Conciliación del mes» (DIAN vs ERP)   (30/12/2026)
//  Pedido del usuario: «cuando haga el cruce, me dé la opción de descargar en PDF lo que organizamos hoy: los listados por sede, por
//  marca, las facturas que se cruzan 100% para pasar a contabilidad y lo de los proveedores para enviarles, para que sepan qué me
//  tienen que enviar».
//   1. cmPdfSedes()        : informe por marca -> sede, con lo que hay que corregir en cada sede (faltantes, otra empresa, número errado…)
//   2. cmPdfConciliadas()  : las que cruzan 100% (número y valor) por marca -> sede, con totales, para contabilidad (+ anexo anuladas con NC)
//   3. cmPdfProveedores()  : un PDF por proveedor (en un ZIP) con lo que nos tiene que enviar: factura electrónica de lo que está en el
//                            ERP sin factura en la DIAN, y reexpedir las rechazadas por la DIAN.
//  Solo lee CM.res (el cruce ya hecho en pantalla). Usa jsPDF (index.html) y JSZip. Sin IA, no cambia nada en la base.
// ============================================================
const CMPDF_EMP = { '900838083': 'ROCOTO', '901363438': 'ARREBATAO' };

function cmPdfNuevo(titulo, sub, horizontal) {
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) throw new Error('no cargó el generador de PDF (recarga la página)');
  const pdf = new jsPDF(horizontal ? 'l' : 'p', 'mm', 'a4');
  const W = horizontal ? 297 : 210, H = horizontal ? 210 : 297, M = 10;
  const ctx = { pdf, W, H, M, y: M, titulo, sub, pag: 1 };
  cmPdfCabecera(ctx);
  return ctx;
}
// texto «seguro» para las fuentes estándar del PDF (sin emojis ni rayas largas)
const cmPdfTxt = (s) => String(s == null ? '' : s).replace(/[—–]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, '...').replace(/[^\x20-\xFF]/g, '');
const cmPdfPlata = (n) => (n == null || n === '' || isNaN(n) ? '' : '$ ' + Math.round(Number(n)).toLocaleString('es-CO'));
function cmPdfCabecera(c) {
  const p = c.pdf;
  p.setFillColor(30, 58, 138); p.rect(0, 0, c.W, 16, 'F');
  p.setTextColor(255, 255, 255); p.setFont('helvetica', 'bold'); p.setFontSize(13); p.text(cmPdfTxt(c.titulo), c.M, 10.5);
  p.setFont('helvetica', 'normal'); p.setFontSize(8); p.text(cmPdfTxt('Banco de Facturas · generado ' + new Date().toLocaleString('es-CO') + ' · pág. ' + c.pag), c.W - c.M, 10.5, { align: 'right' });
  p.setTextColor(0, 0, 0); c.y = 22;
  if (c.sub) { p.setFontSize(9); p.setTextColor(71, 85, 105); const l = p.splitTextToSize(cmPdfTxt(c.sub), c.W - 2 * c.M); p.text(l, c.M, c.y); c.y += l.length * 4 + 2; p.setTextColor(0, 0, 0); }
}
function cmPdfSalto(c, alto) { if (c.y + alto <= c.H - 12) return false; c.pdf.addPage(); c.pag++; cmPdfCabecera(c); return true; }
function cmPdfTitulo(c, txt, rgb, tam) {
  cmPdfSalto(c, 14);
  const p = c.pdf; p.setFont('helvetica', 'bold'); p.setFontSize(tam || 12); p.setTextColor(...(rgb || [15, 23, 42]));
  p.text(cmPdfTxt(txt), c.M, c.y + 4); c.y += (tam || 12) * 0.5 + 3; p.setTextColor(0, 0, 0); p.setFont('helvetica', 'normal');
}
function cmPdfParrafo(c, txt, tam) {
  const p = c.pdf; p.setFontSize(tam || 9); const l = p.splitTextToSize(cmPdfTxt(txt), c.W - 2 * c.M);
  for (const linea of l) { cmPdfSalto(c, 5); p.text(linea, c.M, c.y + 3); c.y += 4.2; }
  c.y += 1;
}
// tabla: cols = [{t:'Título', w: mm, a:'r'|'l', k: fn(fila)->texto}], filas, opc {total: [textos por col], color:[r,g,b]}
function cmPdfTabla(c, cols, filas, opc) {
  const p = c.pdf, o = opc || {}, fs = o.tam || 7.5;
  const anchoTot = cols.reduce((s, x) => s + x.w, 0), esc = (c.W - 2 * c.M) / anchoTot;
  const ws = cols.map((x) => x.w * esc);
  const encabezado = () => {
    p.setFont('helvetica', 'bold'); p.setFontSize(fs);
    const tl = cols.map((col, i) => p.splitTextToSize(cmPdfTxt(col.t), ws[i] - 2.4));
    const alto = Math.max(...tl.map((l) => l.length)) * (fs * 0.42) + 2.6;
    p.setFillColor(...(o.color || [30, 58, 138])); p.rect(c.M, c.y, c.W - 2 * c.M, alto, 'F');
    p.setTextColor(255, 255, 255);
    let x = c.M; tl.forEach((l, i) => { p.text(l, cols[i].a === 'r' ? x + ws[i] - 1.2 : x + 1.2, c.y + fs * 0.42 + 0.8, { align: cols[i].a === 'r' ? 'right' : 'left' }); x += ws[i]; });
    p.setTextColor(0, 0, 0); p.setFont('helvetica', 'normal'); c.y += alto;
  };
  cmPdfSalto(c, 14); encabezado();
  filas.forEach((f, n) => {
    p.setFontSize(fs);
    const celdas = cols.map((col, i) => p.splitTextToSize(cmPdfTxt(col.k(f)), ws[i] - 2.4));
    const alto = Math.max(...celdas.map((l) => l.length)) * (fs * 0.42) + 2;
    if (cmPdfSalto(c, alto)) encabezado();
    if (o.resaltar && o.resaltar(f)) { p.setFillColor(254, 226, 226); p.rect(c.M, c.y, c.W - 2 * c.M, alto, 'F'); }
    else if (n % 2) { p.setFillColor(248, 250, 252); p.rect(c.M, c.y, c.W - 2 * c.M, alto, 'F'); }
    let x = c.M; celdas.forEach((l, i) => { p.text(l, cols[i].a === 'r' ? x + ws[i] - 1.2 : x + 1.2, c.y + fs * 0.42 + 0.4, { align: cols[i].a === 'r' ? 'right' : 'left' }); x += ws[i]; });
    c.y += alto;
  });
  if (o.total) {
    if (cmPdfSalto(c, 7)) encabezado();
    p.setFillColor(226, 232, 240); p.rect(c.M, c.y, c.W - 2 * c.M, 6, 'F'); p.setFont('helvetica', 'bold'); p.setFontSize(fs);
    let x = c.M; o.total.forEach((t, i) => { if (t !== '' && t != null) p.text(cmPdfTxt(t), cols[i].a === 'r' ? x + ws[i] - 1.2 : x + 1.2, c.y + 4.1, { align: cols[i].a === 'r' ? 'right' : 'left' }); x += ws[i]; });
    p.setFont('helvetica', 'normal'); c.y += 6;
  }
  c.y += 4;
}
const cmPdfRgb = (hex) => { const h = String(hex || '#0f172a').replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };
const cmPdfPeriodo = () => ((CM.res && CM.res.empresas[0]) || {}).periodo || BancoUtils.hoyColombia().slice(0, 7);
function cmPdfGuardar(c, nombre) { c.pdf.save(nombre); }
// agrupa filas: marca (empresa) -> sede
function cmPdfAgrupar(filas) {
  const m = new Map();
  for (const f of filas) {
    const emp = f.empresaNombre || 'Sin empresa', sede = f.sede || '(sin sede)';
    if (!m.has(emp)) m.set(emp, new Map());
    const s = m.get(emp); if (!s.has(sede)) s.set(sede, []); s.get(sede).push(f);
  }
  return [...m.keys()].sort().map((emp) => ({ emp, sedes: [...m.get(emp).keys()].sort().map((sede) => ({ sede, filas: m.get(emp).get(sede) })) }));
}
const cmPdfFecha = (f) => (f.dian && f.dian.fecha) || (f.cc && f.cc.fecha) || (f.erp && f.erp.fecha) || '';
const cmPdfNumero = (f) => (f.dian && f.dian.numero) || (f.cc && f.cc.numero) || '';
const cmPdfProv = (f) => (f.dian && f.dian.emisor) || (f.cc && f.cc.emisor) || (f.erp && f.erp.contacto) || '';
const cmPdfValor = (f) => (f.dian ? Math.abs(f.dian.total) : f.cc ? Math.abs(f.cc.total) : null);
const cmPdfNota = (f) => {
  if (f.digitado !== undefined && f.debiaSer !== undefined) return 'En el ERP digitaron "' + (f.digitado || '(vacío)') + '"; debía ser "' + f.debiaSer + '"';
  if (f.enlace) return 'Enlazada con ' + f.enlace;
  return f.aviso || f.motivo || '';
};

// ---------------------------------------------------------------- 1. por marca y sede: lo que hay que corregir
const CMPDF_CORREGIR = ['FALTANTE', 'OTRA_EMPRESA', 'NUMERO_ERRADO', 'DIFERENCIA_VALOR', 'SIN_VALOR', 'NC_SIN_ENLAZAR', 'ERP_SIN_DIAN', 'CC_POR_INGRESAR', 'CC_SIN_WEB', 'RECHAZADA'];
function cmPdfSedes() {
  if (!CM.res) { alert('Primero haz el cruce.'); return; }
  try {
    const per = cmPdfPeriodo(), E = ConciliacionMes.ESTADOS;
    const c = cmPdfNuevo('Conciliación DIAN vs ERP - ' + per + ' - por marca y sede', 'Qué hay que corregir en cada sede. Regla doble: mismo número de factura y mismo valor en la DIAN y en el ERP. Avance: ' + CM.res.resumen._avance + ' % de las facturas de compras del mes conciliadas.', true);
    // resumen general por marca y sede (cantidad por estado)
    const ests = E.filter((e) => CMPDF_CORREGIR.includes(e.id) || e.id === 'CONCILIADA');
    const grupos = cmPdfAgrupar(CM.res.filas.filter((f) => f.estado !== 'NO_COMPRAS' && f.estado !== 'EXCLUIDO'));
    const resumen = [];
    for (const g of grupos) for (const s of g.sedes) { const r = { emp: g.emp, sede: s.sede }; ests.forEach((e) => { r[e.id] = s.filas.filter((f) => f.estado === e.id).length; }); r.tot = s.filas.length; resumen.push(r); }
    cmPdfTitulo(c, 'Resumen por marca y sede');
    const colsR = [{ t: 'Marca', w: 22, k: (r) => r.emp }, { t: 'Sede', w: 34, k: (r) => r.sede }].concat(ests.map((e) => ({ t: e.nombre, w: 17, a: 'r', k: (r) => r[e.id] || '' }))).concat([{ t: 'Docs', w: 12, a: 'r', k: (r) => r.tot }]);
    cmPdfTabla(c, colsR, resumen, { tam: 6.5, total: ['TOTAL', ''].concat(ests.map((e) => String(resumen.reduce((s, r) => s + (r[e.id] || 0), 0)))).concat([String(resumen.reduce((s, r) => s + r.tot, 0))]) });
    // detalle: marca -> sede -> estado
    const det = cmPdfAgrupar(CM.res.filas.filter((f) => CMPDF_CORREGIR.includes(f.estado)));
    if (!det.length) cmPdfParrafo(c, 'No hay nada por corregir. Todas las facturas del mes cruzan.');
    for (const g of det) {
      cmPdfTitulo(c, 'MARCA: ' + g.emp.toUpperCase(), [30, 58, 138], 14);
      for (const s of g.sedes) {
        cmPdfTitulo(c, 'Sede ' + s.sede + '  (' + s.filas.length + ' por corregir)', [15, 23, 42], 11);
        for (const e of E.filter((x) => CMPDF_CORREGIR.includes(x.id))) {
          const l = s.filas.filter((f) => f.estado === e.id); if (!l.length) continue;
          cmPdfTitulo(c, e.nombre + ' (' + l.length + ')', cmPdfRgb(e.color), 9.5);
          cmPdfParrafo(c, e.ayuda, 7.5);
          l.sort((a, b) => String(cmPdfFecha(a)).localeCompare(String(cmPdfFecha(b))));
          cmPdfTabla(c, [
            { t: 'Fecha', w: 18, k: cmPdfFecha }, { t: 'N° factura', w: 24, k: cmPdfNumero }, { t: 'Proveedor', w: 55, k: cmPdfProv },
            { t: 'NIT', w: 20, k: (f) => (f.dian && f.dian.nit) || (f.cc && f.cc.nit) || '' }, { t: 'Total DIAN', w: 22, a: 'r', k: (f) => cmPdfPlata(cmPdfValor(f)) },
            { t: 'Ingreso ERP', w: 22, k: (f) => (f.erp ? f.erp.causacion : '') }, { t: 'Neto ERP', w: 22, a: 'r', k: (f) => (f.erp ? cmPdfPlata(Math.abs(f.erp.neto)) : '') },
            { t: 'Qué hacer / nota', w: 80, k: cmPdfNota }], l, { color: cmPdfRgb(e.color),
            total: ['', '', l.length + ' doc.', '', cmPdfPlata(l.reduce((s2, f) => s2 + (cmPdfValor(f) || 0), 0)), '', cmPdfPlata(l.reduce((s2, f) => s2 + (f.erp ? Math.abs(f.erp.neto) : 0), 0)), ''] });
        }
      }
    }
    cmPdfGuardar(c, 'Conciliacion_' + per + '_por_marca_y_sede.pdf');
  } catch (e) { alert('No pude generar el PDF: ' + (e.message || e)); }
}

// ---------------------------------------------------------------- 2. conciliadas 100% para contabilidad
function cmPdfConciliadas() {
  if (!CM.res) { alert('Primero haz el cruce.'); return; }
  try {
    const per = cmPdfPeriodo();
    const ok = CM.res.filas.filter((f) => f.estado === 'CONCILIADA' || f.estado === 'MES_SIGUIENTE' || (f.estado === 'CC_INGRESADA' && !f.valorDistinto));
    const c = cmPdfNuevo('Facturas conciliadas 100% - ' + per + ' - para contabilidad', 'Documentos que cruzan en número y valor entre la DIAN (o la cuenta de cobro subida en la web) y el ERP. Ordenadas por marca y sede. Total: ' + ok.length + ' documento(s) por ' + cmPdfPlata(ok.reduce((s, f) => s + (f.erp ? Math.abs(f.erp.neto) : 0), 0)) + ' (neto ERP).', true);
    if (!ok.length) cmPdfParrafo(c, 'Ninguna factura cruza al 100% todavía.');
    const cols = [
      { t: 'Fecha', w: 18, k: cmPdfFecha }, { t: 'N° factura', w: 26, k: cmPdfNumero }, { t: 'Proveedor', w: 62, k: cmPdfProv },
      { t: 'NIT', w: 22, k: (f) => (f.dian && f.dian.nit) || (f.cc && f.cc.nit) || '' }, { t: 'Tipo', w: 18, k: (f) => (f.tipo === 'nota_credito' ? 'Nota crédito' : f.tipo === 'cuenta_cobro' ? 'Cuenta cobro' : 'Factura') },
      { t: 'Total DIAN', w: 24, a: 'r', k: (f) => cmPdfPlata(cmPdfValor(f)) }, { t: 'Ingreso ERP', w: 22, k: (f) => (f.erp ? f.erp.causacion : '') },
      { t: 'Fecha ERP', w: 18, k: (f) => (f.erp ? f.erp.fecha : '') }, { t: 'Neto ERP', w: 24, a: 'r', k: (f) => (f.erp ? cmPdfPlata(Math.abs(f.erp.neto)) : '') }];
    const tot = (l) => ['', '', l.length + ' doc.', '', '', cmPdfPlata(l.reduce((s, f) => s + (cmPdfValor(f) || 0), 0)), '', '', cmPdfPlata(l.reduce((s, f) => s + (f.erp ? Math.abs(f.erp.neto) : 0), 0))];
    const g = cmPdfAgrupar(ok);
    // resumen
    cmPdfTitulo(c, 'Resumen');
    const res = []; g.forEach((x) => x.sedes.forEach((s) => res.push({ emp: x.emp, sede: s.sede, n: s.filas.length, d: s.filas.reduce((a, f) => a + (cmPdfValor(f) || 0), 0), e: s.filas.reduce((a, f) => a + (f.erp ? Math.abs(f.erp.neto) : 0), 0) })));
    cmPdfTabla(c, [{ t: 'Marca', w: 40, k: (r) => r.emp }, { t: 'Sede', w: 60, k: (r) => r.sede }, { t: 'Documentos', w: 25, a: 'r', k: (r) => r.n }, { t: 'Total DIAN', w: 35, a: 'r', k: (r) => cmPdfPlata(r.d) }, { t: 'Neto ERP', w: 35, a: 'r', k: (r) => cmPdfPlata(r.e) }], res,
      { color: [21, 128, 61], total: ['TOTAL', '', String(ok.length), cmPdfPlata(res.reduce((a, r) => a + r.d, 0)), cmPdfPlata(res.reduce((a, r) => a + r.e, 0))] });
    for (const x of g) {
      cmPdfTitulo(c, 'MARCA: ' + x.emp.toUpperCase(), [21, 128, 61], 14);
      for (const s of x.sedes) { cmPdfTitulo(c, 'Sede ' + s.sede, [15, 23, 42], 11); s.filas.sort((a, b) => String(cmPdfFecha(a)).localeCompare(String(cmPdfFecha(b)))); cmPdfTabla(c, cols, s.filas, { color: [21, 128, 61], total: tot(s.filas) }); }
    }
    const an = CM.res.filas.filter((f) => f.estado === 'ANULADA_NC');
    if (an.length) {
      cmPdfTitulo(c, 'Anexo: facturas anuladas con nota crédito (' + an.length + ') - no son compra', [71, 85, 105], 11);
      cmPdfTabla(c, [{ t: 'Marca', w: 22, k: (f) => f.empresaNombre }, { t: 'Fecha', w: 18, k: cmPdfFecha }, { t: 'Documento', w: 26, k: cmPdfNumero }, { t: 'Tipo', w: 18, k: (f) => (f.tipo === 'nota_credito' ? 'Nota crédito' : 'Factura') },
        { t: 'Proveedor', w: 70, k: cmPdfProv }, { t: 'Total', w: 26, a: 'r', k: (f) => cmPdfPlata(cmPdfValor(f)) }, { t: 'Anulada con', w: 30, k: (f) => f.enlace || '' }], an, { color: [71, 85, 105] });
    }
    cmPdfGuardar(c, 'Conciliadas_100_' + per + '_contabilidad.pdf');
  } catch (e) { alert('No pude generar el PDF: ' + (e.message || e)); }
}

// ---------------------------------------------------------------- 3. por proveedor: lo que nos tiene que enviar
function cmPdfPendientesProveedor() {
  const items = [];
  for (const f of CM.res.filas) {
    if (f.estado === 'ERP_SIN_DIAN' && f.erp && f.tipo !== 'cuenta_cobro') items.push({ f, prov: f.erp.contacto || '', nit: '', que: 'Enviar la factura electrónica (no aparece en la DIAN a nombre de ' + f.empresaNombre + ')', doc: f.erp.suDoc || '(sin número)', fecha: f.erp.fecha, valor: Math.abs(f.erp.neto) });
    if (f.estado === 'RECHAZADA' && f.dian) items.push({ f, prov: f.dian.emisor || '', nit: f.dian.nit || '', que: 'La DIAN la rechazó: reexpedir la factura', doc: f.dian.numero, fecha: f.dian.fecha, valor: Math.abs(f.dian.total) });
  }
  const m = new Map();
  for (const it of items) {
    const k = it.nit || ConciliacionMes.normTexto(it.prov).replace(/\b(S A S|SAS|S A|LTDA)\b/g, '').replace(/[^A-Z0-9]/g, '');
    if (!m.has(k)) m.set(k, { prov: it.prov, nit: it.nit, items: [] });
    const g = m.get(k); g.items.push(it); if (!g.nit && it.nit) g.nit = it.nit;
  }
  return [...m.values()].sort((a, b) => a.prov.localeCompare(b.prov, 'es'));
}
function cmPdfCartaProveedor(g, per) {
  const c = cmPdfNuevo('Documentos pendientes por enviar - ' + per, '', false);
  cmPdfTitulo(c, 'Proveedor: ' + g.prov, [15, 23, 42], 12);
  if (g.nit) cmPdfParrafo(c, 'NIT ' + g.nit, 9);
  cmPdfParrafo(c, 'Al conciliar las compras de ' + per + ' entre lo recibido y la facturación electrónica de la DIAN, encontramos estos documentos pendientes. Por favor envíenos lo indicado en cada uno, a nombre de la razón social que aparece en la columna «Empresa».', 9.5);
  const emp = (f) => { const n = (CM.res.empresas.find((x) => x.nombre === f.empresaNombre) || {}).nit; return f.empresaNombre + (n ? ' (NIT ' + n + ')' : ''); };
  cmPdfTabla(c, [{ t: 'Empresa', w: 36, k: (it) => emp(it.f) }, { t: 'Fecha', w: 18, k: (it) => it.fecha }, { t: 'Documento', w: 24, k: (it) => it.doc },
    { t: 'Valor', w: 24, a: 'r', k: (it) => cmPdfPlata(it.valor) }, { t: 'Qué necesitamos', w: 70, k: (it) => it.que }], g.items,
  { total: ['', '', g.items.length + ' doc.', cmPdfPlata(g.items.reduce((s, it) => s + (it.valor || 0), 0)), ''] });
  cmPdfParrafo(c, 'Gracias por su ayuda. Si alguno de estos documentos ya fue enviado, por favor indíquenos el número y la fecha.', 9);
  return c;
}
async function cmPdfProveedores() {
  if (!CM.res) { alert('Primero haz el cruce.'); return; }
  try {
    const per = cmPdfPeriodo(), grupos = cmPdfPendientesProveedor();
    if (!grupos.length) { alert('Ningún proveedor tiene documentos pendientes por enviar en este cruce.'); return; }
    if (typeof JSZip === 'undefined') throw new Error('no cargó el compresor ZIP (recarga la página)');
    const z = new JSZip();
    // resumen general (para ti): todos los proveedores
    const r = cmPdfNuevo('Proveedores con documentos pendientes - ' + per, grupos.length + ' proveedor(es). Cada uno tiene su PDF en este ZIP para enviárselo.', false);
    cmPdfTabla(r, [{ t: 'Proveedor', w: 80, k: (g) => g.prov }, { t: 'NIT', w: 24, k: (g) => g.nit }, { t: 'Docs', w: 14, a: 'r', k: (g) => g.items.length }, { t: 'Valor', w: 30, a: 'r', k: (g) => cmPdfPlata(g.items.reduce((s, it) => s + (it.valor || 0), 0)) },
      { t: 'Qué', w: 60, k: (g) => [...new Set(g.items.map((it) => (/rechaz/i.test(it.que) ? 'reexpedir rechazadas' : 'enviar factura electrónica')))].join(', ') }], grupos);
    z.file('00 RESUMEN proveedores pendientes ' + per + '.pdf', r.pdf.output('blob'));
    const usados = new Set();
    for (const g of grupos) {
      let n = cmPdfTxt(g.prov).replace(/[<>:"\/\\|?*]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'PROVEEDOR';
      while (usados.has(n)) n += ' (2)'; usados.add(n);
      z.file(n + ' - pendientes ' + per + '.pdf', cmPdfCartaProveedor(g, per).pdf.output('blob'));
    }
    const blob = await z.generateAsync({ type: 'blob' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'Proveedores_pendientes_' + per + '.zip';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  } catch (e) { alert('No pude generar los PDF de proveedores: ' + (e.message || e)); }
}
