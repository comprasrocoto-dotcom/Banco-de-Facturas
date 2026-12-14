-- ============================================================
--  REVISAR EL NUMERO DE LA FOTO ANTES DE GUARDARLA  (14/12/2026, pedido del usuario)
--  «Obligalos a que si el numero que digitan no es igual al de la factura no los deje avanzar»
--  Ej.: la sede escribio LFE662505 y la factura de Lacteos Buenos Aires era LFE682505 -> nunca se amarraba sola.
--  La web pregunta ANTES de guardar la foto. Compara con las facturas de ESE proveedor (por NIT) que llegaron al banco
--  en los ultimos 90 dias (sin IA, reglas fijas):
--    ok        -> el numero existe en el banco: sigue.
--    formato   -> el proveedor siempre usa un prefijo (ej. LFE) y el numero escrito trae otro: NO deja seguir.
--    rango     -> mismo prefijo, pero el consecutivo esta muy lejos de los ultimos de ese proveedor: NO deja seguir.
--    no_esta   -> formato y consecutivo creibles pero esa factura aun no llega: la web pide escribirlo 2 veces y muestra
--                 las facturas de ese proveedor que llegaron y no tienen pedido (para elegir la correcta).
--    sin_historial -> no hay facturas de ese proveedor para comparar: se pide escribirlo 2 veces.
--  Solo LEE. Funcion nueva; no toca nada de lo que ya existe. Repetirlo no hace nada.
-- ============================================================
create or replace function factura_foto_revisar_numero(p_pedido_id bigint, p_numero text, p_tipo text default 'factura')
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_ped pedidos%rowtype; v_num text; v_nit text; v_pref text; v_dig numeric; v_total int; v_pref_top text; v_pref_n int;
        v_min numeric; v_max numeric; v_ult jsonb; v_libres jsonb; v_nc boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role' and auth.uid() is null then raise exception 'sin permiso' using errcode = '42501'; end if;
  select * into v_ped from pedidos where id = p_pedido_id;
  if not found then raise exception 'Ese pedido no existe.' using errcode = '22023'; end if;
  v_num := upper(regexp_replace(coalesce(p_numero, ''), '[^A-Za-z0-9]', '', 'g'));
  v_nit := left(regexp_replace(coalesce(v_ped.nit_proveedor, ''), '[^0-9]', '', 'g'), 9);
  v_nc := coalesce(p_tipo, 'factura') = 'nota_credito';
  if v_num = '' or length(v_nit) < 6 then
    return jsonb_build_object('estado', 'sin_historial', 'proveedor', v_ped.proveedor_texto);
  end if;

  create temp table if not exists _ffr (num text, pref text, dig numeric, fecha date, total numeric, libre boolean) on commit drop;
  truncate _ffr;
  insert into _ffr
  select x.num, substring(x.num from '^[A-Z]*'),
         case when length(coalesce(substring(x.num from '[0-9]+$'), '')) between 1 and 15 then substring(x.num from '[0-9]+$')::numeric end,
         x.fecha_emision, x.total,
         not exists (select 1 from pedidos q where q.factura_cufe = x.cufe)
    from (select f.cufe, f.fecha_emision, f.total,
                 upper(regexp_replace(coalesce(nullif(f.documento, ''), coalesce(f.prefijo, '') || coalesce(f.folio, '')), '[^A-Za-z0-9]', '', 'g')) num
            from facturas f
           where left(regexp_replace(coalesce(f.nit_emisor, ''), '[^0-9]', '', 'g'), 9) = v_nit
             and f.fecha_emision >= current_date - 90
             and (case when v_nc then f.tipo = 'nota_credito' else coalesce(f.tipo, 'factura') <> 'nota_credito' end)) x
   where x.num <> '';

  v_pref := substring(v_num from '^[A-Z]*');
  v_dig := case when length(coalesce(substring(v_num from '[0-9]+$'), '')) between 1 and 15 then substring(v_num from '[0-9]+$')::numeric end;
  -- igual, o la sede escribio solo el consecutivo sin el prefijo (asi tambien se amarra), o le falto un pedazo del inicio
  if exists (select 1 from _ffr where num = v_num or (v_pref = '' and dig = v_dig) or (length(v_num) >= 4 and num like '%' || v_num)) then
    return jsonb_build_object('estado', 'ok', 'proveedor', v_ped.proveedor_texto);
  end if;

  select count(*) into v_total from _ffr;
  select coalesce(jsonb_agg(num order by fecha desc, num desc), '[]'::jsonb) into v_ult from (select num, fecha from _ffr order by fecha desc, num desc limit 3) u;
  select coalesce(jsonb_agg(jsonb_build_object('numero', num, 'fecha', fecha, 'total', total) order by fecha desc, num desc), '[]'::jsonb) into v_libres
    from (select num, fecha, total from _ffr where libre order by fecha desc, num desc limit 8) l;
  if v_total < 3 then
    return jsonb_build_object('estado', case when v_total = 0 then 'sin_historial' else 'no_esta' end, 'proveedor', v_ped.proveedor_texto, 'ultimas', v_ult, 'libres', v_libres);
  end if;

  select pref, count(*) into v_pref_top, v_pref_n from _ffr group by pref order by count(*) desc limit 1;

  -- formato: el proveedor usa (casi) siempre el mismo prefijo y el escrito es otro
  -- (sin prefijo se acepta: muchas sedes escriben solo el consecutivo y asi tambien se amarra)
  if v_pref <> '' and v_pref_n >= greatest(3, ceil(v_total * 0.8)) and v_pref is distinct from v_pref_top
     and not exists (select 1 from _ffr where pref = v_pref) then
    return jsonb_build_object('estado', 'formato', 'proveedor', v_ped.proveedor_texto, 'ultimas', v_ult, 'libres', v_libres, 'prefijo', v_pref_top);
  end if;

  -- rango: mismo prefijo pero el consecutivo esta muy lejos de los ultimos 30 dias (ej. LFE662505 cuando van por LFE682xxx).
  -- Sin prefijo se compara con el prefijo que mas usa el proveedor.
  if v_pref = '' then v_pref := v_pref_top; end if;
  select min(dig), max(dig) into v_min, v_max from _ffr where pref = v_pref and dig is not null and fecha >= current_date - 30;
  if v_dig is not null and v_min is not null and (select count(*) from _ffr where pref = v_pref and dig is not null and fecha >= current_date - 30) >= 3
     and (v_dig < v_min - greatest(50, (v_max - v_min) * 0.5) or v_dig > v_max + greatest(500, (v_max - v_min) * 2)) then
    return jsonb_build_object('estado', 'rango', 'proveedor', v_ped.proveedor_texto, 'ultimas', v_ult, 'libres', v_libres);
  end if;

  return jsonb_build_object('estado', 'no_esta', 'proveedor', v_ped.proveedor_texto, 'ultimas', v_ult, 'libres', v_libres);
end $$;
revoke all on function factura_foto_revisar_numero(bigint, text, text) from public, anon;
grant execute on function factura_foto_revisar_numero(bigint, text, text) to authenticated;

notify pgrst, 'reload schema';
