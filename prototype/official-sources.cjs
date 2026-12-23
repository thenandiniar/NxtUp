const fs = require('node:fs');
const path = require('node:path');

const catalogPath = path.join(__dirname,'.reviewed-official-sources.json');
const curatedSources = require('./curated-sources.json').map(source => source.id === 'pm-usp-csss-2026' ? {...source,reminderDate:'2026-12-31'} : source);
const sources = [{
  id:'gsoc-2027',
  version:'2027-03-30T18:00:00Z',
  title:'Google Summer of Code 2027',
  category:'Open source',
  description:'Online mentorship for students and people new to open source.',
  eligibility:'Applicants must be at least 18 at registration and meet the program’s contributor requirements.',
  opens:'2027-03-15T18:00:00Z',
  reminderDate:'2027-03-30',
  deadline:'2027-03-30T18:00:00Z',
  applicationUrl:'https://summerofcode.withgoogle.com/',
  timelineUrl:'https://developers.google.com/open-source/gsoc/timeline',
  eligibilityUrl:'https://developers.google.com/open-source/gsoc/faq#eligibility',
}, ...curatedSources];

function isActive(source,now) {
  return !source.deadline || Date.parse(source.deadline) > now;
}

function loadApprovals() {
  try { return JSON.parse(fs.readFileSync(catalogPath,'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return Object.fromEntries(sources.map(source => [source.id,{
      version:source.version,verifiedAt:'2026-12-22T00:00:00Z',
    }]));
    throw error;
  }
}

function officialSources(origin,isReviewer) {
  return async (request,response) => {
    const reply = (status,body) => response.writeHead(status,{
      'Content-Type':'application/json','Cache-Control':'no-store',
    }).end(JSON.stringify(body));
    try {
      const approvals = loadApprovals();
      const now = Date.now();
      if (request.method === 'GET') {
        const reviewer = isReviewer(request);
        const entries = sources.filter(source => isActive(source,now)).map(source => ({
          ...source,verifiedAt:approvals[source.id]?.version === source.version ? approvals[source.id].verifiedAt : null,
        }));
        return reply(200,reviewer ? entries : entries.filter(source => source.verifiedAt));
      }
      if (request.method !== 'POST' || !isReviewer(request) || request.headers.origin !== origin ||
          request.headers['content-type'] !== 'application/json') return reply(403,{});
      let body = '';
      for await (const chunk of request) {
        body += chunk.toString('utf8');
        if (body.length > 2048) return reply(413,{});
      }
      let input;
      try { input = JSON.parse(body); }
      catch { return reply(400,{}); }
      const source = sources.find(entry => entry.id === input?.id && entry.version === input.version);
      if (!source || !isActive(source,now) || !['approve','withdraw'].includes(input.action)) return reply(400,{});
      if (input.action === 'approve') approvals[source.id] = {version:source.version,verifiedAt:new Date(now).toISOString()};
      else delete approvals[source.id];
      fs.writeFileSync(catalogPath+'.tmp',JSON.stringify(approvals),'utf8');
      fs.renameSync(catalogPath+'.tmp',catalogPath);
      return reply(200,{});
    } catch { return reply(500,{}); }
  };
}

module.exports = officialSources;


module.exports.sourceIds = new Set(sources.map(source => source.id));
module.exports.publicCatalog = () => {
  const approvals = loadApprovals();
  return sources.filter(source => approvals[source.id]?.version === source.version)
    .map(source => ({...source,verifiedAt:approvals[source.id].verifiedAt}));
};
module.exports.approvedReminderSources = function approvedReminderSources(now = Date.now()) {
  const approvals = loadApprovals();
  return sources.filter(source => source.reminderDate && isActive(source,now) &&
    approvals[source.id]?.version === source.version && approvals[source.id]?.verifiedAt);
};
