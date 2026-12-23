const {fetchText,rssItems,explicitDeadline} = require('./feeds.cjs');

function parseHackathons(text,provider,feedUrl) {
  const trimmed = text.trim();
  const decoded = trimmed.startsWith('[') || trimmed.startsWith('{') ? JSON.parse(trimmed) : null;
  const entries = decoded ? (Array.isArray(decoded) ? decoded : decoded.events || decoded.items || []) : rssItems(text);
  return entries.slice(0,100).filter(row => row.title && (row.url || row.official_url) && (row.organization || row.organizer))
    .map(row => ({
      title:row.title,organization:row.organization || row.organizer,category:'Hackathons',
      deadline:explicitDeadline(row.submission_deadline || row.deadline),
      official_url:row.official_url || row.url,fee_text:/^free$/i.test(row.fee || row.fee_text || '') ? 'Free' : null,
      is_evergreen:false,metadata:{provider,feed_url:feedUrl},
    }));
}
function adapter(name,url) {
  return {name,load:async () => parseHackathons(await fetchText(url),name,url)};
}
module.exports = {parseHackathons,adapter};
