-- NemiPay: multitenancy Modelo A (alta automática de comercio en registro + cuentas CLABE en Pey)

-- 1. Trigger para crear public.merchants automáticamente al registrarse un usuario en auth.users
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_raw_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_merchant_name text;
  v_owner_name text;
  v_phone text;
begin
  v_merchant_name := left(
    coalesce(
      nullif(trim(v_raw_meta ->> 'merchant_name'), ''),
      nullif(trim(v_raw_meta ->> 'full_name'), ''),
      nullif(trim(split_part(coalesce(new.email, ''), '@', 1)), ''),
      'Mi Negocio'
    ),
    60
  );

  v_owner_name := left(
    coalesce(
      nullif(trim(v_raw_meta ->> 'owner_name'), ''),
      nullif(trim(v_raw_meta ->> 'full_name'), '')
    ),
    60
  );

  v_phone := nullif(trim(coalesce(v_raw_meta ->> 'phone', '')), '');
  if v_phone is not null and (char_length(v_phone) < 8 or char_length(v_phone) > 20) then
    v_phone := null;
  end if;

  insert into public.merchants (id, name, owner_name, phone)
  values (new.id, v_merchant_name, v_owner_name, v_phone)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists trg_auth_user_create_merchant on auth.users;
create trigger trg_auth_user_create_merchant
  after insert on auth.users
  for each row
  execute function public.handle_new_auth_user();

-- 2. Tabla aislada para cuentas bancarias registradas en Pey (/bank-account)
-- Solo service_role puede insertar o actualizar estatus (evita falsificación de codi_status desde cliente).
create table if not exists public.merchant_bank_accounts (
  merchant_id uuid primary key references public.merchants(id) on delete cascade,
  pey_bank_account_id text not null unique,
  alias text not null check (char_length(trim(alias)) between 1 and 60),
  legal_name text not null check (char_length(trim(legal_name)) between 3 and 120),
  clabe text not null check (clabe ~ '^[0-9]{18}$'),
  bank_name text check (bank_name is null or char_length(trim(bank_name)) between 1 and 40),
  entity_type text not null check (entity_type in ('PERSON', 'BUSINESS')),
  tax_id text check (tax_id is null or tax_id ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$'),
  codi_status text not null default 'PENDING'
    check (codi_status in ('PENDING', 'PROCESSING', 'ACTIVE', 'ERROR')),
  error_message text,
  registered_at timestamptz not null default now(),
  activated_at timestamptz,
  updated_at timestamptz not null default now()
);

drop trigger if exists set_merchant_bank_accounts_updated_at on public.merchant_bank_accounts;
create trigger set_merchant_bank_accounts_updated_at
  before update on public.merchant_bank_accounts
  for each row
  execute function public.set_updated_at();

alter table public.merchant_bank_accounts enable row level security;

revoke all on public.merchant_bank_accounts from anon;
revoke insert, update, delete on public.merchant_bank_accounts from authenticated;

drop policy if exists "merchant_bank_accounts_select_own" on public.merchant_bank_accounts;
create policy "merchant_bank_accounts_select_own"
  on public.merchant_bank_accounts
  for select
  to authenticated
  using (merchant_id = (select auth.uid()));

alter publication supabase_realtime add table public.merchant_bank_accounts;
