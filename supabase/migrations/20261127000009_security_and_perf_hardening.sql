-- NemiPay: endurecimiento de seguridad en transacciones, atomicidad, índices y RPCs de agregación

-- 1. Integridad cross-tenant en products.category_id -> categories(id, merchant_id)
alter table public.categories
  drop constraint if exists categories_id_merchant_id_key;
alter table public.categories
  add constraint categories_id_merchant_id_key unique (id, merchant_id);

alter table public.products
  drop constraint if exists products_category_id_fkey;
alter table public.products
  drop constraint if exists products_category_merchant_fkey;
alter table public.products
  add constraint products_category_merchant_fkey
    foreign key (category_id, merchant_id)
    references public.categories (id, merchant_id)
    on delete set null (category_id);

-- 2. Inmutabilidad de columnas base en merchants (id, created_at)
create or replace function public.protect_merchant_immutable_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'MERCHANT_ID_IMMUTABLE';
  end if;
  if new.created_at is distinct from old.created_at then
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_merchant_immutable_columns on public.merchants;
create trigger trg_protect_merchant_immutable_columns
  before update on public.merchants
  for each row
  execute function public.protect_merchant_immutable_columns();

-- 3. Storage product-images: evitar enumeración pública vía storage.list()
-- El bucket sigue siendo public = true para servir URLs directas, pero SELECT en storage.objects
-- se restringe a la carpeta del propio comercio autenticado.
drop policy if exists "product_images_public_read" on storage.objects;
drop policy if exists "product_images_select_own" on storage.objects;
create policy "product_images_select_own"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- 4. Índices de rendimiento y limpieza de redundancias
drop index if exists public.products_merchant_active_idx;

create index if not exists products_category_id_idx
  on public.products (category_id)
  where category_id is not null;

create index if not exists charges_active_expires_at_idx
  on public.charges (expires_at)
  where status in ('CREATING', 'AWAITING_PAYMENT');

create index if not exists charges_bill_id_status_idx
  on public.charges (bill_id, status)
  where bill_id is not null;

create index if not exists charges_participant_created_at_idx
  on public.charges (participant_id, created_at desc)
  where participant_id is not null;

create index if not exists charges_merchant_confirmed_created_at_idx
  on public.charges (merchant_id, created_at desc)
  where status = 'CONFIRMED';

create index if not exists charges_merchant_confirmed_effective_at_idx
  on public.charges (merchant_id, coalesce(paid_at, created_at) desc)
  where status = 'CONFIRMED';

drop index if exists public.bills_status_expires_at_idx;
create index if not exists bills_status_expires_at_idx
  on public.bills (status, expires_at)
  where status in ('OPEN', 'PARTIALLY_PAID');

-- 5. Lock distribuido para evitar solapamiento del cron reconcile-charges y lock de webhook_events
create table if not exists public.reconcile_leases (
  name text primary key,
  locked_until timestamptz not null
);

alter table public.reconcile_leases enable row level security;
revoke all on public.reconcile_leases from public, anon, authenticated;

