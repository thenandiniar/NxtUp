const categories = ['Internships','Hackathons','Scholarships','Certifications','Women in tech','Open source','Student benefits','AI tools','Learning resources','Global opportunities','Events','Startup programs'];

function normalize(value) {
  return value.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
}

function https(value, optional = false) {
  if (!value && optional) return null;
  if (typeof value !== 'string' || value.length > 2048) throw Error('Use a valid HTTPS URL.');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) throw Error('Use a valid HTTPS URL.');
  return url.href;
}

function field(value,limit,required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim()))
    throw Error('Check required text fields and length limits.');
  return value.trim();
}

function candidate(input,source,now = Date.now()) {
  const title = field(input.title,180,true);
  const organization = field(input.organization,180,true);
  const name = normalize(title), organizer = normalize(organization);
  if (!name || !organizer) throw Error('Enter a title and organization with letters or numbers.');
  if (!categories.includes(input.category)) throw Error('Choose an existing category.');
  const deadline = input.deadline || null;
  if (deadline && (typeof deadline !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(deadline) ||
    !Number.isFinite(Date.parse(deadline)))) throw Error('Enter a deadline with a time zone.');
  if (deadline && Date.parse(deadline) <= now) return null;
  if (source === 'community' && (Boolean(deadline) === (input.is_evergreen === true)))
    throw Error('Enter a deadline or select Evergreen.');
  const official = https(input.official_url);
  return {
    slug:name+'--'+organizer,title,organization,category:input.category,
    description:title+' is listed by '+organization+'.',
    official_url:official,apply_url:https(input.apply_url,true),
    deadline:deadline ? new Date(deadline).toISOString() : null,
    fee_text:field(input.fee_text,180) || null,is_evergreen:!deadline && input.is_evergreen === true,
    eligibility:{notes:field(input.eligibility?.notes,1500)},
    source,status:'pending',verification:'needs_review',
    metadata:source === 'community' ? {provider:'Community'} : input.metadata || {},
  };
}

async function runIngestion(adapters,save,now = Date.now()) {
  const collected = await Promise.allSettled(adapters.map(adapter => adapter.load()));
  const stats = {queued:0,duplicates:0,expired:0,invalid:0,sources:[]};
  const items = new Map();
  for (const [index,result] of collected.entries()) {
    const report = {provider:adapters[index].name,received:0};
    stats.sources.push(report);
    if (result.status === 'rejected') { report.error = result.reason.message; continue; }
    report.received = result.value.length;
    for (const raw of result.value) {
      try {
        const row = candidate(raw,'feed',now);
        if (!row) stats.expired++;
        else if (items.has(row.slug)) stats.duplicates++;
        else items.set(row.slug,row);
      } catch { stats.invalid++; }
    }
  }
  for (const row of items.values()) {
    const outcome = await save(row);
    stats[outcome]++;
  }
  return stats;
}
module.exports = {categories,candidate,runIngestion,https};
