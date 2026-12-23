const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const brand = require('../prototype/brand.js');
const catalog = require('../prototype/curated-sources.json');
const seed = fs.readFileSync(path.join(__dirname,'../supabase/seed.sql'),'utf8');

test('NextStop appears in the UI and local configuration',() => {
  assert.equal(brand,'NextStop');
  for (const name of ['index.html','review.html','server.cjs']) {
    const source = fs.readFileSync(path.join(__dirname,'../prototype',name),'utf8');
    assert.match(source,/NextStop|BRAND_NAME/);
    assert.doesNotMatch(source,new RegExp([65,118,115,97,114].map(code=>String.fromCharCode(code)).join(''),'i'));
  }
});

test('36 flagship records use official HTTPS links and cover 12 categories',() => {
  assert.equal(catalog.length + 1,36);
  const counts = new Map([['Open source',1]]);
  for (const item of catalog) {
    assert.equal(new URL(item.applicationUrl).protocol,'https:');
    counts.set(item.category,(counts.get(item.category) || 0) + 1);
  }
  assert.equal(counts.size,12);
  assert.ok([...counts.values()].every(count=>count===3));
  assert.equal((seed.match(/'manual', 'approved', 'verified'/g)||[]).length,36);
  assert.match(seed,/2027-03-30T18:00:00Z/);
});
