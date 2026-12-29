// ============================================================
//  catalogo-completo.js  -  ADMIN > "📋 Catálogo completo"  (05/10/2026)
//  Todo el catalogo de compras cargado, en una sola tabla: articulo (codigo, nombre, unidad, subfamilia) + proveedor (nombre y NIT)
//  + precio / prioridad / estado, y lo que FALTA subir: articulos sin proveedor en el catalogo (con a quien ya se le ha comprado,
//  segun los pedidos), filas sin precio y proveedores sin NIT.
//  Logica pura (sin red ni DOM): la usa index.html y se prueba con node.
// ============================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CatalogoCompleto = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const nombreProv = (p) => (p ? (p.razon_social || p.nombre_comercial || '') : '');
  const nombreArt = (a) => (a ? (a.articulo_hiopos || a.articulo_comercial || '') : '');

  // Nombre con el que la SEDE ve el articulo en "Nuevo pedido" (index.html: filtrarArticulos + listaArticulos): si eligio un
  // proveedor al que ya se le ha pedido ese codigo, el nombre que quedo en esos pedidos (proveedor_articulos.insumo); si no,
  // el de Artículos + " (unidad)".
  const nombreLista = (a) => (a ? nombreArt(a) + (a.unimedida_compra ? ' (' + a.unimedida_compra + ')' : '') : '');
  const limpio = (s) => norm(s).replace(/\s+/g, ' ').trim();
  const mismoNombre = (n, a) => !!a && [nombreArt(a), nombreLista(a)].some((b) => limpio(b) === limpio(n));

  // filas: una por cada fila del catalogo + una por cada articulo que NO tiene ningun proveedor en el catalogo.
  // hist (vista proveedor_articulos: proveedor_id, codigo, insumo, veces, ultima) sugiere a quien se le ha comprado y da el nombre
  // que ve la sede; usarHist=false para una marca con catalogo propio (sus codigos chocan con los de `articulos`).
  function armarFilas({ cat = [], arts = [], provs = [], hist = [], usarHist = true } = {}) {
    const artDe = new Map(), provDe = new Map();
    for (const a of arts) if (a && a.codigo_barras && !artDe.has(a.codigo_barras)) artDe.set(a.codigo_barras, a);
    for (const p of provs) if (p && p.id != null) provDe.set(Number(p.id), p);
    // nombres de los pedidos por "proveedor|codigo" y por codigo (cualquier proveedor)
    const nomPC = new Map(), nomC = new Map();
    const suma = (m, k, n) => { if (!m.has(k)) m.set(k, []); if (n && !m.get(k).some((x) => limpio(x) === limpio(n))) m.get(k).push(String(n).trim()); };
    if (usarHist) for (const h of hist) { const id = Number(h.proveedor_id); if (!id || !h.codigo || !h.insumo) continue; suma(nomPC, id + '|' + h.codigo, h.insumo); suma(nomC, h.codigo, h.insumo); }
    const sede = (a, nombres) => { const l = (nombres && nombres.length) ? nombres : (a ? [nombreLista(a)] : []); return { nombreSede: l, nombreSedeDistinto: l.some((n) => !mismoNombre(n, a)) }; };
    const comercialDe = (a) => (a && a.articulo_hiopos && a.articulo_comercial && limpio(a.articulo_hiopos) !== limpio(a.articulo_comercial) ? a.articulo_comercial : null);
    const filas = [], conCatalogo = new Set();
    for (const k of cat) {
      const a = artDe.get(k.codigo_barras), p = provDe.get(Number(k.id_proveedor));
      conCatalogo.add(k.codigo_barras);
      const faltas = [];
      if (!a) faltas.push('el código no está en Artículos');
      if (!p) faltas.push('el proveedor no existe');
      else if (!String(p.nit || '').trim()) faltas.push('proveedor sin NIT');
      if (k.precio_negociado == null) faltas.push('sin precio');
      filas.push({ tipo: 'catalogo', id: k.id, codigo: k.codigo_barras, articulo: nombreArt(a) || null, unidad: a ? (a.unimedida_compra || a.unimedida_hiopos || '') : '',
        subfamilia: a ? (a.subfamilia || '') : '', proveedorId: k.id_proveedor, proveedor: nombreProv(p) || null, nit: p ? (String(p.nit || '').trim() || null) : null,
        precio: k.precio_negociado == null ? null : Number(k.precio_negociado), prioridad: k.prioridad == null ? null : k.prioridad, estado: k.estado || null, faltas, compradoA: [],
        comercial: comercialDe(a), ...sede(a, a ? nomPC.get(Number(k.id_proveedor) + '|' + k.codigo_barras) : null) });
    }
    // a quien se le ha comprado cada articulo (sumando por proveedor)
    const comprado = new Map();
    if (usarHist) for (const h of hist) {
      const id = Number(h.proveedor_id); if (!id || !h.codigo || conCatalogo.has(h.codigo)) continue;
      const m = comprado.get(h.codigo) || new Map(); comprado.set(h.codigo, m);
      const x = m.get(id) || { id, nombre: nombreProv(provDe.get(id)) || h.proveedor || ('proveedor #' + id), nit: provDe.get(id) ? (String(provDe.get(id).nit || '').trim() || null) : null, veces: 0, ultima: null };
      m.set(id, x); x.veces += Number(h.veces || 0); if (h.ultima && (!x.ultima || h.ultima > x.ultima)) x.ultima = h.ultima;
    }
    for (const a of artDe.values()) {
      if (conCatalogo.has(a.codigo_barras)) continue;
      const compradoA = [...(comprado.get(a.codigo_barras) || new Map()).values()].sort((x, y) => y.veces - x.veces);
      filas.push({ tipo: 'sin_proveedor', id: null, codigo: a.codigo_barras, articulo: nombreArt(a) || null, unidad: a.unimedida_compra || a.unimedida_hiopos || '', subfamilia: a.subfamilia || '',
        proveedorId: null, proveedor: null, nit: null, precio: null, prioridad: null, estado: null, faltas: ['sin proveedor en el catálogo'], compradoA,
        comercial: comercialDe(a), ...sede(a, nomC.get(a.codigo_barras)) });
    }
    return filas.sort((x, y) => norm(x.articulo || x.codigo).localeCompare(norm(y.articulo || y.codigo)) || String(x.codigo).localeCompare(String(y.codigo)) || norm(x.proveedor).localeCompare(norm(y.proveedor)));
  }

  const VISTAS = {
    todo: { t: 'Todo', f: () => true },
    catalogo: { t: 'En el catálogo', f: (x) => x.tipo === 'catalogo' },
    sin_proveedor: { t: 'Artículos sin proveedor', f: (x) => x.tipo === 'sin_proveedor' },
    sugeridos: { t: '…ya comprados a alguien', f: (x) => x.tipo === 'sin_proveedor' && x.compradoA.length > 0 },
    sin_precio: { t: 'Sin precio', f: (x) => x.tipo === 'catalogo' && x.precio == null },
    sin_nit: { t: 'Proveedor sin NIT', f: (x) => x.tipo === 'catalogo' && !!x.proveedor && !x.nit },
    nombre_distinto: { t: 'La sede lo ve con otro nombre', f: (x) => !!x.nombreSedeDistinto },
  };

  function resumen(filas) {
    const cat = filas.filter((x) => x.tipo === 'catalogo');
    const r = { filas: cat.length, articulos: new Set(cat.map((x) => x.codigo)).size, proveedores: new Set(cat.map((x) => x.proveedorId)).size };
    for (const v of Object.keys(VISTAS)) r[v] = filas.filter(VISTAS[v].f).length;
    return r;
  }

  const SIN_SUB = '__sin__';   // valor del filtro de subfamilia para "(sin subfamilia)"

  // ver = situacion (VISTAS); prov = id de proveedor: sus filas del catalogo + lo que se le ha comprado y no esta en el catalogo;
  // sub = subfamilia exacta (SIN_SUB = vacia); q = palabras en codigo, articulo, subfamilia, unidad, proveedor, NIT.
  function filtrar(filas, { ver = 'todo', q = '', prov = '', sub = '' } = {}) {
    const f = (VISTAS[ver] || VISTAS.todo).f, palabras = norm(q).trim().split(/\s+/).filter(Boolean), pid = Number(prov) || 0;
    return filas.filter((x) => {
      if (!f(x)) return false;
      if (pid && !(Number(x.proveedorId) === pid || x.compradoA.some((c) => c.id === pid))) return false;
      if (sub && (sub === SIN_SUB ? !!x.subfamilia : (x.subfamilia || '') !== sub)) return false;
      if (!palabras.length) return true;
      const texto = norm([x.codigo, x.articulo, x.comercial, ...(x.nombreSede || []), x.subfamilia, x.unidad, x.proveedor, x.nit, ...x.compradoA.map((c) => c.nombre + ' ' + (c.nit || ''))].join(' '));
      return palabras.every((p) => texto.includes(p));
    });
  }

  // cuantas filas tendria cada situacion con los DEMAS filtros puestos (proveedor, subfamilia, busqueda)
  function conteos(filas, { q = '', prov = '', sub = '' } = {}) {
    const base = filtrar(filas, { ver: 'todo', q, prov, sub }), r = {};
    for (const v of Object.keys(VISTAS)) r[v] = base.filter(VISTAS[v].f).length;
    return r;
  }

  // proveedores para el filtro: los del catalogo y a los que se les ha comprado algo que falta subir
  function proveedoresDe(filas) {
    const m = new Map();
    const de = (id, nombre, nit) => { const k = Number(id); if (!m.has(k)) m.set(k, { id: k, nombre: nombre || ('proveedor #' + k), nit: nit || null, enCatalogo: 0, porSubir: 0 }); return m.get(k); };
    for (const x of filas) {
      if (x.tipo === 'catalogo' && x.proveedorId != null) de(x.proveedorId, x.proveedor, x.nit).enCatalogo++;
      for (const c of x.compradoA) de(c.id, c.nombre, c.nit).porSubir++;
    }
    return [...m.values()].sort((a, b) => norm(a.nombre).localeCompare(norm(b.nombre)));
  }
  function subfamiliasDe(filas) {
    const m = new Map();
    for (const x of filas) { const k = x.subfamilia || SIN_SUB; m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].map(([valor, n]) => ({ valor, n })).sort((a, b) => (a.valor === SIN_SUB) - (b.valor === SIN_SUB) || a.valor.localeCompare(b.valor));
  }

  const ORDENES = { articulo: 'Artículo (A-Z)', proveedor: 'Proveedor (A-Z)', codigo: 'Código', precio: 'Precio (mayor primero)', subfamilia: 'Subfamilia' };
  function ordenar(filas, orden = 'articulo') {
    const l = filas.slice(), art = (x) => norm(x.articulo || x.codigo);
    if (orden === 'proveedor') l.sort((a, b) => (!a.proveedor) - (!b.proveedor) || norm(a.proveedor).localeCompare(norm(b.proveedor)) || art(a).localeCompare(art(b)));
    else if (orden === 'codigo') l.sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), 'es', { numeric: true }));
    else if (orden === 'precio') l.sort((a, b) => (a.precio == null) - (b.precio == null) || (b.precio || 0) - (a.precio || 0) || art(a).localeCompare(art(b)));
    else if (orden === 'subfamilia') l.sort((a, b) => (!a.subfamilia) - (!b.subfamilia) || norm(a.subfamilia).localeCompare(norm(b.subfamilia)) || art(a).localeCompare(art(b)));
    return l;   // 'articulo': el orden de armarFilas
  }

  const pesos = (n) => '$ ' + Number(n).toLocaleString('es-CO', { maximumFractionDigits: 2 });

  // opciones: { ver, resumen (totales del catalogo), conteos (por situacion con los demas filtros), proveedores, subfamilias, prov, sub,
  //   orden, hayFiltros, limite, amarrar: nombre de la funcion global para amarrar (amarrarA / amarrarMarca) o '', conHist,
  //   quitar: true si quien entra puede borrar lineas (casillas + ✕), seleccion: ids marcados }
  function html(filas, o = {}) {
    const r = o.resumen || resumen(filas), ver = VISTAS[o.ver] ? o.ver : 'todo', limite = o.limite || 400;
    const sel = new Set([...(o.seleccion || [])].map(Number));   // ids de lineas marcadas para quitar (o.quitar = puede borrar)
    const n = o.conteos || r, prov = String(o.prov || ''), sub = String(o.sub || ''), orden = ORDENES[o.orden] ? o.orden : 'articulo';
    const chip = (v) => `<button class="chip${v === ver ? ' on' : ''}"${n[v] || v === ver ? '' : ' style="opacity:.55"'} onclick="catCompVer('${v}')">${esc(VISTAS[v].t)} (${n[v]})</button>`;
    const vistas = ['todo', 'catalogo', 'sin_proveedor'].concat(o.conHist === false ? [] : ['sugeridos']).concat(['sin_precio', 'sin_nit']).concat(o.conHist === false ? [] : ['nombre_distinto']);
    const opt = (v, t, sel) => `<option value="${esc(v)}"${String(v) === sel ? ' selected' : ''}>${esc(t)}</option>`;
    const selProv = opt('', 'Todos los proveedores', prov) + (o.proveedores || []).map((p) => opt(p.id, p.nombre + (p.nit ? ' · NIT ' + p.nit : '') + ' (' + p.enCatalogo + ' en catálogo' + (p.porSubir ? ', ' + p.porSubir + ' por subir' : '') + ')', prov)).join('');
    const selSub = opt('', 'Todas las subfamilias', sub) + (o.subfamilias || []).map((s) => opt(s.valor, (s.valor === SIN_SUB ? '(sin subfamilia)' : s.valor) + ' (' + s.n + ')', sub)).join('');
    const selOrd = Object.keys(ORDENES).map((k) => opt(k, ORDENES[k], orden)).join('');
    const campo = (titulo, html, crece) => `<label style="display:flex;flex-direction:column;gap:3px;min-width:0;flex:${crece || 1} 1 220px;max-width:100%"><span class="mut" style="font-size:12px">${titulo}</span>${html}</label>`;
    const cab = `<div class="card" style="margin-bottom:10px"><div class="row" style="gap:18px;flex-wrap:wrap">
        <div><b style="font-size:20px">${r.filas}</b> <span class="mut">filas en el catálogo</span></div>
        <div><b style="font-size:20px">${r.articulos}</b> <span class="mut">artículos con proveedor</span></div>
        <div><b style="font-size:20px">${r.proveedores}</b> <span class="mut">proveedores</span></div>
        <div><b style="font-size:20px;color:#b91c1c">${r.sin_proveedor}</b> <span class="mut">artículos SIN proveedor (falta subirlos)</span></div></div>
      <div class="mut" style="margin-top:6px">${o.conHist === false ? '' : '“Se le ha comprado a” sale de los pedidos: es una pista de a quién amarrarlo, no está en el catálogo. “Nombre que ve la sede” es como aparece en Nuevo pedido: si ya se le pidió a ese proveedor, el nombre que quedó en esos pedidos; si no, el de Artículos con su unidad. '}Descarga con ⬇ Excel lo que estás viendo para completarlo e importarlo.</div></div>
      <div class="card" style="margin-bottom:10px;padding:12px 14px">
        <div class="row" style="flex-wrap:wrap;gap:10px;align-items:flex-end">
          ${campo('Proveedor', `<select data-buscable style="width:100%;margin:0" onchange="catCompSet('prov',this.value)">${selProv}</select>`, 2.5)}
          ${campo('Subfamilia', `<select data-buscable style="width:100%;margin:0" onchange="catCompSet('sub',this.value)">${selSub}</select>`)}
          ${campo('Ordenar por', `<select style="width:100%;margin:0" onchange="catCompSet('orden',this.value)">${selOrd}</select>`)}
          ${o.hayFiltros ? '<button style="flex:0 0 auto" onclick="catCompLimpiar()">✕ Limpiar filtros</button>' : ''}
        </div>
        <div class="mut" style="font-size:12px;margin:10px 0 4px">Situación</div>
        <div class="row" style="flex-wrap:wrap;gap:6px">${vistas.map(chip).join('')}</div>
        ${prov && o.conHist !== false ? '<div class="mut" style="font-size:12px;margin-top:8px">Con un proveedor elegido también salen (en rojo) los artículos que se le han comprado y todavía no están en su catálogo.</div>' : ''}
      </div>
      <div class="mut" style="margin:0 2px 6px"><b>${filas.length}</b> fila(s) con estos filtros</div>`;
    if (!filas.length) return cab + '<div class="vacio">Sin resultados con estos filtros.</div>';
    const fila = (x) => {
      const prov = x.tipo === 'catalogo'
        ? (x.proveedor ? esc(x.proveedor) : '<span style="color:#b91c1c">— no existe —</span>')
        : '<span style="color:#b91c1c;font-weight:700">— sin proveedor —</span>' + (x.compradoA.length
          ? '<div class="mut" style="font-size:11.5px;margin-top:3px">Se le ha comprado a: ' + x.compradoA.slice(0, 3).map((c) => `<b>${esc(c.nombre)}</b>${c.nit ? ' (NIT ' + esc(c.nit) + ')' : ''} · ${c.veces} ${c.veces === 1 ? 'vez' : 'veces'}`
            // (26/10/2026) pedido del usuario: amarrar desde aqui. Con un clic al proveedor al que ya se le compro (queda elegido en la ventana)
            + (o.amarrar && x.codigo && Number(c.id) > 0 ? ` <button class="s" style="padding:1px 7px;font-size:11px" title="Amarrarlo a este proveedor (con precio)" onclick="${o.amarrar}('${esc(String(x.codigo).replace(/['\\]/g, ''))}',${Number(c.id)})">＋ a este</button>` : '')).join('; ') + (x.compradoA.length > 3 ? '; y ' + (x.compradoA.length - 3) + ' más' : '') + '</div>' : '')
          + (o.amarrar && x.codigo ? `<div style="margin-top:4px"><button class="s" style="padding:3px 10px;font-size:12px" title="Amarrarlo a un proveedor (con precio)" onclick="${o.amarrar}('${esc(String(x.codigo).replace(/['\\]/g, ''))}')">＋ Amarrar a un proveedor</button></div>` : '');
      const nit = x.tipo === 'catalogo' ? (x.nit ? esc(x.nit) : (x.proveedor ? '<span style="color:#b91c1c">sin NIT</span>' : '—')) : '—';
      const precio0 = x.precio != null ? pesos(x.precio) : (x.tipo === 'catalogo' ? '<span style="color:#b45309">sin precio</span>' : '—');
      // (23/10/2026) pedido del usuario: cambiar el precio de la linea del catalogo desde aqui (o.editarPrecio = funcion global)
      const precio = o.editarPrecio && x.tipo === 'catalogo' && Number(x.id) > 0
        ? `${precio0} <button style="padding:1px 7px;font-size:12px;margin-left:4px" title="Cambiar el precio" onclick="${o.editarPrecio}(${Number(x.id)})">✏️</button>` : precio0;
      const accion = o.amarrar && x.codigo ? `<button class="s" style="padding:3px 10px;font-size:12px;white-space:nowrap" title="${x.tipo === 'catalogo' ? 'Amarrarlo a otro proveedor o cambiar su precio' : 'Amarrarlo a un proveedor (con precio)'}" onclick="${o.amarrar}('${esc(String(x.codigo).replace(/['\\]/g, ''))}')">＋ Amarrar</button>` : '';
      const nomSede = (x.nombreSede || []).length
        ? (x.nombreSedeDistinto
          ? `<div style="background:#fef3c7;border-radius:6px;padding:3px 6px">${x.nombreSede.map(esc).join('<br>')}<div style="font-size:11px;color:#92400e;font-weight:700">⚠️ ${x.nombreSede.length > 1 ? x.nombreSede.length + ' nombres distintos' : 'distinto al de Artículos'}</div></div>`
          : `<span class="mut" style="font-size:12px" title="${esc(x.nombreSede.join(' | '))}">= igual al artículo</span>`)   // (29/12/2026) «ajusta esta pantalla»: no se repite el mismo nombre
        : '—';
      const quitable = o.quitar && x.tipo === 'catalogo' && Number(x.id) > 0, id = Number(x.id);
      const casilla = o.quitar ? `<td style="width:28px">${quitable ? `<input type="checkbox" style="width:18px;height:18px;margin:0" title="Marcar para quitar"${sel.has(id) ? ' checked' : ''} onchange="catCompMarcar(${id},this.checked)">` : ''}</td>` : '';
      const quitarBtn = quitable ? ` <button class="d" style="padding:3px 9px;font-size:12px" title="Quitar esta línea del catálogo (el artículo y el proveedor no se borran)" onclick="catCompQuitar([${id}])">✕</button>` : '';
      return `<tr${x.tipo === 'sin_proveedor' ? ' style="background:#fef2f2"' : (quitable && sel.has(id) ? ' style="background:#fee2e2"' : '')}>${casilla}<td class="mut" style="white-space:nowrap">${esc(x.codigo)}</td><td style="min-width:160px">${x.articulo ? esc(x.articulo) : '<span style="color:#b91c1c">— no está en Artículos —</span>'}${x.comercial ? `<div class="mut" style="font-size:11.5px">comercial: ${esc(x.comercial)}</div>` : ''}</td>
        <td style="min-width:110px;max-width:200px">${nomSede}</td>
        <td class="mut">${esc(x.unidad || '—')}</td><td class="mut">${esc(x.subfamilia || '—')}</td><td style="min-width:130px;max-width:220px">${prov}</td><td style="white-space:nowrap">${nit}</td>
        <td class="num" style="white-space:nowrap">${precio}</td><td class="num mut">${x.prioridad == null ? '—' : esc(x.prioridad)}</td><td style="white-space:nowrap">${accion}${quitarBtn}</td></tr>`;
    };
    // seleccion para quitar varias: solo lineas del catalogo que se estan viendo
    const visibles = filas.slice(0, limite).filter((x) => x.tipo === 'catalogo' && Number(x.id) > 0).map((x) => Number(x.id));
    const todas = visibles.length > 0 && visibles.every((id) => sel.has(id));
    const barraSel = o.quitar && visibles.length ? `<div class="row" style="flex-wrap:wrap;gap:8px;margin:0 2px 8px;align-items:center">
        ${sel.size ? `<b>${sel.size} línea(s) marcada(s)</b><button class="d" onclick="catCompQuitarMarcadas()">🗑 Quitar marcadas (${sel.size})</button><button onclick="catCompMarcarTodas(false)">Desmarcar</button>`
          : '<span class="mut" style="font-size:12px">Marca las casillas para quitar varias líneas a la vez (solo las del catálogo que estás viendo).</span>'}</div>` : '';
    const thSel = o.quitar ? `<th style="width:28px">${visibles.length ? `<input type="checkbox" style="width:18px;height:18px;margin:0" title="Marcar / desmarcar todas las que se ven"${todas ? ' checked' : ''} onchange="catCompMarcarTodas(this.checked)">` : ''}</th>` : '';
    return cab + barraSel + `<div class="card catcomp" style="padding:0;overflow-x:auto"><style>.catcomp table{font-size:13px}.catcomp th,.catcomp td{padding:6px 8px}.catcomp th{position:sticky;top:0;background:var(--card,#fff);z-index:1}</style><table><thead><tr>${thSel}<th>CÓDIGO</th><th>ARTÍCULO</th><th>NOMBRE QUE VE LA SEDE</th><th>UNIDAD</th><th>SUBFAMILIA</th><th>PROVEEDOR</th><th>NIT</th><th class="num">PRECIO</th><th class="num">PRIOR.</th><th></th></tr></thead>
      <tbody>${filas.slice(0, limite).map(fila).join('')}</tbody></table></div>`
      + (filas.length > limite ? `<div class="row" style="justify-content:center;margin:12px 0"><span class="mut">Mostrando ${limite} de ${filas.length}</span><button onclick="adminLimite+=400;pintarAdmin()">Ver 400 más</button></div>` : `<div class="mut" style="text-align:center;margin:10px 0">${filas.length} fila(s)</div>`);
  }

  // texto del confirm antes de quitar lineas (ids de catalogo_compras / marca_catalogo); hasta 15 en detalle
  const PEDIR_ESCRIBIR_DESDE = 20;   // desde 20 lineas se pide escribir QUITAR (un clic de mas no borra medio catalogo)
  function textoQuitar(filas, ids, catalogo) {
    const set = new Set((ids || []).map(Number)), l = filas.filter((x) => x.tipo === 'catalogo' && set.has(Number(x.id)));
    return 'Vas a QUITAR ' + l.length + ' línea(s) del catálogo ' + (catalogo || '') + ':\n\n'
      + l.slice(0, 15).map((x) => '• ' + (x.articulo || x.codigo) + ' (' + x.codigo + ') — ' + (x.proveedor || 'proveedor #' + x.proveedorId)).join('\n')
      + (l.length > 15 ? '\n… y ' + (l.length - 15) + ' más' : '')
      + '\n\nSolo se quita el amarre artículo-proveedor (con su precio): el artículo y el proveedor NO se borran. No se puede deshacer'
      + (l.length >= PEDIR_ESCRIBIR_DESDE ? ': en el siguiente paso tendrás que escribir QUITAR.' : '.') + '\n\n¿Continuar?';
  }

  // (23/10/2026) precio escrito por la persona -> numero (o null si no se entiende). Acepta $, espacios y miles con punto o coma:
  // "4.500" y "4,500" -> 4500; "4.500,50" -> 4500.5; "4500.5" -> 4500.5; "12.000.000" -> 12000000.
  function leerPrecio(t) {
    let s = String(t == null ? '' : t).replace(/[\s$]/g, '');
    if (!s || /[^0-9.,]/.test(s)) return null;
    const p = s.lastIndexOf('.'), c = s.lastIndexOf(',');
    if (p >= 0 && c >= 0) { const dec = p > c ? '.' : ','; s = s.split(dec === '.' ? ',' : '.').join(''); if (dec === ',') s = s.replace(',', '.'); }
    else { const sep = p >= 0 ? '.' : (c >= 0 ? ',' : ''); if (sep) { const partes = s.split(sep);
      if (partes.length > 2 || /^\d{1,3}$/.test(partes[0]) && partes[1].length === 3) s = partes.join(''); else s = partes.join('.'); } }
    const n = Number(s);
    return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
  }

  return { esc, norm, leerPrecio, armarFilas, resumen, filtrar, conteos, proveedoresDe, subfamiliasDe, ordenar, html, textoQuitar, PEDIR_ESCRIBIR_DESDE, VISTAS, ORDENES, SIN_SUB };
});
