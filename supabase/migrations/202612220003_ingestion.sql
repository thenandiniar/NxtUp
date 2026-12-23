alter table public.opportunities add column metadata jsonb not null default '{}'::jsonb
  check (jsonb_typeof(metadata) = 'object');
alter table public.opportunities add column last_seen_at timestamptz;

create function public.intake_identity(title text, organization text) returns text
language sql immutable strict set search_path = ''
as $$
  select regexp_replace(lower(normalize(title,NFKD)),'[^a-z0-9]','','g')
    || '--' || regexp_replace(lower(normalize(organization,NFKD)),'[^a-z0-9]','','g');
$$;

create unique index opportunities_intake_identity on public.opportunities
  (public.intake_identity(title,organization)) where organization is not null;

create function public.queue_intake(entry jsonb, intake_source public.opportunity_source) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  title_value text := btrim(entry->>'title');
  organization_value text := btrim(entry->>'organization');
  identifier text;
  closes timestamptz := nullif(entry->>'deadline','')::timestamptz;
  evergreen boolean := coalesce((entry->>'is_evergreen')::boolean,false);
  notes text := coalesce(entry #>> '{eligibility,notes}','');
  existing uuid;
  metadata_value jsonb;
begin
  if title_value is null or organization_value is null
    or length(title_value) not between 1 and 180 or length(organization_value) not between 1 and 180
    or length(notes) > 1500 or length(coalesce(entry->>'fee_text','')) > 180
    or coalesce(entry->>'official_url','') !~ '^https://[^[:space:]@/]+([/?#][^[:space:]]*)?$'
    or length(entry->>'official_url') > 2048
    or (entry->>'apply_url' is not null and
        (entry->>'apply_url' !~ '^https://[^[:space:]@/]+([/?#][^[:space:]]*)?$' or length(entry->>'apply_url') > 2048))
    or (closes is not null and evergreen)
    or (intake_source = 'community' and closes is null and not evergreen) then
    raise exception 'Invalid opportunity fields' using errcode='22023';
  end if;
  identifier := public.intake_identity(title_value,organization_value);
  if identifier !~ '^[a-z0-9]+--[a-z0-9]+$' then
    raise exception 'Title and organization need letters or numbers' using errcode='22023';
  end if;
  if closes is not null and closes <= now() then return 'expired'; end if;
  metadata_value := case when intake_source = 'community' then jsonb_build_object('provider','Community')
    else coalesce(entry->'metadata','{}'::jsonb) end;
  if octet_length(metadata_value::text) > 4000 then
    raise exception 'Metadata too large' using errcode='22023';
  end if;
  insert into public.opportunities (
    slug,title,organization,category,description,eligibility,fee_text,deadline,is_evergreen,
    official_url,apply_url,source,status,verification,submitted_by,metadata,last_seen_at
  ) values (
    'intake-'||identifier,title_value,organization_value,entry->>'category',
    title_value||' is listed by '||organization_value||'.',jsonb_build_object('notes',notes),
    entry->>'fee_text',closes,evergreen,entry->>'official_url',entry->>'apply_url',
    intake_source,'pending','needs_review',auth.uid(),metadata_value,now()
  )
  on conflict (public.intake_identity(title,organization)) where organization is not null do nothing
  returning id into existing;
  if existing is not null then return 'queued'; end if;
  update public.opportunities set last_seen_at=now()
    where public.intake_identity(title,organization)=identifier;
  return 'duplicates';
end;
$$;
revoke all on function public.queue_intake(jsonb,public.opportunity_source) from public,anon,authenticated;

create function public.submit_community_opportunity(entry jsonb) returns text
language sql security definer set search_path = ''
as $$ select public.queue_intake(entry,'community'); $$;
revoke all on function public.submit_community_opportunity(jsonb) from public;
grant execute on function public.submit_community_opportunity(jsonb) to anon, authenticated;

create function public.queue_feed_opportunity(entry jsonb) returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_reviewer() then raise exception 'Reviewer access required' using errcode='42501'; end if;
  return public.queue_intake(entry,'feed');
end;
$$;
revoke all on function public.queue_feed_opportunity(jsonb) from public;
grant execute on function public.queue_feed_opportunity(jsonb) to authenticated;

create function public.review_intake_opportunity(record_id uuid, decision text, changes jsonb default '{}') returns boolean
language plpgsql security invoker set search_path = ''
as $$
begin
  if not public.is_reviewer() then raise exception 'Reviewer access required' using errcode='42501'; end if;
  if decision not in ('approve','reject') then raise exception 'Unknown decision' using errcode='22023'; end if;
  perform 1 from public.opportunities where id=record_id and status='pending'
    and (source='community' or (source='feed' and metadata ? 'provider')) for update;
  if not found then return false; end if;
  if decision = 'reject' then
    update public.opportunities set status='withdrawn' where id=record_id;
    return true;
  end if;
  if exists(select 1 from public.opportunities where id=record_id and deadline <= now()) then return false; end if;
  if changes ? 'notes' then
    update public.opportunities set eligibility=jsonb_set(eligibility,'{notes}',changes->'notes') where id=record_id;
  end if;
  if changes ? 'fee_text' then
    update public.opportunities set fee_text=changes->>'fee_text' where id=record_id;
  end if;
  if changes ? 'official_url' or changes ? 'apply_url' then
    update public.opportunities set
      official_url=case when changes ? 'official_url' then changes->>'official_url' else official_url end,
      apply_url=case when changes ? 'apply_url' then changes->>'apply_url' else apply_url end
    where id=record_id;
  end if;
  update public.opportunities set status='approved' where id=record_id;
  return true;
end;
$$;
revoke all on function public.review_intake_opportunity(uuid,text,jsonb) from public;
grant execute on function public.review_intake_opportunity(uuid,text,jsonb) to authenticated;
