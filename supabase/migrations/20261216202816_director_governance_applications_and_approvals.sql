-- UCL director governance. Only ucl-ch-staging.
-- Applications do not grant privileges. Approval grants are server-owned, audited,
-- and scoped to the director's state. No public client can appoint national directors.
create table public.director_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_user_id uuid not null references auth.users(id) on delete cascade,
  requested_role text not null check (requested_role in ('local','state')),
  state_code text not null check (
    state_code in ('AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI',
    'ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT',
    'NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD',
    'TN','TX','UT','VT','VA','WA','WV','WI','WY')
  ),
  statement text not null check (char_length(trim(statement)) between 15 and 1200),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  review_note text check (review_note is null or char_length(review_note) <= 1000),
  created_at timestamptz not null default now(),
  check ((status = 'pending' and reviewed_by is null and reviewed_at is null)
    or (status <> 'pending' and reviewed_by is not null and reviewed_at is not null))
);
create unique index director_applications_one_pending_idx
  on public.director_applications(applicant_user_id,requested_role,state_code)
  where status='pending';
create index director_applications_queue_idx
  on public.director_applications(requested_role,state_code,status,created_at);
create index director_applications_reviewer_idx on public.director_applications(reviewed_by);

-- Assignments are never client-writable. A national appointment must be made
-- through trusted operator procedures after verifying the user's identity.
create table app_private.director_appointments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('national','state','local')),
  state_code text,
  application_id uuid unique references public.director_applications(id),
  granted_by uuid references auth.users(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  check ((role='national' and state_code is null) or
         (role in ('state','local') and state_code is not null)),
  check (state_code is null or state_code in
    ('AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI',
     'ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT',
     'NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD',
     'TN','TX','UT','VT','VA','WA','WV','WI','WY'))
);
create unique index director_appointments_one_active_state_idx
  on app_private.director_appointments(state_code)
  where role='state' and revoked_at is null;
create unique index director_appointments_one_active_role_per_user_idx
  on app_private.director_appointments(user_id,role,coalesce(state_code,''))
  where revoked_at is null;
create index director_appointments_granted_by_idx
  on app_private.director_appointments(granted_by);
create index director_appointments_user_idx
  on app_private.director_appointments(user_id,revoked_at);

create table app_private.director_review_audit (
  id bigint generated always as identity primary key,
  application_id uuid not null references public.director_applications(id),
  reviewed_by uuid not null references auth.users(id),
  decision text not null check (decision in ('approved','rejected')),
  state_code text not null,
  requested_role text not null,
  note text,
  recorded_at timestamptz not null default now()
);
create index director_review_audit_reviewer_idx on app_private.director_review_audit(reviewed_by);
create index director_review_audit_application_idx on app_private.director_review_audit(application_id);

alter table public.director_applications enable row level security;
alter table app_private.director_appointments enable row level security;
alter table app_private.director_review_audit enable row level security;
revoke all on public.director_applications from public,anon,authenticated;
revoke all on app_private.director_appointments,app_private.director_review_audit from public,anon,authenticated;
grant select on public.director_applications to authenticated;
grant insert(applicant_user_id,requested_role,state_code,statement)
  on public.director_applications to authenticated;
grant select,insert,update on public.director_applications to service_role;
grant select,insert,update on app_private.director_appointments to service_role;
grant select,insert on app_private.director_review_audit to service_role;
grant usage,select on sequence app_private.director_review_audit_id_seq to service_role;

-- Explicitly verify real signed-in identity and grants in one private helper.
create function app_private.can_review_director_request(p_role text,p_state text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from app_private.platform_admins a
       where a.user_id=(select auth.uid()) and a.disabled_at is null)
    or (p_role='local' and exists (
       select 1 from app_private.director_appointments d
       where d.user_id=(select auth.uid()) and d.role='state'
         and d.state_code=p_state and d.revoked_at is null))
    or (p_role='state' and exists (
       select 1 from app_private.director_appointments d
       where d.user_id=(select auth.uid()) and d.role='national'
         and d.revoked_at is null))
  )
$$;
revoke all on function app_private.can_review_director_request(text,text)
  from public,anon,authenticated;
grant execute on function app_private.can_review_director_request(text,text)
  to authenticated;

create policy director_applications_read_relevant
  on public.director_applications for select to authenticated
  using (applicant_user_id=(select auth.uid()) or
     app_private.can_review_director_request(requested_role,state_code));
create policy director_applications_apply_own_only
  on public.director_applications for insert to authenticated
  with check (applicant_user_id=(select auth.uid()) and
      status='pending' and reviewed_by is null and reviewed_at is null);

-- Approval is a privileged transactional operation with a verified approver.
-- Function remains in UNEXPOSED app_private; public entry point is INVOKER only.
create function app_private.review_director_application(
  p_application_id uuid, p_decision text, p_note text default null
) returns text language plpgsql security definer set search_path = ''
as $$
declare req public.director_applications%rowtype;
  actor uuid := (select auth.uid());
begin
  if actor is null then raise exception 'Sign in to review applications'; end if;
  if p_decision not in ('approved','rejected') or p_decision is null then
    raise exception 'Decision must be approved or rejected';
  end if;
  if p_note is not null and char_length(p_note)>1000 then
    raise exception 'Review note is too long';
  end if;
  select * into req from public.director_applications
    where id=p_application_id for update;
  if not found then raise exception 'Application unavailable'; end if;
  if req.status<>'pending' then raise exception 'Already reviewed'; end if;
  if req.applicant_user_id=actor then raise exception 'Cannot approve own application'; end if;
  if not app_private.can_review_director_request(req.requested_role,req.state_code) then
    raise exception 'Not authorized for this director application';
  end if;
  if p_decision='approved' then
    insert into app_private.director_appointments
     (user_id,role,state_code,application_id,granted_by)
    values (req.applicant_user_id,req.requested_role,req.state_code,req.id,actor);
  end if;
  update public.director_applications
    set status=p_decision,reviewed_by=actor,reviewed_at=now(),review_note=p_note
    where id=req.id;
  insert into app_private.director_review_audit
    (application_id,reviewed_by,decision,requested_role,state_code,note)
    values (req.id,actor,p_decision,req.requested_role,req.state_code,p_note);
  return p_decision;
end $$;
revoke all on function app_private.review_director_application(uuid,text,text)
  from public,anon,authenticated;
grant execute on function app_private.review_director_application(uuid,text,text)
  to authenticated;

create function public.review_director_application(
  p_application_id uuid,p_decision text,p_note text default null
) returns text language sql volatile security invoker set search_path = ''
as $$
  select app_private.review_director_application(p_application_id,p_decision,p_note)
$$;
revoke all on function public.review_director_application(uuid,text,text)
  from public,anon,authenticated;
grant execute on function public.review_director_application(uuid,text,text)
  to authenticated;

-- A caller can view only their own active appointments.
create function app_private.my_director_appointments()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'role',d.role,'state_code',d.state_code,'granted_at',d.granted_at
  ) order by d.granted_at),'[]'::jsonb)
  from app_private.director_appointments d
  where d.user_id=(select auth.uid()) and d.revoked_at is null
$$;
revoke all on function app_private.my_director_appointments() from public,anon,authenticated;
grant execute on function app_private.my_director_appointments() to authenticated;
create function public.get_my_director_roles()
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select app_private.my_director_appointments()
$$;
revoke all on function public.get_my_director_roles() from public,anon,authenticated;
grant execute on function public.get_my_director_roles() to authenticated;

-- No ALTER to operational event write privileges at this stage.
-- Before allowing official scoring, require BOTH organization membership
-- and valid state-scoped director appointment for every event mutation.
