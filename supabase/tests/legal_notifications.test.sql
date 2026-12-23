begin;
create extension if not exists pgtap with schema extensions;
set search_path = public,extensions;
select plan(8);

insert into auth.users(id,email,email_confirmed_at) values ('44444444-4444-4444-8444-444444444444','reminder-fixture@example.test',now());
update public.profiles set reminders_enabled=true where id='44444444-4444-4444-8444-444444444444';
insert into public.opportunities(id,slug,title,category,official_url,deadline,status,verification) values
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','reminder-fixture-open','Upcoming listing','Events','https://example.test/reminder',now()+interval '2 days','approved','verified'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','reminder-fixture-applied','Completed application','Events','https://example.test/applied',now()+interval '2 days','approved','verified');
insert into public.saved_items(user_id,opportunity_id,status) values
  ('44444444-4444-4444-8444-444444444444','dddddddd-dddd-4ddd-8ddd-dddddddddddd','interested'),
  ('44444444-4444-4444-8444-444444444444','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','applied');

set local role anon;
select lives_ok($$select public.submit_legal_report('{"issue_type":"takedown_request","listing_reference":"https://example.test/reminder","description":"Please review this source."}')$$,'Guest can submit takedown');
select throws_ok($$select * from public.reports$$,'42501',null,'Guest cannot read legal requests');
select throws_ok($$select public.claim_reminder_deliveries(10)$$,'42501',null,'Guest cannot claim reminders');
reset role;
select is((select count(*)::int from public.reports where issue_type='takedown_request' and opportunity_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd'),1,'Takedown is associated with its listing');

set local role service_role;
select is((select count(*)::int from public.claim_reminder_deliveries(10)),1,'Only the Interested record is claimed');
select is((select count(*)::int from public.claim_reminder_deliveries(10)),0,'Claimed reminders cannot be sent twice');
select lives_ok($$select public.unsubscribe_deadline_reminders('44444444-4444-4444-8444-444444444444')$$,'Service can honor opt-out');
reset role;
select is((select reminders_enabled from public.profiles where id='44444444-4444-4444-8444-444444444444'),false,'Opt-out persisted');

select * from finish();
rollback;
