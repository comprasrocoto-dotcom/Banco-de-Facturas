// ============================================================
//  exportar-ui.js  -  BOTONES "⬇ Excel" y "⬇ CSV" EN TODOS LOS MODULOS  (26/09/2026)
//  Cada pantalla guarda en EXPORTAR.actual[clave] la lista que esta mostrando (ya con filtros y busqueda) y aqui se define que columnas lleva cada una.
//  Usa las globales de index.html: $, SB, sedes, perfil, adminMarcas, adminVinc, adminCat, USR, BancoUtils, XLSX. Logica pura: js/exportar.js.
// ============================================================
const EXPORTAR = { actual: {}, defs: {} };

// ---- utilidades de nombres (sede / marca) desde las sedes ya cargadas
const expSede = (id) => { const s = (typeof sedes !== 'undefined' ? sedes : []).find((x) => x.id === id); return s ? (s.marcas && s.marcas.nombre ? s.marcas.nombre + ' · ' : '') + s.nombre : null; };
const expMarca = (id) => { const s = (typeof sedes !== 'undefined' ? sedes : []).find((x) => x.marca_id === id); return s && s.marcas ? s.marcas.nombre : null; };
const expNum = (x) => Exportar.num(x);
const ESTADO_FACTURA_TXT = { pool: 'Sin asignar', asignada: 'Asignada (sin sellar)', sellada: 'Sellada y aprobada', pagada: 'En pagos', rechazada: 'Rechazada' };

// ---- que columnas lleva cada lista
EXPORTAR.defs.facturas = { nombre: 'facturas', hoja: 'Facturas', columnas: [
  { t: 'Documento', v: (f) => f.documento || ((f.prefijo || '') + (f.folio || '')) || f.numero }, { t: 'Tipo', v: (f) => f.tipo }, { t: 'Categoría', v: (f) => f.categoria },
  { t: 'Proveedor', v: (f) => f.emisor }, { t: 'NIT proveedor', v: (f) => f.nit_emisor }, { t: 'Fecha emisión', v: (f) => f.fecha_emision },
  { t: 'Total', v: (f) => expNum(f.total) }, { t: 'IVA', v: (f) => expNum(f.iva) }, { t: 'Estado', v: (f) => ESTADO_FACTURA_TXT[f.estado] || f.estado },
  { t: 'Marca', v: (f) => expMarca(f.marca_id) }, { t: 'Sede', v: (f) => expSede(f.sede_id) }, { t: 'N° ingreso ERP', v: (f) => f.num_ingreso }, { t: 'Fecha ingreso', v: (f) => (f.fecha_ingreso && f.fecha_ingreso !== 'null' ? f.fecha_ingreso : null) },
  { t: 'Recibido por', v: (f) => f.recibido_por }, { t: 'Pedido amarrado', v: (f) => f.pedido_num }, { t: 'CUFE', v: (f) => f.cufe } ] };

// (03/12/2026) «necesito poder descargar esta informacion en Excel, con el estado, numero de factura, proveedor, sede etc»:
// ademas del estado del pedido, el ESTADO QUE SE VE en la lista (esperando la factura, foto con novedad, amarrada...), el numero de la
// factura amarrada o el de la foto que subio la sede, los dias sin factura, la hora de recepcion y la direccion de la sede.
const EXP_ESTADO_VISTA = { sin_factura: 'Pendiente (sin factura ni foto)', esperando: 'Esperando la factura (foto subida)', novedad: 'Foto con novedad',
  amarrado: 'Con factura amarrada (falta ERP)', facturado: 'Facturado', anulado: 'Anulado' };
