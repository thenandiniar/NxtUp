begin;

create type public.profile_role as enum ('student','reviewer','admin');
create type public.opportunity_source as enum ('manual','feed','community');
create type public.opportunity_status as enum ('pending','approved','withdrawn','expired');
create type public.verification_status as enum ('verified','unverified','needs_review');
create type public.application_status as enum ('interested','preparing','applied','closed');
create type public.report_status as enum ('open','resolved');
create type public.reminder_status as enum ('pending','sent','skipped');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role public.profile_role not null default 'student',
  reminders_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.opportunities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null check (length(trim(title)) > 0),
  organization text,
  category text not null check (category in (
    'Internships','Hackathons','Scholarships','Certifications','Women in tech','Open source',
    'Student benefits','AI tools','Learning resources','Global opportunities','Events','Startup programs'
  )),
  description text,
  eligibility jsonb not null default '{}'::jsonb check (jsonb_typeof(eligibility) = 'object'),
  fee_text text,
  opens_at timestamptz,
  deadline timestamptz,
  timing_text text,
  is_evergreen boolean not null default false,
  official_url text not null check (official_url ~ '^https://[^[:space:]]+$'),
  apply_url text check (apply_url ~ '^https://[^[:space:]]+$'),
  source public.opportunity_source not null default 'manual',
  status public.opportunity_status not null default 'pending',
  verification public.verification_status not null default 'needs_review',
  submitted_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not is_evergreen or deadline is null),
  check (opens_at is null or deadline is null or opens_at < deadline)
);

create index opportunities_visibility on public.opportunities (status, deadline);

create table public.saved_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  status public.application_status not null default 'interested',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, opportunity_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  reporter_id uuid default auth.uid() references auth.users(id) on delete set null,
  issue_type text not null check (issue_type in ('Incorrect details','Suspicious listing','Broken official link')),
  description text check (length(description) <= 2000),
  status public.report_status not null default 'open',
  resolution_note text,
  resolved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.reminder_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  send_at timestamptz not null default now(),
  sent_at timestamptz,
  status public.reminder_status not null default 'pending',
  dedupe_key text not null unique,
  created_at timestamptz not null default now()
);
create index reminder_owner on public.reminder_outbox(user_id);

create function public.is_reviewer() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from public.profiles where id = (select auth.uid()) and role in ('reviewer','admin'));
$$;
revoke all on function public.is_reviewer() from public;
grant execute on function public.is_reviewer() to anon,authenticated;

create function public.create_profile() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles(id, display_name) values(new.id, nullif(left(new.raw_user_meta_data->>'full_name',120),''))
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function public.create_profile() from public;
create trigger create_nextstop_profile after insert on auth.users
for each row execute function public.create_profile();
insert into public.profiles(id) select id from auth.users on conflict do nothing;

create function public.set_updated_at() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger touch_profiles before update on public.profiles for each row execute function public.set_updated_at();
create trigger touch_opportunities before update on public.opportunities for each row execute function public.set_updated_at();
create trigger touch_saved_items before update on public.saved_items for each row execute function public.set_updated_at();
create trigger touch_reports before update on public.reports for each row execute function public.set_updated_at();

create function public.review_changed_opportunity() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.fee_text is distinct from old.fee_text
    or new.deadline is distinct from old.deadline
    or new.eligibility is distinct from old.eligibility then
      new.status = 'pending';
      new.verification = 'needs_review';
      new.reviewed_at = null;
      new.reviewed_by = null;
  elsif new.status = 'approved' and old.status is distinct from new.status then
      new.verification = 'verified';
      new.reviewed_at = now();
      new.reviewed_by = auth.uid();
  end if;
  return new;
end;
$$;
create trigger review_changed_opportunity before update on public.opportunities
for each row execute function public.review_changed_opportunity();

alter table public.profiles enable row level security;
alter table public.opportunities enable row level security;
alter table public.saved_items enable row level security;
alter table public.reports enable row level security;
alter table public.reminder_outbox enable row level security;

revoke all on public.profiles,public.opportunities,public.saved_items,public.reports,public.reminder_outbox from anon,authenticated;
grant select, update(display_name,reminders_enabled) on public.profiles to authenticated;
grant select on public.opportunities to anon,authenticated;
grant insert, update, delete on public.opportunities to authenticated;
grant select, insert, update, delete on public.saved_items to authenticated;
grant insert(opportunity_id,issue_type,description) on public.reports to anon,authenticated;
grant select, update(status,resolution_note,resolved_by) on public.reports to authenticated;
grant select, insert(user_id,opportunity_id,send_at,dedupe_key) on public.reminder_outbox to authenticated;

create policy profile_read on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy profile_edit on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy public_opportunities on public.opportunities for select to anon,authenticated
using (status = 'approved' and verification = 'verified' and (deadline is null or deadline > now()));
create policy staff_opportunities on public.opportunities for all to authenticated
using ((select public.is_reviewer())) with check ((select public.is_reviewer()));
create policy saved_owner on public.saved_items for all to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy report_creation on public.reports for insert to anon,authenticated
with check (reporter_id is not distinct from (select auth.uid()) and exists(
  select 1 from public.opportunities o where o.id = opportunity_id and o.status = 'approved' and o.verification = 'verified' and (o.deadline is null or o.deadline > now())
));
create policy staff_report_read on public.reports for select to authenticated using ((select public.is_reviewer()));
create policy staff_report_update on public.reports for update to authenticated
using ((select public.is_reviewer())) with check ((select public.is_reviewer()) and (resolved_by is null or resolved_by = (select auth.uid())));
create policy outbox_read on public.reminder_outbox for select to authenticated using ((select auth.uid()) = user_id);
create policy outbox_insert on public.reminder_outbox for insert to authenticated
with check (
  (select auth.uid()) = user_id and status = 'pending' and sent_at is null and
  exists(select 1 from public.saved_items s join public.opportunities o on o.id = s.opportunity_id
    where s.user_id = (select auth.uid()) and s.opportunity_id = reminder_outbox.opportunity_id
      and s.status <> 'closed' and o.status = 'approved' and o.verification = 'verified'
      and o.deadline > now() and o.deadline <= now() + interval '7 days'
      and reminder_outbox.dedupe_key = s.user_id::text || ':' || o.id::text || ':' || extract(epoch from o.deadline)::bigint::text)
);

create function public.prepare_reminders() returns bigint
language plpgsql security invoker set search_path = ''
as $$
declare
  inserted bigint;
begin
  insert into public.reminder_outbox(user_id,opportunity_id,dedupe_key)
  select s.user_id,o.id,s.user_id::text || ':' || o.id::text || ':' || extract(epoch from o.deadline)::bigint::text
  from public.saved_items s join public.opportunities o on o.id = s.opportunity_id
  join public.profiles p on p.id = s.user_id
  where s.user_id = (select auth.uid()) and p.reminders_enabled and s.status <> 'closed'
    and o.status = 'approved' and o.verification = 'verified'
    and o.deadline > now() and o.deadline <= now() + interval '7 days'
  on conflict(dedupe_key) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;
revoke all on function public.prepare_reminders() from public;
grant execute on function public.prepare_reminders() to authenticated;
commit;
