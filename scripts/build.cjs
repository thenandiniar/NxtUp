const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.join(__dirname,'..');
const source = path.join(root,'prototype');
const target = path.join(root,'dist','prototype');
const files = [
  'accounts.cjs','app.js','brand.js','cloud-review.js','curated-sources.json','data.js','demo-feeds.js',
  'index.html','intake-ui.js','official-sources.cjs','reminders.cjs','review.html','review.js','reviewer.cjs','server.cjs',
];
files.push(...fs.readdirSync(path.join(source,'ingestion')).map(name=>path.join('ingestion',name)));
for (const name of files) if (/\.c?js$/.test(name)) execFileSync(process.execPath,['--check',path.join(source,name)],{stdio:'inherit'});
fs.mkdirSync(path.join(target,'ingestion'),{recursive:true});
fs.mkdirSync(path.join(root,'dist','scripts'),{recursive:true});
fs.copyFileSync(path.join(root,'scripts','ingest.cjs'),path.join(root,'dist','scripts','ingest.cjs'));
for (const name of files) fs.copyFileSync(path.join(source,name),path.join(target,name));
for (const name of ['package.json','package-lock.json','.env.example']) fs.copyFileSync(path.join(root,name),path.join(root,'dist',name));
console.log('Built NextStop server and browser assets into dist/.');