const expFoto = (p) => (typeof FF !== 'undefined' && FF.porPedido ? FF.porPedido[p.id] : null) || null;
const expSedeFila = (id) => (typeof sedes !== 'undefined' ? sedes : []).find((x) => x.id === id) || null;
const expDiasSinFactura = (p) => {
  if (p.estado !== 'pendiente' || p.factura_cufe || typeof PedidosAtrasados === 'undefined') return null;
  try { return PedidosAtrasados.diasSinFactura(p, PedidosAtrasados.hoyCo()); } catch (e) { return null; }
};
const expNumFactura = (p) => {
  if (p.numero_factura) return p.numero_factura;
  if (p.factura_cufe) { try { if (typeof numFacturaDe === 'function') return numFacturaDe(p) || null; } catch (e) {} }
  return null;
};
EXPORTAR.defs.pedidos = { nombre: 'pedidos', hoja: 'Pedidos', columnas: [
  { t: 'N° pedido', v: (p) => p.numero }, { t: 'Fecha', v: (p) => p.fecha }, { t: 'Fecha entrega', v: (p) => p.fecha_entrega }, { t: 'Fecha recibido', v: (p) => p.fecha_recibido || '' }, { t: 'Marca', v: (p) => expMarca(p.marca_id) }, { t: 'Sede', v: (p) => p.sede_texto || expSede(p.sede_id) },
  { t: 'Dirección sede', v: (p) => (expSedeFila(p.sede_id) || {}).direccion || null },
  { t: 'Proveedor', v: (p) => p.proveedor_texto || p.proveedor }, { t: 'NIT proveedor', v: (p) => p.nit_proveedor }, { t: 'Tipo', v: (p) => p.tipo }, { t: 'Estado', v: (p) => (p.estado === 'facturado' ? 'Facturado' : p.estado === 'pendiente' ? 'Pendiente' : p.estado === 'anulado' ? 'Anulado' : p.estado) },
  { t: 'Estado detalle', v: (p) => { try { return typeof estadoVistaPedido === 'function' ? EXP_ESTADO_VISTA[estadoVistaPedido(p)] || null : null; } catch (e) { return null; } } },
  { t: 'N° factura', v: (p) => expNumFactura(p) },
  { t: 'N° factura en la foto (sede)', v: (p) => { const x = expFoto(p); return x && x.numero && x.numero !== 'SN' ? x.numero : null; } },
  { t: 'Novedad de la foto', v: (p) => { const x = expFoto(p); return x && x.estado === 'NOVEDAD' ? x.motivo || 'con novedad' : null; } },
  { t: 'Días sin factura', v: (p) => expDiasSinFactura(p) },
  { t: 'Atrasado', v: (p) => { if (typeof PedidosAtrasados === 'undefined') return null; try { return PedidosAtrasados.esAtrasado(p, PedidosAtrasados.hoyCo()) ? 'Sí' : 'No'; } catch (e) { return null; } } },
  { t: 'Recibe mercancía desde', v: (p) => (p.hora_recepcion && typeof EnvioPedido !== 'undefined' && EnvioPedido.horaTexto ? EnvioPedido.horaTexto(p.hora_recepcion) : p.hora_recepcion || null) },
  { t: 'Pedido ERP', v: (p) => p.pedido_erp }, { t: 'Forma de pago', v: (p) => p.forma_pago }, { t: 'Total', v: (p) => expNum(p.total) },
  { t: 'Responsable', v: (p) => p.responsable }, { t: 'Observación', v: (p) => p.observacion || p.observacion_pedido }, { t: 'N° nota crédito', v: (p) => p.numero_nota_credito }, { t: 'Creado', v: (p) => (p.created_at ? String(p.created_at).slice(0, 16).replace('T', ' ') : null) } ] };

// Detalle de los pedidos que se ven: UNA FILA POR ARTICULO (se leen las lineas de esos pedidos de a tandas)
EXPORTAR.defs.pedidos_detalle = { nombre: 'pedidos_detalle', hoja: 'Detalle de pedidos', columnas: [
  { t: 'N° pedido', v: (r) => r.p.numero }, { t: 'Fecha', v: (r) => r.p.fecha }, { t: 'Sede', v: (r) => r.p.sede_texto || expSede(r.p.sede_id) }, { t: 'Proveedor', v: (r) => r.p.proveedor_texto || r.p.proveedor },
  { t: 'Estado', v: (r) => r.p.estado }, { t: 'Código', v: (r) => r.l.codigo }, { t: 'Artículo', v: (r) => r.l.insumo }, { t: 'Cantidad', v: (r) => expNum(r.l.cantidad) }, { t: 'Unidad', v: (r) => r.l.unidad }, { t: 'Subfamilia', v: (r) => r.l.subfamilia } ],
  datos: async () => {
    const ps = EXPORTAR.actual.pedidos || [], porId = new Map(ps.map((p) => [p.id, p])), out = [];
    for (let i = 0; i < ps.length; i += 150) {
      const ids = ps.slice(i, i + 150).map((p) => p.id);
      for (let d = 0; ; d += 1000) {
        const r = await SB.from('pedido_lineas').select('pedido_id,codigo,insumo,cantidad,unidad,subfamilia').in('pedido_id', ids).order('id').range(d, d + 999);
        if (r.error) throw new Error(r.error.message);
        (r.data || []).forEach((l) => out.push({ p: porId.get(l.pedido_id) || {}, l }));
        if (!r.data || r.data.length < 1000) break;
      }
    }
    return out;
  } };

