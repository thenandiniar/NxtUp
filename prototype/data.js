(() => {
  const config = globalThis.NxtUpConfig || {};
  const client = config.url && config.anonKey && globalThis.supabase
    ? globalThis.supabase.createClient(config.url,config.anonKey) : null;
  // Hosted without Supabase: a published catalog and browser-only saves.
  const guest = !client && Boolean(config.guest);
  const statuses = new Set(['interested','preparing','applied','closed']);
  const result = async operation => {
    const {data,error} = await operation;
    if (error) throw error;
    return data;
  };
  const user = async () => (await result(client.auth.getSession())).session?.user || null;
  const respond = (body,status = 200) => new Response(JSON.stringify(body),{
    status,headers:{'Content-Type':'application/json'},
  });
  const label = status => status[0].toUpperCase()+status.slice(1);

  function entry(row) {
    return {
      id:row.id,slug:row.slug,title:row.title,category:row.category,description:row.description,
      organization:row.organization,eligibility:row.eligibility?.notes || '',
      requirements:row.eligibility, opens:row.opens_at,deadline:row.deadline,
      reminderDate:row.deadline?.slice(0,10),timing:row.timing_text || (row.is_evergreen ? 'See official website for availability.' : ''),
      fee:row.fee_text,applicationUrl:row.apply_url || row.official_url,timelineUrl:row.official_url,
      verifiedAt:row.reviewed_at || row.updated_at,status:row.status,
    };
  }

  async function cloudRequest(route,options) {
    const method = options.method || 'GET';
    const input = options.body ? JSON.parse(options.body) : {};
    if (route === '/api/demo-review') return respond({records:[]});
    if (route === '/api/official-sources' && method === 'GET')
      return respond((await result(client.from('opportunities').select('*').eq('status','approved')
        .eq('verification','verified').or('deadline.is.null,deadline.gt.'+new Date().toISOString())
        .order('deadline',{nullsFirst:false}))).map(entry));
    if (route === '/api/account/logout') { await result(client.auth.signOut()); return respond({}); }
    if (route === '/api/reviewer') {
      const active = Boolean(await result(client.rpc('is_reviewer')));
      return respond({active});
    }
    if (route === '/api/account') {
      const identity = await user();
      if (!identity) return respond({name:null});
      const rows = await result(client.from('saved_items').select('opportunity_id,status').eq('user_id',identity.id));
      return respond({name:identity.email || 'Student',tracking:Object.fromEntries(rows.map(row => [row.opportunity_id,label(row.status)]))});
    }
    if (route === '/api/account/tracking' && method === 'PUT') {
      const identity = await user();
      if (!identity) return respond({},401);
      if (input.status === null) await result(client.from('saved_items').delete()
        .eq('user_id',identity.id).eq('opportunity_id',input.id));
      else await result(client.from('saved_items').upsert({user_id:identity.id,opportunity_id:input.id,status:input.status.toLowerCase()},
        {onConflict:'user_id,opportunity_id'}));
      return respond({});
    }
    if (route === '/api/account/reminders') {
      const identity = await user();
      if (!identity) return respond({},401);
      if (method === 'PUT') await result(client.from('profiles').update({reminders_enabled:input.enabled,time_zone:Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'}).eq('id',identity.id));
      const profile = await result(client.from('profiles').select('reminders_enabled').eq('id',identity.id).single());
      if (profile.reminders_enabled) await result(client.rpc('prepare_reminders'));
      const rows = await result(client.from('reminder_outbox').select('send_at,status,opportunities(title,deadline,official_url)')
        .eq('user_id',identity.id).eq('status','pending').order('send_at',{ascending:false}));
      return respond({enabled:profile.reminders_enabled,outbox:rows.filter(row => row.opportunities).map(({opportunities:o}) => ({
        subject:'Deadline reminder: '+o.title,body:'Check the application deadline '+o.deadline+' on '+o.official_url,
      }))});
    }
    if (route === '/api/demo-reports' && method === 'POST') {
      await result(client.from('reports').insert({opportunity_id:input.id,issue_type:input.reason,description:input.description || null}));
      return respond({});
    }
    return respond({},404);
  }

  async function publishedCatalog() {
    const response = await fetch('catalog.json');
    if (!response.ok) return respond({},response.status);
    return respond((await response.json()).filter(row => !row.deadline || Date.parse(row.deadline) > Date.now()));
  }

  async function guestRequest(route,options) {
    if ((options.method || 'GET') !== 'GET') return respond({error:'This feature is not available yet.'},503);
    if (route === '/api/demo-review') return respond({records:[]});
    if (route !== '/api/official-sources') return respond({},404);
    return publishedCatalog();
  }

  async function request(route,options = {}) {
    if (guest) return guestRequest(route,options);
    if (!client) return fetch(route,options);
    if (route.startsWith('/api/intake/') || route === '/api/legal') {
      const {session} = await result(client.auth.getSession());
      return fetch(route,{...options,headers:{...options.headers,...(session ? {Authorization:'Bearer '+session.access_token} : {})}});
    }
    try { return await cloudRequest(route,options); }
    catch (error) {
      console.error('NxtUp data request failed',error.code || error.name);
      if (route === '/api/official-sources' && (options.method || 'GET') === 'GET') return publishedCatalog();
      return respond({},error.code === '42501' ? 403 : 500);
    }
  }

  async function importLocal(entries) {
    const identity = await user();
    if (!identity) throw new Error('Sign in first.');
    const catalog = await result(client.from('opportunities').select('id,slug,category')
      .eq('status','approved').eq('verification','verified'));
    const mapped = new Map();
    const imported = [];
    for (const [id,value] of Object.entries(entries)) {
      const status = String(value).toLowerCase();
      const row = catalog.find(item => [item.id,item.slug].includes(id));
      if (!row || !statuses.has(status)) continue;
      mapped.set(row.id,{user_id:identity.id,opportunity_id:row.id,status});
      imported.push(id);
    }
    if (mapped.size) await result(client.from('saved_items').upsert([...mapped.values()],{
      onConflict:'user_id,opportunity_id',ignoreDuplicates:true,
    }));
    if (mapped.size) await result(client.rpc('prepare_reminders'));
    return imported;
  }

  globalThis.nxtupData = {
    request,guest,cloud:Boolean(client),google:Boolean(config.google),user,
    otp:email => result(client.auth.signInWithOtp({email,options:{emailRedirectTo:new URL('/',location.href).href}})),
    googleSignIn:() => result(client.auth.signInWithOAuth({provider:'google',options:{redirectTo:new URL('/',location.href).href}})),
    importLocal,
    updateOpportunity:(id,values) => result(client.from('opportunities').update(values).eq('id',id).select('id').single()),
    reviewRows:() => result(client.from('opportunities').select('*').order('updated_at',{ascending:false})),
    reports:() => result(client.from('reports').select('id,issue_type,description,listing_reference,status,opportunities(title)').order('created_at',{ascending:false})),
    resolveReport:async id => {
      const identity = await user();
      return result(client.from('reports').update({status:'resolved',resolved_by:identity.id}).eq('id',id).select('id').single());
    },
    importOpportunities:rows => result(client.rpc('import_opportunities',{entries:rows})),
  };
})();
