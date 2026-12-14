-- W2 BORBA LOCADORA — executar no SQL Editor do projeto Supabase.
-- Não exponha a chave service_role no navegador.

create extension if not exists pgcrypto;

create table if not exists public.administrators (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 2 and 120),
  created_at timestamptz not null default now()
);

create table if not exists public.operators (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  phone text check (phone is null or length(phone) <= 40),
  job_title text not null default '' check (length(job_title) <= 100),
  equipment text not null default '' check (length(equipment) <= 120),
  shift_start time not null default '07:00',
  lunch_start time not null default '11:00',
  lunch_end time not null default '12:00',
  shift_end time not null default '17:00',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (lunch_end > lunch_start),
  check (shift_end > shift_start),
  check (lunch_start >= shift_start and lunch_end <= shift_end)
);

create unique index if not exists operators_full_name_unique on public.operators (lower(full_name));
create index if not exists operators_active_name_idx on public.operators (is_active, full_name);

create table if not exists public.worksites (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 160),
  contracting_company text not null default '' check (length(contracting_company) <= 160),
  address text not null default '' check (length(address) <= 300),
  city text not null default '' check (length(city) <= 100),
  state text not null default '' check (length(state) <= 2),
  manager text not null default '' check (length(manager) <= 120),
  latitude double precision check (latitude is null or latitude between -90 and 90),
  longitude double precision check (longitude is null or longitude between -180 and 180),
  status text not null default 'active' check (status in ('active', 'paused', 'completed')),
  is_active boolean not null default true,
  notes text not null default '' check (length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists worksites_name_unique on public.worksites (lower(name));
create index if not exists worksites_active_name_idx on public.worksites (is_active, name);

create table if not exists public.operational_records (
  id uuid primary key default gen_random_uuid(),
  operator_id uuid references public.operators(id) on delete restrict,
  operator_label text not null,
  worksite_id uuid references public.worksites(id) on delete restrict,
  worksite_label text not null,
  event_type text not null check (event_type in ('arrival', 'lunch_start', 'lunch_end', 'departure')),
  received_at timestamptz not null default now(),
  photo_path text not null unique,
  photo_content_type text not null check (photo_content_type in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')),
  photo_size_bytes bigint not null check (photo_size_bytes between 1 and 10485760),
  photo_details text check (photo_details is null or length(photo_details) <= 500),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  gps_accuracy_m double precision not null check (gps_accuracy_m between 0 and 10000),
  review_status text not null default 'received' check (review_status in ('received', 'reviewed', 'flagged')),
  created_at timestamptz not null default now()
);

create index if not exists records_received_at_idx on public.operational_records (received_at desc);
create index if not exists records_operator_received_idx on public.operational_records (operator_id, received_at desc);
create index if not exists records_worksite_received_idx on public.operational_records (worksite_id, received_at desc);
create index if not exists records_event_received_idx on public.operational_records (event_type, received_at desc);

create table if not exists public.app_settings (
  setting_key text primary key check (length(setting_key) between 2 and 80),
  setting_value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  check (
    case
      when setting_key = 'late_tolerance_minutes' then
        case when jsonb_typeof(setting_value) = 'number' then
          (setting_value #>> '{}')::numeric between 0 and 180
          and (setting_value #>> '{}')::numeric % 1 = 0
        else false end
      when setting_key = 'photo_retention_days' then
        case when jsonb_typeof(setting_value) = 'number' then
          (setting_value #>> '{}')::numeric between 0 and 3650
          and (setting_value #>> '{}')::numeric % 1 = 0
        else false end
      when setting_key in ('default_shift_start', 'default_lunch_start', 'default_lunch_end', 'default_shift_end') then
        jsonb_typeof(setting_value) = 'string'
        and setting_value #>> '{}' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      else true
    end
  )
);

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null check (length(action) <= 80),
  entity_name text not null check (length(entity_name) <= 80),
  entity_id text,
  occurred_at timestamptz not null default now()
);
create index if not exists audit_log_occurred_idx on public.audit_log (occurred_at desc);
create index if not exists audit_log_entity_idx on public.audit_log (entity_name, entity_id);

-- Intenções temporárias vinculam uma sessão anônima, os nomes informados e uma foto autorizada.
create table if not exists public.submission_intents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  operator_id uuid references public.operators(id) on delete restrict,
  operator_label text not null,
  worksite_id uuid references public.worksites(id) on delete restrict,
  worksite_label text not null,
  event_type text not null check (event_type in ('arrival', 'lunch_start', 'lunch_end', 'departure')),
  object_path text not null unique,
  content_type text not null,
  file_size_bytes bigint not null,
  state text not null default 'pending' check (state in ('pending', 'completed', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '20 minutes'),
  unique (owner_id, request_id)
);

-- Migração idempotente para bancos criados por versões anteriores deste script.
alter table public.operational_records alter column operator_id drop not null;
alter table public.operational_records add column if not exists operator_label text;
update public.operational_records r
set operator_label = coalesce(o.full_name, 'Operador não informado')
from public.operators o
where r.operator_id = o.id and r.operator_label is null;
update public.operational_records set operator_label = 'Operador não informado'
where operator_label is null;
alter table public.operational_records alter column operator_label set not null;

alter table public.operational_records alter column worksite_id drop not null;
alter table public.operational_records add column if not exists worksite_label text;
update public.operational_records r
set worksite_label = coalesce(w.name, 'Obra não informada')
from public.worksites w
where r.worksite_id = w.id and r.worksite_label is null;
update public.operational_records set worksite_label = 'Obra não informada'
where worksite_label is null;
alter table public.operational_records alter column worksite_label set not null;

alter table public.submission_intents alter column worksite_id drop not null;
alter table public.submission_intents alter column operator_id drop not null;
alter table public.submission_intents add column if not exists operator_label text;
update public.submission_intents i
set operator_label = coalesce(o.full_name, 'Operador não informado')
from public.operators o
where i.operator_id = o.id and i.operator_label is null;
update public.submission_intents set operator_label = 'Operador não informado'
where operator_label is null;
alter table public.submission_intents alter column operator_label set not null;

alter table public.submission_intents add column if not exists worksite_label text;
update public.submission_intents i
set worksite_label = coalesce(w.name, 'Obra não informada')
from public.worksites w
where i.worksite_id = w.id and i.worksite_label is null;
update public.submission_intents set worksite_label = 'Obra não informada'
where worksite_label is null;
alter table public.submission_intents alter column worksite_label set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'operational_records_worksite_label_length'
      and conrelid = 'public.operational_records'::regclass
  ) then
    alter table public.operational_records add constraint operational_records_worksite_label_length
      check (length(trim(worksite_label)) between 2 and 160);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'operational_records_operator_label_length'
      and conrelid = 'public.operational_records'::regclass
  ) then
    alter table public.operational_records add constraint operational_records_operator_label_length
      check (length(trim(operator_label)) between 2 and 120);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'submission_intents_worksite_label_length'
      and conrelid = 'public.submission_intents'::regclass
  ) then
    alter table public.submission_intents add constraint submission_intents_worksite_label_length
      check (length(trim(worksite_label)) between 2 and 160);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'submission_intents_operator_label_length'
      and conrelid = 'public.submission_intents'::regclass
  ) then
    alter table public.submission_intents add constraint submission_intents_operator_label_length
      check (length(trim(operator_label)) between 2 and 120);
  end if;
end;
$$;
create index if not exists records_operator_label_received_idx on public.operational_records (operator_label, received_at desc);
create index if not exists submission_intents_expiry_idx on public.submission_intents (state, expires_at);
create index if not exists submission_intents_owner_idx on public.submission_intents (owner_id, created_at desc);

create or replace function public.is_w2_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.administrators a where a.user_id = (select auth.uid())
  );
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.write_audit_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed_id text;
begin
  if tg_table_name = 'app_settings' then
    if tg_op = 'DELETE' then
      changed_id := old.setting_key;
    else
      changed_id := new.setting_key;
    end if;
  elsif tg_op = 'DELETE' then
    changed_id := old.id::text;
  else
    changed_id := new.id::text;
  end if;
  insert into public.audit_log(actor_id, action, entity_name, entity_id)
  values ((select auth.uid()), tg_op, tg_table_name, changed_id);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists operators_touch_updated_at on public.operators;