EXPORTAR.defs.cruce = { nombre: 'cruce_dian', hoja: 'Cruce DIAN', columnas: [
  { t: 'Documento', v: (f) => f.documento }, { t: 'Tipo', v: (f) => f.tipo }, { t: 'Proveedor', v: (f) => f.proveedor }, { t: 'NIT', v: (f) => f.nit }, { t: 'Fecha', v: (f) => f.fecha }, { t: 'Sede', v: (f) => (typeof cruceSedeNombre === 'function' ? cruceSedeNombre(f) : null) },
  { t: 'Total', v: (f) => expNum(f.total) }, { t: 'DIAN', v: () => 'EN DIAN' }, { t: 'Web', v: (f) => f.web && f.web.estado }, { t: 'ERP', v: (f) => f.erp && f.erp.estado }, { t: 'Causación ERP', v: (f) => f.causacion },
  { t: 'Factura relacionada', v: (f) => f.factura_relacionada }, { t: 'Resultado', v: (f) => f.resultado }, { t: 'Motivo', v: (f) => f.motivo }, { t: 'CUFE', v: (f) => f.cufe } ] };

EXPORTAR.defs.precios = { nombre: 'variacion_de_precios', hoja: 'Variación de precios', columnas: [
  { t: 'Producto', v: (v) => v.articulo_texto }, { t: 'Proveedor', v: (v) => v.proveedor_nombre }, { t: 'NIT proveedor', v: (v) => v.proveedor_nit }, { t: 'Fecha', v: (v) => v.fecha_nueva }, { t: 'Fecha anterior', v: (v) => v.fecha_anterior },
  { t: 'Precio anterior', v: (v) => expNum(v.precio_anterior) }, { t: 'Precio nuevo', v: (v) => expNum(v.precio_nuevo) }, { t: 'Variación %', v: (v) => expNum(v.variacion_pct) }, { t: 'Estado', v: (v) => v.estado },
  { t: 'Base de comparación', v: (v) => v.base }, { t: 'Factura', v: (v) => v.factura_ref }, { t: 'Revisada por', v: (v) => v.revisada_por }, { t: 'Nota', v: (v) => v.nota } ] };

EXPORTAR.defs.admin_prov = { nombre: 'proveedores', hoja: 'Proveedores', columnas: [
  { t: 'Razón social', v: (x) => x.razon_social }, { t: 'Nombre comercial', v: (x) => x.nombre_comercial }, { t: 'NIT', v: (x) => x.nit }, { t: 'Teléfono / WhatsApp', v: (x) => x.telefono1 }, { t: 'Teléfono 2', v: (x) => x.telefono2 },
  { t: 'Correo', v: (x) => x.correo }, { t: 'Asesor', v: (x) => x.asesor },
  { t: 'Marcas', v: (x) => { const ids = (typeof adminVinc !== 'undefined' ? adminVinc : []).filter((v) => v.proveedor_id === x.id).map((v) => v.marca_id); return (typeof adminMarcas !== 'undefined' ? adminMarcas : []).filter((m) => ids.includes(m.id)).map((m) => m.nombre).join(', ') || 'sin marca'; } },
  { t: 'Artículos en el catálogo', v: (x) => (typeof adminCat !== 'undefined' ? adminCat : []).filter((k) => k.id_proveedor === x.id).length } ] };

EXPORTAR.defs.admin_art = { nombre: 'articulos', hoja: 'Artículos', columnas: [
  { t: 'Código', v: (x) => x.codigo_barras }, { t: 'Artículo', v: (x) => x.articulo_hiopos || x.articulo_comercial }, { t: 'Nombre comercial', v: (x) => x.articulo_comercial }, { t: 'Unidad de compra', v: (x) => x.unimedida_compra },
  { t: 'Unidad Hiopos', v: (x) => x.unimedida_hiopos }, { t: 'Subfamilia', v: (x) => x.subfamilia }, { t: 'Catálogo', v: () => EXPORTAR.catalogoArt || '' }, { t: 'Proveedores amarrados', v: (x) => x._prov == null ? null : x._prov },
  { t: 'Se le compra a', v: (x) => x._provNombres || '' }, { t: 'Antes se le compró a', v: (x) => x._provAntes || '' }, { t: 'Precio menor', v: (x) => x._pmin }, { t: 'Precio mayor', v: (x) => x._pmax } ] };

