-- Tell phones about new messages.
--
-- Applied to the live project as the `phone_notifications` migration on
-- 25 December 2026, after the send-phone-notifications Edge Function was
-- deployed. Each app also needs its Apple and Google keys (see
-- docs/phone-notifications-setup.md).
--
-- Before this script a phone only found out about a message while the app was
-- open. The one thing sent outside the apps was an email to the salon about a
-- booking request nobody had opened for 5 minutes
-- (scripts/message_notifications.sql), and that stays.
--
-- After it:
--   a customer sends a booking request or a message -> every phone signed in
--     to the staff app
--   the salon replies -> that customer's own phones
--
-- How it works:
--   * An app saves its phone's address (an Expo push token) with
--     save_push_token once the phone's owner has said yes to notifications,
--     and takes it off with remove_push_token when they sign out.
--   * Each new row in messages calls the Edge Function
--     (supabase/functions/send-phone-notifications) straight away. The
--     database decides which phones to tell and what to say, and the function
--     sends it through Expo, which hands it to Apple and Google.
--   * A phone that no longer has the app is forgotten. Expo only knows that a
--     while after sending, so a job asks it every half hour.
--
-- What it says is short on purpose. It shows on a locked phone and passes
-- through Expo, Apple and Google, so it never has a name or any of the message.
--
-- Safe to re-run.

begin;

create extension if not exists pg_net with schema extensions;

------------------------------------------------------------------------
-- 1. Which phones to tell
--
-- Row-level security is on with no policies, so the apps can't read or
-- change either table. They only have the two functions in part 2.
------------------------------------------------------------------------
create table if not exists public.push_tokens (
  token text primary key,
  -- Gone with the account, so deleting it also stops the notifications.
  user_id uuid not null references auth.users (id) on delete cascade,
  app text not null check (app in ('customer', 'staff')),
  platform text not null check (platform in ('android', 'ios')),
  saved_at timestamptz not null default now()
);

create index if not exists push_tokens_user_id_idx on public.push_tokens (user_id);

-- What Expo was given, until it has said whether each one arrived.
create table if not exists public.push_tickets (
  id text primary key,
  token text not null references public.push_tokens (token) on delete cascade,
  sent_at timestamptz not null default now()
);

create index if not exists push_tickets_token_idx on public.push_tickets (token);
create index if not exists push_tickets_sent_at_idx on public.push_tickets (sent_at);

alter table public.push_tokens enable row level security;
alter table public.push_tickets enable row level security;
revoke all on public.push_tokens, public.push_tickets from anon, authenticated;

------------------------------------------------------------------------
-- 2. What the apps call
------------------------------------------------------------------------

-- A phone belongs to whoever signed in on it last, so saving it again moves
-- it from the last person to this one.
create or replace function public.save_push_token(phone_token text, for_app text, phone_type text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  if for_app = 'staff' and not public.is_staff() then
    raise exception 'Not a staff login' using errcode = '42501';
  end if;

  if phone_token is null or phone_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,100}\]$' then
    raise exception 'Not a push token' using errcode = '22023';
  end if;

  insert into public.push_tokens (token, user_id, app, platform)
  values (phone_token, owner_id, for_app, phone_type)
  on conflict (token) do update
    set user_id = excluded.user_id,
        app = excluded.app,
        platform = excluded.platform,
        saved_at = now();

  -- Ten phones each is plenty, or fifty for a login the staff share. It stops
  -- one account filling the table.
  delete from public.push_tokens t
  where t.token in (
    select mine.token
    from public.push_tokens mine
    where mine.user_id = owner_id
      and mine.app = for_app
    order by mine.saved_at desc, mine.token
    offset case when for_app = 'staff' then 50 else 10 end
  );
end;
$$;

