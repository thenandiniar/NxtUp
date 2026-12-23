const {https} = require('./engine.cjs');

async function fetchText(url) {
  const response = await fetch(https(url),{redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{'User-Agent':'NextStop-Opportunity-Syndication/1.0'}});
  if (!response.ok) throw Error('HTTP '+response.status);
  if (!response.body) throw Error('Empty feed response');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 2_000_000) throw Error('Feed exceeded 2 MB');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function plain(text) {
  return (text || '').replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/,'$1')
    .replace(/<[^>]*>/g,'').replace(/&(?:amp|quot|apos|lt|gt|#\d{1,7}|#x[0-9a-f]{1,6});/gi,token => {
      const entity = token.slice(1,-1).toLowerCase();
      const named = {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'};
      if (Object.hasOwn(named,entity)) return named[entity];
      const code = entity[1] === 'x' ? parseInt(entity.slice(2),16) : Number(entity.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }).trim();
}

function rssItems(xml) {
  if (!/<(?:rss|feed|rdf:RDF)(?:\s|>)/i.test(xml) || /<!DOCTYPE|<!ENTITY/i.test(xml))
    throw Error('Expected an RSS or Atom document without XML entities.');
  const items = [];
  for (const match of xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const body = match[2];
    const read = name => plain(body.match(new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>','i'))?.[1]);
    const atomLink = [...body.matchAll(/<link\b([^>]*)>/gi)].map(m=>m[1])
      .find(attrs=>!/\brel=["'](?:self|enclosure)["']/i.test(attrs));
    items.push({
      title:read('title'),url:read('link') || plain(atomLink?.match(/\bhref=["']([^"']+)["']/i)?.[1]),
      organization:read('organization') || read('organizer') || read('agency') || read('agencyName'),
      deadline:read('submissionDeadline') || read('applicationDeadline') || read('deadline'),
      category:read('category'),fee:read('fee'),
    });
    if (items.length >= 100) break;
  }
  return items;
}

function explicitDeadline(value) {
  if (typeof value !== 'string' || !/(?:Z|[+-]\d\d:\d\d|GMT|UTC)$/i.test(value)) return null;
  if (!Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toISOString();
}

module.exports = {fetchText,plain,rssItems,explicitDeadline};
