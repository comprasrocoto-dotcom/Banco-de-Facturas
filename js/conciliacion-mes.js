// ============================================================
//  conciliacion-mes.js  -  CONCILIACIÓN FISCAL DEL MES: DIAN vs ERP (Hiopos)   (02/12/2026)
//  Pedido del usuario: «revisa esta pagina (CruceDIAN Pro) y anexa algo similar al banco de facturas» -> modulo completo.
//  Logica PURA y DETERMINISTA (sin red, sin base, sin IA): los mismos archivos dan SIEMPRE el mismo resultado. Se prueba con node.
//
//  Regla de conciliacion DOBLE: numero de factura (Prefijo+Folio de la DIAN vs «Su Doc» del ERP) Y valor (Total DIAN vs Neto ERP,
//  con tolerancia). Solo con las dos la factura queda CONCILIADA.
//  Periodo: el MES mas reciente del Excel de la DIAN. Si se carga tambien el mes anterior, ese mes solo sirve de contexto
//  (los registros del ERP de este mes que son facturas del mes pasado quedan «Facturada mes anterior», sin generar faltantes viejos).
//  El ERP se toma desde el inicio del mes de contexto hasta unos dias del mes siguiente («Recibida mes siguiente»).
//  Usa BancoUtils (normAlnum, soloDigitos, tipoDian, parseTotalDian, fechaDianIso) y Conciliacion (clavesDocumento, compararProveedor).
// ============================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./banco-utils.js'), require('./conciliacion.js'));
  else root.ConciliacionMes = factory(root.BancoUtils, root.Conciliacion);
})(typeof self !== 'undefined' ? self : this, function (B, C) {
  'use strict';

  // ---------------------------------------------------------------- estados (orden = orden de las pestañas)
  const ESTADOS = [
    { id: 'CONCILIADA', nombre: 'Conciliadas', color: '#15803d', ayuda: 'Mismo número y mismo valor en la DIAN y en el ERP.' },
    { id: 'MES_SIGUIENTE', nombre: 'Recibida mes siguiente', color: '#0d9488', ayuda: 'Factura del mes que la sede registró en el ERP los primeros días del mes siguiente. Está bien.' },
    { id: 'NUMERO_ERRADO', nombre: 'Número errado', color: '#b45309', ayuda: 'Mismo proveedor y mismo valor, pero en el ERP digitaron otro número de factura (Su Doc).' },
    { id: 'DIFERENCIA_VALOR', nombre: 'Diferencia de valor', color: '#c2410c', ayuda: 'El número coincide pero el valor del ERP no es el de la DIAN.' },
    { id: 'SIN_VALOR', nombre: 'Sin valor ($0)', color: '#7c3aed', ayuda: 'Número y proveedor coinciden pero un lado quedó en cero: casi siempre una factura registrada en el ERP sin valorizar. Se corrige completando o anulando el documento en Hiopos.' },
    { id: 'ANULADA_NC', nombre: 'Anuladas con NC', color: '#475569', ayuda: 'Factura que el proveedor anuló con una nota crédito del mismo valor. No es compra.' },
    { id: 'FALTANTE', nombre: 'Faltantes en el ERP', color: '#b91c1c', ayuda: 'Factura en la DIAN que no aparece en el ERP. Hay que registrarla (o clasificarla si no es compra).' },
    { id: 'NC_SIN_ENLAZAR', nombre: 'NC sin enlazar', color: '#be123c', ayuda: 'Nota crédito de la DIAN sin documento en el ERP ni factura anulada asociada.' },
    { id: 'ERP_SIN_DIAN', nombre: 'ERP sin DIAN', color: '#9333ea', ayuda: 'Documento del ERP del mes que no tiene factura en la DIAN: número mal digitado, cuenta de cobro, factura de otro mes o no electrónica.' },
    { id: 'MES_ANTERIOR', nombre: 'Facturada mes anterior', color: '#64748b', ayuda: 'Registro del ERP de este mes cuya factura es del mes pasado (está en el reporte DIAN del mes anterior).' },
    { id: 'RECHAZADA', nombre: 'Rechazadas DIAN', color: '#991b1b', ayuda: 'La DIAN la marcó rechazada: no es soporte válido. Pedir al proveedor la reexpedición.' },
    { id: 'EXCLUIDO', nombre: 'Excluidos / no compras', color: '#6b7280', ayuda: 'Proveedores apartados del cruce (servicios, arriendos, etc.).' },
  ];
  const NOMBRE = Object.fromEntries(ESTADOS.map((e) => [e.id, e.nombre]));
  // los que necesitan trabajo (mesa «Por conciliar»)
  const POR_CONCILIAR = ['FALTANTE', 'NC_SIN_ENLAZAR', 'ERP_SIN_DIAN'];

  const norm = (h) => String(h == null ? '' : h).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
  const mesDe = (iso) => (iso ? String(iso).slice(0, 7) : '');
  function finDeMes(mes) { const [y, m] = mes.split('-').map(Number); const d = new Date(Date.UTC(y, m, 0)); return d.toISOString().slice(0, 10); }
  function sumarDias(iso, n) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function mesAnterior(mes) { const [y, m] = mes.split('-').map(Number); const d = new Date(Date.UTC(y, m - 2, 1)); return d.toISOString().slice(0, 7); }
  const num = (v) => { if (typeof v === 'number') return v; const n = B.parseTotalDian(v); return n == null ? 0 : n; };
  const redondo = (n) => Math.round(Number(n || 0) * 100) / 100;

  // ---------------------------------------------------------------- lector del Excel de la DIAN («Documentos recibidos»)
  // filas = matriz (XLSX.sheet_to_json header:1). Devuelve { docs, error, columnas }
  function leerDian(rows, archivo) {
    if (!rows || rows.length < 2) return { error: 'El archivo de la DIAN no tiene datos.' };
    let hi = -1;
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const hs = (rows[i] || []).map(norm);
      if (hs.some((h) => /cufe|cude/.test(h)) || (hs.includes('folio') && hs.includes('prefijo'))) { hi = i; break; }
    }
    if (hi < 0) return { error: 'No encontré los encabezados del reporte de la DIAN (CUFE/CUDE, Prefijo, Folio). Debe ser el Excel de «Documentos recibidos» del portal DIAN.' };
    const H = (rows[hi] || []).map(norm);
    const idx = (re) => H.findIndex((h) => re.test(h));
    const col = {
      cufe: idx(/cufe|cude/), folio: idx(/^folio$/), prefijo: idx(/^prefijo$/), tipo: idx(/^tipo( de)? documento$|^tipo$/),
      nit: idx(/nit.*emisor|^nit$/), emisor: idx(/nombre.*emisor|^emisor$/), nitReceptor: idx(/nit.*receptor/), receptor: idx(/nombre.*receptor|^receptor$/),
      fecha: idx(/fecha.*emisi/), fechaRecepcion: idx(/fecha.*recep/), total: idx(/^total$/), iva: idx(/^iva$/), estado: idx(/^estado$/),
      formaPago: idx(/forma.*pago/), medioPago: idx(/medio.*pago/), grupo: idx(/^grupo$/),
    };
    if (col.folio < 0 && col.cufe < 0) return { error: 'Al Excel de la DIAN le faltan las columnas Folio o CUFE.' };
    if (col.total < 0) return { error: 'Al Excel de la DIAN le falta la columna Total.' };
    const v = (r, i) => (i >= 0 && r[i] != null ? r[i] : '');
    const docs = [];
    for (let r = hi + 1; r < rows.length; r++) {
      const c = rows[r] || [];
      const prefijo = B.normAlnum(v(c, col.prefijo)), folio = B.normAlnum(v(c, col.folio)), cufe = B.normAlnum(v(c, col.cufe));
      if (!folio && !cufe) continue;
      const tipoTexto = String(v(c, col.tipo) || '').trim();
      const estado = String(v(c, col.estado) || '').trim();
      docs.push({
        lado: 'DIAN', archivo: archivo || '', cufe, prefijo, folio, numero: prefijo + folio, tipoTexto, tipo: B.tipoDian(tipoTexto),
        nit: B.soloDigitos(v(c, col.nit)), emisor: String(v(c, col.emisor) || '').trim(),
        nitReceptor: B.soloDigitos(v(c, col.nitReceptor)), receptor: String(v(c, col.receptor) || '').trim(),
        fecha: B.fechaDianIso(v(c, col.fecha)) || '', fechaRecepcion: B.fechaDianIso(v(c, col.fechaRecepcion)) || '',
        total: num(v(c, col.total)), iva: num(v(c, col.iva)), estado, rechazada: /rechazad/i.test(norm(estado)),
        formaPago: String(v(c, col.formaPago) || '').trim(), medioPago: String(v(c, col.medioPago) || '').trim(), grupo: String(v(c, col.grupo) || '').trim(),
      });
    }
    if (!docs.length) return { error: 'No encontré documentos en el Excel de la DIAN.' };
    return { docs, columnas: col, sinFormaPago: col.formaPago < 0, sinIva: col.iva < 0 };
  }

  // ---------------------------------------------------------------- empresa de cada documento del ERP
  // El reporte de Hiopos no trae el NIT de nuestra empresa: se deduce por la SERIE (FCRC=Rocoto, FCAR=Arrebatao) o el ALMACEN.
  // reglas: [{ nit, series:[...], almacenes:[...] }]. Primero manda la serie; si no, el almacen (contiene el texto).
  function empresaErp(d, reglas) {
    const serie = B.normAlnum(d.serie), alm = norm(d.almacen).toUpperCase();
    for (const r of reglas || []) if ((r.series || []).some((s) => B.normAlnum(s) === serie)) return r.nit;
    for (const r of reglas || []) if ((r.almacenes || []).some((a) => alm === String(a).toUpperCase() || alm.includes(String(a).toUpperCase()))) return r.nit;
    return '';
  }

  // ---------------------------------------------------------------- normaliza filas del ERP (tabla erp_documento o CSV leido)
  function prepararErp(filas) {
    return (filas || []).map((d, i) => {
      const suDoc = String(d.su_doc != null ? d.su_doc : d.suDoc || '').trim();
      return {
        lado: 'ERP', i, causacion: d.causacion || '', serie: d.serie || '', numero: d.numero || '', fecha: String(d.fecha || '').slice(0, 10),
        suDoc, claves: C.clavesDocumento(suDoc), tieneNumero: C.tieneNumero(suDoc), contacto: d.contacto || '', almacen: d.almacen || '',
        base: num(d.base), impuestos: num(d.impuestos), neto: num(d.neto), tipo: d.tipo || (num(d.neto) < 0 ? 'nota_credito' : 'factura'),
      };
    });
  }

  // ---------------------------------------------------------------- el cruce
  // entrada = { dian:[docs de leerDian], erp:[filas erp_documento], opciones }
  // opciones = { tolerancia (pesos, def 1000), tolPct (def 0.005), diasMesSiguiente (def 10), reglasEmpresa, empresas:{nit:nombre},
  //              excluidos:[{nit,nombre,motivo}], marcas:{ 'ERP:causacion' -> 'MES_ANTERIOR' } (marcas manuales del usuario) }
  function conciliar(entrada) {
    const o = Object.assign({ tolerancia: 1000, tolPct: 0.005, diasMesSiguiente: 10 }, (entrada && entrada.opciones) || {});
    const dianTodos = ((entrada && entrada.dian) || []).filter((d) => d.tipo === 'factura' || d.tipo === 'nota_credito');
    const otrosDian = ((entrada && entrada.dian) || []).filter((d) => !(d.tipo === 'factura' || d.tipo === 'nota_credito'));
    const erpTodos = prepararErp(entrada && entrada.erp);
    const tolDe = (a, b) => Math.max(o.tolerancia, Math.max(Math.abs(a), Math.abs(b)) * o.tolPct);
    const valorIgual = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) <= tolDe(a, b);
    const excluido = (d) => (o.excluidos || []).find((e) => (e.nit && B.soloDigitos(e.nit) === d.nit) || (e.nombre && C.compararProveedor(d.nit, d.emisor, e.nombre) === 'igual'));
    const provOk = (d, e) => !!C.compararProveedor(d.nit, d.emisor, e.contacto, o.aliasSet);

    // repetidos dentro del Excel (mismo CUFE o mismo NIT + numero)
    const vistos = new Set(), dian = [];
    let repetidas = 0;
    for (const d of dianTodos) { const k = d.cufe && d.cufe.length > 20 ? 'C' + d.cufe : 'N' + d.nit + '|' + d.numero; if (vistos.has(k)) { repetidas++; continue; } vistos.add(k); dian.push(d); }

    // empresas presentes (NIT receptor). Sin NIT receptor -> una sola empresa «sin NIT»
    const empresas = [...new Set(dian.map((d) => d.nitReceptor || ''))];
    const filas = [], resumenEmpresas = [], advertencias = [];

    for (const nitEmp of empresas) {
      const dE = dian.filter((d) => (d.nitReceptor || '') === nitEmp);
      const meses = [...new Set(dE.map((d) => mesDe(d.fecha)).filter(Boolean))].sort();
      if (!meses.length) continue;
      const periodo = meses[meses.length - 1];
      const contexto = meses.length > 1 ? meses[meses.length - 2] : '';
      const iniPer = periodo + '-01', finPer = finDeMes(periodo), finVentana = sumarDias(finPer, o.diasMesSiguiente);
      const iniVentana = (contexto || periodo) + '-01';
      const nombreEmp = (o.empresas && o.empresas[nitEmp]) || (dE[0] && dE[0].receptor) || (nitEmp ? 'NIT ' + nitEmp : 'Sin NIT receptor');
      // ERP de esta empresa (si hay reglas) dentro de la ventana
      const erp = erpTodos.filter((e) => (!o.reglasEmpresa || !nitEmp || empresaErp(e, o.reglasEmpresa) === nitEmp) && e.fecha >= iniVentana && e.fecha <= finVentana);
      const usado = new Set();
      const porClave = new Map();
      for (const e of erp) for (const k of e.claves.fuerte) { if (!porClave.has(k)) porClave.set(k, []); porClave.get(k).push(e); }
      const dPer = dE.filter((d) => mesDe(d.fecha) === periodo), dCtx = dE.filter((d) => contexto && mesDe(d.fecha) === contexto);
      const salida = [];
      const fila = (estado, d, e, extra) => { const f = Object.assign({ estado, empresa: nitEmp, empresaNombre: nombreEmp, periodo, tipo: (d && d.tipo) || (e && e.tipo) || '', dian: d || null, erp: e || null,
        diferencia: d && e ? redondo(Math.abs(d.total) - Math.abs(e.neto)) : null }, extra || {}); salida.push(f); return f; };
      const asignado = new Map();   // dian -> fila

      // ---- 1) por NUMERO (llave fuerte) + valor
      const porNumero = (d) => {
        const cands = []; const vistosC = new Set();
        for (const k of C.clavesDocumento(d.numero).fuerte) for (const e of porClave.get(k) || []) if (!usado.has(e.i) && !vistosC.has(e.i)) { vistosC.add(e.i); cands.push(e); }
        if (!cands.length) return null;
        const signoOk = (e) => (d.tipo === 'nota_credito' ? e.neto <= 0 : e.neto >= 0);
        const rank = (e) => (signoOk(e) ? 0 : 4) + (valorIgual(d.total, e.neto) ? 0 : 2) + (provOk(d, e) ? 0 : 1);
        cands.sort((a, b) => rank(a) - rank(b) || Math.abs(Math.abs(a.neto) - Math.abs(d.total)) - Math.abs(Math.abs(b.neto) - Math.abs(d.total)));
        const e = cands[0];
        // con el numero igual pero proveedor distinto y valor distinto no se une (es otra factura con el mismo numero)
        if (!provOk(d, e) && !valorIgual(d.total, e.neto)) return null;
        return e;
      };
      for (const grupo of [dPer, dCtx]) for (const d of grupo) {
        if (d.rechazada) continue;
        const e = porNumero(d); if (!e) continue;
        usado.add(e.i);
        const esCtx = grupo === dCtx;
        let estado;
        if (esCtx) estado = e.fecha >= iniPer ? 'MES_ANTERIOR' : '_CTX';
        else if (Math.abs(d.total) < 1 || Math.abs(e.neto) < 1) estado = 'SIN_VALOR';
        else if (!valorIgual(d.total, e.neto)) estado = 'DIFERENCIA_VALOR';
        else estado = e.fecha > finPer ? 'MES_SIGUIENTE' : 'CONCILIADA';
        asignado.set(d, fila(estado, d, e, { como: 'número' }));
      }

      // ---- 2) NUMERO ERRADO: mismo proveedor + mismo valor (o mismo numero sin prefijo + mismo valor), un unico candidato
      for (const grupo of [dPer, dCtx]) for (const d of grupo) {
        if (asignado.has(d) || d.rechazada || Math.abs(d.total) < 1) continue;
        const debil = [...C.clavesDocumento(d.numero).debil][0] || '';
        const cands = erp.filter((e) => !usado.has(e.i) && valorIgual(d.total, e.neto) && (d.tipo === 'nota_credito' ? e.neto < 0 : e.neto > 0)
          && (provOk(d, e) || (debil && e.claves.debil.has(debil))));
        if (!cands.length) continue;
        // si hay varios del mismo proveedor y valor, se prefiere el de fecha mas cercana; si dos quedan igual de cerca no se elige
        const dist = (e) => Math.abs(new Date(e.fecha) - new Date(d.fecha || e.fecha));
        cands.sort((a, b) => dist(a) - dist(b));
        if (cands.length > 1 && dist(cands[0]) === dist(cands[1]) && !(debil && cands[0].claves.debil.has(debil))) continue;
        const e = cands[0]; usado.add(e.i);
        const esCtx = grupo === dCtx;
        const estado = esCtx ? (e.fecha >= iniPer ? 'MES_ANTERIOR' : '_CTX') : 'NUMERO_ERRADO';
        asignado.set(d, fila(estado, d, e, { como: 'proveedor + valor', digitado: e.suDoc, debiaSer: d.numero }));
      }

      // ---- 3) rechazadas y excluidos (no generan faltante)
      for (const d of dPer) {
        if (asignado.has(d)) continue;
        if (d.rechazada) { asignado.set(d, fila('RECHAZADA', d, null)); continue; }
        const x = excluido(d); if (x) asignado.set(d, fila('EXCLUIDO', d, null, { motivo: x.motivo || 'Proveedor apartado del cruce' }));
      }

      // ---- 4) ANULADAS CON NC: factura sin ERP + nota credito sin ERP del mismo proveedor y mismo valor (un unico par posible)
      const facSin = dPer.filter((d) => !asignado.has(d) && d.tipo === 'factura');
      const ncSin = dE.filter((d) => !asignado.has(d) && d.tipo === 'nota_credito' && !d.rechazada && (mesDe(d.fecha) === periodo || mesDe(d.fecha) > periodo));
      const facUsada = new Set();
      for (const nc of ncSin) {
        const cands = facSin.filter((f) => !facUsada.has(f) && f.nit === nc.nit && valorIgual(f.total, nc.total) && (!f.fecha || !nc.fecha || f.fecha <= nc.fecha));
        if (cands.length !== 1) { if (cands.length > 1) nc._ambigua = cands.map((f) => f.numero); continue; }
        const f = cands[0]; facUsada.add(f);
        asignado.set(f, fila('ANULADA_NC', f, null, { enlace: nc.numero, origenEnlace: 'automático (proveedor + valor)' }));
        asignado.set(nc, fila('ANULADA_NC', nc, null, { enlace: f.numero, origenEnlace: 'automático (proveedor + valor)' }));
      }

      // ---- 5) lo que quedo de la DIAN del periodo
      for (const d of dPer) {
        if (asignado.has(d)) continue;
        if (d.tipo === 'nota_credito') fila('NC_SIN_ENLAZAR', d, null, d._ambigua ? { aviso: 'Cuadra con varias facturas del mismo valor: ' + d._ambigua.join(', ') + '. Confírmala mirando el PDF.' } : {});
        else fila('FALTANTE', d, null);
      }

      // ---- 6) lo que quedo del ERP del periodo (lo del contexto o del mes siguiente que no se unio, no cuenta)
      for (const e of erp) {
        if (usado.has(e.i) || e.fecha < iniPer || e.fecha > finPer) continue;
        const marca = o.marcas && o.marcas['ERP:' + e.causacion];
        fila(marca === 'MES_ANTERIOR' ? 'MES_ANTERIOR' : 'ERP_SIN_DIAN', null, e, marca ? { marcaManual: true } : { aviso: e.tieneNumero ? '' : 'Su Doc sin número de factura («' + (e.suDoc || 'vacío') + '»)' });
      }

      // ---- advertencias de esta empresa
      const dup = new Map();
      for (const e of erp) { if (!e.tieneNumero || e.fecha < iniPer || e.fecha > finVentana) continue; const k = [...e.claves.fuerte][0] + '|' + C.normalizarNombre(e.contacto); if (!dup.has(k)) dup.set(k, []); dup.get(k).push(e); }
      const duplicados = [...dup.values()].filter((l) => l.length > 1);
      if (duplicados.length) advertencias.push({ empresa: nombreEmp, tipo: 'DUPLICADOS_ERP', n: duplicados.length, texto: duplicados.length + ' factura(s) registradas DOS veces en el ERP (mismo Su Doc y proveedor): riesgo de doble pago.', detalle: duplicados.map((l) => l.map((e) => e.causacion + ' · ' + e.suDoc + ' · ' + e.contacto + ' · $' + e.neto).join('  /  ')) });
      const rech = dPer.filter((d) => d.rechazada).length;
      if (rech) advertencias.push({ empresa: nombreEmp, tipo: 'RECHAZADAS', n: rech, texto: rech + ' factura(s) rechazadas por la DIAN: no son soporte válido.' });
      const cred = dPer.filter((d) => /cr[eé]dito/i.test(d.formaPago)).length;
      if (cred) advertencias.push({ empresa: nombreEmp, tipo: 'CREDITO', n: cred, texto: cred + ' factura(s) a CRÉDITO en el período: deben tener acuse de recibo y recibo del bien en la DIAN (art. 616-1 E.T.).' });
      // proveedores que nunca concilian (3+ faltantes y 0 cruzadas) -> sugerir clasificarlos
      const porProv = new Map();
      for (const f of salida) if (f.dian && f.dian.nit) { const p = porProv.get(f.dian.nit) || { nit: f.dian.nit, nombre: f.dian.emisor, faltan: 0, cruzan: 0, total: 0 }; if (f.estado === 'FALTANTE') { p.faltan++; p.total += Math.abs(f.dian.total); } else if (f.erp) p.cruzan++; porProv.set(f.dian.nit, p); }
      const sugeridos = [...porProv.values()].filter((p) => p.faltan >= 3 && !p.cruzan).sort((a, b) => b.total - a.total);
      if (sugeridos.length) advertencias.push({ empresa: nombreEmp, tipo: 'SUGERENCIA', n: sugeridos.length, texto: sugeridos.length + ' proveedor(es) con 3 o más faltantes y ninguna factura cruzada (¿caja menor, servicios?): ' + sugeridos.slice(0, 6).map((p) => p.nombre + ' (' + p.faltan + ')').join(', ') + (sugeridos.length > 6 ? '…' : ''), proveedores: sugeridos });

      const validas = salida.filter((f) => f.estado !== '_CTX');
      filas.push(...validas);
      resumenEmpresas.push({ nit: nitEmp, nombre: nombreEmp, periodo, contexto, desde: iniPer, hasta: finPer, ventanaErp: [iniVentana, finVentana], nDian: dPer.length, nErp: erp.filter((e) => e.fecha >= iniPer && e.fecha <= finPer).length, erpVentana: erp.length });
    }
    return { filas, resumen: resumir(filas), empresas: resumenEmpresas, advertencias, repetidas, otrosDian: otrosDian.length };
  }

  function resumir(filas) {
    const r = {};
    for (const e of ESTADOS) r[e.id] = { n: 0, totalDian: 0, totalErp: 0 };
    for (const f of filas) { const x = r[f.estado]; if (!x) continue; x.n++; x.totalDian += f.dian ? Math.abs(f.dian.total) : 0; x.totalErp += f.erp ? Math.abs(f.erp.neto) : 0; }
    for (const k in r) { r[k].totalDian = redondo(r[k].totalDian); r[k].totalErp = redondo(r[k].totalErp); }
    const nDian = filas.filter((f) => f.dian).length, okDian = filas.filter((f) => f.dian && ['CONCILIADA', 'MES_SIGUIENTE', 'ANULADA_NC', 'EXCLUIDO'].includes(f.estado)).length;
    r._avance = nDian ? Math.round((okDian / nDian) * 1000) / 10 : 0;
    r._porConciliar = filas.filter((f) => POR_CONCILIAR.includes(f.estado)).length;
    return r;
  }

  // ---------------------------------------------------------------- filtros de la tabla
  // F = { q, desde, hasta, min, max, almacen, formaPago, conIva ('si'|'no'|''), orden ('total'|'fecha'|'') }
  function filtrar(filas, F) {
    F = F || {};
    const q = norm(F.q), min = F.min !== '' && F.min != null ? Number(F.min) : null, max = F.max !== '' && F.max != null ? Number(F.max) : null;
    const l = filas.filter((f) => {
      const fecha = (f.dian && f.dian.fecha) || (f.erp && f.erp.fecha) || '';
      const valor = f.dian ? Math.abs(f.dian.total) : f.erp ? Math.abs(f.erp.neto) : 0;
      if (F.desde && fecha < F.desde) return false;
      if (F.hasta && fecha > F.hasta) return false;
      if (min != null && valor < min) return false;
      if (max != null && valor > max) return false;
      if (F.almacen && !(f.erp && norm(f.erp.almacen) === norm(F.almacen))) return false;
      if (F.formaPago && !(f.dian && norm(f.dian.formaPago).includes(norm(F.formaPago)))) return false;
      if (F.conIva === 'si' && !(f.dian && f.dian.iva > 0)) return false;
      if (F.conIva === 'no' && !(f.dian && !(f.dian.iva > 0))) return false;
      if (q) {
        const t = norm([f.dian && f.dian.numero, f.dian && f.dian.emisor, f.dian && f.dian.nit, f.dian && f.dian.cufe, f.erp && f.erp.suDoc, f.erp && f.erp.causacion, f.erp && f.erp.contacto, f.erp && f.erp.almacen].join(' '));
        if (!q.split(/\s+/).every((p) => t.includes(p))) return false;
      }
      return true;
    });
    if (F.orden === 'total') l.sort((a, b) => (b.dian ? Math.abs(b.dian.total) : Math.abs((b.erp || {}).neto || 0)) - (a.dian ? Math.abs(a.dian.total) : Math.abs((a.erp || {}).neto || 0)));
    else if (F.orden === 'fecha') l.sort((a, b) => String((a.dian || a.erp || {}).fecha).localeCompare(String((b.dian || b.erp || {}).fecha)));
    return l;
  }

  // ---------------------------------------------------------------- filas para el Excel (una hoja por estado)
  const COLUMNAS_EXCEL = ['ESTADO', 'EMPRESA', 'TIPO', 'FECHA DIAN', 'NÚMERO DIAN', 'NIT', 'PROVEEDOR DIAN', 'TOTAL DIAN', 'IVA DIAN', 'FORMA DE PAGO', 'ESTADO DIAN',
    'CAUSACIÓN ERP', 'FECHA ERP', 'SU DOC ERP', 'CONTACTO ERP', 'ALMACÉN', 'NETO ERP', 'DIFERENCIA', 'CÓMO SE UNIÓ', 'ENLACE / NOTA', 'CUFE'];
  function filaExcel(f) {
    const d = f.dian || {}, e = f.erp || {};
    const nota = f.estado === 'NUMERO_ERRADO' ? 'En el ERP digitaron «' + (f.digitado || '') + '»; debía ser «' + (f.debiaSer || '') + '»'
      : f.enlace ? 'Enlazada con ' + f.enlace + ' (' + (f.origenEnlace || '') + ')' : (f.aviso || f.motivo || (f.marcaManual ? 'Marcada a mano como factura del mes anterior' : ''));
    return [NOMBRE[f.estado] || f.estado, f.empresaNombre || '', f.tipo === 'nota_credito' ? 'Nota crédito' : 'Factura', d.fecha || '', d.numero || '', d.nit || '', d.emisor || '',
      f.dian ? d.total : null, f.dian ? d.iva : null, d.formaPago || '', d.estado || '', e.causacion || '', e.fecha || '', e.suDoc || '', e.contacto || '', e.almacen || '',
      f.erp ? e.neto : null, f.diferencia, f.como || '', nota, d.cufe || ''];
  }

  return { ESTADOS, NOMBRE, POR_CONCILIAR, leerDian, prepararErp, empresaErp, conciliar, resumir, filtrar, COLUMNAS_EXCEL, filaExcel, finDeMes, mesAnterior };
});
