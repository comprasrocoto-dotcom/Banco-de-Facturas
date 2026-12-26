-- ============================================================
--  ENVIAR A CONTABILIDAD PEDIDOS CON INGRESO ERP AUNQUE NO TENGAN FACTURA DE LA DIAN  (26/12/2026, pedido del usuario)
--  «Ya tienen amarrado el numero del ERP ... asi no tenga amarrada la factura de la DIAN, pasalos para enviar a contabilidad»
--  Un pedido con pedido_erp (ej. FCRC6159), sin factura_cufe y no anulado sale en «Por enviar a contabilidad» con la FOTO de la
--  factura que subio la sede como soporte. Al confirmar el envio queda en esta tabla (mismo lote que las facturas).
--  Si despues llega la factura de la DIAN de ese pedido, la web la cuenta como YA ENVIADA (mismo lote): no se manda dos veces.
--  SOLO AGREGA: una tabla y una funcion nueva; contabilidad_anular_lote se amplia para devolver tambien estos pedidos.
--  contabilidad_marcar (facturas) NO cambia. Repetirlo no hace nada.
-- ============================================================
create table if not exists contabilidad_envio_pedido (
  pedido_id  bigint primary key references pedidos(id) on delete cascade,
  lote_id    bigint not null references contabilidad_lote(id),
  enviada_en timestamptz not null default now()
);
create index if not exists contabilidad_envio_pedido_lote on contabilidad_envio_pedido (lote_id);
alter table contabilidad_envio_pedido enable row level security;
drop policy if exists cep_leer on contabilidad_envio_pedido;
create policy cep_leer on contabilidad_envio_pedido for select to authenticated using (mi_rol() = any (array['admin', 'pagos']));
revoke all on contabilidad_envio_pedido from anon;
grant select on contabilidad_envio_pedido to authenticated;

-- marca en UN lote las facturas (p_cufes) y los pedidos sin factura DIAN (p_pedidos)
create or replace function contabilidad_marcar_con_pedidos(p_cufes text[], p_pedidos bigint[], p_nota text default null, p_usuario text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_lote bigint; v_nf integer := 0; v_np integer := 0;
        v_total integer := coalesce(cardinality(p_cufes), 0) + coalesce(cardinality(p_pedidos), 0);
begin
  if coalesce(auth.role(), '') <> 'service_role' and mi_rol() not in ('admin', 'pagos') then
    raise exception 'Solo admin o pagos marcan envios a contabilidad.' using errcode = '42501';
  end if;
  if v_total = 0 then raise exception 'No hay documentos para marcar.' using errcode = '22023'; end if;
  insert into contabilidad_lote (creado_por, nota) values (nullif(btrim(coalesce(p_usuario, '')), ''), nullif(btrim(coalesce(p_nota, '')), ''))
  returning id into v_lote;
  if coalesce(cardinality(p_cufes), 0) > 0 then
    insert into contabilidad_envio (factura_cufe, lote_id)
    select distinct c, v_lote from unnest(p_cufes) as c where exists (select 1 from facturas f where f.cufe = c)
    on conflict (factura_cufe) do nothing;
    get diagnostics v_nf = row_count;
  end if;
  if coalesce(cardinality(p_pedidos), 0) > 0 then
    insert into contabilidad_envio_pedido (pedido_id, lote_id)
    select distinct x, v_lote from unnest(p_pedidos) as x
     where exists (select 1 from pedidos p where p.id = x and coalesce(btrim(p.pedido_erp), '') <> '' and p.estado <> 'anulado')
    on conflict (pedido_id) do nothing;
    get diagnostics v_np = row_count;
  end if;
  if v_nf + v_np = 0 then raise exception 'Esos documentos ya estaban enviados a contabilidad: no se marco nada.' using errcode = '22023'; end if;
  update contabilidad_lote set cantidad = v_nf + v_np where id = v_lote;
  insert into historial (accion, detalle) values ('envio a contabilidad', 'lote ' || v_lote || ': ' || v_nf || ' factura(s) + ' || v_np || ' pedido(s) con ingreso ERP sin factura DIAN'
    || case when v_total > v_nf + v_np then ' (' || (v_total - v_nf - v_np) || ' ya estaban enviados)' else '' end);
  return jsonb_build_object('lote', v_lote, 'marcadas', v_nf + v_np, 'facturas', v_nf, 'pedidos', v_np, 'ya_estaban', v_total - v_nf - v_np);
end $$;
revoke all on function contabilidad_marcar_con_pedidos(text[], bigint[], text, text) from public, anon;
grant execute on function contabilidad_marcar_con_pedidos(text[], bigint[], text, text) to authenticated;

-- DESHACER un lote: igual que antes y ahora tambien devuelve sus pedidos sin factura DIAN a «por enviar»
create or replace function contabilidad_anular_lote(p_lote bigint, p_usuario text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer; v_p integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' and mi_rol() <> 'admin' then
    raise exception 'Solo un administrador puede deshacer un envio.' using errcode = '42501';
  end if;
  delete from contabilidad_envio where lote_id = p_lote;
  get diagnostics v_n = row_count;
  delete from contabilidad_envio_pedido where lote_id = p_lote;
  get diagnostics v_p = row_count;
  update contabilidad_lote set anulado = true, anulado_en = now(), anulado_por = nullif(btrim(coalesce(p_usuario, '')), '') where id = p_lote;
  insert into historial (accion, detalle) values ('envio a contabilidad deshecho', 'lote ' || p_lote || ': ' || (v_n + v_p) || ' documento(s) vuelven a por enviar');
  return v_n + v_p;
end $$;
grant execute on function contabilidad_anular_lote(bigint, text) to authenticated;

notify pgrst, 'reload schema';
