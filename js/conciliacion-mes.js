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
    // (30/12/2026) «en la conciliacion me salen pendientes facturas que ya estan ingresadas»: facturadas a una empresa (NIT receptor)
    // e ingresadas en el ERP con la serie de la OTRA (ej. factura a Rocoto ingresada como FCAR). No es faltante: hay que corregirla.
    { id: 'OTRA_EMPRESA', nombre: 'Ingresada en la otra empresa', color: '#0e7490', ayuda: 'La factura está en el ERP, pero con la serie de la otra empresa (facturada a Rocoto e ingresada en Arrebatao, o al revés). Corregir: o el proveedor refactura a la razón social correcta o se mueve el ingreso.' },
    { id: 'FALTANTE', nombre: 'Faltantes en el ERP', color: '#b91c1c', ayuda: 'Factura en la DIAN que no aparece en el ERP. Hay que registrarla (o clasificarla si no es compra).' },
    { id: 'NC_SIN_ENLAZAR', nombre: 'NC sin enlazar', color: '#be123c', ayuda: 'Nota crédito de la DIAN sin documento en el ERP ni factura anulada asociada.' },
    { id: 'ERP_SIN_DIAN', nombre: 'ERP sin DIAN', color: '#9333ea', ayuda: 'Documento del ERP del mes que no tiene factura en la DIAN ni cuenta de cobro en la web: número mal digitado, factura de otro mes o no electrónica.' },
    // (02/12/2026) cuentas de cobro: se validan contra las que la sede subio a la web (facturas tipo cuenta_cobro), por numero + valor
    { id: 'CC_INGRESADA', nombre: 'Cuentas de cobro ingresadas', color: '#0369a1', ayuda: 'Cuenta de cobro subida en la web que ya está en el ERP (mismo número y valor).' },
    { id: 'CC_POR_INGRESAR', nombre: 'Cuentas de cobro por ingresar', color: '#be185d', ayuda: 'Cuenta de cobro subida en la web que todavía no está en el ERP.' },
    { id: 'CC_SIN_WEB', nombre: 'Cuenta de cobro sin soporte web', color: '#a21caf', ayuda: 'Documento del ERP de un proveedor de cuentas de cobro que no tiene la cuenta subida en la web (falta la foto/soporte).' },
    { id: 'MES_ANTERIOR', nombre: 'Facturada mes anterior', color: '#64748b', ayuda: 'Registro del ERP de este mes cuya factura es del mes pasado (está en el reporte DIAN del mes anterior).' },
    { id: 'RECHAZADA', nombre: 'Rechazadas DIAN', color: '#991b1b', ayuda: 'La DIAN la marcó rechazada: no es soporte válido. Pedir al proveedor la reexpedición.' },
    { id: 'EXCLUIDO', nombre: 'Excluidos / no compras', color: '#6b7280', ayuda: 'Proveedores apartados del cruce (servicios, arriendos, etc.).' },
    // (02/12/2026) solo cuentan los proveedores que se manejan en el banco para ingresar al ERP (insumos, empaque, aseo, menaje):
    // los de la lista de proveedores de pedidos, o los que tienen algun documento en el ERP. Lo demas (servicios, arriendos...) se aparta aqui.
    { id: 'NO_COMPRAS', nombre: 'No es de compras (servicios)', color: '#9ca3af', ayuda: 'Proveedor que no está en la lista de proveedores del banco (pedidos) ni tiene documentos en el ERP: servicios, arriendos, software, etc. No cuenta como faltante.' },
  ];
  const NOMBRE = Object.fromEntries(ESTADOS.map((e) => [e.id, e.nombre]));
  // los que necesitan trabajo (mesa «Por conciliar»)
  const POR_CONCILIAR = ['FALTANTE', 'OTRA_EMPRESA', 'NC_SIN_ENLAZAR', 'ERP_SIN_DIAN', 'CC_POR_INGRESAR', 'CC_SIN_WEB'];
  // sin tildes, mayusculas y espacios simples (para comparar almacenes del ERP con la tabla sede_almacen)
  const normTexto = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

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
  // (02/12/2026) empresa segun SOLO el almacen (para avisar cuando la serie dice otra empresa: ej. FCAR en ROCOTO LAURELES)
  function empresaPorAlmacen(d, reglas) {
    const alm = norm(d.almacen).toUpperCase();
    for (const r of reglas || []) if ((r.almacenes || []).some((a) => alm === String(a).toUpperCase() || alm.includes(String(a).toUpperCase()))) return r.nit;
    return '';
  }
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
        // (02/12/2026) BRUTO = base + impuestos: el TOTAL de la DIAN es ANTES de retenciones; el NETO del ERP ya las descuenta (ej. 2,5 % de
        // retencion en la fuente: DIAN 5.460.000 / ERP neto 5.323.500). Se compara la DIAN contra el neto O contra el bruto.
        bruto: num(d.base) ? redondo(num(d.base) + num(d.impuestos)) : null,
      };
    });
  }

  // ---------------------------------------------------------------- el cruce
  // entrada = { dian:[docs de leerDian], erp:[filas erp_documento], opciones }
  // opciones = { tolerancia (pesos, def 1000), tolPct (def 0.005), diasMesSiguiente (def 10), reglasEmpresa, empresas:{nit:nombre},
  //              excluidos:[{nit,nombre,motivo}], marcas:{ 'ERP:causacion' -> 'MES_ANTERIOR' } (marcas manuales del usuario),
  //              (02/12/2026) comprasNits:[nit...]  proveedores que se manejan en el banco (lista de proveedores de pedidos). Si viene, la
  //                           factura DIAN de un proveedor que no esta en la lista y no tiene NINGUN documento en el ERP queda NO_COMPRAS.
  //              cuentasCobro:[{numero, emisor, nit, total, fecha, sedeId, empresa(nit receptor)}]  cuentas de cobro subidas en la web
  //              sedes:{ id: {nombre, direccion} }, almacenSede:{ 'ALMACEN SIN TILDES': id }, sedePorCufe:{ cufe(minusculas): id } }
  function conciliar(entrada) {
    const o = Object.assign({ tolerancia: 1000, tolPct: 0.005, diasMesSiguiente: 10 }, (entrada && entrada.opciones) || {});
    const dianTodos = ((entrada && entrada.dian) || []).filter((d) => d.tipo === 'factura' || d.tipo === 'nota_credito');
    const otrosDian = ((entrada && entrada.dian) || []).filter((d) => !(d.tipo === 'factura' || d.tipo === 'nota_credito'));
    const erpTodos = prepararErp(entrada && entrada.erp);
    const tolDe = (a, b) => Math.max(o.tolerancia, Math.max(Math.abs(a), Math.abs(b)) * o.tolPct);
    const valorIgual = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) <= tolDe(a, b);
    const excluido = (d) => (o.excluidos || []).find((e) => (e.nit && B.soloDigitos(e.nit) === d.nit) || (e.nombre && C.compararProveedor(d.nit, d.emisor, e.nombre) === 'igual'));
    const provOk = (d, e) => !!C.compararProveedor(d.nit, d.emisor, e.contacto, o.aliasSet);
    // valor DIAN (o de la web) vs ERP: igual al NETO o al BRUTO (base + impuestos, antes de retenciones)
    const valorErp = (tot, e) => valorIgual(tot, e.neto) || (e.bruto != null && valorIgual(tot, e.bruto));
    const difErp = (tot, e) => { const a = redondo(Math.abs(tot) - Math.abs(e.neto)); if (e.bruto == null) return a; const b = redondo(Math.abs(tot) - Math.abs(e.bruto)); return Math.abs(b) < Math.abs(a) ? b : a; };
    const notaRetencion = (tot, e) => (!valorIgual(tot, e.neto) && e.bruto != null && valorIgual(tot, e.bruto)
      ? 'El total DIAN es igual a base + impuestos del ERP; el neto del ERP descuenta $' + Math.round(Math.abs(e.bruto) - Math.abs(e.neto)) + ' de retenciones' : '');
    // ¿el Su Doc trae OTRO numero de factura (3 o mas digitos seguidos)? «7247» si; «FACTURA NOV 24» o «FACT 11 NOVIEMBRE» no (no trae numero)
    const pareceNumero = (txt) => /\d{3,}/.test(String(txt || ''));
    // ¿proveedor de compras? (lista de proveedores del banco, o con algun documento en el ERP, de cualquier fecha)
    // el NIT puede venir con digito de verificacion ("900123456-7"): se guarda con y sin el
    const comprasNits = Array.isArray(o.comprasNits) ? new Set(o.comprasNits.flatMap((n) => [B.soloDigitos(n), B.soloDigitos(String(n || '').split('-')[0])]).filter(Boolean)) : null;
    const cacheCompras = new Map();
    const esDeCompras = (d) => {
      if (!comprasNits || comprasNits.has(d.nit)) return true;
      if (!cacheCompras.has(d.nit)) cacheCompras.set(d.nit, erpTodos.some((e) => provOk(d, e)));
      return cacheCompras.get(d.nit);
    };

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
        diferencia: d && e ? difErp(d.total, e) : null }, extra || {}); salida.push(f); return f; };
      const asignado = new Map();   // dian -> fila

      // ---- 1) por NUMERO (llave fuerte) + valor
      const porNumero = (d) => {
        const cands = []; const vistosC = new Set();
        for (const k of C.clavesDocumento(d.numero).fuerte) for (const e of porClave.get(k) || []) if (!usado.has(e.i) && !vistosC.has(e.i)) { vistosC.add(e.i); cands.push(e); }
        if (!cands.length) return null;
        const signoOk = (e) => (d.tipo === 'nota_credito' ? e.neto <= 0 : e.neto >= 0);
        const rank = (e) => (signoOk(e) ? 0 : 4) + (valorErp(d.total, e) ? 0 : 2) + (provOk(d, e) ? 0 : 1);
        cands.sort((a, b) => rank(a) - rank(b) || Math.abs(Math.abs(a.neto) - Math.abs(d.total)) - Math.abs(Math.abs(b.neto) - Math.abs(d.total)));
        const e = cands[0];
        // con el numero igual pero proveedor distinto y valor distinto no se une (es otra factura con el mismo numero)
        if (!provOk(d, e) && !valorErp(d.total, e)) return null;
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
        else if (!valorErp(d.total, e)) estado = 'DIFERENCIA_VALOR';
        else estado = e.fecha > finPer ? 'MES_SIGUIENTE' : 'CONCILIADA';
        asignado.set(d, fila(estado, d, e, { como: 'número', aviso: notaRetencion(d.total, e) }));
      }

      // ---- 2) NUMERO ERRADO: mismo proveedor + mismo valor (o mismo numero sin prefijo + mismo valor), un unico candidato
      for (const grupo of [dPer, dCtx]) for (const d of grupo) {
        if (asignado.has(d) || d.rechazada || Math.abs(d.total) < 1) continue;
        const debil = [...C.clavesDocumento(d.numero).debil][0] || '';
        const cands = erp.filter((e) => !usado.has(e.i) && valorErp(d.total, e) && (d.tipo === 'nota_credito' ? e.neto < 0 : e.neto > 0)
          && (provOk(d, e) || (debil && e.claves.debil.has(debil))));
        if (!cands.length) continue;
        // si hay varios del mismo proveedor y valor, se prefiere el de fecha mas cercana; si dos quedan igual de cerca no se elige
        const dist = (e) => Math.abs(new Date(e.fecha) - new Date(d.fecha || e.fecha));
        cands.sort((a, b) => dist(a) - dist(b));
        if (cands.length > 1 && dist(cands[0]) === dist(cands[1]) && !(debil && cands[0].claves.debil.has(debil))) continue;
        const e = cands[0]; usado.add(e.i);
        const esCtx = grupo === dCtx;
        // (02/12/2026) se valida antes de llamarlo error: si el Su Doc NO trae otro numero (ej. «FACTURA NOV 24») y el proveedor, el valor
        // y la fecha (hasta 5 dias) coinciden, es la MISMA factura -> Conciliada (con un aviso para poner el numero en Hiopos).
        // Solo es «Numero errado» cuando en el ERP digitaron OTRO numero (ej. 7247 en vez de 7274).
        const mismaSinNumero = !pareceNumero(e.suDoc) && provOk(d, e) && dist(e) <= 5 * 86400000;
        const ret = notaRetencion(d.total, e);
        let estado, extra;
        if (esCtx) { estado = e.fecha >= iniPer ? 'MES_ANTERIOR' : '_CTX'; extra = { como: 'proveedor + valor', digitado: e.suDoc, debiaSer: d.numero }; }
        else if (mismaSinNumero) { estado = e.fecha > finPer ? 'MES_SIGUIENTE' : 'CONCILIADA'; extra = { como: 'proveedor + valor + fecha', suDocSinNumero: true,
          aviso: ['El Su Doc del ERP no trae el número de la factura («' + (e.suDoc || 'vacío') + '»): se validó por proveedor, valor y fecha. Conviene poner ' + d.numero + ' en Hiopos', ret].filter(Boolean).join(' · ') }; }
        else { estado = 'NUMERO_ERRADO'; extra = { como: 'proveedor + valor', digitado: e.suDoc, debiaSer: d.numero, aviso: ret }; }
        asignado.set(d, fila(estado, d, e, extra));
      }

      // ---- 3) no es de compras, rechazadas y excluidos (no generan faltante)
      for (const d of dE) {
        if (asignado.has(d) || esDeCompras(d)) continue;
        if (mesDe(d.fecha) === periodo) asignado.set(d, fila('NO_COMPRAS', d, null));
        else asignado.set(d, { estado: '_CTX' });   // NC de otro mes de un proveedor de servicios: no se usa para anular
      }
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

      // ---- 5b) CUENTAS DE COBRO subidas en la web vs ERP (lo que quedo del ERP, sin facturas DIAN). Se une por:
      //   numero (llave fuerte) con valor igual o mismo proveedor; numero sin prefijo con valor igual; o mismo proveedor + valor (unico).
      //   El nombre del ERP puede ser otro (ej. la web dice el negocio y el ERP la persona), por eso el numero + valor manda.
      const enVentana = (x) => x && x >= iniVentana && x <= finVentana, enPer = (x) => x && x >= iniPer && x <= finPer;
      const cuentas = (o.cuentasCobro || []).filter((c) => (!nitEmp || !c.empresa || c.empresa === nitEmp) && enVentana(c.fecha))
        .map((c) => Object.assign({}, c, { total: num(c.total), nit: B.soloDigitos(c.nit), claves: C.clavesDocumento(c.numero) }))
        .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.numero).localeCompare(String(b.numero)));
      const contactosCc = new Set();   // contactos del ERP que son de proveedores de cuentas de cobro
      const vistasCc = new Map();      // duplicadas en la web: mismo proveedor + numero sin prefijo + valor
      const aliasCc = new Map();       // proveedor de la web -> contactos del ERP con que se unio (la web puede decir el negocio y el ERP la persona)
      const provKey = (c) => c.nit || C.normalizarNombre(c.emisor);
      const dias = (c, x) => Math.abs(new Date(x.fecha) - new Date(c.fecha || x.fecha)) / 86400000;
      const unir = (c, pasada) => {
        const provC = (e) => !!C.compararProveedor(c.nit, c.emisor, e.contacto, o.aliasSet) || (pasada === 2 && (aliasCc.get(provKey(c)) || new Set()).has(C.normalizarNombre(e.contacto)));
        const fuerte = (e) => [...c.claves.fuerte].some((k) => e.claves.fuerte.has(k));
        const debil = [...c.claves.debil][0] || '';
        const libres = erp.filter((e) => !usado.has(e.i) && e.neto > 0);
        let l = libres.filter((x) => fuerte(x) && (valorErp(c.total, x) || provC(x)));
        if (l.length) { l.sort((x, y) => (valorErp(c.total, y) ? 1 : 0) - (valorErp(c.total, x) ? 1 : 0)); return [l[0], 'número']; }
        if (debil) {
          l = libres.filter((x) => x.claves.debil.has(debil) && valorErp(c.total, x)); if (l.length === 1) return [l[0], 'número sin prefijo + valor'];
          if (pasada === 2) { l = libres.filter((x) => x.claves.debil.has(debil) && provC(x)); if (l.length === 1) return [l[0], 'número sin prefijo + proveedor']; }
        }
        l = libres.filter((x) => provC(x) && valorErp(c.total, x) && dias(c, x) <= 7).sort((x, y) => dias(c, x) - dias(c, y));
        if (l.length === 1 || (l.length > 1 && dias(c, l[0]) < dias(c, l[1]))) return [l[0], 'proveedor + valor'];
        return null;
      };
      const unidas = new Map();   // cuenta -> [erp, como]
      for (const pasada of [1, 2]) for (const c of cuentas) {
        if (unidas.has(c)) continue;
        const u = unir(c, pasada); if (!u) continue;
        unidas.set(c, u); usado.add(u[0].i); contactosCc.add(C.normalizarNombre(u[0].contacto));
        if (!aliasCc.has(provKey(c))) aliasCc.set(provKey(c), new Set()); aliasCc.get(provKey(c)).add(C.normalizarNombre(u[0].contacto));
      }
      for (const c of cuentas) {
        const debil = [...c.claves.debil][0] || '';
        const dupK = provKey(c) + '|' + debil + '|' + Math.round(c.total);
        const dupDe = debil ? vistasCc.get(dupK) : null; if (debil && !dupDe) vistasCc.set(dupK, c);
        const aviso = dupDe ? 'Posible cuenta repetida en la web: igual a la N° ' + dupDe.numero + ' del ' + dupDe.fecha : '';
        const u = unidas.get(c);
        if (u) {
          const [e, como] = u;
          if (!enPer(c.fecha) && !enPer(e.fecha)) continue;   // de otro mes: no cuenta
          const dif = difErp(c.total, e), numDistinto = !/^número/.test(como) || como === 'número sin prefijo + proveedor';
          fila('CC_INGRESADA', null, e, { tipo: 'cuenta_cobro', cc: c, como, diferencia: dif, valorDistinto: !valorErp(c.total, e),
            digitado: numDistinto ? e.suDoc : undefined, debiaSer: numDistinto ? c.numero : undefined,
            aviso: [!valorErp(c.total, e) ? 'Valor distinto: web ' + Math.round(c.total) + ' / ERP ' + Math.round(e.neto) : '', aviso].filter(Boolean).join(' · ') });
        } else if (enPer(c.fecha)) fila('CC_POR_INGRESAR', null, null, { tipo: 'cuenta_cobro', cc: c, aviso });
      }
      const esProvCc = (e) => Array.isArray(o.cuentasCobro) && (contactosCc.has(C.normalizarNombre(e.contacto)) || /^CC\d/.test(B.normAlnum(e.suDoc))
        || cuentas.some((c) => C.compararProveedor(c.nit, c.emisor, e.contacto, o.aliasSet)));

      // ---- 6) lo que quedo del ERP del periodo (lo del contexto o del mes siguiente que no se unio, no cuenta)
      for (const e of erp) {
        if (usado.has(e.i) || e.fecha < iniPer || e.fecha > finPer) continue;
        const marca = o.marcas && o.marcas['ERP:' + e.causacion];
        if (!marca && esProvCc(e)) { fila('CC_SIN_WEB', null, e, { tipo: 'cuenta_cobro', aviso: 'Proveedor de cuentas de cobro: no encontré la cuenta N° «' + (e.suDoc || 'vacío') + '» subida en la web' }); continue; }
        fila(marca === 'MES_ANTERIOR' ? 'MES_ANTERIOR' : 'ERP_SIN_DIAN', null, e, marca ? { marcaManual: true } : { aviso: e.tieneNumero ? '' : 'Su Doc sin número de factura («' + (e.suDoc || 'vacío') + '»)' });
      }

      // ---- sede de cada fila: almacen del ERP -> sede; si no hay ERP, la sede asignada en el banco (por CUFE) o la de la cuenta de cobro
      for (const f of salida) {
        let id = null;
        if (f.erp && o.almacenSede) id = o.almacenSede[normTexto(f.erp.almacen)];
        if (id == null && f.dian && o.sedePorCufe) id = o.sedePorCufe[String(f.dian.cufe || '').toLowerCase()];
        if (id == null && f.cc && f.cc.sedeId != null) id = f.cc.sedeId;
        const s = id != null && o.sedes ? o.sedes[id] : null;
        f.sedeId = id == null ? null : id;
        f.sede = s ? s.nombre : (f.erp && f.erp.almacen) || '';
        f.sedeDireccion = s ? s.direccion || '' : '';
      }

      // ---- advertencias de esta empresa
      const dup = new Map();
      for (const e of erp) { if (!e.tieneNumero || e.fecha < iniPer || e.fecha > finVentana) continue; const k = [...e.claves.fuerte][0] + '|' + C.normalizarNombre(e.contacto); if (!dup.has(k)) dup.set(k, []); dup.get(k).push(e); }
      const duplicados = [...dup.values()].filter((l) => l.length > 1);
      if (duplicados.length) advertencias.push({ empresa: nombreEmp, tipo: 'DUPLICADOS_ERP', n: duplicados.length, texto: duplicados.length + ' factura(s) registradas DOS veces en el ERP (mismo Su Doc y proveedor): riesgo de doble pago.', detalle: duplicados.map((l) => l.map((e) => e.causacion + ' · ' + e.suDoc + ' · ' + e.contacto + ' · $' + e.neto).join('  /  ')) });
      if (o.reglasEmpresa && nitEmp) {
        const otraSerie = erpTodos.filter((e) => e.fecha >= iniPer && e.fecha <= finPer && empresaPorAlmacen(e, o.reglasEmpresa) === nitEmp && empresaErp(e, o.reglasEmpresa) !== nitEmp);
        if (otraSerie.length) advertencias.push({ empresa: nombreEmp, tipo: 'SERIE_OTRA_EMPRESA', n: otraSerie.length, texto: otraSerie.length + ' documento(s) del ERP en un almacén de ' + nombreEmp + ' pero con la serie de otra empresa (no se cruzaron aquí): revisa si se ingresaron con la serie equivocada.', detalle: otraSerie.map((e) => e.causacion + ' · ' + e.almacen + ' · ' + e.suDoc + ' · ' + e.contacto + ' · $' + e.neto) });
      }
      const sinNum = salida.filter((f) => f.suDocSinNumero && f.estado !== '_CTX');
      if (sinNum.length) advertencias.push({ empresa: nombreEmp, tipo: 'SU_DOC_SIN_NUMERO', n: sinNum.length, texto: sinNum.length + ' factura(s) conciliadas por proveedor, valor y fecha porque el Su Doc del ERP no trae el número de la factura: conviene corregirlo en Hiopos.', detalle: sinNum.map((f) => f.erp.causacion + ' · Su Doc «' + f.erp.suDoc + '» → ' + f.dian.numero + ' · ' + f.dian.emisor) });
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
    // ---- (30/12/2026) INGRESADA EN LA OTRA EMPRESA: un faltante de una empresa cuyo numero (llave fuerte) esta como «ERP sin DIAN» en
    // OTRA empresa, del mismo proveedor o por el mismo valor. Las dos filas pasan a OTRA_EMPRESA y quedan enlazadas.
    const erpLibres = filas.filter((f) => f.estado === 'ERP_SIN_DIAN' && f.erp);
    for (const f of filas) {
      if (f.estado !== 'FALTANTE' || !f.dian) continue;
      const claves = C.clavesDocumento(f.dian.numero).fuerte;
      const cands = erpLibres.filter((g) => g.estado === 'ERP_SIN_DIAN' && g.empresa !== f.empresa && [...claves].some((k) => g.erp.claves.fuerte.has(k))
        && (provOk(f.dian, g.erp) || valorErp(f.dian.total, g.erp)));
      if (!cands.length) continue;
      cands.sort((a, b) => (valorErp(f.dian.total, b.erp) ? 1 : 0) - (valorErp(f.dian.total, a.erp) ? 1 : 0));
      const g = cands[0];
      f.estado = 'OTRA_EMPRESA'; f.erp = g.erp; f.diferencia = difErp(f.dian.total, g.erp); f.como = 'número (otra empresa)';
      f.aviso = 'Facturada a ' + f.empresaNombre + ' e ingresada en ' + g.empresaNombre + ' como ' + g.erp.causacion;
      f.empresaIngreso = g.empresaNombre;
      if (!f.sede && g.sede) { f.sede = g.sede; f.sedeId = g.sedeId; f.sedeDireccion = g.sedeDireccion; }
      g.estado = 'OTRA_EMPRESA'; g.dian = f.dian; g.diferencia = f.diferencia; g.como = f.como; g.empresaFactura = f.empresaNombre;
      g.aviso = 'Ingresada en ' + g.empresaNombre + ' pero la factura ' + f.dian.numero + ' está a nombre de ' + f.empresaNombre;
      g._duplicadoDe = f;   // la misma factura vista desde la otra empresa: no se cuenta dos veces
    }
    const filasFin = filas.filter((f) => !f._duplicadoDe);
    return { filas: filasFin, resumen: resumir(filasFin), empresas: resumenEmpresas, advertencias, repetidas, otrosDian: otrosDian.length };
  }

  function resumir(filas) {
    const r = {};
    for (const e of ESTADOS) r[e.id] = { n: 0, totalDian: 0, totalErp: 0 };
    // totalDian = valor del soporte (factura DIAN o, en las cuentas de cobro, el valor subido en la web)
    for (const f of filas) { const x = r[f.estado]; if (!x) continue; x.n++; x.totalDian += f.dian ? Math.abs(f.dian.total) : f.cc ? Math.abs(f.cc.total) : 0; x.totalErp += f.erp ? Math.abs(f.erp.neto) : 0; }
    for (const k in r) { r[k].totalDian = redondo(r[k].totalDian); r[k].totalErp = redondo(r[k].totalErp); }
    // el avance es sobre las facturas DIAN de COMPRAS (las de servicios no cuentan)
    const deCompras = filas.filter((f) => f.dian && f.estado !== 'NO_COMPRAS');
    const nDian = deCompras.length, okDian = deCompras.filter((f) => ['CONCILIADA', 'MES_SIGUIENTE', 'ANULADA_NC', 'EXCLUIDO'].includes(f.estado)).length;
    r._avance = nDian ? Math.round((okDian / nDian) * 1000) / 10 : 0;
    r._porConciliar = filas.filter((f) => POR_CONCILIAR.includes(f.estado)).length;
    // etiqueta de cuentas de cobro: las subidas en la web (ingresadas + por ingresar) y las del ERP sin soporte en la web
    const ing = r.CC_INGRESADA, por = r.CC_POR_INGRESAR, sin = r.CC_SIN_WEB;
    r._cuentas = { n: ing.n + por.n, total: redondo(ing.totalDian + por.totalDian), ingresadas: ing.n, totalIngresadas: ing.totalDian,
      porIngresar: por.n, totalPorIngresar: por.totalDian, sinWeb: sin.n, totalSinWeb: sin.totalErp,
      conDiferencia: filas.filter((f) => f.estado === 'CC_INGRESADA' && f.valorDistinto).length };
    return r;
  }

  // ---------------------------------------------------------------- filtros de la tabla
  // F = { q, desde, hasta, min, max, almacen, sede, formaPago, conIva ('si'|'no'|''), orden ('total'|'fecha'|'') }
  function filtrar(filas, F) {
    F = F || {};
    const q = norm(F.q), min = F.min !== '' && F.min != null ? Number(F.min) : null, max = F.max !== '' && F.max != null ? Number(F.max) : null;
    const l = filas.filter((f) => {
      const fecha = (f.dian && f.dian.fecha) || (f.cc && f.cc.fecha) || (f.erp && f.erp.fecha) || '';
      const valor = f.dian ? Math.abs(f.dian.total) : f.cc ? Math.abs(f.cc.total) : f.erp ? Math.abs(f.erp.neto) : 0;
      if (F.desde && fecha < F.desde) return false;
      if (F.hasta && fecha > F.hasta) return false;
      if (min != null && valor < min) return false;
      if (max != null && valor > max) return false;
      if (F.almacen && !(f.erp && norm(f.erp.almacen) === norm(F.almacen))) return false;
      if (F.sede && norm(f.sede) !== norm(F.sede)) return false;
      if (F.formaPago && !(f.dian && norm(f.dian.formaPago).includes(norm(F.formaPago)))) return false;
      if (F.conIva === 'si' && !(f.dian && f.dian.iva > 0)) return false;
      if (F.conIva === 'no' && !(f.dian && !(f.dian.iva > 0))) return false;
      if (q) {
        const t = norm([f.dian && f.dian.numero, f.dian && f.dian.emisor, f.dian && f.dian.nit, f.dian && f.dian.cufe, f.erp && f.erp.suDoc, f.erp && f.erp.causacion, f.erp && f.erp.contacto, f.erp && f.erp.almacen, f.sede, f.cc && f.cc.numero, f.cc && f.cc.emisor].join(' '));
        if (!q.split(/\s+/).every((p) => t.includes(p))) return false;
      }
      return true;
    });
    const val = (f) => (f.dian ? Math.abs(f.dian.total) : f.cc ? Math.abs(f.cc.total) : Math.abs((f.erp || {}).neto || 0));
    if (F.orden === 'total') l.sort((a, b) => val(b) - val(a));
    else if (F.orden === 'fecha') l.sort((a, b) => String((a.dian || a.cc || a.erp || {}).fecha).localeCompare(String((b.dian || b.cc || b.erp || {}).fecha)));
    return l;
  }

  // ---------------------------------------------------------------- filas para el Excel (una hoja por estado)
  const COLUMNAS_EXCEL = ['ESTADO', 'EMPRESA', 'SEDE', 'DIRECCIÓN SEDE', 'TIPO', 'FECHA DIAN', 'NÚMERO DIAN', 'NIT', 'PROVEEDOR DIAN', 'TOTAL DIAN', 'IVA DIAN', 'FORMA DE PAGO', 'ESTADO DIAN',
    'CUENTA DE COBRO (WEB)', 'FECHA CUENTA WEB', 'PROVEEDOR CUENTA WEB', 'TOTAL CUENTA WEB',
    'CAUSACIÓN ERP', 'FECHA ERP', 'SU DOC ERP', 'CONTACTO ERP', 'ALMACÉN', 'NETO ERP', 'DIFERENCIA', 'CÓMO SE UNIÓ', 'ENLACE / NOTA', 'CUFE'];
  const TIPO_TEXTO = { nota_credito: 'Nota crédito', cuenta_cobro: 'Cuenta de cobro' };
  function filaExcel(f) {
    const d = f.dian || {}, e = f.erp || {}, c = f.cc || {};
    const nota = (f.estado === 'NUMERO_ERRADO' || f.digitado !== undefined && f.debiaSer !== undefined) ? 'En el ERP digitaron «' + (f.digitado || '') + '»; debía ser «' + (f.debiaSer || '') + '»' + (f.aviso ? ' · ' + f.aviso : '')
      : f.enlace ? 'Enlazada con ' + f.enlace + ' (' + (f.origenEnlace || '') + ')' : (f.aviso || f.motivo || (f.marcaManual ? 'Marcada a mano como factura del mes anterior' : ''));
    return [NOMBRE[f.estado] || f.estado, f.empresaNombre || '', f.sede || '', f.sedeDireccion || '', TIPO_TEXTO[f.tipo] || 'Factura', d.fecha || '', d.numero || '', d.nit || '', d.emisor || '',
      f.dian ? d.total : null, f.dian ? d.iva : null, d.formaPago || '', d.estado || '',
      c.numero || '', c.fecha || '', c.emisor || '', f.cc ? c.total : null,
      e.causacion || '', e.fecha || '', e.suDoc || '', e.contacto || '', e.almacen || '',
      f.erp ? e.neto : null, f.diferencia, f.como || '', nota, d.cufe || ''];
  }

  return { ESTADOS, NOMBRE, POR_CONCILIAR, normTexto, leerDian, prepararErp, empresaErp, conciliar, resumir, filtrar, COLUMNAS_EXCEL, filaExcel, finDeMes, mesAnterior };
});
