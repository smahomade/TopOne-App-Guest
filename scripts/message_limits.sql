-- Limit how much one customer can send the salon.
--
-- Applied to the live project as the `message_limits` migration
-- (without the begin/commit, since migrations run in one transaction).
--
-- Before this script nothing limited how many messages or booking requests a
-- customer could send, or how long they could be. The salon is emailed about
-- messages it hasn't read (scripts/message_notifications.sql), and only so
-- many emails can go out in a day, so one person could have used them up and
-- left real bookings unnoticed.
--
-- After it, the database refuses a customer's message when:
--   * It's longer than 5,000 characters. A booking of 50 different services
--     for 10 people each, with an offer on every one, is about 4,600.
--   * They've sent 30 messages in the last 10 minutes, or 50 in the last day.
--     An email to the salon always has a new message in it, so 50 a day is
--     also about the most emails one customer can cause.
--   * It would start their 6th new conversation in a day. Every booking
--     request is a new conversation, and each one can send its own email.
--
-- The app shows the customer why, with the salon's phone number.
--
-- Rules:
--   * Staff and the database's own jobs are never limited.
--   * "A day" is the last 24 hours, not since midnight.
--   * Replying in a conversation they already have never counts as a new one.
--   * The counts go by when the database got each message. created_at used to
--     take whatever time a customer's phone sent, so it's now always set here.
--     Neither app sends one, so messages stay in the same order as before.
--   * A message sent again with the same id still ends in error 23505, even
--     over a limit. The app reads that as "already sent".
--
-- Safe to re-run. To change a limit or the phone number, edit the top of the
-- function and run this again.

begin;

------------------------------------------------------------------------
-- 1. Find one customer's messages quickly
--
-- The limits count them each time a customer sends something, and the
-- customer app loads them each time Messages opens.
------------------------------------------------------------------------
create index if not exists messages_user_id_idx
  on public.messages (user_id, created_at);

------------------------------------------------------------------------
-- 2. The limits
--
-- SECURITY DEFINER so it counts every message, whatever the access rules
-- let the customer see.
------------------------------------------------------------------------
create or replace function public.limit_customer_messages()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_characters constant integer := 5000;
  max_in_10_minutes constant integer := 30;
  max_in_a_day constant integer := 50;
  max_new_conversations_in_a_day constant integer := 5;
  salon_phone constant text := '0208 940 6111';

  customer constant uuid := auth.uid();
  sent_in_10_minutes integer;
  sent_in_a_day integer;
  started_in_a_day integer;
begin
  -- The database's own jobs have nobody signed in.
  if customer is null or public.is_staff() then
    return new;
  end if;

  new.created_at := now();

  -- One at a time for each customer. Otherwise two messages sent at the same
  -- moment could each be counted without the other, and both get in.
  perform pg_advisory_xact_lock(hashtext('public.limit_customer_messages'), hashtext(customer::text));

  -- It's already here, so this is the app trying again after a lost
  -- connection. The table itself refuses the copy, with 23505.
  if exists (select 1 from public.messages where id = new.id) then
    return new;
  end if;

  -- Staff reply to whoever wrote last, so nobody may write in another
  -- customer's conversation, even if they somehow know its ID.
  if exists (
    select 1
    from public.messages
    where conversation_id = new.conversation_id
      and user_id <> customer
  ) then
    raise exception 'This conversation belongs to another account. Please start a new one, or phone the salon on %.', salon_phone
      using errcode = 'P0001';
  end if;

  if char_length(new.content) > max_characters then
    raise exception 'This message is too long to send. Please keep it under % characters, or phone the salon on %.',
      to_char(max_characters, 'FM999,999'), salon_phone
      using errcode = 'P0001';
  end if;

  -- Salon replies carry the customer's user_id too, so leave those out.
  select count(*), count(*) filter (where created_at > now() - interval '10 minutes')
  into sent_in_a_day, sent_in_10_minutes
  from public.messages
  where user_id = customer
    and sender_is_admin = false
    and created_at > now() - interval '1 day';

  if sent_in_a_day >= max_in_a_day then
    raise exception 'You can only send % messages a day. Please try again tomorrow, or phone the salon on %.',
      max_in_a_day, salon_phone
      using errcode = 'P0001';
  end if;

  if sent_in_10_minutes >= max_in_10_minutes then
    raise exception 'You have sent a lot of messages in a short time. Please wait 10 minutes and try again, or phone the salon on %.',
      salon_phone
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1
    from public.messages
    where user_id = customer
      and conversation_id is not distinct from new.conversation_id
  ) then
    select count(*)
    into started_in_a_day
    from (
      select conversation_id
      from public.messages
      where user_id = customer
      group by conversation_id
      having min(created_at) > now() - interval '1 day'
    ) as started;

    if started_in_a_day >= max_new_conversations_in_a_day then
      raise exception 'You can only start % new bookings or enquiries a day. Please add to one you already have, or phone the salon on %.',
        max_new_conversations_in_a_day, salon_phone
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.limit_customer_messages() from public, anon, authenticated;

create or replace trigger limit_customer_messages
  before insert on public.messages
  for each row execute function public.limit_customer_messages();

commit;

-- Check it's on:
--   select tgname, tgenabled from pg_trigger
--   where tgrelid = 'public.messages'::regclass and not tgisinternal;
--
-- Who has sent the most in the last day:
--   select user_id, count(*) as messages, count(distinct conversation_id) as conversations
--   from public.messages
--   where sender_is_admin = false and created_at > now() - interval '1 day'
--   group by user_id order by messages desc limit 10;
--
-- To turn it off:
--   drop trigger limit_customer_messages on public.messages;
