-- ============================================================
--  HORA DESDE LA QUE LA SEDE RECIBE MERCANCIA  (02/12/2026, pedido del usuario)
--  «cuando la sede haga pedido sea obligatorio la hora de inicio de recepcion de mercancia ... que pongan desde que horas
--   pueden empezar a recibir mercancia» -> se le informa al proveedor en el PDF, el correo y el WhatsApp del pedido.
--  Solo AGREGA una columna (texto 'HH:MM', 24 horas). Los pedidos viejos quedan en blanco (en la orden sale el horario de la sede).
--  La obligatoriedad la pone la pantalla de «Nuevo pedido» (el agente y los pedidos viejos no se rompen). Repetirlo no hace nada.
-- ============================================================
alter table public.pedidos add column if not exists hora_recepcion text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'pedidos_hora_recepcion_formato') then
    alter table public.pedidos add constraint pedidos_hora_recepcion_formato
      check (hora_recepcion is null or hora_recepcion ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
  end if;
end $$;

comment on column public.pedidos.hora_recepcion is 'Hora (HH:MM) desde la que hay alguien en la sede para recibir la mercancia de este pedido. Se informa al proveedor.';

notify pgrst, 'reload schema';