EXPORTAR.defs.admin_cat = { nombre: 'que_le_compro_a_cada_proveedor', hoja: 'Qué le compro', columnas: [
  { t: 'Proveedor', v: (x) => x._prov }, { t: 'Código', v: (x) => x.codigo }, { t: 'Artículo', v: (x) => x.nombre }, { t: 'Precio negociado', v: (x) => expNum(x.k && x.k.precio_negociado) }, { t: 'Veces comprado', v: (x) => x.veces } ] };

// Admin > "📋 Catálogo completo" (js/catalogo-completo.js): una fila por articulo-proveedor del catalogo + los articulos sin proveedor
EXPORTAR.defs.admin_catcompleto = { nombre: 'catalogo_de_compras_completo', hoja: 'Catálogo completo', columnas: [
  { t: 'Situación', v: (x) => (x.tipo === 'catalogo' ? 'En el catálogo' : 'SIN proveedor') }, { t: 'Código', v: (x) => x.codigo }, { t: 'Artículo', v: (x) => x.articulo },
  { t: 'Nombre comercial', v: (x) => x.comercial }, { t: 'Nombre que ve la sede', v: (x) => (x.nombreSede || []).join(' | ') },
  { t: 'Nombre de la sede distinto', v: (x) => (x.nombreSedeDistinto ? 'SÍ' : '') },
  { t: 'Unidad de compra', v: (x) => x.unidad }, { t: 'Subfamilia', v: (x) => x.subfamilia }, { t: 'Proveedor', v: (x) => x.proveedor }, { t: 'NIT proveedor', v: (x) => x.nit },
  { t: 'Precio negociado', v: (x) => expNum(x.precio) }, { t: 'Prioridad', v: (x) => x.prioridad }, { t: 'Estado', v: (x) => x.estado }, { t: 'Catálogo', v: () => EXPORTAR.catalogoArt || '' },
  { t: 'Qué falta', v: (x) => x.faltas.join(', ') },
  { t: 'Se le ha comprado a (pedidos)', v: (x) => x.compradoA.map((c) => c.nombre + (c.nit ? ' (NIT ' + c.nit + ')' : '') + ' x' + c.veces).join('; ') } ] };

EXPORTAR.defs.agente_avisos = { nombre: 'avisos_del_agente', hoja: 'Avisos del agente', columnas: [
  { t: 'Motivo', v: (r) => r.motivo }, { t: 'Detalle', v: (r) => r.detalle }, { t: 'Pedido', v: (r) => r.pedido_numero }, { t: 'Factura', v: (r) => r.factura_cufe }, { t: 'Fecha', v: (r) => (r.creado_en ? String(r.creado_en).slice(0, 16).replace('T', ' ') : null) } ] };
EXPORTAR.defs.agente_proveedores = { nombre: 'proveedores_por_decidir', hoja: 'Proveedores por decidir', columnas: [
  { t: 'Proveedor (texto del pedido)', v: (r) => r.proveedor_texto }, { t: 'NIT', v: (r) => r.proveedor_nit }, { t: 'Pedido', v: (r) => r.pedido_numero }, { t: 'Fecha', v: (r) => (r.creado_en ? String(r.creado_en).slice(0, 16).replace('T', ' ') : null) }, { t: 'Sugerencias del ERP', v: (r) => (r.sugerencias || []).join(' | ') } ] };
EXPORTAR.defs.agente_pend = { nombre: 'unidades_por_decidir', hoja: 'Unidades por decidir', columnas: [
  { t: 'Descripción', v: (r) => r.descripcion_original }, { t: 'Proveedor', v: (r) => r.proveedor_nombre }, { t: 'Pedido', v: (r) => r.pedido_numero }, { t: 'Fecha', v: (r) => (r.creado_en ? String(r.creado_en).slice(0, 16).replace('T', ' ') : null) }, { t: 'Motivo', v: (r) => r.motivo }, { t: 'Sugerencia', v: (r) => r.sugerencia } ] };
