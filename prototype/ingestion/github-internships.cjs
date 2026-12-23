const {fetchText,plain} = require('./feeds.cjs');
const {https} = require('./engine.cjs');
const accepted = new Set(['MIT','CC0-1.0']);
const cells = row => row.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(value=>value.trim());
const markup = value => plain(value.replace(/!\[[^\]]*\]\([^)]+\)/g,'')
  .replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/[*_`]/g,''));
const urlIn = value => value?.match(/https:\/\/[^\s)"'<]+/i)?.[0];

function parseTracker(markdown,sourceRepo,license) {
  if (!accepted.has(license)) throw Error('Tracker license must be MIT or CC0-1.0.');
  let header = null;
  let lastOrganization = '';
  const rows = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (!/^\s*\|/.test(line)) { header = null; lastOrganization = ''; continue; }
    const columns = cells(line);
    const names = columns.map(value=>markup(value).toLowerCase());
    const index = pattern => names.findIndex(name=>pattern.test(name));
    if (index(/^(company|organization|employer)$/)>=0 && index(/^(role|position|title)$/)>=0) {
      header = [index(/^(company|organization|employer)$/),index(/^(role|position|title)$/),
        index(/^(location|locations)$/),index(/^(application.*|apply.*|link|links)$/)];
      lastOrganization = '';
      continue;
    }
    if (!header || columns.length <= Math.max(...header) || /^\s*:?-{2,}/.test(columns[0])) continue;
    const [org,role,where,application] = header.map(i=>columns[i] || '');
    const company = markup(org);
    const organization = /^(↳|→|〃)$/.test(company) ? lastOrganization : company;
    if (company && organization) lastOrganization = organization;
    const apply = urlIn(application);
    if (!organization || !markup(role) || !apply || /🔒|closed/i.test(application.replace(/https?:\/\/\S+/g,''))) continue;
    rows.push({title:markup(role),organization,category:'Internships',official_url:apply,apply_url:apply,is_evergreen:false,
      metadata:{provider:'GitHub Tracker',source_repo:sourceRepo,license,locations:markup(where).slice(0,250)}});
    if (rows.length >= 100) break;
  }
  return rows;
}

function adapter(repo) {
  if (!/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(repo)) throw Error('Use an owner/repository GitHub tracker.');
  return {name:'GitHub Tracker',load:async () => {
    const info = JSON.parse(await fetchText('https://api.github.com/repos/'+repo));
    if (!accepted.has(info.license?.spdx_id)) throw Error('Tracker does not declare MIT or CC0-1.0.');
    const ref = encodeURIComponent(info.default_branch);
    const markdown = await fetchText('https://raw.githubusercontent.com/'+repo+'/'+ref+'/README.md');
    const rows = parseTracker(markdown,'https://github.com/'+repo,info.license.spdx_id).slice(0,24);
    const direct = [];
    for (let index=0; index<rows.length; index+=6) {
      const batch = await Promise.all(rows.slice(index,index+6).map(async row => {
        if (new URL(row.apply_url).hostname !== 'go.vansh.nyc') return row;
        try {
          const redirect = await fetch(row.apply_url,{redirect:'manual',signal:AbortSignal.timeout(5000)});
          const destination = redirect.headers.get('location');
          if (redirect.status < 300 || redirect.status >= 400 || !destination) return null;
          const url = https(destination);
          if (new URL(url).hostname === 'go.vansh.nyc') return null;
          return {...row,official_url:url,apply_url:url};
        } catch { return null; }
      }));
      direct.push(...batch.filter(Boolean));
    }
    return direct;
  }};
}
module.exports = {parseTracker,adapter};
