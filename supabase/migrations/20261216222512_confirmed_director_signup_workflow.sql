-- Staging only: persist director intent without granting privileges.
-- Existing profiles and older API provisioning remain compatible.
alter table public.profiles add column account_kind text not null default 'player'
  check (account_kind in ('player','director'));

create table app_private.director_signup_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  requested_role text not null check (requested_role in ('local','state')),
  state_code text not null check (state_code ~ '^[A-Z]{2}$'),
  statement text not null check (char_length(btrim(statement)) between 15 and 1200),
  application_id uuid references public.director_applications(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table app_private.director_signup_requests enable row level security;
revoke all on app_private.director_signup_requests from public, anon, authenticated;
grant select,insert,update,delete on app_private.director_signup_requests to service_role;

-- Existing private helper pattern. Only the Auth trigger calls this function.
create function app_private.enqueue_confirmed_director_signup(p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare req app_private.director_signup_requests%rowtype;
declare app_id uuid;
begin
  if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null) then return; end if;
  select * into req from app_private.director_signup_requests where user_id=p_user for update;
  if not found or req.application_id is not null then return; end if;
  insert into public.director_applications(applicant_user_id,requested_role,state_code,statement)
    values(req.user_id,req.requested_role,req.state_code,req.statement)
    on conflict (applicant_user_id,requested_role,state_code) where status='pending' do nothing returning id into app_id;
  if app_id is null then
    select id into app_id from public.director_applications
       where applicant_user_id=req.user_id and requested_role=req.requested_role and state_code=req.state_code and status='pending';
  end if;
  update app_private.director_signup_requests set application_id=app_id where user_id=req.user_id;
end;
$$;
revoke all on function app_private.enqueue_confirmed_director_signup(uuid) from public, anon, authenticated;

create or replace function app_private.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  given_name text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'first_name','')), '');
  family_name text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'last_name','')), '');
  candidate text;
  profile_city text := nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'city','')),100),'');
  profile_state text := nullif(upper(left(btrim(coalesce(new.raw_user_meta_data ->> 'state','')),100)),'');
  signup_kind text := new.raw_user_meta_data ->> 'registration_kind';
  role_request text := new.raw_user_meta_data ->> 'requested_director_role';
  application_statement text := btrim(coalesce(new.raw_user_meta_data ->> 'director_statement',''));
  valid_states text[] := array['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'];
begin
  if given_name is null or family_name is null or char_length(given_name)>39 or char_length(family_name)>40 then
    given_name := null; family_name := null;
  end if;
  if signup_kind in ('player','director') and (given_name is null or family_name is null or profile_city is null or profile_state is null or not profile_state=any(valid_states)) then
    raise exception 'First name, last name, city and valid state are required';
  end if;
  if signup_kind='director' and (role_request is null or role_request not in ('local','state') or char_length(application_statement) not between 15 and 1200) then
    raise exception 'Valid director request and experience are required';
  end if;
  candidate := coalesce(given_name || ' ' || family_name,
    left(btrim(coalesce(new.raw_user_meta_data ->> 'display_name','')),80));
  insert into public.profiles(id,display_name,first_name,last_name,city,state,account_kind)
    values(new.id,case when char_length(candidate)>=2 then candidate else 'New Player' end,given_name,family_name,profile_city,profile_state,
      case when signup_kind='director' then 'director' else 'player' end)
    on conflict(id) do nothing;
  if signup_kind='director' then
    insert into app_private.director_signup_requests(user_id,requested_role,state_code,statement)
      values(new.id,role_request,profile_state,application_statement);
    perform app_private.enqueue_confirmed_director_signup(new.id);
  end if;
  return new;
end;
$$;
revoke all on function app_private.handle_new_auth_user() from public, anon, authenticated;

create function app_private.queue_director_email_confirmation()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    perform app_private.enqueue_confirmed_director_signup(new.id);
  end if;
  return new;
end;
$$;
revoke all on function app_private.queue_director_email_confirmation() from public, anon, authenticated;
create trigger on_ucl_director_email_confirmed after update of email_confirmed_at on auth.users
  for each row execute function app_private.queue_director_email_confirmation();
