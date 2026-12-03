-- ============================================================
--  EL AGENTE DEL ADMINISTRADOR SOLO INGRESA SUS MARCAS  (03/12/2026, pedido del usuario)
--  «ayudame para que el agente mio no lance ingresos de 123 wok, sin par ni casa de nadie»
--  El agente decide que pedidos procesa con alcance_de(quien pidio la orden) (lib/alcance.js: sedes + pedidos sin sede). Para un
--  administrador era «todo». Ahora, SOLO cuando pregunta el agente (llave de servicio) y el administrador tiene perfiles.marcas_vista
--  (supabase/perfil_marcas_vista.sql: Mariluz = Rocoto y Arrebatao), el alcance son las sedes de esas marcas.
--  Efectos: sus ordenes solo ingresan Rocoto/Arrebatao; ingreso_listos (auto) igual; y orden_tomar ya no deja que el PC de otro analista
--  tome sus ordenes (porque quedan «restringidas»). La WEB no cambia: mi_alcance() llama a alcance_de como usuario normal (no servicio).
--  Analistas: igual que antes (sus sedes de perfil_sede).
-- ============================================================
create or replace function alcance_de(p_user uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_rol text; v_nombre text; v_correo text; v_sedes jsonb; v_marcas int[]; v_restr boolean;
begin
  if not (coalesce(auth.role(), '') = 'service_role' or p_user = auth.uid()) then raise exception 'sin permiso' using errcode = '42501'; end if;
  select case when activo then rol else 'inactivo' end, nombre, correo_avisos, marcas_vista into v_rol, v_nombre, v_correo, v_marcas from perfiles where user_id = p_user;
  select coalesce(jsonb_agg(sede_id order by sede_id), '[]'::jsonb) into v_sedes from perfil_sede where user_id = p_user;
  v_restr := (coalesce(v_rol, '') = 'pagos' and jsonb_array_length(v_sedes) > 0);
  -- (03/12/2026) administrador con marcas_vista: para el AGENTE, solo las sedes de esas marcas
  if coalesce(auth.role(), '') = 'service_role' and coalesce(v_rol, '') = 'admin' and coalesce(array_length(v_marcas, 1), 0) > 0 then
    select coalesce(jsonb_agg(s.id order by s.id), '[]'::jsonb) into v_sedes from sedes s where s.marca_id = any (v_marcas);
    v_restr := jsonb_array_length(v_sedes) > 0;
  end if;
  return jsonb_build_object('user_id', p_user, 'nombre', v_nombre, 'correo_avisos', v_correo, 'rol', coalesce(v_rol, 'desconocido'),
                            'restringido', v_restr, 'sedes', v_sedes);
end $$;
