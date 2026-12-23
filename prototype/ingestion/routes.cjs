const {candidate,runIngestion,https} = require('./engine.cjs');
const queue = require('./local-queue.cjs');
const submitCommunity = require('./community-submit.cjs');
const hackathons = require('./mlh-devpost.cjs');
const internships = require('./github-internships.cjs');
const funding = require('./fellowships.cjs');

function sources(env = process.env) {
  const configs = [
    internships.adapter(env.NEXTSTOP_TRACKER_REPO || 'vanshb03/Summer2027-Internships'),
    funding.adapter('NSF Funding RSS',env.NEXTSTOP_FUNDING_RSS_URL || 'https://www.nsf.gov/rss/rss_www_funding_pgm_annc_inf.xml','U.S. National Science Foundation'),
  ];
  if (env.NEXTSTOP_MLH_FEED_URL) configs.push(hackathons.adapter('MLH',env.NEXTSTOP_MLH_FEED_URL));
  if (env.NEXTSTOP_DEVPOST_RSS_URL) configs.push(hackathons.adapter('Devpost',env.NEXTSTOP_DEVPOST_RSS_URL));
  return configs;
}

function intakeRoutes({origin,isReviewer,cloud,store = queue(),adapters = sources()}) {
  let running = false;
  let lastRun = 0;
  const submissions = new Map();

  return async (request,response) => {
    const reply = (code,body) => response.writeHead(code,{
      'Content-Type':'application/json','Cache-Control':'no-store',
    }).end(JSON.stringify(body));
    const method = request.method;
    const route = request.url;
    const isWrite = method !== 'GET';
    if (isWrite && (request.headers.origin !== origin || request.headers['content-type'] !== 'application/json'))
      return reply(403,{error:'Use the same-origin NextStop form.'});
    const authorization = request.headers.authorization;
    async function api(endpoint,options = {}) {
      const result = await fetch(new URL('/rest/v1/'+endpoint,cloud.url),{...options,
        headers:{apikey:cloud.key,...(authorization ? {Authorization:authorization} : {}),
          'Content-Type':'application/json',Prefer:'return=representation',...options.headers},
        signal:AbortSignal.timeout(12000)});
      if (!result.ok) throw Error('Database request rejected ('+result.status+').');
      return result.status === 204 ? null : result.json();
    }
    const rpc = (name,body) => api('rpc/'+name,{method:'POST',body:JSON.stringify(body)});
    if (route === '/api/intake/catalog' && method === 'GET')
      return reply(200,cloud ? [] : store.publicRows().map(({id,title,organization,category,description,eligibility,official_url,apply_url,deadline,fee_text,reviewed_at}) => ({
        id,title,organization,category,description,eligibility:eligibility.notes,applicationUrl:apply_url || official_url,
        timelineUrl:official_url,fee:fee_text,deadline,reminderDate:deadline?.slice(0,10),verifiedAt:reviewed_at,
      })));
    if (route !== '/api/intake/community') {
      const allowed = cloud ? Boolean(authorization && await rpc('is_reviewer',{}).catch(()=>false)) : isReviewer(request);
      if (!allowed) return reply(403,{error:'Reviewer access required.'});
    }
    if (route === '/api/intake/queue' && method === 'GET') {
      const rows = cloud ? await api('opportunities?status=eq.pending&or=(source.eq.community,and(source.eq.feed,metadata->>provider.not.is.null))&order=created_at.desc') :
        store.read().filter(row=>row.status === 'pending');
      return reply(200,rows);
    }
    if (!isWrite) return reply(404,{error:'Unknown intake route.'});
    let body = '';
    for await (const chunk of request) {
      body += chunk.toString('utf8');
      if (body.length > 12000) return reply(413,{error:'Submission is too large.'});
    }
    let input;
    try { input = JSON.parse(body || '{}'); }
    catch { return reply(400,{error:'Invalid submission.'}); }
    if (route === '/api/intake/community' && method === 'POST') {
      const now = Date.now();
      const address = request.socket.remoteAddress;
      for (const [key,times] of submissions) if (times.at(-1) < now-60000) submissions.delete(key);
      const recent = (submissions.get(address) || []).filter(time=>time>now-60000);
      if (recent.length >= 10) return reply(429,{error:'Please wait before sending another submission.'});
      submissions.set(address,[...recent,now]);
      try {
        const outcome = await submitCommunity(input,row => cloud ? rpc('submit_community_opportunity',{entry:row}) : store.save(row));
        return reply(200,{outcome});
      } catch (error) { return reply(400,{error:error.message}); }
    }
    if (route === '/api/intake/run' && method === 'POST') {
      if (running || Date.now()-lastRun < 10000) return reply(429,{error:'An ingestion run is active or just finished.'});
      running = true;
      try {
        const stats = await runIngestion(adapters,row => cloud ? rpc('queue_feed_opportunity',{entry:row}) : store.save(row));
        return reply(200,stats);
      } finally { running = false; lastRun = Date.now(); }
    }
    if (route === '/api/intake/dismiss' && method === 'POST') {
      if (!cloud) return reply(200,{dismissed:store.dismissExpired()});
      const rows = await api('opportunities?status=eq.pending&deadline=lte.'+encodeURIComponent(new Date().toISOString())+
        '&or=(source.eq.community,and(source.eq.feed,metadata->>provider.not.is.null))',
        {method:'PATCH',body:JSON.stringify({status:'expired'})});
      return reply(200,{dismissed:rows.length});
    }
    if (route === '/api/intake/review' && method === 'POST') {
      if (!['approve','reject'].includes(input?.decision) || !/^[a-f0-9-]{36}$/i.test(input?.id || ''))
        return reply(400,{error:'Invalid decision.'});
      const changes = {};
      for (const [key,limit] of [['notes',1500],['fee_text',180]]) {
        if (!Object.hasOwn(input,key)) continue;
        if (typeof input[key] !== 'string' || input[key].length > limit)
          return reply(400,{error:'Review text exceeds its limit.'});
        changes[key] = input[key].trim();
      }
      for (const key of ['official_url','apply_url']) {
        if (!Object.hasOwn(input,key)) continue;
        try { changes[key] = https(input[key],key === 'apply_url'); }
        catch { return reply(400,{error:'Use a valid HTTPS source or application link.'}); }
      }
      if (cloud) {
        const ok = await rpc('review_intake_opportunity',{record_id:input.id,decision:input.decision,changes});
        return reply(ok?200:409,{ok});
      }
      const row = store.read().find(item=>item.id === input.id && item.status === 'pending');
      if (!row || (input.decision === 'approve' && row.deadline && Date.parse(row.deadline)<=Date.now()))
        return reply(409,{error:'This item is no longer available for approval.'});
      if (input.decision === 'approve') {
        const {notes,...fields} = changes;
        store.review(row.id,{...fields,eligibility:{notes:notes ?? row.eligibility.notes},status:'approved',verification:'verified'});
      } else store.review(row.id,{status:'withdrawn'});
      return reply(200,{ok:true});
    }
    return reply(404,{error:'Unknown intake route.'});
  };
}

module.exports = {intakeRoutes,sources};