create trigger operators_touch_updated_at before update on public.operators
for each row execute function public.touch_updated_at();
drop trigger if exists worksites_touch_updated_at on public.worksites;
create trigger worksites_touch_updated_at before update on public.worksites
for each row execute function public.touch_updated_at();
drop trigger if exists settings_touch_updated_at on public.app_settings;
create trigger settings_touch_updated_at before update on public.app_settings
for each row execute function public.touch_updated_at();

drop trigger if exists operators_audit on public.operators;
create trigger operators_audit after insert or update or delete on public.operators
for each row execute function public.write_audit_log();
drop trigger if exists worksites_audit on public.worksites;
create trigger worksites_audit after insert or update or delete on public.worksites
for each row execute function public.write_audit_log();
drop trigger if exists settings_audit on public.app_settings;
create trigger settings_audit after insert or update or delete on public.app_settings
for each row execute function public.write_audit_log();
drop trigger if exists records_audit on public.operational_records;
create trigger records_audit after insert or delete on public.operational_records
for each row execute function public.write_audit_log();

insert into public.app_settings(setting_key, setting_value) values
  ('late_tolerance_minutes', '10'::jsonb),
  ('default_shift_start', '"07:00"'::jsonb),
  ('default_lunch_start', '"11:00"'::jsonb),
  ('default_lunch_end', '"12:00"'::jsonb),
  ('default_shift_end', '"17:00"'::jsonb),
  ('photo_retention_days', '0'::jsonb)
