-- Brújula de Vida — esquema base, igual para DEV y PROD.
--
-- Es supabase/schema.sql convertido en migración para que los dos proyectos
-- tengan exactamente lo mismo. Diferencias con schema.sql:
--   · No lleva la dirección de ningún proyecto: las tareas programadas leen la
--     de su propio proyecto del secreto 'project_url' de Vault (ver
--     supabase/configurar-project-url.sql). Así la misma migración sirve para
--     DEV y para PROD y un proyecto nunca llama a las funciones del otro.
--   · Sin ese secreto, las tareas programadas no llaman a nada (no fallan a
--     ciegas contra otra dirección).
--   · No reinstala pg_net ni borra nada que exista: en un proyecto nuevo
--     no hay nada que mover.
--
-- No crea usuarios ni copia datos. Cada proyecto genera su propio secreto de
-- cron dentro de su Vault: el de DEV y el de PROD nunca son el mismo.
--
-- Es idempotente: se puede volver a ejecutar sin duplicar nada. Los «drop …
-- if exists» de abajo solo quitan una regla para volver a crearla igual.
--
-- NO la ejecutes todavía: forma parte del plan de ENTORNOS.md y cada paso
-- necesita tu autorización.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault;
create extension if not exists pgcrypto with schema extensions;

-- ══════════════════════════════════════════════════ estado sincronizado
create table if not exists public.states (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  state      jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.states enable row level security;

drop policy if exists "estado: lectura propia" on public.states;
create policy "estado: lectura propia" on public.states
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "estado: alta propia" on public.states;
create policy "estado: alta propia" on public.states
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "estado: edición propia" on public.states;
create policy "estado: edición propia" on public.states
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Tope de tamaño: la clave pública está en el código, así que cualquiera con
-- cuenta puede escribir su fila sin pasar por la app.
alter table public.states drop constraint if exists states_tamano;
alter table public.states add constraint states_tamano
  check (pg_column_size(state) < 6 * 1024 * 1024 and jsonb_typeof(state) = 'object');

-- updated_at lo fija siempre el servidor: ningún reloj de cliente puede hacer
-- que un dispositivo pise los datos de otro.
create or replace function public.tocar_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists states_updated_at on public.states;
create trigger states_updated_at
  before insert or update on public.states
  for each row execute function public.tocar_updated_at();

-- ══════════════════════════════════════════════════ suscripciones push
create table if not exists public.push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  endpoint      text not null unique,
  p256dh        text not null,
  auth          text not null,
  reminder_hour int not null default 20 check (reminder_hour between 0 and 23),
  tz            text not null default 'UTC',
  last_sent_on  date,
  created_at    timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;

-- La dirección tiene que ser de un servicio de notificaciones de verdad: si no,
-- cualquiera con cuenta podría hacer que el servidor llamara a donde quisiera.
alter table public.push_subscriptions drop constraint if exists push_longitudes;
alter table public.push_subscriptions add constraint push_longitudes check (
  char_length(endpoint) <= 1000
  and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'
  and char_length(p256dh) <= 200 and char_length(auth) <= 100 and char_length(tz) <= 64
);

-- Unos pocos dispositivos por cuenta.
create or replace function public.limitar_suscripciones() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.push_subscriptions where user_id = new.user_id) >= 10 then
    raise exception 'Demasiados dispositivos con recordatorio en esta cuenta.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
drop trigger if exists push_limite on public.push_subscriptions;
create trigger push_limite
  before insert on public.push_subscriptions
  for each row execute function public.limitar_suscripciones();

drop policy if exists "push: lectura propia" on public.push_subscriptions;
create policy "push: lectura propia" on public.push_subscriptions
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "push: alta propia" on public.push_subscriptions;
create policy "push: alta propia" on public.push_subscriptions
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "push: edición propia" on public.push_subscriptions;
create policy "push: edición propia" on public.push_subscriptions
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "push: borrado propio" on public.push_subscriptions;
create policy "push: borrado propio" on public.push_subscriptions
  for delete to authenticated using (auth.uid() = user_id);

-- ══════════════════════════════════════════════════ quién puede tocar qué
--   · sin sesión (anon), nada;
--   · con sesión, leer y escribir su propia fila (las reglas de arriba).
revoke all on table public.states, public.push_subscriptions from anon;
revoke all on table public.states, public.push_subscriptions from authenticated;
grant select, insert, update on table public.states to authenticated;
grant select, insert, update, delete on table public.push_subscriptions to authenticated;

-- Las funciones de abajo no se pueden llamar desde la app.
revoke all on function public.tocar_updated_at() from public, anon, authenticated;
revoke all on function public.limitar_suscripciones() from public, anon, authenticated;

-- Lo que se cree en el futuro empieza cerrado para quien no ha iniciado sesión.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on functions from anon;

-- ══════════════════════════════════════════════════ llamadas programadas
-- Cada proyecto genera su propio secreto de cron dentro de su Vault.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'cron_secret',
      'Cabecera x-cron-secret con la que pg_cron llama a las Edge Functions');
  end if;
end $$;

-- Solo el servidor (service_role) puede preguntar si un valor es el secreto.
create or replace function public.cron_secret_ok(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'cron_secret' and decrypted_secret = s
  );
$$;
revoke all on function public.cron_secret_ok(text) from public, anon, authenticated;
grant execute on function public.cron_secret_ok(text) to service_role;

-- Las tareas llaman a las funciones de SU proyecto: la dirección sale de
-- 'project_url' en Vault. Si falta o no tiene forma de dirección de Supabase,
-- no se llama a nada.
select cron.unschedule('brujula-recordatorios') where exists (
  select 1 from cron.job where jobname = 'brujula-recordatorios'
);
select cron.schedule(
  'brujula-recordatorios',
  '*/15 * * * *',
  $$
  select net.http_post(
    url     := u.url || '/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
                 (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  from (select decrypted_secret as url from vault.decrypted_secrets where name = 'project_url') u
  where u.url ~ '^https://[a-z0-9]{20}\.supabase\.co$';
  $$
);

select cron.unschedule('brujula-correo-semanal') where exists (
  select 1 from cron.job where jobname = 'brujula-correo-semanal'
);
select cron.schedule(
  'brujula-correo-semanal',
  '0 8 * * 0',   -- cada domingo a las 08:00 UTC
  $$
  select net.http_post(
    url     := u.url || '/functions/v1/send-weekly-email',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
                 (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  from (select decrypted_secret as url from vault.decrypted_secrets where name = 'project_url') u
  where u.url ~ '^https://[a-z0-9]{20}\.supabase\.co$';
  $$
);
