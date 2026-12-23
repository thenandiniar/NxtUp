begin;
create extension if not exists pgtap with schema extensions;
set search_path = public,extensions;
select plan(6);

set local role anon;
select is(public.submit_community_opportunity('{"title":"Intake fixture","organization":"Example University","category":"Hackathons","official_url":"https://example.test/event","is_evergreen":true}'),'queued','Guest can submit a pending opportunity');
select is(public.submit_community_opportunity('{"title":"intake-fixture","organization":"Example University","category":"Hackathons","official_url":"https://example.test/event","is_evergreen":true}'),'duplicates','Identity deduplicates alternate punctuation');
select is((select count(*)::int from public.opportunities where slug='intake-intakefixture--exampleuniversity'),0,'Guest cannot see pending intake');
select throws_ok($$select public.queue_intake('{}','feed')$$,'42501',null,'Guest cannot call internal feed write');
reset role;

select is((select status::text from public.opportunities where slug='intake-intakefixture--exampleuniversity'),'pending','Database persisted pending submission');
select is((select count(*)::int from public.opportunities where slug='intake-intakefixture--exampleuniversity'),1,'Database persisted exactly one row');
select * from finish();
rollback;
