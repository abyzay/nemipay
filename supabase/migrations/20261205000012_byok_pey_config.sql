-- NemiPay: arquitectura BYOK por comercio (credenciales Pey cifradas, webhook único por comercio y asistente de 6 pasos)

-- 1. Configuración pública/no-secreta de Pey por comercio (lectura RLS propia, escritura exclusiva vía Edge Functions)
create table if not exists public.merchant_pey_configs (
  merchant_id uuid primary key references public.merchants(id) on delete cascade,
  webhook_token_hash text unique,
  webhook_url text,
  bank_account_mode text not null default 'API_KEY_DEFAULT'
    check (bank_account_mode in ('API_KEY_DEFAULT', 'REGISTERED_BANK_ACCOUNT')),
  pey_api_key_configured boolean not null default false,
  pey_webhook_secret_configured boolean not null default false,
  pey_connectivity_ok boolean not null default false,
  pey_connectivity_message text,
  pey_connectivity_checked_at timestamptz,
  codi_enabled boolean not null default false,
  onboarding_step integer not null default 1 check (onboarding_step between 1 and 6),
  last_webhook_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_merchant_pey_configs_updated_at on public.merchant_pey_configs;
create trigger set_merchant_pey_configs_updated_at
  before update on public.merchant_pey_configs
  for each row
  execute function public.set_updated_at();

alter table public.merchant_pey_configs enable row level security;

revoke all on public.merchant_pey_configs from anon;
revoke insert, update, delete on public.merchant_pey_configs from authenticated;

drop policy if exists "merchant_pey_configs_select_own" on public.merchant_pey_configs;
create policy "merchant_pey_configs_select_own"
  on public.merchant_pey_configs
  for select
  to authenticated
  using (merchant_id = (select auth.uid()));

alter publication supabase_realtime add table public.merchant_pey_configs;

-- 2. Almacén aislado de secretos cifrados (AES-256-GCM en servidor). Solo service_role puede leer/escribir.
create table if not exists public.merchant_pey_secrets (
  merchant_id uuid primary key references public.merchants(id) on delete cascade,
  pey_api_key_enc text,
  pey_webhook_secret_enc text,
  updated_at timestamptz not null default now()
);

drop trigger if exists set_merchant_pey_secrets_updated_at on public.merchant_pey_secrets;
create trigger set_merchant_pey_secrets_updated_at
  before update on public.merchant_pey_secrets
  for each row
  execute function public.set_updated_at();

alter table public.merchant_pey_secrets enable row level security;

revoke all on public.merchant_pey_secrets from public, anon, authenticated;

-- 3. Aislamiento por comercio en webhook_events
alter table public.webhook_events
  add column if not exists merchant_id uuid references public.merchants(id) on delete set null;

create index if not exists webhook_events_merchant_id_idx
  on public.webhook_events (merchant_id, received_at desc)
  where merchant_id is not null;

drop function if exists public.claim_webhook_event(text, text, jsonb, integer);

create or replace function public.claim_webhook_event(
  p_webhook_id text,
  p_type text,
  p_payload jsonb,
  p_lock_seconds integer default 30,
  p_merchant_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lock_secs integer := least(120, greatest(5, coalesce(p_lock_seconds, 30)));
  v_event_id uuid;
begin
  insert into public.webhook_events (webhook_id, type, payload, locked_until, merchant_id)
  values (p_webhook_id, p_type, p_payload, now() + make_interval(secs => v_lock_secs), p_merchant_id)
  on conflict (webhook_id) do update
    set
      type = excluded.type,
      payload = excluded.payload,
      received_at = now(),
      error = null,
      locked_until = now() + make_interval(secs => v_lock_secs),
      merchant_id = coalesce(excluded.merchant_id, public.webhook_events.merchant_id)
    where public.webhook_events.processed_at is null
      and (
        public.webhook_events.locked_until is null
        or public.webhook_events.locked_until <= now()
      )
  returning id into v_event_id;

  if v_event_id is null then
    return jsonb_build_object('claimed', false, 'event_id', null);
  end if;

  return jsonb_build_object('claimed', true, 'event_id', v_event_id);
end;
$$;

revoke execute on function public.claim_webhook_event(text, text, jsonb, integer, uuid) from public, anon, authenticated;
grant execute on function public.claim_webhook_event(text, text, jsonb, integer, uuid) to service_role;
