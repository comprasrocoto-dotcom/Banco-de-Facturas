// ============================================================
// (29/12/2026) COMPARATIVO DE INGRESOS: factura DIAN vs ERP - en la misma pantalla de la cola de ingresos (Pedidos)
// Pedido del usuario: «que me muestre la columna del proveedor, la columna del total de la factura de la DIAN y el total del
// ingreso del ERP para yo validar las novedades», super facil de ver y con opcion de descargar en Excel.
//  - Total DIAN  = facturas.total
//  - Total ERP   = facturas.total_erp (lo deja el agente al guardar: «cuadra: el ERP suma $X»; ver supabase/total_erp.sql)
//  - Diferencia  = ERP - DIAN. Hasta $100 se considera redondeo (la misma tolerancia del agente).
// Los ingresos hechos antes del 29/12/2026 o a mano no tienen el total del ERP: salen como «sin dato del ERP».
// Solo lee (no cambia nada en la base).
// ============================================================
(function(){
  const TOL = 100;
  const E = { desde:"", hasta:"", solo:false, buscar:"", filas:[], cargado:0, cargando:false, abierto:true, error:"" };
  const esc = s => String(s==null?"":s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const plata = n => (n==null||isNaN(n)) ? "—" : (typeof money==="function" ? money(n) : "$ "+Math.round(n).toLocaleString("es-CO"));
  const hoy = () => (typeof BancoUtils!=="undefined" && BancoUtils.hoyColombia) ? BancoUtils.hoyColombia() : new Date(Date.now()-5*3600000).toISOString().slice(0,10);
  const restarDias = (f,d) => { const t=Date.parse(f+"T12:00:00Z"); return new Date(t-d*86400000).toISOString().slice(0,10); };
  const puedeVer = () => typeof perfil!=="undefined" && perfil && (perfil.rol==="admin" || perfil.rol==="pagos");
  const sedeDe = id => ((typeof sedes!=="undefined"?sedes:[]).find(s=>s.id===id)) || null;

  function estadoDe(f){
    if (f.erp==null) return { k:"sin", txt:"Sin dato del ERP" };
    if (f.dian==null) return { k:"sin", txt:"Sin total DIAN" };
    const d = Math.round((f.erp - f.dian)*100)/100;
    return Math.abs(d) <= TOL ? { k:"ok", txt:"✅ Cuadra" } : { k:"dif", txt:"⚠️ Diferencia" };
  }

  async function porPartes(cufes, fn){ const out=[]; for(let i=0;i<cufes.length;i+=200){ const r=await fn(cufes.slice(i,i+200)); if(r&&r.data) out.push(...r.data); } return out; }

  async function cargar(){
    if (E.cargando) return; E.cargando=true; E.error=""; pintar();
    try{
      if(!E.hasta) E.hasta=hoy(); if(!E.desde) E.desde=restarDias(E.hasta,7);
      const r = await SB.from("facturas").select("cufe,documento,prefijo,folio,emisor,total,total_erp,num_ingreso,fecha_ingreso,sede_id,archivo_pdf,archivo_recibo")
        .not("num_ingreso","is",null).gte("fecha_ingreso",E.desde).lte("fecha_ingreso",E.hasta).order("fecha_ingreso",{ascending:false}).limit(3000);
      if (r.error) throw r.error;
      const fs = (r.data||[]).filter(f => String(f.num_ingreso||"").trim());
      const cufes = fs.map(f=>f.cufe);
      const peds = cufes.length ? await porPartes(cufes, c => SB.from("pedidos").select("id,numero,factura_cufe,sede_id,marca_id,proveedor_texto").in("factura_cufe",c)) : [];
      const docs = cufes.length ? await porPartes(cufes, c => SB.from("ingreso_documento").select("factura_cufe,estado").eq("estado","COMPLETADO").in("factura_cufe",c)) : [];
      const pDe = new Map(); peds.forEach(p => { if(!pDe.has(p.factura_cufe)) pDe.set(p.factura_cufe,p); });
      const agente = new Set(docs.map(d=>d.factura_cufe));
      E.filas = fs.map(f => {
        const p = pDe.get(f.cufe) || {};
        const sid = p.sede_id || f.sede_id, s = sedeDe(sid);
        const marcaId = p.marca_id!=null ? p.marca_id : (s ? s.marca_id : null);
        const dian = f.total!=null && f.total!=="" ? Number(f.total) : null, erp = f.total_erp!=null && f.total_erp!=="" ? Number(f.total_erp) : null;
        const x = { cufe:f.cufe, pdf:f.archivo_pdf||"", recibo:f.archivo_recibo||"", pedidoId:p.id||null, fecha:String(f.fecha_ingreso||"").slice(0,10), sede:s?s.nombre:"", marcaId, pedido:p.numero||"",
          proveedor:(p.proveedor_texto||f.emisor||"").trim(), factura:f.documento||((f.prefijo||"")+(f.folio||"")), ingreso:f.num_ingreso,
          dian, erp, dif:(dian!=null&&erp!=null)?Math.round((erp-dian)*100)/100:null, quien:agente.has(f.cufe)?"Agente":"A mano" };
        x.est = estadoDe(x); return x;
      }).filter(x => typeof marcaVisible!=="function" || x.marcaId==null || marcaVisible(x.marcaId));
      E.cargado = Date.now();
    }catch(e){ E.error = (e && e.message) || String(e); }
    E.cargando=false; pintar();
  }

  function visibles(){
    let l = E.filas;
    if (E.solo) l = l.filter(x => x.est.k==="dif");
    const q = E.buscar.trim().toLowerCase();
    if (q) l = l.filter(x => [x.pedido,x.proveedor,x.factura,x.ingreso,x.sede].join(" ").toLowerCase().includes(q));
    return l;
  }

  function pintar(){
    const c = document.getElementById("comparativoIngresos"); if(!c) return;
    if (!puedeVer()) { c.style.display="none"; return; }
    c.style.display="block";
    const todos = E.filas, nOk = todos.filter(x=>x.est.k==="ok").length, nDif = todos.filter(x=>x.est.k==="dif").length, nSin = todos.filter(x=>x.est.k==="sin").length;
    const l = visibles();
    const activo = document.activeElement && document.activeElement.id==="cmpBuscar";
    const filas = l.map(x => {
      const bg = x.est.k==="dif" ? "background:#fef2f2" : "";
      const col = x.est.k==="dif" ? "#b91c1c" : (x.est.k==="ok" ? "#15803d" : "#6b7280");
      return `<tr style="${bg}">
        <td>${esc(x.fecha)}</td><td>${esc(x.sede)}</td><td><b>${esc(x.pedido||"—")}</b></td><td>${esc(x.proveedor)}</td>
        <td>${esc(x.factura)}</td><td>${esc(x.ingreso)}</td>
        <td style="text-align:right;font-weight:700">${plata(x.dian)}</td>
        <td style="text-align:right;font-weight:700">${plata(x.erp)}</td>
        <td style="text-align:right;font-weight:800;color:${col}">${x.dif==null?"—":(x.dif>0?"+":"")+plata(x.dif).replace("$ -","-$ ")}</td>
        <td style="color:${col};font-weight:700;white-space:nowrap" title="${x.est.k==="sin"?"Este ingreso no tiene guardado el total del ERP (se hizo a mano o antes del 29/12/2026)":""}">${esc(x.est.txt)}</td>
        <td style="color:#6b7280">${esc(x.quien)}</td>
        <td style="white-space:nowrap"><button class="s" style="margin:0;padding:2px 8px" title="Foto de la factura que subió la sede (para revisar el precio de cada artículo)" onclick="CompIng.foto('${esc(x.cufe)}')">📸 Foto</button>${x.pdf?` <button class="mut" style="margin:0;padding:2px 8px" title="PDF de la factura DIAN" onclick="CompIng.pdf('${esc(x.cufe)}')">📄</button>`:""}${x.est.k!=="ok"?` <button class="s" style="margin:0;padding:2px 8px;background:#15803d;border-color:#15803d" title="Ya lo corregí en el ERP: escribir el total con el que quedó" onclick="CompIng.corregir('${esc(x.cufe)}')">✏️ Corregí</button>`:""}</td></tr>`;
    }).join("");
    c.innerHTML = `<details ${E.abierto?"open":""} ontoggle="CompIng.toggle(this.open)" style="border:2px solid #1e3a8a;border-radius:12px;background:#fff;padding:10px 14px">
      <summary style="cursor:pointer;font-weight:800;color:#1e3a8a;font-size:16px">📊 Comparativo de ingresos: factura DIAN vs ERP
        <span style="font-weight:600;font-size:13px;color:#374151;margin-left:8px">${todos.length} ingreso(s) · <span style="color:#15803d">✅ ${nOk} cuadran</span> · <span style="color:#b91c1c">⚠️ ${nDif} con diferencia</span>${nSin?` · <span style="color:#6b7280">${nSin} sin dato del ERP</span>`:""}</span></summary>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:10px 0">
        <span>Ingresados desde <input type="date" id="cmpDesde" value="${esc(E.desde)}" style="width:auto;margin:0" onchange="CompIng.fechas()"></span>
        <span>hasta <input type="date" id="cmpHasta" value="${esc(E.hasta)}" style="width:auto;margin:0" onchange="CompIng.fechas()"></span>
        <label style="display:flex;gap:6px;align-items:center;font-weight:700;color:#b91c1c"><input type="checkbox" ${E.solo?"checked":""} onchange="CompIng.solo(this.checked)" style="width:auto;margin:0"> Solo con diferencia</label>
        <input id="cmpBuscar" placeholder="🔎 Pedido, proveedor, factura o ingreso" value="${esc(E.buscar)}" oninput="CompIng.buscar(this.value)" style="width:260px;margin:0">
        <button class="s" style="margin:0" onclick="CompIng.excel()" title="Baja en Excel lo que ves (y una hoja aparte con los que tienen diferencia)">⬇ Excel</button>
        <button class="mut" style="margin:0;padding:4px 10px" onclick="CompIng.cargar()">🔄 Actualizar</button>
      </div>
      ${E.error?`<div style="color:#b91c1c;margin-bottom:6px">No pude leer los ingresos: ${esc(E.error)}</div>`:""}
      ${E.cargando&&!todos.length?`<div style="color:#6b7280">Cargando…</div>`:""}
      ${!E.cargando&&!E.error&&!l.length?`<div style="color:#6b7280">${todos.length?"Ningún ingreso con ese filtro.":"No hay ingresos en esas fechas."}</div>`:""}
      ${l.length?`<div style="max-height:440px;overflow:auto;border:1px solid #e5e7eb;border-radius:8px">
        <table style="width:100%;border-collapse:collapse;font-size:13px">
          <thead><tr style="position:sticky;top:0;background:#1e3a8a;color:#fff;text-align:left">
            <th style="padding:6px">Fecha ingreso</th><th>Sede</th><th>Pedido</th><th>Proveedor</th><th>Factura</th><th>Ingreso ERP</th>
            <th style="text-align:right">Total factura DIAN</th><th style="text-align:right">Total ERP</th><th style="text-align:right">Diferencia</th><th>Estado</th><th>Quién</th><th>Ver</th></tr></thead>
          <tbody>${filas}</tbody></table></div>`:""}
      <div style="font-size:12px;color:#6b7280;margin-top:6px">Diferencia = Total ERP − Total DIAN. Hasta $${TOL} se toma como redondeo. El total del ERP lo guarda el agente cada vez que ingresa una factura (desde el 29/12/2026); los ingresos hechos a mano no lo tienen.</div>
    </details>`;
    c.querySelectorAll("td").forEach(td=>{ if(!td.style.padding) td.style.padding="5px 6px"; td.style.borderBottom="1px solid #f1f5f9"; });
    if (activo) { const el=document.getElementById("cmpBuscar"); if(el){ el.focus(); const n=el.value.length; try{ el.setSelectionRange(n,n); }catch(e){} } }
  }

  async function excel(){
    const l = visibles(); if(!l.length){ alert("No hay ingresos para bajar con ese filtro."); return; }
    const ExcelJS = await new Promise((res,rej)=>{ if(window.ExcelJS) return res(window.ExcelJS); const s=document.createElement("script"); s.src="https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js"; s.onload=()=>window.ExcelJS?res(window.ExcelJS):rej(new Error("no cargo ExcelJS")); s.onerror=()=>rej(new Error("no cargo ExcelJS")); document.head.appendChild(s); });
    const wb = new ExcelJS.Workbook(); wb.creator="Banco de Facturas";
    const cols = ["Fecha ingreso","Sede","Pedido","Proveedor","Factura","Ingreso ERP","Total factura DIAN","Total ERP","Diferencia","Estado","Quién"];
    const anchos = [13,24,12,40,16,14,18,16,14,18,10];
    const hoja = (nombre, filas) => {
      const ws = wb.addWorksheet(nombre,{views:[{state:"frozen",ySplit:1}]}); ws.addRow(cols);
      const e=ws.getRow(1); e.font={bold:true,color:{argb:"FFFFFFFF"}}; e.eachCell(c=>{ c.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF1E3A8A"}}; });
      filas.forEach(x => { const r=ws.addRow([x.fecha,x.sede,x.pedido,x.proveedor,x.factura,x.ingreso,x.dian,x.erp,x.dif,x.est.txt.replace(/^[^A-Za-zÁ-ú]+/,""),x.quien]);
        if (x.est.k==="dif") r.eachCell(c=>{ c.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFFEE2E2"}}; }); });
      cols.forEach((c,i)=>{ ws.getColumn(i+1).width=anchos[i]; if(i>=6&&i<=8) ws.getColumn(i+1).numFmt="#,##0;[Red]-#,##0"; });
      ws.autoFilter={from:{row:1,column:1},to:{row:1,column:cols.length}};
    };
    hoja("Comparativo", l);
    const dif = l.filter(x=>x.est.k==="dif"); if (dif.length) hoja("Con diferencia", dif);
    const buf = await wb.xlsx.writeBuffer(); const a=document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buf],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
    a.download = "Comparativo_ingresos_DIAN_vs_ERP_"+E.desde+"_a_"+E.hasta+".xlsx"; document.body.appendChild(a); a.click(); a.remove();
  }

  // (29/12/2026) «dame la opcion de abrir la foto que sube la sede, para validar los precios de cada articulo»
  // Foto: la que subio la sede al recibir (factura_foto del pedido amarrado); si no hay, la foto/recibo guardado en la factura.
  async function foto(cufe){
    const x = E.filas.find(r=>r.cufe===cufe); if(!x) return;
    if (typeof verPdfArchivo!=="function"){ alert("No pude abrir el visor."); return; }
    try{
      let ids = x.pedidoId ? [x.pedidoId] : [];
      const rp = await SB.from("pedidos").select("id").eq("factura_cufe",cufe).limit(10); (rp.data||[]).forEach(p=>{ if(!ids.includes(p.id)) ids.push(p.id); });
      if (ids.length){
        const r = await SB.from("factura_foto").select("foto,id").in("pedido_id",ids).not("foto","is",null).order("id",{ascending:false}).limit(1);
        if (r.data && r.data[0]) return verPdfArchivo(r.data[0].foto);
      }
      if (x.recibo) return verPdfArchivo(x.recibo);
      alert("Esta factura no tiene foto subida por la sede."+(x.pdf?" Puedes ver el PDF de la DIAN con 📄.":""));
    }catch(e){ alert("No pude buscar la foto: "+((e&&e.message)||e)); }
  }
  // (29/12/2026) «dame la opcion de modificar cuando ya lo cambie en el erp»: se escribe el total con el que quedo en el ERP
  // (por defecto el de la factura DIAN). Guarda facturas.total_erp y deja el cambio en el historial (de cuanto a cuanto y quien).
  const leerPlata = t => { let x=String(t||"").replace(/[^\d.,-]/g,""); if(!x) return NaN; const i=Math.max(x.lastIndexOf("."),x.lastIndexOf(","));
    let ent=x, dec=""; if(i>=0 && x.length-i-1!==3){ ent=x.slice(0,i); dec=x.slice(i+1); } return Number(ent.replace(/[.,]/g,"")+(dec?"."+dec:"")); };
  async function corregir(cufe){
    const x = E.filas.find(r=>r.cufe===cufe); if(!x) return;
    const sug = x.dian!=null ? Math.round(x.dian).toLocaleString("es-CO") : "";
    const v = prompt("Ya lo corregiste en el ERP.\n\n"+x.proveedor+" · factura "+x.factura+" · ingreso "+x.ingreso+"\nTotal factura DIAN: "+plata(x.dian)+"\nTotal ERP antes: "+plata(x.erp)+"\n\nEscribe el total con el que quedó ahora en el ERP:", sug);
    if (v==null) return;
    const n = leerPlata(v);
    if (!isFinite(n) || n<=0){ alert("Ese valor no es un número válido."); return; }
    const antes = x.erp;
    const { error } = await SB.from("facturas").update({ total_erp:n, total_erp_en:new Date().toISOString() }).eq("cufe",cufe);
    if (error){ alert("No pude guardar: "+error.message); return; }
    try{ SB.from("historial").insert({ accion:"comparativo: total ERP corregido", detalle:(x.pedido||"")+" · "+x.proveedor+" · factura "+x.factura+" · ingreso "+x.ingreso+" · de "+(antes!=null?antes:"sin dato")+" a "+n+" (DIAN "+x.dian+")", usuario:(typeof usuario!=="undefined"&&usuario)?usuario.id:null }).then(()=>{},()=>{}); }catch(e){}
    x.erp = n; x.dif = x.dian!=null ? Math.round((n-x.dian)*100)/100 : null; x.est = estadoDe(x);
    pintar();
    if (x.est.k==="dif") alert("Guardado. Todavía queda una diferencia de "+plata(x.dif)+" con la factura DIAN.");
  }
  function pdf(cufe){ const x=E.filas.find(r=>r.cufe===cufe); if(x&&x.pdf&&typeof verPdfArchivo==="function") verPdfArchivo(x.pdf); }

  window.CompIng = {
    foto, pdf, corregir,
    // se llama cada vez que se pinta la cola de ingresos: carga la primera vez y luego cada 5 minutos como maximo
    iniciar(){ if(!puedeVer()){ pintar(); return; } if(!E.cargado || Date.now()-E.cargado > 5*60000) cargar(); else { const c=document.getElementById("comparativoIngresos"); if(c&&!c.innerHTML) pintar(); } },
    cargar, excel,
    toggle(v){ E.abierto=!!v; },
    fechas(){ const d=document.getElementById("cmpDesde"), h=document.getElementById("cmpHasta"); E.desde=(d&&d.value)||""; E.hasta=(h&&h.value)||""; if(E.desde&&E.hasta&&E.desde>E.hasta){ const t=E.desde; E.desde=E.hasta; E.hasta=t; } cargar(); },
    solo(v){ E.solo=!!v; pintar(); },
    buscar(v){ E.buscar=String(v||""); clearTimeout(E._t); E._t=setTimeout(pintar,180); },
    _estado: E, _estadoDe: estadoDe
  };
})();
