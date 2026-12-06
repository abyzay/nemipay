-- NemiPay: endurecimiento de seguridad y aislamiento multitenant (auditoría 2026-12-06)

-- F-01. webhook_events: unicidad por (merchant_id, webhook_id) en lugar de global entre comercios
alter table public.webhook_events
  drop constraint if exists webhook_events_webhook_id_key;

alter table public.webhook_events
  drop constraint if exists webhook_events_merchant_webhook_key;
alter table public.webhook_events
  add constraint webhook_events_merchant_webhook_key unique (merchant_id, webhook_id);

drop function if exists public.claim_webhook_event(text, text, jsonb, integer, uuid);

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
  if p_merchant_id is null then
    raise exception 'WEBHOOK_MERCHANT_REQUIRED';
  end if;

  insert into public.webhook_events (webhook_id, type, payload, locked_until, merchant_id)
  values (p_webhook_id, p_type, p_payload, now() + make_interval(secs => v_lock_secs), p_merchant_id)
  on conflict (merchant_id, webhook_id) do update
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

revoke execute on function public.claim_webhook_event(text, text, jsonb, integer, uuid) from public, anon, authenticated;
grant execute on function public.claim_webhook_event(text, text, jsonb, integer, uuid) to service_role;

-- F-04. El cliente no debe leer webhook_url ni webhook_token_hash vía PostgREST;
-- las credenciales y URLs solo se devuelven por manage-pey-config.
revoke select on public.merchant_pey_configs from authenticated;
grant select (
  merchant_id,
  bank_account_mode,
  pey_api_key_configured,
  pey_webhook_secret_configured,
  pey_connectivity_ok,
  pey_connectivity_message,
  pey_connectivity_checked_at,
  codi_enabled,
  onboarding_step,
  last_webhook_at,
  created_at,
  updated_at
) on public.merchant_pey_configs to authenticated;

do $$
begin
  alter publication supabase_realtime drop table public.merchant_pey_configs;
exception when others then
  null;
end;
$$;

do $$
begin
  alter publication supabase_realtime drop table public.merchant_bank_accounts;
exception when others then
  null;
end;
$$;

-- F-07. Llaves foráneas compuestas para impedir referencias cruzadas entre comercios / cuentas
alter table public.bills
  drop constraint if exists bills_id_merchant_key;
alter table public.bills
  add constraint bills_id_merchant_key unique (id, merchant_id);

alter table public.bill_participants
  drop constraint if exists bill_participants_id_bill_key;
alter table public.bill_participants
  add constraint bill_participants_id_bill_key unique (id, bill_id);

alter table public.charges
  drop constraint if exists charges_bill_id_fkey;
alter table public.charges
  drop constraint if exists charges_participant_id_fkey;
alter table public.charges
  drop constraint if exists charges_bill_merchant_fkey;
alter table public.charges
  drop constraint if exists charges_participant_bill_fkey;

alter table public.charges
  add constraint charges_bill_merchant_fkey
    foreign key (bill_id, merchant_id)
    references public.bills (id, merchant_id);

alter table public.charges
  add constraint charges_participant_bill_fkey
    foreign key (participant_id, bill_id)
    references public.bill_participants (id, bill_id);

-- F-08. CLABE y nombre bancario solo se gestionan vía Edge Function manage-bank-account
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
  if current_user = 'authenticated'
     and (new.clabe is distinct from old.clabe or new.bank_name is distinct from old.bank_name) then
    raise exception 'CLABE_MANAGED_BY_SERVER';
  end if;
  return new;
end;
$$;

-- F-09. image_url seguro (https, <= 512 chars, sin rutas de storage ajenas) + cuota de objetos en Storage
alter table public.products
  drop constraint if exists products_image_url_safe_chk;
alter table public.products
  add constraint products_image_url_safe_chk
  check (image_url is null or (char_length(image_url) <= 512 and image_url ~ '^https://'))
  not valid;

alter table public.categories
  drop constraint if exists categories_image_url_safe_chk;
alter table public.categories
  add constraint categories_image_url_safe_chk
  check (image_url is null or (char_length(image_url) <= 512 and image_url ~ '^https://'))
  not valid;

create or replace function public.validate_pos_image_ownership()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.image_url is not null and position('/storage/v1/object/' in new.image_url) > 0 then
    if position('/storage/v1/object/public/product-images/' || new.merchant_id::text || '/' in new.image_url) = 0 then
      raise exception 'CROSS_TENANT_IMAGE_URL';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validate_product_image_ownership on public.products;
create trigger trg_validate_product_image_ownership
  before insert or update of image_url on public.products
  for each row
  execute function public.validate_pos_image_ownership();

drop trigger if exists trg_validate_category_image_ownership on public.categories;
create trigger trg_validate_category_image_ownership
  before insert or update of image_url on public.categories
  for each row
  execute function public.validate_pos_image_ownership();

drop policy if exists "product_images_insert_own" on storage.objects;
create policy "product_images_insert_own"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (
      select count(*)
      from storage.objects as o
      where o.bucket_id = 'product-images'
        and o.name like (select auth.uid())::text || '/%'
    ) < 600
  );

