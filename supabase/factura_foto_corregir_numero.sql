-- ============================================================
--  CORREGIR EL NUMERO DE UNA FOTO DE FACTURA  (02/12/2026, pedido del usuario)
--  «Dame la opcion de modificar este campo, ya que algunas sedes las ponen mal en ocasiones»
--  Ej.: la sede escribio DVDM7811720 y la factura es FVDM7811720 -> nunca se amarraba sola.
--  El administrador o un analista (de esa sede) corrige el numero de una foto que esta ESPERANDO o con NOVEDAD,
--  y en el mismo momento se vuelve a intentar amarrar (factura_foto_intentar, la misma regla de siempre).
--  Solo AGREGA: tres columnas de rastro (que habia escrito la sede, quien corrigio y cuando) y una funcion nueva.
--  No toca las funciones existentes. Repetirlo no hace nada.
-- ============================================================
alter table public.factura_foto add column if not exists numero_original text;
alter table public.factura_foto add column if not exists corregido_por uuid;
alter table public.factura_foto add column if not exists corregido_en timestamptz;

create or replace function factura_foto_corregir_numero(p_id bigint, p_numero text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x factura_foto%rowtype; v_ped pedidos%rowtype; v_num text; v_estado text;
begin
  select * into x from factura_foto where id = p_id for update;
  if not found then raise exception 'Ese documento no existe.' using errcode = '22023'; end if;
  select * into v_ped from pedidos where id = x.pedido_id;
  if coalesce(auth.role(), '') <> 'service_role' and coalesce(mi_rol(), '') not in ('admin', 'pagos') then
    raise exception 'Solo el administrador o un analista puede corregir el número.' using errcode = '42501';
  end if;
  if coalesce(auth.role(), '') <> 'service_role' and analista_restringido() and not (v_ped.sede_id = any (analista_sedes())) then
    raise exception 'Ese pedido es de otra sede.' using errcode = '42501';
  end if;
  if x.estado not in ('ESPERANDO', 'NOVEDAD') then
    raise exception 'Este documento ya no está esperando (estado: %): no se puede cambiar el número.', lower(x.estado) using errcode = '22023';
  end if;
  if coalesce(x.tipo_doc, 'factura') not in ('factura', 'nota_credito') then
    raise exception 'Solo las facturas y notas crédito tienen número para amarrar.' using errcode = '22023';
  end if;
  v_num := upper(regexp_replace(coalesce(p_numero, ''), '[^A-Za-z0-9]', '', 'g'));
  if v_num = '' or v_num !~ '[0-9]' then raise exception 'Escribe el número del documento (como sale en el papel).' using errcode = '22023'; end if;
  if v_num = x.numero then raise exception 'Es el mismo número que ya tiene (%).', v_num using errcode = '22023'; end if;
  update factura_foto set numero = v_num, numero_original = coalesce(numero_original, x.numero),
         corregido_por = auth.uid(), corregido_en = now(), estado = 'ESPERANDO', motivo = null, factura_cufe = null
   where id = p_id;
  v_estado := factura_foto_intentar(p_id);
  select * into x from factura_foto where id = p_id;
  return jsonb_build_object('id', p_id, 'estado', v_estado, 'motivo', x.motivo, 'numero', x.numero, 'numero_original', x.numero_original, 'tipo', x.tipo_doc,
    'documento', (select coalesce(nullif(documento, ''), coalesce(prefijo, '') || coalesce(folio, '')) from facturas where cufe = x.factura_cufe));
end $$;
revoke all on function factura_foto_corregir_numero(bigint, text) from public, anon;
grant execute on function factura_foto_corregir_numero(bigint, text) to authenticated;

notify pgrst, 'reload schema';
