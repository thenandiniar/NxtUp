function deployment(env = process.env) {
  const port = Number(env.NEXTSTOP_PORT || 4175);
  const site = new URL(env.SITE_URL || 'http://localhost:'+port);
  if (!['http:','https:'].includes(site.protocol) || site.username || site.password) throw Error('Invalid SITE_URL');
  const url = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '';
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || '';
  return {
    port,siteUrl:site.origin,
    cloud:url && anonKey ? {url, key:anonKey} : null,
    browser:{url,anonKey,google:env.NEXTSTOP_GOOGLE_AUTH === 'true'},
  };
}
function localOrigin(request,config) {
  const origin = request.headers.origin;
  const allowed = [config.siteUrl,'http://127.0.0.1:'+config.port,'http://localhost:'+config.port];
  return allowed.includes(origin) ? origin : config.siteUrl;
}
module.exports = {deployment,localOrigin};
