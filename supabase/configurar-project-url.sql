-- Brújula de Vida — guarda en Vault la dirección de ESTE proyecto, para que
-- las tareas programadas (pg_cron) llamen a sus propias funciones.
--
-- Se ejecuta una vez en cada proyecto, con SU dirección:
--   Supabase → el proyecto → Project Settings → API (o Data API) → Project URL
--   (tiene la forma https://xxxxxxxxxxxxxxxxxxxx.supabase.co).
-- Comprueba arriba a la izquierda del panel en qué proyecto estás antes de
-- pulsar Run: en DEV va la URL de DEV y en PROD la de PROD.
--
-- No es un secreto (la dirección es pública), pero vive en Vault junto al
-- secreto de cron para que la migración no tenga ninguna dirección escrita.
--
-- NO lo ejecutes todavía: es un paso del plan de ENTORNOS.md.

do $$
declare
  -- ▼ cambia SOLO esto ▼
  url text := 'https://PEGA_AQUI_EL_REF_DE_ESTE_PROYECTO.supabase.co';
  sid uuid := (select id from vault.secrets where name = 'project_url');
begin
  if url !~ '^https://[a-z0-9]{20}\.supabase\.co$' then
    raise exception 'Esa no es una Project URL de Supabase: %', url;
  end if;
  if sid is null then
    perform vault.create_secret(url, 'project_url', 'Dirección de este proyecto: pg_cron llama a sus propias funciones');
  else
    perform vault.update_secret(sid, url);
  end if;
end $$;

-- Comprobación: tiene que salir la dirección de este proyecto.
select decrypted_secret as project_url from vault.decrypted_secrets where name = 'project_url';
