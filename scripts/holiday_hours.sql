-- Days when a salon is closed or has different hours, such as Christmas. Staff
-- add them from their Home page, and they replace that weekday's usual hours in
-- opening_times. The apps read them in lib/holidayHours.ts.
--
-- Not on the live project yet. It has to be there before a version of the
-- customer app that reads it, or that version can't load the salon's hours.
--
-- Safe to re-run.

begin;

create table if not exists public.holiday_hours (
  location_id uuid not null references public.locations (id) on delete cascade,
  day date not null,
  is_closed boolean not null default true,
  open_time time,
  close_time time,
  created_at timestamptz not null default now(),
  primary key (location_id, day),
  constraint holiday_hours_times check (
    is_closed or (open_time is not null and close_time is not null and open_time < close_time)
  )
);

-- The same as the rest of the salon's content: anyone can read it, and only
-- staff can change it.
alter table public.holiday_hours enable row level security;

revoke all on public.holiday_hours from anon, authenticated;
grant select on public.holiday_hours to anon, authenticated;
grant insert, update, delete on public.holiday_hours to authenticated;

drop policy if exists "Anyone can read" on public.holiday_hours;
create policy "Anyone can read" on public.holiday_hours
  for select to anon, authenticated using (true);

drop policy if exists "Staff can insert" on public.holiday_hours;
create policy "Staff can insert" on public.holiday_hours
  for insert to authenticated with check ((select public.is_staff()));

drop policy if exists "Staff can update" on public.holiday_hours;
create policy "Staff can update" on public.holiday_hours
  for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

drop policy if exists "Staff can delete" on public.holiday_hours;
create policy "Staff can delete" on public.holiday_hours
  for delete to authenticated using ((select public.is_staff()));

commit;
