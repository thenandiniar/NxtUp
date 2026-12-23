const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const BRAND_NAME = require('./brand.js');
const files = {
  '/privacy': ['privacy.html','text/html'],
  '/terms': ['terms.html','text/html'],
  '/attribution': ['attribution.html','text/html'],
  '/takedown': ['takedown.html','text/html'],
  '/legal.css': ['legal.css','text/css'],
  '/legal-form.js': ['legal-form.js','text/javascript'],
  '/storage-migration.js': ['storage-migration.js','text/javascript'],
  '/icon.svg': ['icon.svg','image/svg+xml'],
  '/manifest.json': ['manifest.json','application/manifest+json'],
  '/brand.js': ['brand.js', 'text/javascript'],
  '/intake-ui.js': ['intake-ui.js', 'text/javascript'],
  '/data.js': ['data.js', 'text/javascript'],
  '/cloud-review.js': ['cloud-review.js', 'text/javascript'],
  '/': ['index.html', 'text/html'],
  '/index.html': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/review.html': ['review.html', 'text/html'],
  '/demo-feeds.js': ['demo-feeds.js', 'text/javascript'],
  '/review.js': ['review.js', 'text/javascript'],
};

const reviewPath = path.join(__dirname, '.demo-review-state.json');
const {deployment,localOrigin} = require('./deployment.cjs');
const config = deployment();
const port = config.port;
const origin = 'http://127.0.0.1:' + port;
const accountRoutes = require('./accounts.cjs');
const accounts = accountRoutes(origin);
const cloudEnabled = Boolean(config.cloud);
if (!cloudEnabled) accountRoutes.startReminderJob();
const {reviewerKey,isReviewer,reviewerSession} = require('./reviewer.cjs');
if (!cloudEnabled) reviewerKey();
const officialSources = require('./official-sources.cjs')(origin,isReviewer);

function handleReview(request, response) {
  response.setHeader('Content-Type','application/json');
  response.setHeader('Cache-Control','no-store');
  if (request.method === 'GET') {
    const reviewer = isReviewer(request);
    fs.readFile(reviewPath,'utf8',(error, value) => {
      if (error && error.code !== 'ENOENT') return response.writeHead(500).end('{}');
      try {
        const state = JSON.parse(value || '{"batch":0,"records":[]}');
        if (reviewer) return response.end(JSON.stringify(state));
        const records = state.records
          .filter(record => record.verifiedAt && Date.parse(record.deadline) > Date.now())
          .map(({url,title,deadline,verifiedAt}) => ({url,title,deadline,verifiedAt}));
        response.end(JSON.stringify({records}));
      } catch { response.writeHead(500).end('{}'); }
    });
    return;
  }
  if (!isReviewer(request)) return response.writeHead(403).end('{}');
  if (request.method !== 'PUT' || request.headers.origin !== origin ||
      request.headers['content-type'] !== 'application/json') {
    response.writeHead(403).end('{}');
    return;
  }
  let body = '';
  request.setEncoding('utf8');
  request.on('data', chunk => {
    body += chunk;
    if (body.length > 16384) request.destroy();
  });
  request.on('end', () => {
    let state;
    try { state = JSON.parse(body); }
    catch { return response.writeHead(400).end('{}'); }
    if (!Number.isSafeInteger(state?.batch) || state.batch < 0 ||
        !Array.isArray(state.records) || state.records.length > 2 ||
        !state.records.every(record => record && typeof record.url === 'string' &&
          typeof record.title === 'string' && Number.isFinite(Date.parse(record.deadline)))) {
      return response.writeHead(400).end('{}');
    }
    try {
      fs.writeFileSync(reviewPath + '.tmp',JSON.stringify(state),'utf8');
      fs.renameSync(reviewPath + '.tmp',reviewPath);
      response.end('{}');
    } catch {
      response.writeHead(500).end('{}');
    }
  });
}

