// ============================================================
//  SALMON EN MALANGA (Arrebatao, marca 1)  (28/12/2026, pedido del usuario)
//  «las sedes de malanga deben obligatorio modificar los pedidos de salmon cuando les llegue, ellos piden en Kilo y cuando
//   les llega lo transforman en unidades ... obligatorio a la hora de amarrar facturas de salmon tenga que pasar de
//   SALMON FRESCO 3-4TD a FILETE DE SALMON X 180GN, solo para arrebatao, osea malanga»
//  Antes de amarrar una factura (desde el pedido, desde la factura o con la foto de la factura) un pedido de Arrebatao que
//  todavia trae «SALMON FRESCO» pide convertirlo: cuantos FILETE DE SALMON X 180GN llegaron. La linea del pedido cambia a
//  ese articulo, en unidades. Las demas marcas no cambian.
// ============================================================
const SALMON_MARCA = 1;                                  // Arrebatao / Malanga
const SALMON_DE = /SALMON\s+FRESCO/i;                    // SALMON FRESCO 3-4TD (se pide en kilo)
const SALMON_A = 'FILETE DE SALMON X 180GN';             // lo que se recibe (unidades)
let SALMON_CTX = null;

function salmonMarcaDe(p) {
  if (!p) return null;
  if (p.marca_id != null) return Number(p.marca_id);
  const s = (typeof sedes !== 'undefined' ? sedes : []).find((x) => x.id === p.sede_id);
  return s ? Number(s.marca_id) : null;
}
// true = puede seguir; false = se abrio la ventana para convertir (al terminar se llama alListo)
async function salmonExigir(p, alListo) {
  try {
    if (!p || salmonMarcaDe(p) !== SALMON_MARCA) return true;
    const r = await SB.from('pedido_lineas').select('id,codigo,insumo,cantidad,unidad').eq('pedido_id', p.id);
    if (r.error) return true;   // sin poder leer las lineas no se bloquea
    const lineas = (r.data || []).filter((l) => SALMON_DE.test(String(l.insumo || '')));
    if (!lineas.length) return true;
    salmonAbrir(p, lineas, alListo);
    return false;
  } catch (e) { console.warn('salmon:', e); return true; }
}
function salmonModal() {
  let m = document.getElementById('modalSalmon');
  if (m) return m;
  m = document.createElement('div');
  m.id = 'modalSalmon'; m.className = 'modal'; m.style.zIndex = '60';
  m.innerHTML = `<div class="card" style="max-width:520px">
    <h1>🐟 Primero convierte el salmón</h1>
    <div class="mut" style="margin-bottom:8px">En Malanga el salmón se pide en <b>kilos</b> (SALMON FRESCO 3-4TD) y llega en <b>filetes</b>.
      Antes de amarrar la factura, escribe cuántos <b>${SALMON_A}</b> llegaron: el pedido queda con ese artículo en unidades.</div>
    <div id="salmonLineas"></div>
    <div id="salmonErr" class="err" style="margin-top:6px"></div>
    <div class="row" style="gap:8px;justify-content:flex-end;margin-top:10px">
      <button type="button" class="s" onclick="salmonCerrar()">Cancelar</button>
      <button type="button" id="salmonGuardar" onclick="salmonGuardar()">✅ Convertir y seguir</button></div></div>`;
  document.body.appendChild(m);
  return m;
}
function salmonAbrir(p, lineas, alListo) {
  SALMON_CTX = { p, lineas, alListo };
  const m = salmonModal();
  document.getElementById('salmonErr').textContent = '';
  document.getElementById('salmonLineas').innerHTML = `<div style="font-weight:700;margin-bottom:6px">Pedido ${escAg(p.numero || '')} · ${escAg(p.sede_texto || '')}</div>` +
    lineas.map((l) => {
      const kg = Number(l.cantidad) || 0, aprox = kg > 0 ? Math.round(kg * 1000 / 180) : 0;
      return `<div style="padding:8px 10px;border:1px solid var(--line);border-radius:9px;margin-bottom:6px">
        <div>Pedido: <b>${escAg(l.insumo)}</b> — ${escAg(String(l.cantidad))} ${escAg(l.unidad || 'KILO')}</div>
        <label style="font-weight:700;display:block;margin-top:6px">¿Cuántos ${SALMON_A} llegaron? <span style="color:#b91c1c">*</span></label>
        <input type="number" min="1" step="1" inputmode="numeric" data-salmon="${l.id}" placeholder="${aprox ? 'Ej. ' + aprox : 'Unidades'}" style="width:160px;margin-top:4px">
        ${aprox ? `<span class="mut" style="margin-left:6px">(${escAg(String(kg))} kg ≈ ${aprox} filetes de 180 g)</span>` : ''}</div>`;
    }).join('');
  m.classList.add('on');
  const i = m.querySelector('input[data-salmon]'); if (i) setTimeout(() => i.focus(), 50);
}
function salmonCerrar() { const m = document.getElementById('modalSalmon'); if (m) m.classList.remove('on'); SALMON_CTX = null; }
async function salmonArticulo() {
  // el articulo de destino en el catalogo (codigo y unidad); si no esta, se guarda solo el nombre
  try {
    const r = await SB.from('articulos').select('codigo_barras,articulo_hiopos,articulo_comercial,unimedida_compra')
      .or('articulo_hiopos.ilike.FILETE DE SALMON X 180G*,articulo_comercial.ilike.FILETE DE SALMON X 180G*').limit(5);
    const a = (r.data || [])[0];
    if (a) return { codigo: a.codigo_barras || null, unidad: a.unimedida_compra || 'UNIDAD', nombre: a.articulo_hiopos || a.articulo_comercial || SALMON_A };
  } catch (e) {}
  return { codigo: null, unidad: 'UNIDAD', nombre: SALMON_A };
}
async function salmonGuardar() {
  const c = SALMON_CTX; if (!c) return;
  const err = document.getElementById('salmonErr'), btn = document.getElementById('salmonGuardar');
  const vals = [...document.querySelectorAll('#salmonLineas input[data-salmon]')].map((i) => ({ id: Number(i.dataset.salmon), n: Number(String(i.value).replace(',', '.')) }));
  if (vals.some((v) => !(v.n > 0) || Math.round(v.n) !== v.n)) { err.textContent = 'Escribe cuántos filetes llegaron (un número entero mayor que cero).'; return; }
  btn.disabled = true; btn.textContent = 'Guardando...';
  try {
    const art = await salmonArticulo();
    for (const v of vals) {
      const up = { insumo: art.nombre, cantidad: v.n, unidad: art.unidad };
      if (art.codigo) up.codigo = art.codigo;
      const r = await SB.from('pedido_lineas').update(up).eq('id', v.id).eq('pedido_id', c.p.id);
      if (r.error) throw new Error(r.error.message);
    }
    const listo = c.alListo;
    salmonCerrar();
    if (typeof listo === 'function') await listo();
  } catch (e) { err.textContent = 'No pude cambiar el pedido: ' + e.message; }
  finally { btn.disabled = false; btn.textContent = '✅ Convertir y seguir'; }
}