-- F-10. Reconciliación justa entre comercios (round-robin por rango dentro de cada comercio)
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
  join (
    select
      e.id,
      row_number() over (
        partition by e.merchant_id
        order by e.expires_at asc, e.created_at asc
      ) as tenant_rank,
      e.expires_at,
      e.created_at
    from public.charges as e
    where (
      e.status = 'CREATING'::public.charge_status
      and e.created_at <= now() - interval '60 seconds'
    )
    or (
      e.status = 'AWAITING_PAYMENT'::public.charge_status
      and (
        e.expires_at <= now() - interval '30 seconds'
        or e.last_checked_at is null
        or e.last_checked_at <= now() - interval '20 seconds'
      )
    )
  ) as r on r.id = c.id
  order by r.tenant_rank asc, r.expires_at asc, r.created_at asc
  limit greatest(1, least(100, coalesce(p_limit, 20)));
$$;

revoke execute on function public.list_charges_for_reconciliation(integer) from public, anon, authenticated;
grant execute on function public.list_charges_for_reconciliation(integer) to service_role;

-- F-12. RPC SECURITY INVOKER con predicado explícito de comercio (defensa en profundidad)
create or replace function public.charges_today()
returns setof public.charges
language sql
stable
security invoker
set search_path = ''
as $$
  select c.*
  from public.charges as c
  where c.merchant_id = (select auth.uid())
    and c.created_at >= (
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
  where c.merchant_id = (select auth.uid())
    and c.status = 'CONFIRMED'::public.charge_status
    and c.created_at >= (
      date_trunc('day', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City'
    )
    and c.created_at < (
      (date_trunc('day', now() at time zone 'America/Mexico_City') + interval '1 day')
        at time zone 'America/Mexico_City'
    );
$$;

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
    where c.merchant_id = (select auth.uid())
      and c.status = 'CONFIRMED'::public.charge_status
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
  where b.merchant_id = (select auth.uid())
    and b.status in ('OPEN'::public.bill_status, 'PARTIALLY_PAID'::public.bill_status)
    and b.expires_at > now()
  order by b.created_at desc
  limit greatest(1, least(50, coalesce(p_limit, 10)));
$$;

create or replace function public.get_bill_detail(p_bill_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with target_bill as (
    select b.*
    from public.bills as b
    where b.id = p_bill_id
      and b.merchant_id = (select auth.uid())
  ),
  participant_rows as (
    select
      bp.id,
      bp.bill_id,
      bp.position,
      bp.label,
      bp.share_cents,
      bp.created_at,
      ch.id as charge_id,
      ch.status as charge_status,
      ch.amount_cents as charge_amount_cents,
      ch.qr_payload as charge_qr_payload,
      ch.expires_at as charge_expires_at,
      ch.paid_at as charge_paid_at,
      ch.paid_after_expiry as charge_paid_after_expiry,
      ch.created_at as charge_created_at,
      case
        when ch.status = 'CONFIRMED'::public.charge_status then 'PAID'
        when ch.status = 'UNDER_REVIEW'::public.charge_status then 'REVIEW'
        when ch.status in ('CREATING'::public.charge_status, 'AWAITING_PAYMENT'::public.charge_status) then 'PAYING'
        else 'PENDING'
      end as state
    from public.bill_participants as bp
    join target_bill as tb on tb.id = bp.bill_id
    left join lateral (
      select c.*
      from public.charges as c
      where c.participant_id = bp.id
        and c.bill_id = tb.id
      order by
        case c.status
          when 'CONFIRMED'::public.charge_status then 1
          when 'UNDER_REVIEW'::public.charge_status then 2
          when 'AWAITING_PAYMENT'::public.charge_status then 3
          when 'CREATING'::public.charge_status then 4
          else 5
        end,
        c.created_at desc
      limit 1
    ) as ch on true
    order by bp.position asc
  )
  select
    case
      when not exists (select 1 from target_bill) then null
      else jsonb_build_object(
        'bill', (select to_jsonb(tb) from target_bill as tb),
        'participants', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'id', pr.id,
                'bill_id', pr.bill_id,
                'position', pr.position,
                'label', pr.label,
                'share_cents', pr.share_cents,
                'created_at', pr.created_at,
                'state', pr.state,
                'paid_at', pr.charge_paid_at,
                'charge', case
                  when pr.charge_id is null then null
                  else jsonb_build_object(
                    'id', pr.charge_id,
                    'status', pr.charge_status,
                    'amount_cents', pr.charge_amount_cents,
                    'qr_payload', pr.charge_qr_payload,
                    'expires_at', pr.charge_expires_at,
                    'paid_at', pr.charge_paid_at,
                    'paid_after_expiry', pr.charge_paid_after_expiry,
                    'created_at', pr.charge_created_at
                  )
                end
              )
              order by pr.position asc
            )
            from participant_rows as pr
          ),
          '[]'::jsonb
        )
      )
    end;
$$;