EXPORTAR.defs.agente_nombres = { nombre: 'nombres_por_decidir', hoja: 'Nombres por decidir', columnas: [
  { t: 'Texto de la factura', v: (r) => r.texto_factura }, { t: 'Proveedor', v: (r) => r.proveedor_nombre }, { t: 'Pedido', v: (r) => r.pedido_numero }, { t: 'Fecha', v: (r) => (r.creado_en ? String(r.creado_en).slice(0, 16).replace('T', ' ') : null) },
  { t: 'Sugerencias', v: (r) => (r.sugerencias || []).map((s) => s.nombre).join(' | ') } ] };
EXPORTAR.defs.agente_reglas = { nombre: 'reglas_aprendidas', hoja: 'Reglas aprendidas', columnas: [
  { t: 'Producto', v: (r) => r.producto_norm }, { t: 'Presentación', v: (r) => r.presentacion }, { t: 'Unidad', v: (r) => r.unidad }, { t: 'Proveedor', v: (r) => r.proveedor_nombre || r.proveedor_nit }, { t: 'Confirmaciones', v: (r) => expNum(r.n) },
  { t: 'En contra', v: (r) => expNum(r.contradicciones) }, { t: 'Nivel', v: (r) => r.nivel }, { t: 'Estado', v: (r) => r.estado }, { t: 'Requiere revisión', v: (r) => !!r.requiere_revision }, { t: 'Confirmada por admin', v: (r) => !!r.confirmada_admin }, { t: 'Última', v: (r) => (r.ultima_en ? String(r.ultima_en).slice(0, 16).replace('T', ' ') : null) } ] };

EXPORTAR.defs.usuarios = { nombre: 'usuarios', hoja: 'Usuarios', columnas: [
  { t: 'Nombre', v: (u) => u.nombre }, { t: 'Correo', v: (u) => u.email }, { t: 'Perfil', v: (u) => u.perfil || u.rol }, { t: 'Nivel', v: (u) => u.rol },
  { t: 'Sede / sedes asignadas', v: (u) => (u.rol === 'pagos' ? (((typeof USR !== 'undefined' && USR.sedesAnalista && USR.sedesAnalista[u.user_id]) || []).map(expSede).filter(Boolean).join(' | ') || 'todas (sin sedes asignadas)') : (u.sede ? (u.marca ? u.marca + ' · ' : '') + u.sede : 'todas')) },
  { t: 'Correo de avisos', v: (u) => (typeof USR !== 'undefined' && USR.avisos && USR.avisos[u.user_id]) || null }, { t: 'Activo', v: (u) => !!u.activo }, { t: 'Debe cambiar la contraseña', v: (u) => !!u.debe_cambiar_clave }, { t: 'Último ingreso', v: (u) => (u.ultimo_ingreso ? String(u.ultimo_ingreso).slice(0, 16).replace('T', ' ') : null) } ] };
EXPORTAR.defs.perfiles = { nombre: 'perfiles', hoja: 'Perfiles', columnas: [
  { t: 'Perfil', v: (p) => p.nombre }, { t: 'Descripción', v: (p) => p.descripcion }, { t: 'Nivel de datos', v: (p) => p.nivel }, { t: 'De origen', v: (p) => !!p.sistema }, { t: 'Activo', v: (p) => !!p.activo },
  { t: 'Permisos', v: (p) => ((typeof USR !== 'undefined' && USR.permisosPorPerfil && USR.permisosPorPerfil[p.id]) || []).length } ] };

// (03/12/2026) «aca dame la opcion de descargar en Excel los pedidos que quedaron pendientes» (cuadro del AGENTE DE INGRESOS).
// Lista lo que el agente NO termino: lo de esta orden que quedo con error o sin procesar (ingreso_documento.orden_id) y ademas todo lo
// que sigue por ingresar (pedido con factura amarrada, sin facturar y sin N° de ingreso), que es lo que tomara la proxima orden.
// Solo LEE. Respeta la vista por marcas (VISTA_MARCAS) y lo que la base deja ver a cada usuario.
const ING_ESTADO_TXT = { PENDIENTE: 'En cola', PROCESANDO: 'Se estaba procesando', PEDIDO_CREADO: 'Montado en el ERP, falta facturar', FACTURANDO: 'Se estaba facturando',
  ERROR: 'Con error', PENDIENTE_REINTENTO: 'Pendiente: se reintenta en la próxima orden' };
