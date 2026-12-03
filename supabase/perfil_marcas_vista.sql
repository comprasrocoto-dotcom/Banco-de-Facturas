-- ============================================================
--  VISTA POR MARCAS DEL ADMINISTRADOR  (02/12/2026, pedido del usuario)
--  «a Vanesa y a mi nos salga solo malangas (Arrebatao) y Rocoto ... a mi que solo me salga informacion de estas marcas»
--  Los analistas se restringen con perfil_sede (supabase/analista_sedes.sql: la base lo hace cumplir).
--  El ADMINISTRADOR sigue viendo todo en la base (usuarios, configuracion, agente); esta columna solo le dice a la WEB que muestre
--  unicamente estas marcas en el banco, los pedidos y los selectores (con «ver todas» para abrir las demas en esa pestaña).
--  Solo AGREGA una columna; vacia o null = todas las marcas (como antes). Repetirlo no hace nada.
-- ============================================================
alter table public.perfiles add column if not exists marcas_vista int[];
comment on column public.perfiles.marcas_vista is 'Marcas (marcas.id) que la web le muestra a este usuario administrador. Null o vacio = todas.';

-- Mariluz (administradora): Rocoto (5) y Arrebatao (1)
update public.perfiles set marcas_vista = array[5, 1]
 where nombre = 'MARILUZ LOPEZ SOSSA' and rol = 'admin' and marcas_vista is null;

notify pgrst, 'reload schema';
