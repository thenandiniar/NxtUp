begin;

-- Preserve already delivered and queued reminders under the new identity.
update public.reminder_outbox set dedupe_key='nxtup:'||dedupe_key
where dedupe_key not like 'nxtup:%';

-- Existing databases retain the signup trigger from their original schema.
do $$
declare legacy_name text := 'create_'||'next'||'stop'||'_profile';
begin
  if exists(select 1 from pg_catalog.pg_trigger where tgrelid='auth.users'::regclass and tgname=legacy_name) then
    execute format('alter trigger %I on auth.users rename to create_nxtup_profile',legacy_name);
  end if;
end;
$$;

create or replace function public.prepare_reminders() returns bigint
language plpgsql security invoker set search_path=''
as $$
declare inserted bigint;
begin
  insert into public.reminder_outbox(user_id,opportunity_id,dedupe_key)
  select s.user_id,o.id,'nxtup:'||s.user_id::text||':'||o.id::text||':'||extract(epoch from o.deadline)::bigint::text
  from public.saved_items s join public.opportunities o on o.id=s.opportunity_id
  join public.profiles p on p.id=s.user_id
  where s.user_id=(select auth.uid()) and p.reminders_enabled and s.status in ('interested','preparing')
    and o.status='approved' and o.verification='verified' and o.deadline>now() and o.deadline<=now()+interval '7 days'
  on conflict(dedupe_key) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

drop policy outbox_insert on public.reminder_outbox;
create policy outbox_insert on public.reminder_outbox for insert to authenticated
with check (
  (select auth.uid())=user_id and status='pending' and sent_at is null and
  exists(select 1 from public.saved_items s join public.opportunities o on o.id=s.opportunity_id
    join public.profiles p on p.id=s.user_id
    where s.user_id=(select auth.uid()) and s.opportunity_id=reminder_outbox.opportunity_id
      and p.reminders_enabled and s.status in ('interested','preparing')
      and o.status='approved' and o.verification='verified' and o.deadline>now() and o.deadline<=now()+interval '7 days'
      and reminder_outbox.dedupe_key='nxtup:'||s.user_id::text||':'||o.id::text||':'||extract(epoch from o.deadline)::bigint::text)
);

create or replace function public.claim_reminder_deliveries(batch_size integer default 20) returns setof uuid
language plpgsql security definer set search_path=''
as $$
declare remaining integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(677578224);
  select greatest(0,100-count(*)) into remaining from public.reminder_outbox
    where delivery_attempted_at >= date_trunc('day',now(),'UTC');
  if remaining=0 then return; end if;
  insert into public.reminder_outbox(user_id,opportunity_id,dedupe_key)
  select s.user_id,o.id,'nxtup:'||s.user_id::text||':'||o.id::text||':'||extract(epoch from o.deadline)::bigint::text
  from public.saved_items s join public.opportunities o on o.id=s.opportunity_id
  join public.profiles p on p.id=s.user_id join auth.users u on u.id=s.user_id
  where p.reminders_enabled and u.email_confirmed_at is not null and u.email is not null
    and s.status in ('interested','preparing') and o.status='approved' and o.verification='verified'
    and o.deadline>now() and o.deadline<=now()+interval '7 days'
  on conflict(dedupe_key) do nothing;

  return query
    with eligible as (
      select r.id from public.reminder_outbox r
      join public.saved_items s on (s.user_id,s.opportunity_id)=(r.user_id,r.opportunity_id)
      join public.opportunities o on o.id=r.opportunity_id
      join public.profiles p on p.id=r.user_id join auth.users u on u.id=r.user_id
      where r.status='pending' and r.delivery_attempted_at is null and r.send_at<=now()
        and p.reminders_enabled and u.email_confirmed_at is not null and u.email is not null
        and s.status in ('interested','preparing') and o.status='approved' and o.verification='verified'
        and o.deadline>now() and o.deadline<=now()+interval '7 days'
        and r.dedupe_key='nxtup:'||r.user_id::text||':'||o.id::text||':'||extract(epoch from o.deadline)::bigint::text
      order by o.deadline,r.created_at
      limit least(remaining,greatest(1,least(coalesce(batch_size,20),100)))
      for update of r skip locked
    )
    update public.reminder_outbox r set delivery_attempted_at=now()
    from eligible where r.id=eligible.id returning r.id;
end;
$$;

create or replace function public.get_reminder_delivery(delivery_id uuid) returns jsonb
language sql stable security definer set search_path=''
as $$
  select jsonb_build_object('id',r.id,'user_id',r.user_id,'email',u.email,'opted_in',p.reminders_enabled,
    'time_zone',p.time_zone,'saved_status',s.status,'title',o.title,'organization',o.organization,
    'deadline',o.deadline,'apply_url',coalesce(o.apply_url,o.official_url))
  from public.reminder_outbox r
  join public.saved_items s on (s.user_id,s.opportunity_id)=(r.user_id,r.opportunity_id)
  join public.opportunities o on o.id=r.opportunity_id
  join public.profiles p on p.id=r.user_id join auth.users u on u.id=r.user_id
  where r.id=delivery_id and r.status='pending' and r.delivery_attempted_at is not null
    and p.reminders_enabled and u.email_confirmed_at is not null and u.email is not null
    and s.status in ('interested','preparing') and o.status='approved' and o.verification='verified'
    and o.deadline>now() and o.deadline<=now()+interval '7 days'
    and r.dedupe_key='nxtup:'||r.user_id::text||':'||o.id::text||':'||extract(epoch from o.deadline)::bigint::text;
$$;

commit;
