-- ============================================================
--  total_erp.sql  -  COMPARATIVO DE INGRESOS (DIAN vs ERP)  -  29/12/2026   ADITIVO
--  Pedido del usuario: ver rapido, en la misma pantalla de la cola de ingresos, el total de la factura DIAN y el total con el
--  que quedo el ingreso en el ERP, para encontrar novedades de precio antes del dia de contabilidad.
--  El agente ya calcula cuanto suma el ERP antes de guardar ("cuadra: el ERP suma $X"); desde ahora lo deja aqui.
--  Solo se AGREGAN dos columnas vacias (nada se borra ni se cambia). El agente escribe con la llave de servicio.
-- ============================================================
alter table facturas add column if not exists total_erp numeric;
alter table facturas add column if not exists total_erp_en timestamptz;