on conflict (setting_key) do nothing;

insert into public.operators(full_name, job_title, equipment)
values ('LEO', 'Operador', '')
on conflict (lower(full_name)) do nothing;

insert into public.worksites(name, contracting_company, status)
values ('MRV', 'MRV', 'active')
on conflict (lower(name)) do nothing;

alter table public.administrators enable row level security;
alter table public.operators enable row level security;
alter table public.worksites enable row level security;
alter table public.operational_records enable row level security;
alter table public.app_settings enable row level security;
alter table public.audit_log enable row level security;
alter table public.submission_intents enable row level security;

drop policy if exists "administrators can read admin roster" on public.administrators;
create policy "administrators can read admin roster" on public.administrators
for select to authenticated using (public.is_w2_admin());

drop policy if exists "administrators manage operators" on public.operators;
create policy "administrators manage operators" on public.operators
for all to authenticated using (public.is_w2_admin()) with check (public.is_w2_admin());

drop policy if exists "administrators manage worksites" on public.worksites;
create policy "administrators manage worksites" on public.worksites
for all to authenticated using (public.is_w2_admin()) with check (public.is_w2_admin());

drop policy if exists "administrators read records" on public.operational_records;
create policy "administrators read records" on public.operational_records
for select to authenticated using (public.is_w2_admin());

drop policy if exists "administrators manage settings" on public.app_settings;
create policy "administrators manage settings" on public.app_settings
for all to authenticated using (public.is_w2_admin()) with check (public.is_w2_admin());

drop policy if exists "administrators read audit log" on public.audit_log;
create policy "administrators read audit log" on public.audit_log
for select to authenticated using (public.is_w2_admin());

drop policy if exists "owner reads own pending intent" on public.submission_intents;
create policy "owner reads own pending intent" on public.submission_intents
for select to authenticated using (
  owner_id = (select auth.uid()) and state = 'pending' and expires_at > now()
);

grant select, insert, update, delete on public.operators, public.worksites, public.app_settings to authenticated;
grant select on public.administrators, public.operational_records, public.audit_log to authenticated;
grant select on public.submission_intents to authenticated;
grant usage, select on sequence public.audit_log_id_seq to authenticated;

revoke all on public.administrators, public.operators, public.worksites,
  public.operational_records, public.app_settings, public.audit_log,
  public.submission_intents from anon;
revoke all on public.administrators, public.operational_records,
  public.audit_log, public.submission_intents from authenticated;
grant select on public.administrators, public.operational_records, public.audit_log to authenticated;
grant select on public.submission_intents to authenticated;
grant select, insert, update, delete on public.operators, public.worksites, public.app_settings to authenticated;

drop function if exists public.get_operator_options();
drop function if exists public.get_worksite_options();

