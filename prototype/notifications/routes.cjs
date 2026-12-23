const {timingSafeEqual} = require('node:crypto');
const {deliver,sender,tokenOwner} = require('./email-service.cjs');

function database(config,env,fetchImpl = fetch) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!config.cloud || !key) throw Error('Reminder storage is not configured.');
  const rpc = async (name,parameters) => {
    const response = await fetchImpl(new URL('/rest/v1/rpc/'+name,config.cloud.url),{
      method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify(parameters),signal:AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error('Reminder storage returned '+response.status+'.');
    return response.status === 204 ? null : response.json();
  };
  return {
    claim:limit=>rpc('claim_reminder_deliveries',{batch_size:limit}),
    load:id=>rpc('get_reminder_delivery',{delivery_id:id}),
    finish:(id,message)=>rpc('finish_reminder_delivery',{delivery_id:id,message_id:message}),
    unsubscribe:id=>rpc('unsubscribe_deadline_reminders',{account_id:id}),
  };
}

function authorized(expected,actual) {
  if (!expected || expected.length<16 || typeof actual !== 'string') return false;
  const secret = Buffer.from('Bearer '+expected);
  const received = Buffer.from(actual);
  return secret.length===received.length && timingSafeEqual(secret,received);
}

function cron(config,env = process.env,dependencies = {}) {
  return async (request,response) => {
    const reply = (code,body) => response.writeHead(code,{
      'Content-Type':'application/json','Cache-Control':'no-store',
    }).end(JSON.stringify(body));
    if (request.method !== 'GET') return reply(405,{error:'Method not allowed'});
    if (!authorized(env.CRON_SECRET,request.headers.authorization)) return reply(401,{error:'Unauthorized'});
    try {
      const transport = dependencies.transport || sender(env);
      const store = dependencies.store || (transport.mode === 'resend' ? database(config,env) : null);
      const limit = Math.min(100,Math.max(1,parseInt(env.NEXTSTOP_EMAIL_BATCH_SIZE,10) || 30));
      const result = await deliver({store,transport,secret:env.NEXTSTOP_UNSUBSCRIBE_SECRET,siteUrl:config.siteUrl,
        limit,pacing:dependencies.pacing || (()=>new Promise(resolve=>setTimeout(resolve,550)))});
      return reply(200,result);
    } catch { return reply(503,{error:'Reminder delivery could not start. Check server configuration.'}); }
  };
}

function unsubscribe(config,env = process.env,dependencies = {}) {
  return async (request,response) => {
    const reply = (code,title,body) => response.writeHead(code,{
      'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    }).end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' · NextStop</title><main><h1>'+title+'</h1>'+body+'</main></html>');
    const token = new URL(request.url,config.siteUrl).searchParams.get('token');
    const account = tokenOwner(token,env.NEXTSTOP_UNSUBSCRIBE_SECRET);
    if (!account) return reply(400,'Invalid unsubscribe link','<p>Manage deadline reminders in your NextStop account.</p>');
    if (request.method === 'GET') {
      return reply(200,'Turn off deadline reminders','<form method="post"><button name="List-Unsubscribe" value="One-Click">Unsubscribe</button></form>');
    }
    if (request.method !== 'POST') return reply(405,'Method not allowed','');
    try {
      const store = dependencies.store || database(config,env);
      await store.unsubscribe(account);
      return reply(200,'Unsubscribed','<p>Your NextStop deadline reminders are turned off.</p>');
    } catch { return reply(503,'Could not unsubscribe','<p>Try again or use the reminder switch in your account.</p>'); }
  };
}
module.exports = {cron,unsubscribe,database};
