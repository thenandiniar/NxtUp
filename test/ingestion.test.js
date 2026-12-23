const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {Readable} = require('node:stream');
const {runIngestion} = require('../prototype/ingestion/engine.cjs');
const {parseTracker} = require('../prototype/ingestion/github-internships.cjs');
const {parseHackathons} = require('../prototype/ingestion/mlh-devpost.cjs');
const {parseFunding} = require('../prototype/ingestion/fellowships.cjs');
const queue = require('../prototype/ingestion/local-queue.cjs');
const {intakeRoutes} = require('../prototype/ingestion/routes.cjs');

const origin = 'http://127.0.0.1:4175';
const raw = {title:'Student Build Day',organization:'Example University',category:'Hackathons',official_url:'https://example.test/build-day',is_evergreen:true};

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'nextstop-ingestion-'));
  t.after(()=>{fs.unlinkSync(path.join(dir,'queue.json'));fs.rmdirSync(dir)});
  const file = path.join(dir,'queue.json');
  fs.writeFileSync(file,'[]');
  const store = queue(file);
  const routes = intakeRoutes({origin,isReviewer:req=>req.headers.cookie==='reviewer=test',store,adapters:[]});
  const request = (url,method='GET',input,reviewer=false) => new Promise((resolve,reject)=>{
    const req = Readable.from([Buffer.from(JSON.stringify(input || {}))]);
    Object.assign(req,{url,method,socket:{remoteAddress:'fixture'},headers:{origin,'content-type':'application/json',cookie:reviewer?'reviewer=test':''}});
    routes(req,{writeHead(status){return {end(body){resolve({status,body:JSON.parse(body)})}}}}).catch(reject);
  });
  return {store,request};
}

test('repeat ingestion deduplicates normalized title and organization and preserves review state',async t=>{
  const {store} = fixture(t);
  const adapter = {name:'fixture',load:async()=>[raw,{...raw,title:'student-build day'}]};
  const first = await runIngestion([adapter],store.save);
  assert.equal(first.queued,1);
  assert.equal(first.duplicates,1);
  const id = store.read()[0].id;
  store.review(id,{status:'approved',verification:'verified'});
  const again = await runIngestion([adapter],store.save);
  assert.equal(again.queued,0);
  assert.equal(again.duplicates,2);
  assert.equal(store.read().length,1);
  assert.equal(store.publicRows()[0].id,id);
});

test('expired feed records skip storage; pending submissions stay hidden from guests',async t=>{
  const {store,request} = fixture(t);
  const result = await runIngestion([{name:'fixture',load:async()=>[
    {...raw,deadline:'2000-01-01T00:00:00Z'},raw,
  ]}],store.save);
  assert.equal(result.expired,1);
  assert.equal(store.read()[0].status,'pending');
  assert.deepEqual((await request('/api/intake/catalog')).body,[]);
  assert.equal((await request('/api/intake/queue')).status,403);
  assert.equal((await request('/api/intake/queue','GET',undefined,true)).body.length,1);
});

test('community endpoint validates fields, queues pending and publishes only after approval',async t=>{
  const {store,request} = fixture(t);
  assert.equal((await request('/api/intake/community','POST',{...raw,official_url:'javascript:alert(1)'})).status,400);
  assert.equal((await request('/api/intake/community','POST',raw)).body.outcome,'queued');
  const [item] = store.read();
  assert.equal(item.source,'community');
  assert.equal(item.verification,'needs_review');
  assert.deepEqual((await request('/api/intake/catalog')).body,[]);
  assert.equal((await request('/api/intake/review','POST',{id:item.id,decision:'approve'})).status,403);
  assert.equal((await request('/api/intake/review','POST',{id:item.id,decision:'approve',notes:'Undergraduates',fee_text:'Free'},true)).status,200);
  assert.equal((await request('/api/intake/catalog')).body[0].eligibility,'Undergraduates');
});

test('adapters keep facts, license provenance, and explicitly sourced deadlines',()=>{
  const md = [
    '| Company | Role | Location | Application/Link |',
    '| --- | --- | --- | --- |',
    '| Example | Intern | Pune | <a href="https://example.test/apply"><img src="https://example.test/banner.png"></a> |',
  ].join('\n');
  assert.throws(()=>parseTracker(md,'https://github.com/example/jobs','NOASSERTION'),/license/);
  const [job] = parseTracker(md,'https://github.com/example/jobs','MIT');
  assert.equal(job.official_url,'https://example.test/apply');
  assert.equal(job.metadata.locations,'Pune');
  assert.equal(job.metadata.license,'MIT');
  const xml = '<rss><channel><item><title>Student Fellowship</title><link>https://example.test/funding</link><description>Copyrighted text</description><pubDate>Wed, 15 Jul 2026 00:00:00 GMT</pubDate></item></channel></rss>';
  const [grant] = parseFunding(xml,'https://example.test/rss','Example');
  assert.equal(grant.category,'Scholarships');
  assert.equal(grant.deadline,null);
  assert.equal(grant.description,undefined);
  const [hack] = parseHackathons(JSON.stringify([{title:'Hack Day',organization:'Example',url:'https://example.test/hack',
    end_date:'2027-01-01T00:00:00Z',submission_deadline:'2027-01-02T00:00:00Z'}]),'MLH','https://example.test/feed');
  assert.equal(hack.deadline,'2027-01-02T00:00:00.000Z');
  assert.equal(hack.fee_text,null);
});
