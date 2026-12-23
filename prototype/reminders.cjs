const day = 24 * 60 * 60 * 1000;
const categories = [
  'Internships','Hackathons','Scholarships','Certifications','Women in tech','Open source',
  'Student benefits','AI tools','Learning resources','Global opportunities','Events','Startup programs',
];
const indiaDate = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});

function refreshOutbox(account, approved = [], now = new Date(), official = []) {
  const messages = (account.reminderOutbox || []).map(message =>
    message.key.startsWith('nxtup:') ? message : {...message,key:'nxtup:'+message.key});
  if (!account.remindersEnabled) return messages;
  const today = indiaDate.format(now);
  const nextWeek = indiaDate.format(new Date(now.getTime()+7*day));
  const sent = new Set(messages.map(message => message.key));
  for (const [id,status] of Object.entries(account.tracking)) {
    if (status === 'Closed' || status === 'Applied') continue;
    const real = official.find(source => source.id === id);
    if (!real && !categories.includes(id)) continue;
    const index = categories.indexOf(id);
    const sampleDeadline = new Date(Date.UTC(2027,0,5 + index*4));
    const listing = id === 'Internships' && approved.find(item =>
      item.url === 'https://internship.aicte-india.org/' && item.verifiedAt &&
      Number.isFinite(Date.parse(item.deadline)) && Date.parse(item.deadline) > now.getTime());
    const deadline = real ? real.reminderDate : indiaDate.format(listing ? new Date(listing.deadline) : sampleDeadline);
    const key = 'nxtup:' + id + ':' + deadline;
    if (deadline < today || deadline > nextWeek || sent.has(key)) continue;
    messages.unshift({key,category:id,deadline,createdAt:now.toISOString(),
      subject:'NxtUp reminder: '+(real?.title || id),
      body:real ? real.title+' has an application deadline on '+deadline+' (India time). Confirm the details at '+real.applicationUrl : 'A saved demo opportunity in '+id+' has a sample deadline on '+deadline+' (India time). Review your saved opportunities in NxtUp.',
    });
    sent.add(key);
  }
  return messages.slice(0,60);
}

module.exports = refreshOutbox;