function runDailyDemo(now = Date.now()) {
  let state;
  try { state = JSON.parse(fs.readFileSync(reviewPath,'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    state = {batch:0,records:[]};
  }
  const interval = 24 * 60 * 60 * 1000;
  if (now - Date.parse(state.lastCollection?.at) < interval) return;
  const feeds = require('./demo-feeds.js')();
  const records = new Map(state.records.filter(record => Date.parse(record.deadline) > now)
    .map(record => [record.url,record]));
  const at = new Date(now).toISOString();
  let queued = 0;
  let duplicates = 0;
  let expired = 0;
  for (const listing of feeds[state.batch % feeds.length]) {
    if (Date.parse(listing.deadline) <= now) { expired++; continue; }
    const current = records.get(listing.url);
    if (current && ['title','eligibility','fee','deadline'].every(field => current[field] === listing[field])) {
      duplicates++;
      continue;
    }
    records.set(listing.url,{...listing,retrievedAt:at,verifiedAt:null});
    queued++;
  }
  const summary = queued + ' queued, ' + duplicates + ' duplicates, ' + expired + ' expired';
  const history = [{action:'Scheduled demo import',title:summary,at},...(state.history || [])].slice(0,20);
  const next = {...state,batch:state.batch+1,records:[...records.values()],history,lastCollection:{at,summary}};
  fs.writeFileSync(reviewPath + '.tmp',JSON.stringify(next),'utf8');
  fs.renameSync(reviewPath + '.tmp',reviewPath);
}

if (!cloudEnabled && process.env.NXTUP_DEMO_DAILY === '1') {
  const run = () => { try { runDailyDemo(); } catch (error) { console.error('Demo import failed:',error.message); } };
  run();
  setInterval(run,60000).unref();
}

const reportsPath = path.join(__dirname,'.demo-reports.json');
const {legalRoute,types:legalTypes} = require('./legal.cjs');
const reportReasons = new Set(['Incorrect details','Suspicious listing','Broken official link']);
const reportCategories = new Set(['Internships','Hackathons','Scholarships','Certifications','Women in tech','Open source','Student benefits','AI tools','Learning resources','Global opportunities','Events','Startup programs']);

function loadReports() {
  try { return JSON.parse(fs.readFileSync(reportsPath,'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function handleReports(request,response) {
  const reply = (status,value) => response.writeHead(status,{
    'Content-Type':'application/json','Cache-Control':'no-store',
  }).end(JSON.stringify(value));
  if (request.method === 'GET') {
    if (!isReviewer(request)) return reply(403,{});
    try { return reply(200,loadReports()); }
    catch { return reply(500,{}); }
  }
  if (!['POST','PATCH'].includes(request.method) || request.headers.origin !== origin ||
      request.headers['content-type'] !== 'application/json') return reply(403,{});
  if (request.method === 'PATCH' && !isReviewer(request)) return reply(403,{});
  let body = '';
  for await (const chunk of request) {
    body += chunk.toString('utf8');
    if (body.length > 2048) return reply(413,{});
  }
  let report;
  try { report = JSON.parse(body); }
  catch { return reply(400,{}); }
  const regularReport = reportCategories.has(report?.id) && reportReasons.has(report?.reason);
  const legalResolution = request.method === 'PATCH' && legalTypes.has(report?.reason) &&
    /^[a-f0-9-]{36}$/i.test(report?.id || '');
  if (!regularReport && !legalResolution) return reply(400,{});
  try {
    const reports = loadReports();
    const duplicate = reports.find(item => item.id === report.id && item.reason === report.reason);
    if (request.method === 'PATCH') {
      if (!duplicate) return reply(404,{});
      duplicate.resolvedAt = new Date().toISOString();
    } else if (duplicate) {
      duplicate.resolvedAt = null;
      duplicate.count++;
      duplicate.updatedAt = new Date().toISOString();
    } else {
      reports.unshift({id:report.id,reason:report.reason,count:1,updatedAt:new Date().toISOString()});
    }
    fs.writeFileSync(reportsPath+'.tmp',JSON.stringify(reports),'utf8');
    fs.renameSync(reportsPath+'.tmp',reportsPath);
    return reply(200,{});
  } catch { return reply(500,{}); }
}

const intake = require('./ingestion/routes.cjs').intakeRoutes({
  origin,isReviewer,cloud:config.cloud,
});
const notifications = require('./notifications/routes.cjs');
http.createServer((request, response) => {
  const pathname = request.url.split('?')[0];
  if (pathname === '/api/notifications/cron') return notifications.cron(config)(request,response);
  if (pathname === '/api/notifications/unsubscribe') return notifications.unsubscribe(config)(request,response);
  if (request.url === '/api/legal') return legalRoute({
    origin:localOrigin(request,config),cloud:config.cloud,filename:reportsPath,
  })(request,response);
  if (request.url.startsWith('/api/intake/')) return intake(request,response).catch(() => {
    if (!response.headersSent) response.writeHead(500,{'Content-Type':'application/json'}).end('{"error":"Intake service unavailable."}');
  });
  if (request.url === '/config.js') {
    const publicConfig = config.browser;
    return response.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'})
      .end('globalThis.NxtUpConfig = '+JSON.stringify(publicConfig)+';');
  }
  if (request.url === '/supabase.js') {
    if (!config.cloud) return response.writeHead(200,{'Content-Type':'text/javascript'}).end();
    const location = path.join(__dirname,'../node_modules/@supabase/supabase-js/dist/umd/supabase.js');
    return fs.readFile(location,(error,bytes) => {
      if (error) return response.writeHead(503).end();
      response.writeHead(200,{'Content-Type':'text/javascript'}).end(bytes);
    });
  }
  if (cloudEnabled && request.url.startsWith("/api/")) return response.writeHead(404).end();
  if (request.url === "/api/official-sources") return officialSources(request,response);
  if (request.url === "/api/reviewer") return reviewerSession(request,response,origin).catch(() => response.writeHead(500).end());
  if (request.url === "/api/demo-reports") return handleReports(request,response);
  if (request.url.startsWith("/api/account")) return accounts(request,response);
  if (request.url === "/api/demo-review") return handleReview(request,response);
  const route = files[request.url.split('?')[0]];
  if (!Array.isArray(route) || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  const [name, type] = route;
  fs.readFile(path.join(__dirname, name), (error, content) => {
    if (error) {
      response.writeHead(500).end('Could not read the prototype file.');
      return;
    }
    response.writeHead(200, {'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store'});
    response.end(request.method === 'HEAD' ? undefined : content);
  });
}).listen(port, '127.0.0.1', () => console.log(BRAND_NAME + ' preview at ' + origin));
