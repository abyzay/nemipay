-- NemiPay: permitir micro-cobros desde $0.02 MXN (2 centavos) en productos y cobros,
-- y actualizar los precios de todos los productos existentes a $0.02 y $0.03 MXN.

alter table public.products
  drop constraint if exists products_price_cents_check,
  add constraint products_price_cents_check check (price_cents >= 2);

alter table public.charges
  drop constraint if exists charges_amount_cents_check,
  add constraint charges_amount_cents_check check (amount_cents >= 2);

with ranked as (
  select
    id,
    case
      when row_number() over (order by created_at asc, id asc) % 2 = 1 then 2
      else 3
    end as new_price_cents
  from public.products
)
update public.products as p
set price_cents = r.new_price_cents
from ranked as r
where p.id = r.id;
