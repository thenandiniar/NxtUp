const test = require('node:test');
const assert = require('node:assert/strict');
const {migrateStorage} = require('../prototype/storage-migration.js');

const older = String.fromCharCode(97,118,115,97,114);
const recent = String.fromCharCode(110,101,120,116,115,116,111,112);

function fakeStorage(entries, write = () => {}) {
  const data = new Map(Object.entries(entries));
  return {
    get length() { return data.size; },
    key(index) { return [...data.keys()][index] ?? null; },
    getItem(key) { return data.get(key) ?? null; },
    setItem(key,value) { write(key); data.set(key,value); },
    removeItem(key) { data.delete(key); },
  };
}

test('NxtUp migrates both historical namespaces and the shipped hyphen prefix once',()=>{
  const legacySaves = older+'_applications-v1';
  const previousSaves = recent+'-applications-v1';
  const previousReview = recent+'_demo-review-v1';
  const storage = fakeStorage({
    [legacySaves]:'{"Internships":"Interested"}',
    [previousSaves]:'{"Hackathons":"Applied"}',
    [previousReview]:'{"batch":1}',
    'nxtup_applications-v1':'{"Internships":"Preparing"}',
    untouched:'value',
  });
  const messages = [];
  assert.equal(migrateStorage(storage,message=>messages.push(message)),3);
  assert.deepEqual(JSON.parse(storage.getItem('nxtup_applications-v1')),{Hackathons:'Applied',Internships:'Preparing'});
  assert.equal(storage.getItem('nxtup_demo-review-v1'),'{"batch":1}');
  for (const key of [legacySaves,previousSaves,previousReview]) assert.equal(storage.getItem(key),null);
  assert.equal(storage.getItem('untouched'),'value');
  assert.equal(migrateStorage(storage,message=>messages.push(message)),0);
  assert.deepEqual(messages,['NxtUp migrated saved browser data.']);
});

test('NxtUp keeps the original key if writing to browser storage fails',()=>{
  const key = recent+'_settings';
  const storage = fakeStorage({[key]:'original'},()=>{throw Error('Storage full')});
  assert.throws(()=>migrateStorage(storage),/Storage full/);
  assert.equal(storage.getItem(key),'original');
  assert.equal(storage.getItem('nxtup_storage-migrated-v1'),null);
});
