-- Keep the names and numbers in profiles to a sensible length.
--
-- Applied to the live project as the `profile_limits` migration
-- (without the begin/commit, since migrations run in one transaction).
--
-- The staff app loads each customer's name and phone number for its message
-- list, and emails to the salon include the name. This keeps them short
-- enough to load quickly and read easily.
--
-- The longest each one can be:
--   * first_name and last_name: 100 characters each. For comparison, a Google
--     work account allows 60.
--   * phone_number: 30. A full international number is 16 at most, but older
--     ones may have spaces in them.
--   * username: 255, the longest email address an account can have. The app
--     saves the customer's email here.
--   * avatar_url: 2,000. Neither app shows it, but signing in with Google
--     fills it in with a link to the customer's photo.
--
-- Rules:
--   * Saving a profile with anything longer is refused, with a message that
--     says what to shorten. This goes for customers, staff and the dashboard.
--   * Signing up is never refused, because the customer would only see
--     "Database error saving new user". Long names are cut to fit instead. A
--     phone number or link that's too long is left out, since part of one is
--     no use. The app asks for a missing number before they can book.
--   * Refusals use error code P0001. Google sign-in reads 23505 as "another
--     account has this username", so that one can't be used here.
--
-- Safe to re-run. To change a limit, edit the top of the function and run this
-- again.

begin;

create or replace function public.limit_profile_lengths()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  max_name constant integer := 100;
  max_phone_number constant integer := 30;
  max_username constant integer := 255;
  max_avatar_url constant integer := 2000;

  field text;
  characters integer;
  allowed integer;
begin
  -- Sign-up fills in the profile from another trigger (handle_new_user), so
  -- this one is then running inside that one. Make everything fit.
  if pg_trigger_depth() > 1 then
    new.first_name := left(new.first_name, max_name);
    new.last_name := left(new.last_name, max_name);

    if char_length(new.phone_number) > max_phone_number then
      new.phone_number := null;
    end if;

    if char_length(new.username) > max_username then
      new.username := null;
    end if;

    if char_length(new.avatar_url) > max_avatar_url then
      new.avatar_url := null;
    end if;

    return new;
  end if;

  for field, characters, allowed in
    values
      ('first name', char_length(new.first_name), max_name),
      ('last name', char_length(new.last_name), max_name),
      ('phone number', char_length(new.phone_number), max_phone_number),
      ('username', char_length(new.username), max_username),
      ('photo link', char_length(new.avatar_url), max_avatar_url)
  loop
    if characters > allowed then
      raise exception 'That % is too long to save. Please keep it to % characters or fewer.', field, allowed
        using errcode = 'P0001';
    end if;
  end loop;

  return new;
end;
$$;

revoke execute on function public.limit_profile_lengths() from public, anon, authenticated;

create or replace trigger limit_profile_lengths
  before insert or update on public.profiles
  for each row execute function public.limit_profile_lengths();

commit;

-- Check it's on:
--   select tgname, tgenabled from pg_trigger
--   where tgrelid = 'public.profiles'::regclass and not tgisinternal;
--
-- Before lowering a limit, count the profiles that would be over it. Those
-- customers couldn't save their profile until they shortened it:
--   select count(*) from public.profiles
--   where char_length(first_name) > 80 or char_length(last_name) > 80;
--
-- To turn it off:
--   drop trigger limit_profile_lengths on public.profiles;