const expFactNum = (f) => (f ? (f.documento || ((f.prefijo || '') + (f.folio || '')) || null) : null);
EXPORTAR.ordenPend = null;
EXPORTAR.defs.ingreso_pendientes = { nombre: 'pendientes_del_agente', hoja: 'Pendientes del agente', columnas: [
  { t: 'Situación', v: (r) => r.situacion }, { t: 'N° pedido', v: (r) => r.p.numero }, { t: 'Fecha pedido', v: (r) => r.p.fecha },
  { t: 'Marca', v: (r) => expMarca(r.p.marca_id != null ? r.p.marca_id : (expSedeFila(r.p.sede_id) || {}).marca_id) }, { t: 'Sede', v: (r) => expSede(r.p.sede_id) || r.p.sede_texto },
  { t: 'Proveedor', v: (r) => r.p.proveedor_texto || (r.f && r.f.emisor) }, { t: 'NIT proveedor', v: (r) => r.p.nit_proveedor || (r.f && r.f.nit_emisor) },
  { t: 'N° factura', v: (r) => r.p.numero_factura || expFactNum(r.f) }, { t: 'Fecha factura', v: (r) => r.f && r.f.fecha_emision }, { t: 'Total factura', v: (r) => (r.f ? expNum(r.f.total) : null) },
  { t: 'N° pedido en el ERP', v: (r) => r.p.pedido_erp }, { t: 'Estado en el agente', v: (r) => (r.d ? ING_ESTADO_TXT[r.d.estado] || r.d.estado : 'Todavía no lo ha tomado') },
  { t: 'Etapa', v: (r) => (r.d ? r.d.error_etapa || r.d.etapa : null) }, { t: 'Motivo del error', v: (r) => (r.d ? r.d.error : null) },
  { t: 'Intentos', v: (r) => (r.d ? expNum(r.d.intentos) : null) }, { t: 'Orden #', v: (r) => (r.d ? r.d.orden_id : null) },
  { t: 'Última actualización', v: (r) => (r.d && r.d.actualizado_en ? String(r.d.actualizado_en).slice(0, 16).replace('T', ' ') : null) } ],
  datos: async () => {
    const ordenId = Number(EXPORTAR.ordenPend) || null;
    const chk = (r) => { if (r.error) throw new Error(r.error.message); return r.data || []; };
    const trozos = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
    // 1) lo de ESTA orden que no se completo
    const docsOrden = ordenId ? chk(await SB.from('ingreso_documento').select('pedido_id,numero,estado,etapa,error_etapa,error,intentos,orden_id,actualizado_en').eq('orden_id', ordenId).neq('estado', 'COMPLETADO')) : [];
    // 2) todo lo que sigue por ingresar (factura amarrada, sin facturar)
    const SEL = 'id,numero,fecha,sede_id,sede_texto,marca_id,proveedor_texto,nit_proveedor,factura_cufe,numero_factura,pedido_erp,estado';
    const peds = new Map();
    for (let desde = 0; desde < 20000; desde += 1000) {
      const pag = chk(await SB.from('pedidos').select(SEL).not('factura_cufe', 'is', null).not('estado', 'in', '("facturado","anulado")').order('id').range(desde, desde + 999));
      pag.forEach((p) => peds.set(p.id, p)); if (pag.length < 1000) break;
    }
    const faltan = docsOrden.map((d) => d.pedido_id).filter((id) => id && !peds.has(id));
    for (const t of trozos(faltan, 150)) chk(await SB.from('pedidos').select(SEL).in('id', t)).forEach((p) => peds.set(p.id, p));
    const lista = [...peds.values()].filter((p) => typeof marcaVisible !== 'function' || marcaVisible(p.marca_id != null ? p.marca_id : (expSedeFila(p.sede_id) || {}).marca_id));
    // 3) estado en la cola del agente y datos de la factura
    const docs = new Map(docsOrden.map((d) => [d.pedido_id, d]));
    for (const t of trozos(lista.map((p) => p.id).filter((id) => !docs.has(id)), 150)) chk(await SB.from('ingreso_documento').select('pedido_id,numero,estado,etapa,error_etapa,error,intentos,orden_id,actualizado_en').in('pedido_id', t)).forEach((d) => docs.set(d.pedido_id, d));
    const facs = new Map();
    for (const t of trozos([...new Set(lista.map((p) => p.factura_cufe).filter(Boolean))], 100)) chk(await SB.from('facturas').select('cufe,documento,prefijo,folio,emisor,nit_emisor,total,fecha_emision,num_ingreso').in('cufe', t)).forEach((f) => facs.set(f.cufe, f));
    const filas = [];
    for (const p of lista) {
      const d = docs.get(p.id) || null, f = facs.get(p.factura_cufe) || null, deOrden = !!(d && ordenId && d.orden_id === ordenId);
      if (!deOrden) {
        if (d && d.estado === 'COMPLETADO') continue;                                   // ya lo ingreso el agente
        if (f && f.num_ingreso && String(f.num_ingreso).trim()) continue;              // ya tiene N° de ingreso (a mano o por el agente)
      }
      let situacion, orden;
      if (deOrden && d.estado === 'ERROR') { situacion = 'Con error en esta orden'; orden = 0; }
      else if (deOrden) { situacion = 'Quedó sin terminar en esta orden'; orden = 1; }
      else if (d && d.estado === 'ERROR') { situacion = 'Con error (orden anterior)'; orden = 2; }
      else if (p.pedido_erp) { situacion = 'Por ingresar: montado en el ERP, falta facturar'; orden = 3; }
      else { situacion = 'Por ingresar: no alcanzó a entrar'; orden = 4; }
      filas.push({ p, d, f, situacion, orden });
    }
    filas.sort((a, b) => a.orden - b.orden || String(a.p.fecha || '').localeCompare(String(b.p.fecha || '')) || a.p.id - b.p.id);
    return filas;
  } };
