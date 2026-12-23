const fs = require('node:fs');
const path = require('node:path');
const {randomBytes,timingSafeEqual} = require('node:crypto');

const keyPath = path.join(__dirname,'.demo-reviewer-key');
const sessions = new Map();
const lifetime = 8 * 60 * 60 * 1000;
let attempts = [];

function reviewerKey() {
  try { return fs.readFileSync(keyPath,'utf8').trim(); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const key = randomBytes(18).toString('hex');
    fs.writeFileSync(keyPath,key+'\n',{flag:'wx',mode:0o600});
    return key;
  }
}

function tokenFor(request) {
  return request.headers.cookie?.match(/(?:^|;\s*)nextstop_reviewer=([a-f0-9]{64})(?:;|$)/)?.[1];
}

function isReviewer(request) {
  const token = tokenFor(request);
  const expiry = sessions.get(token);
  if (expiry && expiry > Date.now()) return true;
  if (expiry) sessions.delete(token);
  return false;
}

async function reviewerSession(request,response,origin) {
  const reply = (status,body = {}) => response.writeHead(status,{
    'Content-Type':'application/json','Cache-Control':'no-store',
  }).end(JSON.stringify(body));
  if (request.method === 'GET') return reply(200,{active:isReviewer(request)});
  if (request.headers.origin !== origin || request.headers['content-type'] !== 'application/json') return reply(403);
  if (request.method === 'DELETE') {
    sessions.delete(tokenFor(request));
    response.setHeader('Set-Cookie','nextstop_reviewer=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
    return reply(200);
  }
  if (request.method !== 'POST') return reply(405);
  const now = Date.now();
  attempts = attempts.filter(time => time > now - 60000);
  if (attempts.length >= 8) return reply(429);
  attempts.push(now);
  let body = '';
  for await (const chunk of request) {
    body += chunk.toString('utf8');
    if (body.length > 2048) return reply(413);
  }
  let value;
  try { value = JSON.parse(body)?.key; }
  catch { return reply(400); }
  if (typeof value !== 'string' || !/^[a-f0-9]{36}$/.test(value)) return reply(401);
  const expected = reviewerKey();
  if (expected.length !== value.length || !timingSafeEqual(Buffer.from(expected),Buffer.from(value))) return reply(401);
  for (const [token,expires] of sessions) if (expires <= now) sessions.delete(token);
  sessions.delete(tokenFor(request));
  const token = randomBytes(32).toString('hex');
  sessions.set(token,now+lifetime);
  response.setHeader('Set-Cookie','nextstop_reviewer='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800');
  return reply(200,{active:true});
}

module.exports = {reviewerKey,isReviewer,reviewerSession};