create or replace function public.acquire_reconcile_lease(
  p_name text default 'reconcile-charges',
  p_ttl_seconds integer default 25
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ttl integer := least(300, greatest(5, coalesce(p_ttl_seconds, 25)));
  v_acquired boolean := false;
begin
  insert into public.reconcile_leases (name, locked_until)
  values (p_name, now() + make_interval(secs => v_ttl))
  on conflict (name) do update
    set locked_until = now() + make_interval(secs => v_ttl)
    where public.reconcile_leases.locked_until <= now();

  get diagnostics v_acquired = row_count;
  return v_acquired;
end;
$$;

revoke execute on function public.acquire_reconcile_lease(text, integer) from public, anon, authenticated;
grant execute on function public.acquire_reconcile_lease(text, integer) to service_role;

create or replace function public.release_reconcile_lease(
  p_name text default 'reconcile-charges'
)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.reconcile_leases
  set locked_until = now()
  where name = p_name;
$$;

revoke execute on function public.release_reconcile_lease(text) from public, anon, authenticated;
grant execute on function public.release_reconcile_lease(text) to service_role;

-- 6. Rate limiting atómico por comercio en Edge Functions
create table if not exists public.merchant_rate_limits (
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  action text not null,
  window_start timestamptz not null,
  hit_count integer not null default 1,
  primary key (merchant_id, action)
);

alter table public.merchant_rate_limits enable row level security;
revoke all on public.merchant_rate_limits from public, anon, authenticated;

create or replace function public.consume_merchant_rate_limit(
  p_merchant_id uuid,
  p_action text,
  p_limit integer,
  p_window_seconds integer default 60
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window integer := greatest(1, coalesce(p_window_seconds, 60));
  v_limit integer := greatest(1, coalesce(p_limit, 30));
  v_count integer;
begin
  insert into public.merchant_rate_limits (merchant_id, action, window_start, hit_count)
  values (p_merchant_id, p_action, now(), 1)
  on conflict (merchant_id, action) do update
    set
      window_start = case
        when public.merchant_rate_limits.window_start <= now() - make_interval(secs => v_window)
        then now()
        else public.merchant_rate_limits.window_start
      end,
      hit_count = case
        when public.merchant_rate_limits.window_start <= now() - make_interval(secs => v_window)
        then 1
        else public.merchant_rate_limits.hit_count + 1
      end
  returning hit_count into v_count;

  return v_count <= v_limit;
end;
$$;

revoke execute on function public.consume_merchant_rate_limit(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_merchant_rate_limit(uuid, text, integer, integer) to service_role;

-- 7. Reclamo atómico de webhook_events (permite reintentos ante fallos transitorios y bloquea carreras)
alter table public.webhook_events
  add column if not exists locked_until timestamptz;

create or replace function public.claim_webhook_event(
  p_webhook_id text,
  p_type text,
  p_payload jsonb,
  p_lock_seconds integer default 30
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
  insert into public.webhook_events (webhook_id, type, payload, locked_until)
  values (p_webhook_id, p_type, p_payload, now() + make_interval(secs => v_lock_secs))
  on conflict (webhook_id) do update
    set
      type = excluded.type,
      payload = excluded.payload,
      received_at = now(),
      error = null,
      locked_until = now() + make_interval(secs => v_lock_secs)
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

revoke execute on function public.claim_webhook_event(text, text, jsonb, integer) from public, anon, authenticated;
grant execute on function public.claim_webhook_event(text, text, jsonb, integer) to service_role;

-- 8. apply_charge_transition:
--    - Orden estricto de bloqueo (bills -> charges) para prevenir deadlocks AB-BA
--    - Permitir CREATING -> CONFIRMED y CREATING/EXPIRED/CANCELLED -> UNDER_REVIEW
create or replace function public.apply_charge_transition(
  p_charge_id uuid,
  p_to public.charge_status,
  p_pey_reference text default null,
  p_pey_transaction_id text default null,
  p_qr_payload text default null,
  p_paid_at timestamptz default null,
  p_failure_reason text default null
)
returns public.charges
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allowed_from public.charge_status[];
  v_bill_id uuid;
  v_row public.charges;
begin
  -- Bloquear primero la cuenta padre si existe para mantener orden global (bills -> charges)
  select bill_id
  into v_bill_id
  from public.charges
  where id = p_charge_id;

  if v_bill_id is not null then
    perform 1
    from public.bills
    where id = v_bill_id
    for update;
  end if;

  case p_to
    when 'AWAITING_PAYMENT' then
      v_allowed_from := array['CREATING'::public.charge_status];
    when 'FAILED' then
      v_allowed_from := array['CREATING'::public.charge_status];
    when 'CONFIRMED' then
      v_allowed_from := array[
        'CREATING'::public.charge_status,
        'AWAITING_PAYMENT'::public.charge_status,
        'EXPIRED'::public.charge_status,
        'CANCELLED'::public.charge_status
      ];
    when 'EXPIRED' then
      v_allowed_from := array['AWAITING_PAYMENT'::public.charge_status];
    when 'CANCELLED' then
      v_allowed_from := array['AWAITING_PAYMENT'::public.charge_status];
    when 'UNDER_REVIEW' then
      v_allowed_from := array[
        'CREATING'::public.charge_status,
        'AWAITING_PAYMENT'::public.charge_status,
        'EXPIRED'::public.charge_status,
        'CANCELLED'::public.charge_status
      ];
    else
      v_allowed_from := array[]::public.charge_status[];
  end case;

  if cardinality(v_allowed_from) > 0 then
    update public.charges
    set
      status = p_to,
      pey_reference = coalesce(p_pey_reference, pey_reference),
      pey_transaction_id = coalesce(p_pey_transaction_id, pey_transaction_id),
      qr_payload = coalesce(p_qr_payload, qr_payload),
      paid_at = case
        when p_to = 'CONFIRMED'::public.charge_status then coalesce(p_paid_at, now())
        else paid_at
      end,
      paid_after_expiry = case
        when p_to = 'CONFIRMED'::public.charge_status
          and (
            status in ('EXPIRED'::public.charge_status, 'CANCELLED'::public.charge_status)
            or now() > expires_at
          )
        then true
        else paid_after_expiry
      end,
      failure_reason = coalesce(p_failure_reason, failure_reason)
    where id = p_charge_id
      and status = any(v_allowed_from)
    returning * into v_row;

    if found then
      return v_row;
    end if;
  end if;

  select *
  into v_row
  from public.charges
  where id = p_charge_id;

  return v_row;
end;
$$;

revoke execute on function public.apply_charge_transition(
  uuid,
  public.charge_status,
  text,
  text,
  text,
  timestamptz,
  text
) from public, anon, authenticated;

grant execute on function public.apply_charge_transition(
  uuid,
  public.charge_status,
  text,
  text,
  text,
  timestamptz,
  text
) to service_role;

-- 9. Predicados sargables en charges_today() y daily_summary()
create or replace function public.charges_today()
returns setof public.charges
language sql
stable
security invoker
set search_path = ''
as $$
  select c.*
  from public.charges as c
  where c.created_at >= (
    date_trunc('day', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City'
  )
    and c.created_at < (
    (date_trunc('day', now() at time zone 'America/Mexico_City') + interval '1 day')
      at time zone 'America/Mexico_City'
  )
  order by c.created_at desc;
$$;

create or replace function public.daily_summary()
returns table (
  total_confirmed_cents bigint,
  count_confirmed bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    coalesce(sum(c.amount_cents), 0)::bigint as total_confirmed_cents,
    count(*)::bigint as count_confirmed
  from public.charges as c
  where c.status = 'CONFIRMED'::public.charge_status
    and c.created_at >= (
      date_trunc('day', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City'
    )
    and c.created_at < (
      (date_trunc('day', now() at time zone 'America/Mexico_City') + interval '1 day')
        at time zone 'America/Mexico_City'
    );
$$;

-- 10. Hardening en create_bill (sumatoria bigint y límite superior de TTL)
create or replace function public.create_bill(
  p_merchant_id uuid,
  p_concept text,
  p_items jsonb,
  p_total_cents integer,
  p_split_mode public.split_mode,
  p_idempotency_key text,
  p_request_hash text,
  p_ttl_seconds integer,
  p_people integer default null,
  p_shares jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.bills;
  v_bill public.bills;
  v_clean_concept text := trim(coalesce(p_concept, ''));
  v_ttl integer;
  v_base integer;
  v_rem integer;
  v_share integer;
  v_sum bigint := 0;
  v_pos integer := 0;
  v_elem jsonb;
  v_label text;
  v_amount_bigint bigint;
  v_amount integer;
  v_participants jsonb;
begin
  if p_merchant_id is null then
    raise exception 'MERCHANT_REQUIRED';
  end if;

  if coalesce(trim(p_idempotency_key), '') = '' or coalesce(trim(p_request_hash), '') = '' then
    raise exception 'INVALID_IDEMPOTENCY_KEY';
  end if;

  select *
  into v_existing
  from public.bills
  where merchant_id = p_merchant_id
    and idempotency_key = p_idempotency_key;

  if found then
    if v_existing.request_hash <> p_request_hash then
      raise exception 'IDEMPOTENCY_CONFLICT';
    end if;

    select coalesce(
      jsonb_agg(to_jsonb(bp) order by bp.position asc),
      '[]'::jsonb
    )
    into v_participants
    from public.bill_participants as bp
    where bp.bill_id = v_existing.id;

    return jsonb_build_object(
      'is_replay', true,
      'bill', to_jsonb(v_existing),
      'participants', v_participants
    );
  end if;

  if v_clean_concept = '' or char_length(v_clean_concept) > 80 then
    raise exception 'INVALID_CONCEPT';
  end if;

  if p_total_cents is null or p_total_cents < 200 then
    raise exception 'INVALID_TOTAL_CENTS';
  end if;

  if p_ttl_seconds is null or p_ttl_seconds < 60 then
    raise exception 'INVALID_TTL_SECONDS';
  end if;
  v_ttl := least(86400, p_ttl_seconds);

  if p_split_mode = 'EQUAL'::public.split_mode then
    if p_people is null or p_people < 2 or p_people > 4 then
      raise exception 'INVALID_PEOPLE_COUNT';
    end if;
    v_base := p_total_cents / p_people;
    v_rem := p_total_cents % p_people;
    if v_base < 100 then
      raise exception 'SHARE_BELOW_MINIMUM';
    end if;
  elsif p_split_mode = 'CUSTOM'::public.split_mode then
    if p_shares is null
      or jsonb_typeof(p_shares) <> 'array'
      or jsonb_array_length(p_shares) < 2
      or jsonb_array_length(p_shares) > 4
    then
      raise exception 'INVALID_CUSTOM_SHARES';
    end if;

    for v_elem in select value from jsonb_array_elements(p_shares)
    loop
      v_label := trim(coalesce(v_elem ->> 'label', ''));
      if char_length(v_label) > 20 then
        raise exception 'INVALID_PARTICIPANT_LABEL';
      end if;

      if (v_elem ->> 'amountCents') is null or (v_elem ->> 'amountCents') !~ '^\d{1,12}$' then
        raise exception 'INVALID_SHARE_AMOUNT';
      end if;

      v_amount_bigint := (v_elem ->> 'amountCents')::bigint;
      if v_amount_bigint < 100 then
        raise exception 'SHARE_BELOW_MINIMUM';
      end if;
      if v_amount_bigint > 2147483647 then
        raise exception 'INVALID_SHARE_AMOUNT';
      end if;
      v_sum := v_sum + v_amount_bigint;
    end loop;

    if v_sum <> p_total_cents::bigint then
      raise exception 'CUSTOM_SUM_MISMATCH';
    end if;
  end if;

  begin
    insert into public.bills (
      merchant_id,
      concept,
      items,
      total_cents,
      split_mode,
      status,
      idempotency_key,
      request_hash,
      expires_at
    )
    values (
      p_merchant_id,
      v_clean_concept,
      p_items,
      p_total_cents,
      p_split_mode,
      'OPEN'::public.bill_status,
      p_idempotency_key,
      p_request_hash,
      now() + make_interval(secs => v_ttl)
    )
    returning * into v_bill;
  exception
    when unique_violation then
      select *
      into v_existing
      from public.bills
      where merchant_id = p_merchant_id
        and idempotency_key = p_idempotency_key;

      if v_existing.id is not null then
        if v_existing.request_hash <> p_request_hash then
          raise exception 'IDEMPOTENCY_CONFLICT';
        end if;

        select coalesce(
          jsonb_agg(to_jsonb(bp) order by bp.position asc),
          '[]'::jsonb
        )
        into v_participants
        from public.bill_participants as bp
        where bp.bill_id = v_existing.id;

        return jsonb_build_object(
          'is_replay', true,
          'bill', to_jsonb(v_existing),
          'participants', v_participants
        );
      end if;
      raise;
  end;

  if p_split_mode = 'EQUAL'::public.split_mode then
    v_base := p_total_cents / p_people;
    v_rem := p_total_cents % p_people;

    for v_pos in 1..p_people loop
      v_share := v_base + case when v_pos <= v_rem then 1 else 0 end;
      insert into public.bill_participants (bill_id, position, label, share_cents)
      values (v_bill.id, v_pos, 'Persona ' || v_pos, v_share);
    end loop;
  elsif p_split_mode = 'CUSTOM'::public.split_mode then
    v_pos := 0;
    for v_elem in select value from jsonb_array_elements(p_shares)
    loop
      v_pos := v_pos + 1;
      v_label := trim(coalesce(v_elem ->> 'label', ''));
      if v_label = '' then
        v_label := 'Persona ' || v_pos;
      end if;
      v_amount := (v_elem ->> 'amountCents')::integer;
      insert into public.bill_participants (bill_id, position, label, share_cents)
      values (v_bill.id, v_pos, left(v_label, 20), v_amount);
    end loop;
  end if;

  select coalesce(
    jsonb_agg(to_jsonb(bp) order by bp.position asc),
    '[]'::jsonb
  )
  into v_participants
  from public.bill_participants as bp
  where bp.bill_id = v_bill.id;

  return jsonb_build_object(
    'is_replay', false,
    'bill', to_jsonb(v_bill),
    'participants', v_participants
  );
end;
$$;

-- 11. reserve_share_v2 (devuelve is_replay + charge; incluye UNDER_REVIEW en FREE, limpia CREATING atascados y limita FREE)
create or replace function public.reserve_share_v2(
  p_merchant_id uuid,
  p_bill_id uuid,
  p_participant_id uuid default null,
  p_amount_cents integer default null,
  p_label text default null,
  p_idempotency_key text default null,
  p_request_hash text default null,
  p_ttl_seconds integer default 600,
  p_max_live_shares integer default 2
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill public.bills;
  v_existing public.charges;
  v_participant public.bill_participants;
  v_live_count integer;
  v_confirmed_cents bigint;
  v_reserved_cents bigint;
  v_available_cents bigint;
  v_target_participant_id uuid;
  v_amount_cents integer;
  v_clean_label text;
  v_next_pos integer;
  v_concept text;
  v_ttl integer := least(86400, greatest(60, coalesce(p_ttl_seconds, 600)));
  v_charge public.charges;
begin
  if p_merchant_id is null or p_bill_id is null then
    raise exception 'BILL_NOT_FOUND';
  end if;

  if coalesce(trim(p_idempotency_key), '') = '' or coalesce(trim(p_request_hash), '') = '' then
    raise exception 'INVALID_IDEMPOTENCY_KEY';
  end if;

  select *
  into v_bill
  from public.bills
  where id = p_bill_id
    and merchant_id = p_merchant_id
  for update;

  if not found then
    raise exception 'BILL_NOT_FOUND';
  end if;

  select *
  into v_existing
  from public.charges
  where merchant_id = p_merchant_id
    and idempotency_key = p_idempotency_key;

  if found then
    if v_existing.bill_id is distinct from p_bill_id
      or v_existing.request_hash <> p_request_hash
    then
      raise exception 'IDEMPOTENCY_CONFLICT';
    end if;
    return jsonb_build_object(
      'is_replay', true,
      'charge', to_jsonb(v_existing)
    );
  end if;

  if v_bill.status not in ('OPEN'::public.bill_status, 'PARTIALLY_PAID'::public.bill_status)
    or v_bill.expires_at <= now()
  then
    raise exception 'BILL_CLOSED';
  end if;

  -- Expira cobros AWAITING_PAYMENT vencidos y falla CREATING huérfanos sin referencia > 60s
  update public.charges
  set status = 'EXPIRED'::public.charge_status
  where bill_id = p_bill_id
    and status = 'AWAITING_PAYMENT'::public.charge_status
    and expires_at <= now();

  update public.charges
  set
    status = 'FAILED'::public.charge_status,
    failure_reason = coalesce(failure_reason, 'CREATION_TIMEOUT')
  where bill_id = p_bill_id
    and status = 'CREATING'::public.charge_status
    and pey_reference is null
    and created_at <= now() - interval '60 seconds';

  select count(*)::integer
  into v_live_count
  from public.charges
  where bill_id = p_bill_id
    and status in ('CREATING'::public.charge_status, 'AWAITING_PAYMENT'::public.charge_status);

  if v_live_count >= greatest(1, coalesce(p_max_live_shares, 2)) then
    raise exception 'TOO_MANY_LIVE_SHARES';
  end if;

  if v_bill.split_mode in ('EQUAL'::public.split_mode, 'CUSTOM'::public.split_mode) then
    if p_participant_id is null then
      raise exception 'PARTICIPANT_REQUIRED';
    end if;

    select *
    into v_participant
    from public.bill_participants
    where id = p_participant_id
      and bill_id = p_bill_id;

    if not found then
      raise exception 'PARTICIPANT_NOT_FOUND';
    end if;

    if exists (
      select 1
      from public.charges
      where participant_id = p_participant_id
        and status in (
          'CREATING'::public.charge_status,
          'AWAITING_PAYMENT'::public.charge_status,
          'CONFIRMED'::public.charge_status,
          'UNDER_REVIEW'::public.charge_status
        )
    ) then
      raise exception 'SHARE_IN_PROGRESS';
    end if;

    v_target_participant_id := v_participant.id;
    v_amount_cents := v_participant.share_cents;
    v_clean_label := coalesce(
      nullif(trim(v_participant.label), ''),
      'Persona ' || v_participant.position
    );
    v_concept := left(v_bill.concept || ' · ' || v_clean_label, 60);
  else
    -- Modo FREE
    if p_participant_id is not null then
      raise exception 'INVALID_PARTICIPANT_FOR_FREE';
    end if;

    if p_amount_cents is null or p_amount_cents < 100 then
      raise exception 'INVALID_SHARE_AMOUNT';
    end if;

    select coalesce(sum(amount_cents), 0)::bigint
    into v_confirmed_cents
    from public.charges
    where bill_id = p_bill_id
      and status = 'CONFIRMED'::public.charge_status;

    select coalesce(sum(amount_cents), 0)::bigint
    into v_reserved_cents
    from public.charges
    where bill_id = p_bill_id
      and (
        (
          status in ('CREATING'::public.charge_status, 'AWAITING_PAYMENT'::public.charge_status)
          and expires_at > now()
        )
        or status = 'UNDER_REVIEW'::public.charge_status
      );

    v_available_cents := v_bill.total_cents::bigint - v_confirmed_cents - v_reserved_cents;

    if p_amount_cents::bigint > v_available_cents then
      raise exception 'AMOUNT_EXCEEDS_BALANCE';
    end if;

    select coalesce(max(position), 0) + 1
    into v_next_pos
    from public.bill_participants
    where bill_id = p_bill_id;

    if v_next_pos > 20 then
      raise exception 'TOO_MANY_PARTICIPANTS';
    end if;

    v_clean_label := trim(coalesce(p_label, ''));
    if char_length(v_clean_label) > 20 then
      raise exception 'INVALID_PARTICIPANT_LABEL';
    end if;
    if v_clean_label = '' then
      v_clean_label := left('Aportación ' || v_next_pos, 20);
    end if;

    insert into public.bill_participants (bill_id, position, label, share_cents)
    values (p_bill_id, v_next_pos, v_clean_label, null)
    returning id into v_target_participant_id;

    v_amount_cents := p_amount_cents;
    v_concept := left(v_bill.concept || ' · ' || v_clean_label, 60);
  end if;

  insert into public.charges (
    merchant_id,
    amount_cents,
    currency,
    concept,
    items,
    status,
    idempotency_key,
    request_hash,
    expires_at,
    bill_id,
    participant_id
  )
  values (
    p_merchant_id,
    v_amount_cents,
    'MXN',
    v_concept,
    v_bill.items,
    'CREATING'::public.charge_status,
    p_idempotency_key,
    p_request_hash,
    now() + make_interval(secs => v_ttl),
    p_bill_id,
    v_target_participant_id
  )
  returning * into v_charge;

  return jsonb_build_object(
    'is_replay', false,
    'charge', to_jsonb(v_charge)
  );
end;
$$;

revoke execute on function public.reserve_share_v2(
  uuid,
  uuid,
  uuid,
  integer,
  text,
  text,
  text,
  integer,
  integer
) from public, anon, authenticated;

grant execute on function public.reserve_share_v2(
  uuid,
  uuid,
  uuid,
  integer,
  text,
  text,
  text,
  integer,
  integer
) to service_role;

-- Mantener reserve_share compatible para pruebas/llamadas previas delegando en reserve_share_v2
create or replace function public.reserve_share(
  p_merchant_id uuid,
  p_bill_id uuid,
  p_participant_id uuid default null,
  p_amount_cents integer default null,
  p_label text default null,
  p_idempotency_key text default null,
  p_request_hash text default null,
  p_ttl_seconds integer default 600,
  p_max_live_shares integer default 2
)
returns public.charges
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res jsonb;
begin
  v_res := public.reserve_share_v2(
    p_merchant_id,
    p_bill_id,
    p_participant_id,
    p_amount_cents,
    p_label,
    p_idempotency_key,
    p_request_hash,
    p_ttl_seconds,
    p_max_live_shares
  );
  return jsonb_populate_record(null::public.charges, v_res -> 'charge');
end;
$$;

-- 12. cancel_bill: actualizar bills antes que charges para evitar recomputaciones intermedias
create or replace function public.cancel_bill(
  p_merchant_id uuid,
  p_bill_id uuid
)
returns public.bills
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill public.bills;
begin
  select *
  into v_bill
  from public.bills
  where id = p_bill_id
    and merchant_id = p_merchant_id
  for update;

  if not found then
    raise exception 'BILL_NOT_FOUND';
  end if;

  if exists (
    select 1
    from public.charges
    where bill_id = p_bill_id
      and status = 'CONFIRMED'::public.charge_status
  ) then
    raise exception 'BILL_HAS_CONFIRMED_PAYMENTS';
  end if;

  if v_bill.status = 'CANCELLED'::public.bill_status then
    return v_bill;
  end if;

  if v_bill.status in ('PAID'::public.bill_status, 'EXPIRED'::public.bill_status) then
    raise exception 'BILL_CLOSED';
  end if;

  update public.bills
  set
    status = 'CANCELLED'::public.bill_status,
    closed_at = coalesce(closed_at, now())
  where id = p_bill_id
  returning * into v_bill;

  update public.charges
  set
    status = case
      when status = 'AWAITING_PAYMENT'::public.charge_status then 'CANCELLED'::public.charge_status
      else 'FAILED'::public.charge_status
    end,
    failure_reason = coalesce(failure_reason, 'BILL_CANCELLED')
  where bill_id = p_bill_id
    and status in ('CREATING'::public.charge_status, 'AWAITING_PAYMENT'::public.charge_status);

  return v_bill;
end;
$$;

-- 13. expire_stale_bills también limpia CREATING huérfanos > 60s sin referencia antes de expirar
create or replace function public.expire_stale_bills()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.charges
  set
    status = 'FAILED'::public.charge_status,
    failure_reason = coalesce(failure_reason, 'CREATION_TIMEOUT')
  where bill_id is not null
    and status = 'CREATING'::public.charge_status
    and pey_reference is null
    and created_at <= now() - interval '60 seconds';

  update public.bills as b
  set
    status = 'EXPIRED'::public.bill_status,
    closed_at = coalesce(b.closed_at, now())
  where b.status in ('OPEN'::public.bill_status, 'PARTIALLY_PAID'::public.bill_status)
    and b.expires_at <= now()
    and b.collected_cents < b.total_cents
    and not exists (
      select 1
      from public.charges as c
      where c.bill_id = b.id
        and c.status in ('CREATING'::public.charge_status, 'AWAITING_PAYMENT'::public.charge_status)
    );

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 14. Listado de cobros elegibles para reconciliación en SQL (evita head-of-line starvation)
create or replace function public.list_charges_for_reconciliation(
  p_limit integer default 20
)
returns setof public.charges
language sql
stable
security definer
set search_path = ''
as $$
  select c.*
  from public.charges as c
  where (
    c.status = 'CREATING'::public.charge_status
    and c.created_at <= now() - interval '60 seconds'
  )
  or (
    c.status = 'AWAITING_PAYMENT'::public.charge_status
    and (
      c.expires_at <= now() - interval '30 seconds'
      or c.last_checked_at is null
      or c.last_checked_at <= now() - interval '20 seconds'
    )
  )
  order by c.expires_at asc, c.created_at asc
  limit greatest(1, least(100, coalesce(p_limit, 20)));
$$;

revoke execute on function public.list_charges_for_reconciliation(integer) from public, anon, authenticated;
grant execute on function public.list_charges_for_reconciliation(integer) to service_role;

-- 15. RPC agregada para Reportes de Ventas en servidor (sin límite de 10k ni loop en cliente)
create or replace function public.sales_report(
  p_range text default '7d'
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_days integer;
  v_bucket_count integer;
  v_bucket_size integer;
  v_today date := (now() at time zone 'America/Mexico_City')::date;
  v_current_start date;
  v_previous_start date;
  v_previous_end date;
  v_previous_start_ts timestamptz;
  v_tomorrow_ts timestamptz;
  v_total_cents bigint := 0;
  v_previous_total_cents bigint := 0;
  v_total_count bigint := 0;
  v_buckets jsonb;
  v_weekdays text[] := array['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  v_months text[] := array['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
begin
  case p_range
    when '7d' then
      v_days := 7;
      v_bucket_count := 7;
      v_bucket_size := 1;
    when '30d' then
      v_days := 30;
      v_bucket_count := 5;
      v_bucket_size := 6;
    when '90d' then
      v_days := 90;
      v_bucket_count := 3;
      v_bucket_size := 30;
    else
      raise exception 'INVALID_REPORT_RANGE';
  end case;

  v_current_start := v_today - (v_days - 1);
  v_previous_start := v_today - (2 * v_days - 1);
  v_previous_end := v_current_start - 1;
  v_previous_start_ts := (v_previous_start::timestamp at time zone 'America/Mexico_City');
  v_tomorrow_ts := ((v_today + 1)::timestamp at time zone 'America/Mexico_City');

  with confirmed as (
    select
      c.amount_cents::bigint as amount_cents,
      (coalesce(c.paid_at, c.created_at) at time zone 'America/Mexico_City')::date as local_day
    from public.charges as c
    where c.status = 'CONFIRMED'::public.charge_status
      and coalesce(c.paid_at, c.created_at) >= v_previous_start_ts
      and coalesce(c.paid_at, c.created_at) < v_tomorrow_ts
  ),
  totals as (
    select
      coalesce(sum(amount_cents) filter (where local_day >= v_current_start and local_day <= v_today), 0)::bigint as current_cents,
      count(*) filter (where local_day >= v_current_start and local_day <= v_today)::bigint as current_count,
      coalesce(sum(amount_cents) filter (where local_day >= v_previous_start and local_day <= v_previous_end), 0)::bigint as previous_cents
    from confirmed
  ),
  bucket_agg as (
    select
      least(v_bucket_count - 1, greatest(0, (local_day - v_current_start) / v_bucket_size)) as bucket_idx,
      coalesce(sum(amount_cents), 0)::bigint as amount_cents,
      count(*)::bigint as tx_count
    from confirmed
    where local_day >= v_current_start and local_day <= v_today
    group by 1
  ),
  series as (
    select
      gs.idx,
      p_range || '-' || gs.idx as key,
      case
        when p_range = '7d' then v_weekdays[extract(dow from (v_current_start + gs.idx))::integer + 1]
        when p_range = '30d' then 'Sem ' || (gs.idx + 1)
        else v_months[extract(month from (v_current_start + (gs.idx * 30 + 15)))::integer]
      end as label,
      coalesce(ba.amount_cents, 0)::bigint as amount_cents,
      coalesce(ba.tx_count, 0)::bigint as tx_count
    from generate_series(0, v_bucket_count - 1) as gs(idx)
    left join bucket_agg as ba on ba.bucket_idx = gs.idx
    order by gs.idx asc
  )
  select
    t.current_cents,
    t.previous_cents,
    t.current_count,
    (
      select jsonb_agg(
        jsonb_build_object(
          'key', s.key,
          'label', s.label,
          'amountCents', s.amount_cents,
          'count', s.tx_count
        )
        order by s.idx asc
      )
      from series as s
    )
  into v_total_cents, v_previous_total_cents, v_total_count, v_buckets
  from totals as t;

  return jsonb_build_object(
    'range', p_range,
    'totalCents', coalesce(v_total_cents, 0),
    'previousTotalCents', coalesce(v_previous_total_cents, 0),
    'totalCount', coalesce(v_total_count, 0),
    'buckets', coalesce(v_buckets, '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.sales_report(text) from public, anon;
grant execute on function public.sales_report(text) to authenticated;

-- 16. RPC agregada para cuentas abiertas en Dashboard (sin traer filas hijas solo para contar)
create or replace function public.get_open_bills_summary(
  p_limit integer default 10
)
returns table (
  id uuid,
  concept text,
  items jsonb,
  total_cents integer,
  split_mode public.split_mode,
  status public.bill_status,
  collected_cents integer,
  overpaid_cents integer,
  expires_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz,
  participants_count bigint,
  paid_participants_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    b.id,
    b.concept,
    b.items,
    b.total_cents,
    b.split_mode,
    b.status,
    b.collected_cents,
    b.overpaid_cents,
    b.expires_at,
    b.closed_at,
    b.created_at,
    coalesce(bp_agg.cnt, 0)::bigint as participants_count,
    coalesce(ch_agg.paid_cnt, 0)::bigint as paid_participants_count
  from public.bills as b
  left join lateral (
    select count(*)::bigint as cnt
    from public.bill_participants as bp
    where bp.bill_id = b.id
  ) as bp_agg on true
  left join lateral (
    select count(*)::bigint as paid_cnt
    from public.charges as c
    where c.bill_id = b.id
      and c.status = 'CONFIRMED'::public.charge_status
  ) as ch_agg on true
  where b.status in ('OPEN'::public.bill_status, 'PARTIALLY_PAID'::public.bill_status)
    and b.expires_at > now()
  order by b.created_at desc
  limit greatest(1, least(50, coalesce(p_limit, 10)));
$$;

revoke execute on function public.get_open_bills_summary(integer) from public, anon;
grant execute on function public.get_open_bills_summary(integer) to authenticated;

-- 17. RPCs atómicas para actualizar/archivar categorías POS junto con productos vinculados
create or replace function public.update_pos_category(
  p_category_id uuid,
  p_name text,
  p_description text default null,
  p_image_url text default null,
  p_update_image boolean default false
)
returns public.categories
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_clean_name text := trim(coalesce(p_name, ''));
  v_row public.categories;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  update public.categories
  set
    name = v_clean_name,
    description = p_description,
    image_url = case when p_update_image then p_image_url else image_url end
  where id = p_category_id
    and merchant_id = v_uid
  returning * into v_row;

  if not found then
    raise exception 'CATEGORY_NOT_FOUND';
  end if;

  update public.products
  set category = v_clean_name
  where category_id = p_category_id
    and merchant_id = v_uid;

  return v_row;
end;
$$;

revoke execute on function public.update_pos_category(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.update_pos_category(uuid, text, text, text, boolean) to authenticated;

create or replace function public.archive_pos_category(
  p_category_id uuid
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  update public.categories
  set active = false
  where id = p_category_id
    and merchant_id = v_uid;

  if not found then
    raise exception 'CATEGORY_NOT_FOUND';
  end if;

  update public.products
  set
    category_id = null,
    category = 'General'
  where category_id = p_category_id
    and merchant_id = v_uid;
end;
$$;

revoke execute on function public.archive_pos_category(uuid) from public, anon;
grant execute on function public.archive_pos_category(uuid) to authenticated;

-- 18. Timeout explícito de 25s para el job pg_net de reconciliación
create or replace function public.trigger_reconcile_charges()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_request_id bigint;
begin
  select decrypted_secret into v_url
  from vault.decrypted_secrets
  where name = 'reconcile_charges_url'
  limit 1;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'cron_secret'
  limit 1;

  if v_url is null or v_secret is null then
    return null;
  end if;

  select net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  ) into v_request_id;

  return v_request_id;
end;
$$;

revoke execute on function public.trigger_reconcile_charges() from public, anon, authenticated;