function excelPendientesOrden(id) {
  EXPORTAR.ordenPend = Number(id) || null;
  EXPORTAR.defs.ingreso_pendientes.nombre = 'pendientes_del_agente' + (EXPORTAR.ordenPend ? '_orden_' + EXPORTAR.ordenPend : '');
  return exportarDescargar('ingreso_pendientes', 'xlsx');
}

// ---- botones (HTML) y descarga
function exportarBotones(clave, opciones) {
  const o = opciones || {};
  return `<span class="row" style="gap:6px;display:inline-flex;margin:0;align-items:center">${o.etiqueta ? `<span class="mut">${o.etiqueta}</span>` : ''}<button title="Descargar en Excel (.xlsx) lo que estás viendo, con los filtros y la búsqueda aplicados" onclick="exportarDescargar('${clave}','xlsx')">⬇ Excel</button><button title="Descargar en CSV (separado por punto y coma, abre en Excel)" onclick="exportarDescargar('${clave}','csv')">⬇ CSV</button></span>`;
}
function exportarBajar(blob, nombre) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function exportarDescargar(clave, formato) {
  const d = EXPORTAR.defs[clave];
  if (!d) { alert('Este listado no se puede descargar.'); return; }
  try {
    document.body.style.cursor = 'progress';
    const datos = typeof d.datos === 'function' ? await d.datos() : (typeof EXPORTAR.actual[clave] === 'function' ? EXPORTAR.actual[clave]() : EXPORTAR.actual[clave]);
    const m = Exportar.matriz(d.columnas, datos);
    if (!Exportar.hayDatos(m)) { alert('No hay datos para descargar con los filtros actuales.'); return; }
    const hoy = (typeof BancoUtils !== 'undefined' && BancoUtils.hoyColombia) ? BancoUtils.hoyColombia() : new Date().toISOString().slice(0, 10);
    if (formato === 'xlsx') {
      let buf; try { buf = Exportar.libro(m, d.hoja, typeof XLSX !== 'undefined' ? XLSX : null); } catch (e) { alert(e.message + '\n\nSe descarga el CSV.'); formato = 'csv'; }
      if (formato === 'xlsx') { exportarBajar(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), Exportar.nombreArchivo(d.nombre, 'xlsx', hoy)); return; }
    }
    exportarBajar(new Blob([Exportar.csv(m)], { type: 'text/csv;charset=utf-8' }), Exportar.nombreArchivo(d.nombre, 'csv', hoy));
  } catch (e) { alert('No se pudo preparar la descarga: ' + (e.message || e)); }
  finally { document.body.style.cursor = ''; }
}

// Los botones fijos del HTML (<span data-exp="clave">) se llenan al cargar la pagina
function exportarMontarBotones() {
  document.querySelectorAll('[data-exp]').forEach((el) => { el.innerHTML = exportarBotones(el.getAttribute('data-exp'), { etiqueta: el.getAttribute('data-etiqueta') || '' }); });
}
if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', exportarMontarBotones);
