-- Lets an offer on the Home page take money off services on the Services page.
-- The customer app reads these in lib/offers.ts. A banner without them is only
-- an announcement, as before.
alter table public.banners
  -- How much comes off, in percent. Empty means no discount.
  add column if not exists discount_percent smallint
    check (discount_percent between 1 and 100),
  -- The services it covers, as a list. A part left out means "any":
  --   [{"main_category": "Waxing"}]                         every waxing service
  --   [{"main_category": "Hair", "role": "Stylist"}]        Hair, with a Stylist
  -- The parts are main_category, service_category, service and role, spelled
  -- as they are in the services table.
  add column if not exists discount_targets jsonb not null default '[]'::jsonb
    check (jsonb_typeof(discount_targets) = 'array'),
  -- Only for customers who say they're new. The salon checks when it confirms.
  add column if not exists new_clients_only boolean not null default false,
  -- The last day it runs. The day after, the offer leaves the Home page and
  -- its discount stops. Empty means it runs until it's deleted.
  add column if not exists ends_on date;
