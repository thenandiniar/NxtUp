const {createHmac,timingSafeEqual} = require('node:crypto');
const BRAND_NAME = require('../brand.js');

const day = 86400000;
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const escape = value => String(value).replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;',
})[char]);

function sign(accountId,secret,namespace = BRAND_NAME.toLowerCase()) {
  if (!uuid.test(accountId) || !secret || secret.length < 32) throw Error('Unsubscribe signing is not configured.');
  return accountId+'.'+createHmac('sha256',secret).update(namespace+'-deadline-email:'+accountId).digest('base64url');
}

function tokenOwner(token,secret) {
  if (typeof token !== 'string' || !secret || secret.length < 32) return null;
  const [account,signature,extra] = token.split('.');
  if (extra !== undefined || !uuid.test(account || '') || !/^[A-Za-z0-9_-]{43}$/.test(signature || '')) return null;
    const tokenBytes = Buffer.from(token);
  const legacyNamespace = ['next','stop'].join('');
  return [sign(account,secret),sign(account,secret,legacyNamespace)].some(value=>
    timingSafeEqual(tokenBytes,Buffer.from(value))) ? account : null;
}

function emailFor(record,{siteUrl,secret,now=Date.now()}) {
  const remaining = Date.parse(record.deadline)-now;
  if (!record.opted_in || !['interested','preparing'].includes(record.saved_status) ||
      !record.email || !Number.isFinite(remaining) || remaining<=0 || remaining>7*day) return null;
  const apply = new URL(record.apply_url);
  if (apply.protocol !== 'https:' || apply.username || apply.password) throw Error('Invalid official application URL');
  const unsubscribe = new URL('/api/notifications/unsubscribe',siteUrl);
  unsubscribe.searchParams.set('token',sign(record.user_id,secret));
  const alert = remaining<=day ? '24-Hour Final Call' : '7-Day Deadline Warning';
  const date = new Date(record.deadline);
  let deadline;
  try {
    deadline = new Intl.DateTimeFormat('en-IN',{dateStyle:'long',timeStyle:'short',
      timeZone:record.time_zone || 'Asia/Kolkata'}).format(date)+' ('+(record.time_zone || 'Asia/Kolkata')+')';
  } catch {
    deadline = new Intl.DateTimeFormat('en-IN',{dateStyle:'long',timeStyle:'short',timeZone:'UTC'}).format(date)+' (UTC)';
  }
  const organization = record.organization || 'See official application';
  const subject = (BRAND_NAME+' · '+alert+' · '+record.title).replace(/[\r\n]+/g,' ').slice(0,220);
  const view = '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#f5f7ff;color:#15264e;font-family:Arial,sans-serif"><main style="max-width:560px;margin:0 auto;padding:24px"><div style="background:#fff;border:1px solid #e0e6f3;border-radius:14px;padding:22px"><p style="font-weight:700;color:#3457e8">NxtUp · '+alert+'</p><h1 style="font-size:25px">'+escape(record.title)+'</h1><p>'+escape(organization)+'</p><p><strong>Deadline</strong><br>'+escape(deadline)+'</p><p><a style="display:inline-block;padding:12px 18px;background:#3457e8;color:white;border-radius:8px" href="'+escape(apply.href)+'">Open official application</a></p><p>Confirm the details with the organizer.</p><p style="font-size:13px;color:#4d5d78">You opted in to NxtUp deadline reminders. <a href="'+escape(unsubscribe.href)+'">Unsubscribe from deadline reminders</a>.</p></div></main></body></html>';
  return {
    to:[record.email],subject,html:view,
    text:[alert,record.title,organization,'Deadline: '+deadline,'Official application: '+apply.href,'Unsubscribe: '+unsubscribe.href].join('\n'),
    headers:{'List-Unsubscribe':'<'+unsubscribe.href+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'},
  };
}

function sender(env = process.env,fetchImpl = fetch,logger = console) {
  if (!env.RESEND_API_KEY) return {mode:'console',send:async () => {
    logger.info('NxtUp reminder preview only; no email was sent.');
    return null;
  }};
  if (!env.RESEND_FROM_EMAIL) throw Error('RESEND_FROM_EMAIL is required for delivery.');
  const senderAddress = env.RESEND_FROM_EMAIL.match(/<([^<>]+)>\s*$/)?.[1] || env.RESEND_FROM_EMAIL.trim();
  if (!/^[^\s<>@]+@[^\s<>@]+$/.test(senderAddress)) throw Error('Invalid sender address.');
  return {mode:'resend',send:async (message,id) => {
    const response = await fetchImpl('https://api.resend.com/emails',{
      method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json',
        'Idempotency-Key':'nxtup-reminder-'+id},
      body:JSON.stringify({from:BRAND_NAME+' <'+senderAddress+'>',...message}),signal:AbortSignal.timeout(6000),
    });
    if (!response.ok) throw Error('Email provider returned '+response.status+'.');
    const result = await response.json();
    if (!result.id) throw Error('Email provider did not confirm acceptance.');
    return result.id;
  }};
}

async function deliver({store,transport,siteUrl,secret,limit=30,pacing=async()=>{},now=()=>Date.now()}) {
  const stats = {mode:transport.mode,claimed:0,sent:0,skipped:0,failed:0};
  if (transport.mode === 'console') {
    await transport.send();
    return stats;
  }
  if (!siteUrl.startsWith('https://') || !secret || secret.length < 32) throw Error('Configure an HTTPS SITE_URL and unsubscribe secret.');
  const claimed = await store.claim(limit);
  stats.claimed = claimed.length;
  for (const id of claimed) {
    let providerId = null;
    try {
      const candidate = await store.load(id);
      const message = candidate && emailFor(candidate,{siteUrl,secret,now:now()});
      if (message) {
        providerId = await transport.send(message,id);
        stats.sent++;
      } else stats.skipped++;
    } catch { stats.failed++; }
    try { await store.finish(id,providerId); }
    catch { stats.failed++; }
    await pacing();
  }
  return stats;
}
module.exports = {emailFor,sender,deliver,sign,tokenOwner};
