const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {Readable} = require('node:stream');
const {legalRoute} = require('../prototype/legal.cjs');
const {emailFor,sender,deliver,sign,tokenOwner} = require('../prototype/notifications/email-service.cjs');
const {unsubscribe,cron} = require('../prototype/notifications/routes.cjs');

const siteUrl = 'https://nxtup.example';
const secret = 'fixture-secret-not-for-production-00000000';
const user = '11111111-1111-4111-8111-111111111111';
const now = Date.parse('2027-01-01T00:00:00Z');
const record = {id:'fixture',user_id:user,email:'student@example.test',title:'Learn & <Build>',
  organization:'Example University',deadline:'2027-01-05T12:00:00Z',time_zone:'Asia/Kolkata',
  opted_in:true,saved_status:'interested',apply_url:'https://example.test/apply'};
function call(handler,{method='GET',url='/',headers={},body}={}) {
  return new Promise((resolve,reject)=>{
    const req = Readable.from([Buffer.from(body === undefined ? '' : JSON.stringify(body))]);
    Object.assign(req,{method,url,headers});
    handler(req,{writeHead(status,headers){return {end(body){resolve({status,headers,body})}}}}).catch(reject);
  });
}

test('legal pages are linked, built as routes, and show the exact directory notice',()=>{
  const read = file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
  const app = read('prototype/index.html');
  const config = JSON.parse(read('vercel.json'));
  const notice = 'NxtUp is an independent discovery directory. We aggregate factual program details and link directly to official sources. We are not affiliated with program organizers unless explicitly noted. Always verify deadlines and eligibility on official portals.';
  for (const page of ['privacy','terms','attribution','takedown']) {
    assert.ok(config.rewrites.some(route=>route.source==='/'+page));
    assert.ok(app.includes('href="/'+page+'"'));
    assert.ok(read('prototype/'+page+'.html').includes(notice));
  }
  assert.ok(app.includes(notice));
  assert.ok(read('prototype/app.js').includes(notice));
  assert.match(read('prototype/takedown.html'),/id="legal-request"/);
});

test('takedown and correction enter the existing reviewer reports store',async t=>{
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'nxtup-legal-'));
  const file = path.join(directory,'reports.json');
  t.after(()=>{if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(directory)});
  const handler = legalRoute({origin:siteUrl,filename:file});
  const headers = {origin:siteUrl,'content-type':'application/json'};
  const first = {issue_type:'takedown_request',listing_reference:'https://example.test/listing',description:'The organizer removed the listing.'};
  assert.equal((await call(handler,{method:'POST',headers,body:first})).status,201);
  assert.equal((await call(handler,{method:'POST',headers,body:{...first,issue_type:'correction'}})).status,201);
  assert.equal((await call(handler,{method:'POST',headers,body:{...first,description:''}})).status,400);
  const rows = JSON.parse(fs.readFileSync(file,'utf8'));
  assert.deepEqual(rows.map(x=>x.reason),['correction','takedown_request']);
  assert.ok(rows.every(x=>!x.resolvedAt && x.count===1));
});

test('HTML and text include the official URL, local deadline, safe content, and unsubscribe headers',()=>{
  const first = emailFor(record,{siteUrl,secret,now});
  assert.match(first.subject,/7-Day Deadline Warning/);
  assert.match(first.html,/Learn &amp; &lt;Build&gt;/);
  assert.match(first.html,/Example University/);
  assert.match(first.html,/https:\/\/example.test\/apply/);
  assert.match(first.text,/5:30\s*pm \(Asia\/Kolkata\)/i);
  assert.equal(first.headers['List-Unsubscribe-Post'],'List-Unsubscribe=One-Click');
  assert.match(first.headers['List-Unsubscribe'],/^<https:\/\/nxtup.example\/api\/notifications\/unsubscribe\?token=/);
  assert.match(emailFor({...record,deadline:'2027-01-01T17:00:00Z'},{siteUrl,secret,now}).subject,/24-Hour Final Call/);
  for (const override of [{opted_in:false},{saved_status:'applied'},{saved_status:'closed'},{deadline:'2026-12-31T00:00:00Z'}]) {
    assert.equal(emailFor({...record,...override},{siteUrl,secret,now}),null);
  }
});

test('unsubscribe confirms on GET, opts out on signed POST, and rejects tampering',async()=>{
  const accounts=[];
  const handler = unsubscribe({siteUrl},{NXTUP_UNSUBSCRIBE_SECRET:secret},{store:{unsubscribe:async id=>accounts.push(id)}});
  const token = sign(user,secret);
  assert.equal(tokenOwner(token,secret),user);
  assert.equal(tokenOwner(sign(user,secret,['next','stop'].join('')),secret),user);
  const url = '/api/notifications/unsubscribe?token='+token;
  assert.match((await call(handler,{url})).body,/method="post"/);
  assert.deepEqual(accounts,[]);
  const tampered = token.slice(0,-1)+(token.endsWith('A')?'B':'A');
  assert.equal((await call(handler,{method:'POST',url:'/api/notifications/unsubscribe?token='+tampered})).status,400);
  assert.equal((await call(handler,{method:'POST',url})).status,200);
  assert.deepEqual(accounts,[user]);
});

test('delivery rechecks opt-in, claims once, and sends through Resend with a stable idempotency key',async()=>{
  let ids = ['fixture','opt-out'];
  const writes=[],calls=[];
  const store = {claim:async()=>ids.splice(0),load:async id=>id==='fixture'?record:{...record,opted_in:false},
    finish:async (id,value)=>writes.push([id,value])};
  const transport = sender({RESEND_API_KEY:'fixture',RESEND_FROM_EMAIL:'NxtUp <demo@example.test>'},
    async (url,options)=>{calls.push([url,options]);return {ok:true,json:async()=>({id:'provider-fixture'})}});
  const result = await deliver({store,transport,siteUrl,secret,now:()=>now});
  assert.deepEqual(result,{mode:'resend',claimed:2,sent:1,skipped:1,failed:0});
  assert.equal((await deliver({store,transport,siteUrl,secret,now:()=>now})).sent,0);
  assert.equal(calls.length,1);
  assert.equal(calls[0][1].headers['Idempotency-Key'],'nxtup-reminder-fixture');
  assert.deepEqual(writes,[['fixture','provider-fixture'],['opt-out',null]]);
});

test('console fallback does not claim or send and cron rejects unauthenticated calls',async()=>{
  const logs=[];
  const transport=sender({},fetch,{info:message=>logs.push(message)});
  const handler=cron({siteUrl},{CRON_SECRET:secret},{transport,store:{claim(){throw Error('claimed in preview')}}});
  assert.equal((await call(handler)).status,401);
  const reply=await call(handler,{headers:{authorization:'Bearer '+secret}});
  assert.equal(reply.status,200);
  assert.equal(JSON.parse(reply.body).sent,0);
  assert.equal(logs.length,1);
});
