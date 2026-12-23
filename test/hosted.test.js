const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {publicCatalog} = require('../prototype/official-sources.cjs');
const read = name => fs.readFileSync(path.join(__dirname,'../prototype',name),'utf8');

function publicConfig(env) {
  const names = ['SUPABASE_URL','SUPABASE_ANON_KEY','NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY'];
  const previous = names.map(name => [name,process.env[name]]);
  for (const name of names) delete process.env[name];
  Object.assign(process.env,env);
  try {
    let body;
    require('../api/config.js')({},{writeHead() { return {end(value) { body = value; }}; }});
    const context = {};
    vm.runInNewContext(body,context);
    return context.NxtUpConfig;
  } finally {
    for (const [name,value] of previous) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
}

test('hosted site is in guest mode only until Supabase is configured',() => {
  assert.equal(publicConfig({}).guest,true);
  assert.equal(publicConfig({SUPABASE_URL:'https://x.supabase.co',SUPABASE_ANON_KEY:'public'}).guest,false);
});

test('guest data serves the published catalog, drops past deadlines and refuses writes',async () => {
  const rows = [...publicCatalog(),{id:'past',deadline:'2020-01-01T00:00:00Z'}];
  assert.equal(rows.length,37);
  const context = {NxtUpConfig:{guest:true},Response,URL,console,fetch:async url => {
    assert.equal(url,'catalog.json');
    return new Response(JSON.stringify(rows));
  }};
  vm.runInNewContext(read('data.js'),context);
  const listed = await (await context.nxtupData.request('/api/official-sources')).json();
  assert.ok(listed.length >= 34);
  assert.ok(!listed.some(row => row.id === 'past'));
  assert.equal((await context.nxtupData.request('/api/legal',{method:'POST'})).status,503);
});

test('GitHub Pages build works from a project subpath',() => {
  const {execFileSync} = require('node:child_process');
  execFileSync(process.execPath,[path.join(__dirname,'../scripts/build.cjs')]);
  const pages = path.join(__dirname,'../dist/pages');
  for (const name of fs.readdirSync(pages).filter(file => file.endsWith('.html')))
    assert.doesNotMatch(fs.readFileSync(path.join(pages,name),'utf8'),/(?:href|src)="\//,name);
  assert.match(fs.readFileSync(path.join(pages,'config.js'),'utf8'),/"guest":true/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(pages,'manifest.json'),'utf8')).start_url,'./');
  assert.ok(!fs.existsSync(path.join(pages,'review.html')));
});

test('the app does not gate the catalog or accounts on plain HTTP',() => {
  assert.doesNotMatch(read('app.js'),/location\.protocol [!=]== 'http:'/);
});

test('the published catalog is used when the database is unavailable',async () => {
  const failing = {select() { return this; },eq() { return this; },or() { return this; },
    order: async () => ({error:{code:'offline'}})};
  const context = {NxtUpConfig:{url:'https://x.supabase.co',anonKey:'public'},Response,URL,
    console:{error() {}},supabase:{createClient:() => ({from:() => failing})},
    fetch:async () => new Response(JSON.stringify(publicCatalog()))};
  vm.runInNewContext(read('data.js'),context);
  const response = await context.nxtupData.request('/api/official-sources');
  assert.ok(response.ok);
  assert.ok((await response.json()).length >= 34);
});