-- Also works signed out, for a phone that couldn't reach the database at the
-- moment its owner signed out. Only the phone itself knows its token.
create or replace function public.remove_push_token(phone_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_tokens where token = phone_token;
$$;

revoke execute on function public.save_push_token(text, text, text) from public, anon;
revoke execute on function public.remove_push_token(text) from public;
grant execute on function public.save_push_token(text, text, text) to authenticated;
grant execute on function public.remove_push_token(text) to anon, authenticated;

------------------------------------------------------------------------
-- 3. What the Edge Function calls
--
-- The two that hand something out check the token the database sent the
-- function, so calling its public address by hand does nothing.
------------------------------------------------------------------------
create or replace function public.check_phone_notification_token(notify_token text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if notify_token is null or notify_token is distinct from (
    select decrypted_secret from vault.decrypted_secrets where name = 'phone_notification_token'
  ) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
end;
$$;

-- One row for each phone to tell about this message.
create or replace function public.phone_notifications_for(notify_token text, for_message uuid)
returns table (
  push_token text,
  title text,
  body text,
  unread integer,
  conversation_id uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  sent public.messages;
begin
  perform public.check_phone_notification_token(notify_token);

  select * into sent from public.messages m where m.id = for_message;

  -- Deleted already, or read already by someone with that chat on their screen.
  if sent.id is null or sent.is_read then
    return;
  end if;

  if sent.sender_is_admin then
    return query
    select
      t.token,
      'The salon has replied',
      'Tap to read the message.',
      -- Every message in a conversation carries the customer's user_id, salon
      -- replies included.
      (
        select count(*)::integer
        from public.messages m
        where m.user_id = sent.user_id and m.sender_is_admin and not m.is_read
      ),
      sent.conversation_id
    from public.push_tokens t
    where t.app = 'customer'
      and t.user_id = sent.user_id;
  else
    return query
    select
      t.token,
      -- The customer app starts each request with [BOOKING_REQUEST].
      case
        when sent.content ~ '^\s*(\[LOC:[^\]]+\]\s*)?(\[CONVO:[^\]]+\]\s*)?\[?BOOKING_REQUEST\]?' then 'New booking request'
        else 'New message from a customer'
      end,
      'Tap to read it and reply.',
      (
        select count(*)::integer
        from public.messages m
        where not m.sender_is_admin and not m.is_read and m.conversation_id is not null
      ),
      sent.conversation_id
    from public.push_tokens t
    -- Somebody who has stopped being staff isn't told, even if they never
    -- signed out.
    join public.profiles p on p.id = t.user_id and p.admin_code is not null
    where t.app = 'staff'
      -- One customer can only send 30 messages in 10 minutes, but could carry on
      -- with a new account each time. After 60 the phone stays quiet for a bit.
      and (
        select count(*)
        from public.push_tickets k
        where k.token = t.token and k.sent_at > now() - interval '10 minutes'
      ) < 60;
  end if;
end;
$$;

-- What Expo hasn't been asked about yet. It takes a while to know.
create or replace function public.push_tickets_to_check(notify_token text)
returns table (id text, token text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform public.check_phone_notification_token(notify_token);

  return query
  select k.id, k.token
  from public.push_tickets k
  where k.sent_at < now() - interval '15 minutes'
  order by k.sent_at
  limit 1000;
end;
$$;

-- Keeps the new tickets ([{"id": …, "token": …}]), clears the ones Expo has
-- answered, and forgets the phones that no longer have the app.
create or replace function public.record_push_results(
  new_tickets jsonb default '[]',
  checked_tickets text[] default '{}',
  gone_tokens text[] default '{}'
)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_tokens where token = any (gone_tokens);
  delete from public.push_tickets where id = any (checked_tickets);

  insert into public.push_tickets (id, token)
  select n.id, n.token
  from jsonb_to_recordset(new_tickets) as n (id text, token text)
  join public.push_tokens t on t.token = n.token
  on conflict (id) do nothing;

  -- Expo only keeps its answers for a day.
  delete from public.push_tickets where sent_at < now() - interval '1 day';
$$;

revoke execute on function public.check_phone_notification_token(text) from public, anon, authenticated;
revoke execute on function public.phone_notifications_for(text, uuid) from public, anon, authenticated;
revoke execute on function public.push_tickets_to_check(text) from public, anon, authenticated;
revoke execute on function public.record_push_results(jsonb, text[], text[]) from public, anon, authenticated;
grant execute on function public.phone_notifications_for(text, uuid) to service_role;
grant execute on function public.push_tickets_to_check(text) to service_role;
grant execute on function public.record_push_results(jsonb, text[], text[]) to service_role;

------------------------------------------------------------------------
-- 4. The token the database proves itself with
--
-- Made here, inside the database, the first time this script runs. It
-- never needs copying anywhere.
------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'phone_notification_token') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'phone_notification_token',
      'Sent by the database to the send-phone-notifications Edge Function'
    );
  end if;
end
$$;

create or replace function public.call_phone_notifications(request jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  select net.http_post(
    url := 'https://unqumatnqfczxpsrbkmz.supabase.co/functions/v1/send-phone-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-notify-token', (select decrypted_secret from vault.decrypted_secrets where name = 'phone_notification_token')
    ),
    body := request,
    timeout_milliseconds := 30000
  );
$$;

revoke execute on function public.call_phone_notifications(jsonb) from public, anon, authenticated;

------------------------------------------------------------------------
-- 5. Each new message
--
-- The request goes out once the message is saved, so sending a message
-- never waits for it. With no phone to tell, nothing is called.
------------------------------------------------------------------------
create or replace function public.notify_phones_of_message()
returns trigger
language plpgsql
security definer
set search_path = ''
-- Gives up on the notification, not the message, if something is locked.
set lock_timeout = '2s'
as $$
begin
  if exists (
    select 1
    from public.push_tokens t
    where (new.sender_is_admin and t.app = 'customer' and t.user_id = new.user_id)
      or (not new.sender_is_admin and t.app = 'staff')
  ) then
    perform public.call_phone_notifications(jsonb_build_object('message_id', new.id));
  end if;

  return null;
exception when others then
  -- A message matters more than its notification, so it's saved either way.
  raise warning 'notify_phones_of_message: %', sqlerrm;
  return null;
end;
$$;

revoke execute on function public.notify_phones_of_message() from public, anon, authenticated;

drop trigger if exists notify_phones on public.messages;
create trigger notify_phones
  after insert on public.messages
  for each row
  when (new.conversation_id is not null and new.is_read is not true)
  execute function public.notify_phones_of_message();

------------------------------------------------------------------------
-- 6. Phones that no longer have the app
------------------------------------------------------------------------
select cron.schedule(
  'check-phone-notifications',
  '*/30 * * * *',
  $job$
  select public.call_phone_notifications('{}'::jsonb)
  where exists (select 1 from public.push_tickets where sent_at < now() - interval '15 minutes');
  $job$
);

commit;

-- Which phones will be told, without their tokens:
--   select app, platform, saved_at from public.push_tokens order by saved_at desc;
--
-- The Edge Function's replies (kept for 6 hours):
--   select status_code, content, created
--   from net._http_response order by created desc limit 10;
--
-- To turn it off:
--   drop trigger notify_phones on public.messages;
--   select cron.unschedule('check-phone-notifications');
