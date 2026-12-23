create function public.import_opportunities(entries jsonb) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  entry record;
  touched integer;
  queued integer := 0;
  duplicates integer := 0;
  expired integer := 0;
begin
  if not public.is_reviewer() then
    raise exception 'Reviewer access required' using errcode = '42501';
  end if;
  if jsonb_typeof(entries) is distinct from 'array' or jsonb_array_length(entries) > 100 then
    raise exception 'Provide an array of at most 100 opportunities' using errcode = '22023';
  end if;
  for entry in select * from jsonb_to_recordset(entries) as e(
    slug text,title text,category text,organization text,description text,eligibility jsonb,fee_text text,
    opens_at timestamptz,deadline timestamptz,timing_text text,official_url text,apply_url text,source public.opportunity_source
  ) loop
    if entry.deadline is not null and entry.deadline <= now() then
      expired := expired + 1;
      continue;
    end if;
    insert into public.opportunities as current (
      slug,title,category,organization,description,eligibility,fee_text,opens_at,deadline,timing_text,
      official_url,apply_url,source,is_evergreen,submitted_by
    ) values (
      entry.slug,entry.title,entry.category,entry.organization,entry.description,coalesce(entry.eligibility,'{}'),
      entry.fee_text,entry.opens_at,entry.deadline,entry.timing_text,entry.official_url,entry.apply_url,
      coalesce(entry.source,'manual'),entry.deadline is null,auth.uid()
    )
    on conflict (slug) do update set
      title=excluded.title,category=excluded.category,organization=excluded.organization,
      description=excluded.description,eligibility=excluded.eligibility,fee_text=excluded.fee_text,
      opens_at=excluded.opens_at,deadline=excluded.deadline,timing_text=excluded.timing_text,
      official_url=excluded.official_url,apply_url=excluded.apply_url,is_evergreen=excluded.is_evergreen,
      status='pending',verification='needs_review',reviewed_at=null,reviewed_by=null
    where (current.title,current.category,current.organization,current.description,current.eligibility,current.fee_text,
      current.opens_at,current.deadline,current.timing_text,current.official_url,current.apply_url)
      is distinct from
      (excluded.title,excluded.category,excluded.organization,excluded.description,excluded.eligibility,excluded.fee_text,
      excluded.opens_at,excluded.deadline,excluded.timing_text,excluded.official_url,excluded.apply_url);
    get diagnostics touched = row_count;
    queued := queued + touched;
    duplicates := duplicates + (1-touched);
  end loop;
  return jsonb_build_object('queued',queued,'duplicates',duplicates,'expired',expired);
end;
$$;
revoke all on function public.import_opportunities(jsonb) from public;
grant execute on function public.import_opportunities(jsonb) to authenticated;
