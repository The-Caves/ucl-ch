-- Additive registration/profile migration; retain existing IDs and legacy display names.
alter table public.profiles
  add column first_name text check (first_name is null or char_length(btrim(first_name)) between 1 and 39),
  add column last_name text check (last_name is null or char_length(btrim(last_name)) between 1 and 40);
alter table public.profiles add constraint profiles_name_pair check ((first_name is null) = (last_name is null));

-- This metadata supplies profile fields only; never authorization or appointments.
create or replace function app_private.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  given_name text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'first_name','')), '');
  family_name text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'last_name','')), '');
  candidate text;
  profile_city text := nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'city','')),100),'');
  profile_state text := nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'state','')),100),'');
begin
  if given_name is null or family_name is null or char_length(given_name)>39 or char_length(family_name)>40 then
    given_name := null;
    family_name := null;
  end if;
  candidate := coalesce(given_name || ' ' || family_name,
    left(btrim(coalesce(new.raw_user_meta_data ->> 'display_name','')),80));
  insert into public.profiles (id, display_name, first_name, last_name, city, state)
    values (new.id, case when char_length(candidate)>=2 then candidate else 'New Player' end,
      given_name,family_name,profile_city,profile_state)
    on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function app_private.handle_new_auth_user() from public, anon, authenticated;

-- Director information is on an application (existing applicant/reviewer RLS),
-- never the discoverable player profile. Nullable for older applications.
alter table public.director_applications
  add column business_name text check (business_name is null or char_length(btrim(business_name)) between 1 and 160),
  add column venue_address text check (venue_address is null or char_length(btrim(venue_address)) between 1 and 200),
  add column venue_city text check (venue_city is null or char_length(btrim(venue_city)) between 1 and 100),
  add column venue_postal_code text check (venue_postal_code is null or char_length(btrim(venue_postal_code)) between 1 and 20);
grant insert(business_name,venue_address,venue_city,venue_postal_code) on public.director_applications to authenticated;
