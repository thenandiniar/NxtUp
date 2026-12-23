alter table public.reports alter column opportunity_id drop not null;
alter table public.reports add column listing_reference text check (length(listing_reference) <= 500);
alter table public.reports drop constraint reports_issue_type_check;
alter table public.reports add constraint reports_issue_type_check check (
  issue_type in ('Incorrect details','Suspicious listing','Broken official link','takedown_request','correction')
);
alter table public.reports add constraint reports_has_target check (opportunity_id is not null or listing_reference is not null);

create function public.submit_legal_report(details jsonb) returns void
language plpgsql security definer set search_path=''
as $$
declare
  kind text := details->>'issue_type';
  reference text := btrim(details->>'listing_reference');
  message text := btrim(details->>'description');
  target uuid;
begin
  if kind is null or kind not in ('takedown_request','correction') or
    reference is null or length(reference) not between 2 and 500 or
    message is null or length(message) not between 3 and 2000 then
    raise exception 'Invalid report' using errcode='22023';
  end if;
  select id into target from public.opportunities where id::text=reference or slug=reference
    or official_url=reference or apply_url=reference order by created_at limit 1;
  insert into public.reports(opportunity_id,reporter_id,issue_type,listing_reference,description)
    values(target,auth.uid(),kind,reference,message);
end;
$$;
revoke all on function public.submit_legal_report(jsonb) from public,anon,authenticated;
grant execute on function public.submit_legal_report(jsonb) to anon,authenticated;

alter table public.profiles add column time_zone text not null default 'Asia/Kolkata' check (length(time_zone) between 1 and 100);
grant update(time_zone) on public.profiles to authenticated;

alter table public.reminder_outbox add column delivery_attempted_at timestamptz;
alter table public.reminder_outbox add column provider_message_id text;
create index reminder_attempts on public.reminder_outbox(delivery_attempted_at) where delivery_attempted_at is not null;

create or replace function public.prepare_reminders() returns bigint
language plpgsql security invoker set search_path=''
as $$
declare inserted bigint;
begin
  insert into public.reminder_outbox(user_id,opportunity_id,dedupe_key)
  select s.user_id,o.id,s.user_id::text||':'||o.id::text||':'||extract(epoch from o.deadline)::bigint::text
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
      and reminder_outbox.dedupe_key=s.user_id::text||':'||o.id::text||':'||extract(epoch from o.deadline)::bigint::text)
);

create function public.claim_reminder_deliveries(batch_size integer default 20) returns setof uuid
language plpgsql security definer set search_path=''
as $$
declare remaining integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(677578224);
  select greatest(0,100-count(*)) into remaining from public.reminder_outbox
    where delivery_attempted_at >= date_trunc('day',now(),'UTC');
  if remaining=0 then return; end if;
  insert into public.reminder_outbox(user_id,opportunity_id,dedupe_key)
  select s.user_id,o.id,s.user_id::text||':'||o.id::text||':'||extract(epoch from o.deadline)::bigint::text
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
        and r.dedupe_key=r.user_id::text||':'||o.id::text||':'||extract(epoch from o.deadline)::bigint::text
      order by o.deadline,r.created_at
      limit least(remaining,greatest(1,least(coalesce(batch_size,20),100)))
      for update of r skip locked
    )
    update public.reminder_outbox r set delivery_attempted_at=now()
    from eligible where r.id=eligible.id returning r.id;
end;
$$;

create function public.get_reminder_delivery(delivery_id uuid) returns jsonb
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
    and r.dedupe_key=r.user_id::text||':'||o.id::text||':'||extract(epoch from o.deadline)::bigint::text;
$$;

create function public.finish_reminder_delivery(delivery_id uuid,message_id text default null) returns void
language sql security definer set search_path=''
as $$
  update public.reminder_outbox set status=case when message_id is null then 'skipped'::public.reminder_status else 'sent'::public.reminder_status end,
    sent_at=case when message_id is null then null else now() end,provider_message_id=message_id
  where id=delivery_id and status='pending' and delivery_attempted_at is not null;
$$;

create function public.unsubscribe_deadline_reminders(account_id uuid) returns void
language sql security definer set search_path=''
as $$
  update public.profiles set reminders_enabled=false where id=account_id;
  update public.reminder_outbox set status='skipped' where user_id=account_id and status='pending';
$$;

revoke all on function public.claim_reminder_deliveries(integer),public.get_reminder_delivery(uuid),
 public.finish_reminder_delivery(uuid,text),public.unsubscribe_deadline_reminders(uuid) from public,anon,authenticated;
grant execute on function public.claim_reminder_deliveries(integer),public.get_reminder_delivery(uuid),
 public.finish_reminder_delivery(uuid,text),public.unsubscribe_deadline_reminders(uuid) to service_role;
