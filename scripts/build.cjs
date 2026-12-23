const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.join(__dirname,'..');
const source = path.join(root,'prototype');
const target = path.join(root,'dist','prototype');
const files = [
  'accounts.cjs','app.js','brand.js','cloud-review.js','curated-sources.json','data.js','demo-feeds.js',
  'index.html','icon.svg','manifest.json','intake-ui.js','deployment.cjs','legal.cjs','legal.css','legal-form.js','privacy.html','terms.html','attribution.html','takedown.html','official-sources.cjs','reminders.cjs','review.html','review.js','reviewer.cjs','server.cjs','storage-migration.js',
];
for (const folder of ['ingestion','notifications']) {
  files.push(...fs.readdirSync(path.join(source,folder)).map(name=>path.join(folder,name)));
  fs.mkdirSync(path.join(target,folder),{recursive:true});
}
for (const name of fs.readdirSync(path.join(root,'api'),{recursive:true})) {
  if (name.endsWith('.js')) execFileSync(process.execPath,['--check',path.join(root,'api',name)],{stdio:'inherit'});
}
for (const name of files) if (/\.c?js$/.test(name)) execFileSync(process.execPath,['--check',path.join(source,name)],{stdio:'inherit'});
fs.mkdirSync(path.join(target,'ingestion'),{recursive:true});
fs.mkdirSync(path.join(root,'dist','scripts'),{recursive:true});
fs.copyFileSync(path.join(root,'scripts','ingest.cjs'),path.join(root,'dist','scripts','ingest.cjs'));
for (const name of files) fs.copyFileSync(path.join(source,name),path.join(target,name));
for (const name of ['package.json','package-lock.json','.env.example']) fs.copyFileSync(path.join(root,name),path.join(root,'dist',name));
const publicDir = path.join(root,'dist','public');
fs.mkdirSync(publicDir,{recursive:true});
for (const name of files.filter(name=>name !== 'curated-sources.json' && /^[^/\\]+\.(?:html|css|js|svg|json)$/.test(name))) {
  fs.copyFileSync(path.join(source,name),path.join(publicDir,name));
}
fs.copyFileSync(path.join(root,'node_modules','@supabase','supabase-js','dist','umd','supabase.js'),path.join(publicDir,'supabase.js'));
const {publicCatalog} = require('../prototype/official-sources.cjs');
fs.writeFileSync(path.join(publicDir,'catalog.json'),JSON.stringify(publicCatalog()));

// GitHub Pages serves this guest-only copy from a project subpath.
const pagesDir = path.join(root,'dist','pages');
fs.rmSync(pagesDir,{recursive:true,force:true});
fs.mkdirSync(pagesDir,{recursive:true});
const reviewerFiles = new Set(['review.html','review.js','cloud-review.js','demo-feeds.js','supabase.js']);
for (const name of fs.readdirSync(publicDir).filter(name => !reviewerFiles.has(name))) {
  let content = fs.readFileSync(path.join(publicDir,name),'utf8');
  if (name.endsWith('.html')) content = content
    .replace(/<script src="\/?supabase\.js"><\/script>/g,'')
    .replace(/(href|src)="\/(privacy|terms|attribution|takedown)"/g,'$1="./$2.html"')
    .replace(/(href|src)="\//g,'$1="./');
  if (name === 'manifest.json') {
    const manifest = JSON.parse(content);
    delete manifest.id;
    manifest.start_url = './';
    for (const icon of manifest.icons) icon.src = icon.src.replace(/^\//,'./');
    content = JSON.stringify(manifest,null,2);
  }
  fs.writeFileSync(path.join(pagesDir,name),content);
}
fs.writeFileSync(path.join(pagesDir,'config.js'),'globalThis.NxtUpConfig = '+JSON.stringify({guest:true})+';');
console.log('Built NxtUp local server in dist/, Vercel assets in dist/public/ and GitHub Pages in dist/pages/.');
