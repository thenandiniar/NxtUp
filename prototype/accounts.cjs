const fs = require('node:fs');
const path = require('node:path');
const {randomBytes,scrypt,timingSafeEqual} = require('node:crypto');
const {promisify} = require('node:util');

const derive = promisify(scrypt);
const refreshOutbox = require('./reminders.cjs');
const reviewPath = path.join(__dirname,'.demo-review-state.json');
const accountsPath = path.join(__dirname,'.demo-accounts.json');
const sessions = new Map();
const attempts = new Map();
const hour = 60 * 60 * 1000;
const intakeQueue = require('./ingestion/local-queue.cjs')();
const allowedListings = new Set(['Internships','Hackathons','Scholarships','Certifications','Women in tech','Open source','Student benefits','AI tools','Learning resources','Global opportunities','Events','Startup programs']);
const {sourceIds:officialIds,approvedReminderSources} = require('./official-sources.cjs');
const allowedStatuses = new Set(['Interested','Preparing','Applied','Closed']);

function loadAccounts() {
  try { return new Map(JSON.parse(fs.readFileSync(accountsPath,'utf8'))); }
  catch (error) {
    if (error.code === 'ENOENT') return new Map();
    throw error;
  }
}

function saveAccounts(accounts) {
  fs.writeFileSync(accountsPath + '.tmp',JSON.stringify([...accounts]),{mode:0o600});
  fs.renameSync(accountsPath + '.tmp',accountsPath);
}

function approvedReviews() {
  try { return JSON.parse(fs.readFileSync(reviewPath,'utf8')).records || []; }
  catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function buildOutboxes() {
  const accounts = loadAccounts();
  const approved = approvedReviews();
  const now = new Date();
  const official = approvedReminderSources(now.getTime());
  let changed = false;
  for (const account of accounts.values()) {
    if (!account.remindersEnabled) continue;
    const outbox = refreshOutbox(account,approved,now,official);
    if (JSON.stringify(outbox) === JSON.stringify(account.reminderOutbox || [])) continue;
    account.reminderOutbox = outbox;
    changed = true;
  }
  if (changed) saveAccounts(accounts);
}

async function readBody(request) {
  const buffers = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8192) throw new RangeError('Request too large');
    buffers.push(chunk);
  }
  return JSON.parse(Buffer.concat(buffers).toString('utf8'));
}

function handleAccounts(origin) {
  return async (request,response) => {
    const reply = (status,body = {}) => response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(body));
    if (request.method !== 'GET' && (request.headers.origin !== origin ||
        request.headers['content-type'] !== 'application/json')) return reply(403);
    const token = request.headers.cookie?.match(/(?:^|;\s*)nextstop_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    const now = Date.now();
    for (const [key,session] of sessions) if (session.expires <= now) sessions.delete(key);
    const session = sessions.get(token);
    const route = request.url;
    try {
      if (route === '/api/account' && request.method === 'GET') {
        const account = session && loadAccounts().get(session.name);
        return reply(200,account ? {name:session.name,tracking:account.tracking} : {name:null});
      }
      if (route === '/api/account/logout' && request.method === 'POST') {
        sessions.delete(token);
        response.setHeader('Set-Cookie','nextstop_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
        return reply(200);
      }
      if (route === '/api/account/reminders' && ['GET','PUT'].includes(request.method)) {
        if (!session) return reply(401);
        const preference = request.method === 'PUT' ? (await readBody(request))?.enabled : undefined;
        if (request.method === 'PUT' && typeof preference !== 'boolean') return reply(400);
        const accounts = loadAccounts();
        const account = accounts.get(session.name);
        if (typeof preference === 'boolean') account.remindersEnabled = preference;
        const outbox = refreshOutbox(account,approvedReviews(),new Date(),approvedReminderSources());
        if (typeof preference === 'boolean' || JSON.stringify(outbox) !== JSON.stringify(account.reminderOutbox || [])) {
          account.reminderOutbox = outbox;
          saveAccounts(accounts);
        }
        return reply(200,{enabled:Boolean(account.remindersEnabled),outbox});
      }
      if (route === '/api/account/tracking' && request.method === 'PUT') {
        if (!session) return reply(401);
        const {id,status} = await readBody(request);
        if ((!allowedListings.has(id) && !officialIds.has(id) && !intakeQueue.publicRows().some(row => row.id === id) && !(status === null && intakeQueue.read().some(row => row.id === id))) || (status !== null && !allowedStatuses.has(status))) return reply(400);
        const accounts = loadAccounts();
        const account = accounts.get(session.name);
        if (status) account.tracking[id] = status;
        else delete account.tracking[id];
        saveAccounts(accounts);
        return reply(200,{tracking:account.tracking});
      }
      if (request.method !== 'POST' || !['/api/account/register','/api/account/login'].includes(route)) return reply(404);
      const address = request.socket.remoteAddress;
      const recent = (attempts.get(address) || []).filter(time => time > now - 60000);
      if (recent.length >= 10) return reply(429);
      attempts.set(address,[...recent,now]);
      const {name,password} = await readBody(request);
      if (typeof name !== 'string' || !/^[a-z0-9_-]{3,24}$/.test(name) ||
          typeof password !== 'string' || password.length < 12 || password.length > 128) return reply(400);
      if (route.endsWith('/register')) {
        const salt = randomBytes(16).toString('hex');
        const hash = (await derive(password,salt,64)).toString('hex');
        const accounts = loadAccounts();
        if (accounts.has(name)) return reply(409);
        accounts.set(name,{salt,hash,tracking:{}});
        saveAccounts(accounts);
      } else {
        const account = loadAccounts().get(name);
        const hash = await derive(password,account?.salt || 'nextstop-local-login',64);
        if (!account || !timingSafeEqual(hash,Buffer.from(account.hash,'hex'))) return reply(401);
      }
      sessions.delete(token);
      const newToken = randomBytes(32).toString('hex');
      sessions.set(newToken,{name,expires:now+hour*8});
      response.setHeader('Set-Cookie','nextstop_session=' + newToken + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800');
      return reply(200,{name,tracking:loadAccounts().get(name).tracking});
    } catch (error) {
      return reply(error instanceof SyntaxError || error instanceof RangeError || error instanceof TypeError ? 400 : 500);
    }
  };
}

module.exports = handleAccounts;
module.exports.startReminderJob = () => {
  const run = () => { try { buildOutboxes(); } catch (error) { console.error('Reminder job failed:',error.message); } };
  run();
  setInterval(run,60000).unref();
};