drop function if exists public.create_submission_intent(uuid, uuid, uuid, text, text, bigint);
drop function if exists public.create_submission_intent(uuid, uuid, uuid, text, text, text, bigint);
drop function if exists public.create_submission_intent(uuid, uuid, text, text, text, bigint);
create or replace function public.create_submission_intent(
  p_request_id uuid,
  p_operator_name text,
  p_worksite_name text,
  p_event_type text,
  p_content_type text,
  p_file_size bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  new_intent public.submission_intents%rowtype;
  ext text;
  resolved_operator_id uuid;
  resolved_operator_name text := upper(trim(p_operator_name));
  resolved_worksite_id uuid;
  resolved_worksite_name text := upper(trim(p_worksite_name));
begin
  if caller is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then
    raise exception 'Anonymous operator session required' using errcode = '42501';
  end if;
  if p_request_id is null
     or p_event_type is null
     or p_event_type not in ('arrival', 'lunch_start', 'lunch_end', 'departure') then
    raise exception 'Invalid submission details' using errcode = '22023';
  end if;
  if resolved_operator_name is null or length(resolved_operator_name) not between 2 and 120 then
    raise exception 'Enter a valid operator name' using errcode = '22023';
  end if;
  if resolved_worksite_name is null or length(resolved_worksite_name) not between 2 and 160 then
    raise exception 'Enter a valid worksite name' using errcode = '22023';
  end if;

  -- Link matching existing records for reporting, but never create official profiles.
  select o.id into resolved_operator_id from public.operators o
  where lower(o.full_name) = lower(resolved_operator_name)
  limit 1;
  select w.id into resolved_worksite_id from public.worksites w
  where w.is_active and w.status = 'active'
    and lower(w.name) = lower(resolved_worksite_name)
  limit 1;

  if p_content_type is null or p_content_type not in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')
     or p_file_size is null or p_file_size < 1 or p_file_size > 10485760 then
    raise exception 'Unsupported image or file size' using errcode = '22023';
  end if;
  select * into new_intent from public.submission_intents
  where owner_id = caller and request_id = p_request_id;
  if found then
    if new_intent.state = 'pending' and new_intent.expires_at > now() then
      return jsonb_build_object('intent_id', new_intent.id, 'object_path', new_intent.object_path);
    end if;
    raise exception 'Duplicate or expired request' using errcode = '23505';
  end if;
  if (select count(*) from public.submission_intents i
      where i.owner_id = caller and i.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Hourly submission limit reached' using errcode = '22023';
  end if;
  if (select count(*) from public.submission_intents i
      where i.owner_id = caller and i.state = 'pending' and i.expires_at > now()) >= 3 then
    raise exception 'Too many unfinished submissions' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.operational_records r
    where lower(r.operator_label) = lower(resolved_operator_name) and r.event_type = p_event_type
      and r.received_at > now() - interval '30 seconds'
  ) then
    raise exception 'A matching record was just received; wait before retrying' using errcode = '23505';
  end if;

  ext := case p_content_type
    when 'image/jpeg' then 'jpg'
    when 'image/png' then 'png'
    when 'image/webp' then 'webp'
    when 'image/heic' then 'heic'
    else 'heif'
  end;
  insert into public.submission_intents(
    owner_id, request_id, operator_id, operator_label, worksite_id, worksite_label,
    event_type, object_path, content_type, file_size_bytes
  ) values (
    caller, p_request_id, resolved_operator_id, resolved_operator_name,
    resolved_worksite_id, resolved_worksite_name, p_event_type,
    caller::text || '/' || gen_random_uuid()::text || '.' || ext, p_content_type, p_file_size
  ) returning * into new_intent;

  return jsonb_build_object('intent_id', new_intent.id, 'object_path', new_intent.object_path);
end;
$$;

create or replace function public.finalize_submission(
  p_intent_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_gps_accuracy_m double precision,
  p_photo_details text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  intent public.submission_intents%rowtype;
  inserted_id uuid;
begin
  if caller is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then
    raise exception 'Anonymous operator session required' using errcode = '42501';
  end if;
  if p_latitude is null or p_latitude not between -90 and 90
     or p_longitude is null or p_longitude not between -180 and 180
     or p_gps_accuracy_m is null or p_gps_accuracy_m not between 0 and 10000
     or (p_photo_details is not null and length(p_photo_details) > 500) then
    raise exception 'Invalid location or photo details' using errcode = '22023';
  end if;

  select * into intent from public.submission_intents
  where id = p_intent_id and owner_id = caller for update;
  if not found or intent.state <> 'pending' or intent.expires_at <= now() then
    raise exception 'Submission intent is missing or expired' using errcode = '22023';
  end if;
  if not exists (
    select 1 from storage.objects so
    where so.bucket_id = 'operational-photos' and so.name = intent.object_path
      and so.owner_id = caller::text
      and coalesce((so.metadata ->> 'size')::bigint, -1) = intent.file_size_bytes
      and so.metadata ->> 'mimetype' = intent.content_type
  ) then
    raise exception 'Photo upload was not found' using errcode = '22023';
  end if;

  insert into public.operational_records(
    operator_id, operator_label, worksite_id, worksite_label, event_type, photo_path,
    photo_content_type, photo_size_bytes, photo_details, latitude, longitude,
    gps_accuracy_m, review_status
  ) values (
    intent.operator_id, intent.operator_label, intent.worksite_id, intent.worksite_label,
    intent.event_type, intent.object_path, intent.content_type, intent.file_size_bytes,
    nullif(trim(p_photo_details), ''), p_latitude, p_longitude, p_gps_accuracy_m,
    case when intent.operator_id is null or intent.worksite_id is null then 'flagged' else 'received' end
  ) returning id into inserted_id;

  update public.submission_intents set state = 'completed' where id = intent.id;
  return jsonb_build_object(
    'record_id', inserted_id,
    'review_status', case when intent.operator_id is null or intent.worksite_id is null then 'flagged' else 'received' end
  );
end;
$$;

create or replace function public.list_expired_upload_paths()
returns table(object_path text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_w2_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return query
    select i.object_path from public.submission_intents i
    where i.state <> 'completed' and i.expires_at < now()
      and exists (select 1 from storage.objects s where s.bucket_id = 'operational-photos' and s.name = i.object_path);
end;
$$;

create or replace function public.purge_expired_submission_intents()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare deleted_count integer;
begin
  if not public.is_w2_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  delete from public.submission_intents i
  where i.state <> 'completed' and i.expires_at < now()
    and not exists (select 1 from storage.objects s where s.bucket_id = 'operational-photos' and s.name = i.object_path);
  get diagnostics deleted_count = row_count;
  update public.submission_intents set state = 'expired'
  where state = 'pending' and expires_at < now();
  return deleted_count;
end;
$$;

revoke all on function public.is_w2_admin() from public, anon;
revoke all on function public.write_audit_log() from public, anon, authenticated;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
revoke all on function public.create_submission_intent(uuid, text, text, text, text, bigint) from public, anon;
revoke all on function public.finalize_submission(uuid, double precision, double precision, double precision, text) from public, anon;
revoke all on function public.list_expired_upload_paths() from public, anon, authenticated;
revoke all on function public.purge_expired_submission_intents() from public, anon, authenticated;

grant execute on function public.is_w2_admin() to authenticated;
grant execute on function public.create_submission_intent(uuid, text, text, text, text, bigint) to authenticated;
grant execute on function public.finalize_submission(uuid, double precision, double precision, double precision, text) to authenticated;
grant execute on function public.list_expired_upload_paths() to authenticated;
grant execute on function public.purge_expired_submission_intents() to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('operational-photos', 'operational-photos', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "upload only with own pending intent" on storage.objects;
create policy "upload only with own pending intent" on storage.objects
for insert to authenticated with check (
  bucket_id = 'operational-photos'
  and exists (
    select 1 from public.submission_intents i
    where i.owner_id = (select auth.uid())
      and i.object_path = name
      and i.state = 'pending'
      and i.expires_at > now()
  )
);
drop policy if exists "administrators read private photos" on storage.objects;
create policy "administrators read private photos" on storage.objects
for select to authenticated using (
  bucket_id = 'operational-photos' and public.is_w2_admin()
);
drop policy if exists "administrators remove temporary photos" on storage.objects;
create policy "administrators remove temporary photos" on storage.objects
for delete to authenticated using (
  bucket_id = 'operational-photos' and public.is_w2_admin()
);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public' and tablename = 'operational_records'
     ) then
    alter publication supabase_realtime add table public.operational_records;
  end if;
end;
$$;

-- Crie o primeiro usuário em Authentication > Users e execute, substituindo UUID e nome:
-- insert into public.administrators(user_id, display_name)
-- values ('UUID_DO_USUARIO_AUTH', 'Administrador W2');

