begin;
create extension if not exists pgtap with schema extensions;
set search_path = public,extensions;
select plan(14);

insert into auth.users(id,email) values
 ('11111111-1111-4111-8111-111111111111','student-one@example.test'),
 ('22222222-2222-4222-8222-222222222222','student-two@example.test'),
 ('33333333-3333-4333-8333-333333333333','reviewer@example.test');
update public.profiles set role='reviewer' where id='33333333-3333-4333-8333-333333333333';
insert into public.opportunities(id,slug,title,category,official_url,status,verification,deadline) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','test-shown','Shown','Internships','https://example.test/shown','approved','verified',now()+interval '2 days'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','test-pending','Pending','Internships','https://example.test/pending','pending','needs_review',null),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','test-expired','Expired','Internships','https://example.test/expired','approved','verified',now()-interval '1 day');
select is((select count(*)::int from public.profiles where id in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333')),3,'Signup creates profiles');

set local role anon;
select is((select count(*)::int from public.opportunities where slug like 'test-%'),1,'Guests see approved and current opportunities only');
select lives_ok($$insert into public.reports(opportunity_id,issue_type) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Incorrect details')$$,'Guest can report an approved opportunity');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select is((select count(*)::int from public.profiles),1,'Student only sees their own profile');
select throws_ok($$update public.profiles set role='admin'$$,'42501',null,'Students cannot elevate their profile role');
insert into public.saved_items(opportunity_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select is((select count(*)::int from public.saved_items),1,'Owner sees saved item');
update public.profiles set reminders_enabled=true;
select is(public.prepare_reminders(),1::bigint,'Eligible reminder inserted');
select is(public.prepare_reminders(),0::bigint,'Duplicate reminder prevented');
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select is((select count(*)::int from public.saved_items),0,'Another student cannot see the saved item');
select is((select count(*)::int from public.reminder_outbox),0,'Another student cannot see the reminder');

select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
update public.opportunities set status='approved' where slug='test-pending';
reset role;
set local role anon;
select is((select count(*)::int from public.opportunities where slug='test-pending'),1,'Approved listing is visible to guests');
reset role;
set local role authenticated;
update public.opportunities set fee_text='Fee changed' where slug='test-pending';
select is((select status::text from public.opportunities where slug='test-pending'),'pending','Fee edit requires re-review');
update public.opportunities set status='approved' where slug='test-pending';
update public.opportunities set status='withdrawn' where slug='test-pending';
reset role;
set local role anon;
select is((select count(*)::int from public.opportunities where slug='test-pending'),0,'Withdrawn listing is hidden from guests');
reset role;
select is((select count(*)::int from public.opportunities where slug not like 'test-%'),36,'Flagship seed contains 36 source records');

select * from finish();
rollback;
