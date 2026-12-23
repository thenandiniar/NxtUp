const opportunities = [
  ['Internships','Campus research internship','Research and data analysis','AICTE Internship Portal','https://internship.aicte-india.org/','Free'],
  ['Hackathons','Student civic tech hackathon','Design and prototype a community tool','Smart India Hackathon','https://www.sih.gov.in/','Free'],
  ['Scholarships','Undergraduate study grant','Explore financial support for college','National Scholarship Portal','https://scholarships.gov.in/','Free'],
  ['Certifications','Cloud fundamentals certificate','Learn basic cloud concepts','Microsoft Learn','https://learn.microsoft.com/training/','Varies'],
  ['Women in tech','Women in computing mentorship','Career guidance and peer support','AnitaB.org','https://anitab.org/','Free'],
  ['Open source','Open source contributor program','Contribute code or documentation','Google Summer of Code','https://summerofcode.withgoogle.com/','Free'],
  ['Student benefits','Developer tools for students','Explore student software access','GitHub Education','https://education.github.com/','Free'],
  ['AI tools','Get started with AI models','Explore model and dataset tools','Hugging Face','https://huggingface.co/','Varies'],
  ['Learning resources','Python foundations','Build practical programming skills','SWAYAM','https://swayam.gov.in/','Varies'],
  ['Global opportunities','International study exchange','Explore study and training abroad','Erasmus+','https://erasmus-plus.ec.europa.eu/','Varies'],
  ['Events','Student engineering meetup','Meet peers and attend talks','IEEE','https://www.ieee.org/','Varies'],
  ['Startup programs','Student founder program','Explore support for early ideas','Startup India','https://www.startupindia.gov.in/','Free'],
].map(([category,title,description,source,url,cost], index) => ({
  id: category,category,title,description,source,url,cost,deadline:new Date(2027,0,5 + index * 4),
}));

function reviewedOpportunity(state) {
  try {
    const candidate = state?.records?.find(record =>
      record.url === 'https://internship.aicte-india.org/' &&
      record.title === 'Campus research internship' &&
      record.verifiedAt && Number.isFinite(Date.parse(record.verifiedAt)) &&
      Number.isFinite(Date.parse(record.deadline)) && Date.parse(record.deadline) > Date.now()
    );
    if (candidate) return new Date(candidate.deadline);
  } catch {
    return null;
  }
  return null;
}

const published = nxtupData.cloud || nxtupData.guest;
const served = location.protocol !== 'file:';
let visibleOpportunities = published ? [] : opportunities;

function applyReviewState(state) {
  const deadline = reviewedOpportunity(state);
  visibleOpportunities = deadline
    ? opportunities.map(item => item.category === 'Internships' ? {...item,deadline,reviewed:true} : item)
    : published ? [] : opportunities;
  render();
}

async function refreshReviewState() {
  try {
    if (served) {
      const response = await nxtupData.request('/api/demo-review');
      if (!response.ok) throw new Error('Review API unavailable');
      applyReviewState(await response.json());
    } else {
      applyReviewState(JSON.parse(localStorage.getItem('nxtup_demo-review-v1') || 'null'));
    }
  } catch {
    applyReviewState(null);
  }
}

let officialEntries = [];
const officialSection = document.querySelector('#official-opportunities');
const officialCards = document.querySelector('#official-cards');
const officialDate = new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});

const directoryNotice = "NxtUp is an independent discovery directory. We aggregate factual program details and link directly to official sources. We are not affiliated with program organizers unless explicitly noted. Always verify deadlines and eligibility on official portals.";
const query = document.querySelector('#query');
const category = document.querySelector('#category');
const view = document.querySelector('#view');
const cost = document.querySelector('#cost');
const results = document.querySelector('#results');
const count = document.querySelector('#count');
const theme = document.querySelector('#theme');
const dateFormat = new Intl.DateTimeFormat('en-IN',{dateStyle:'medium'});
for (const name of opportunities.map(item => item.category).sort()) {
  category.add(new Option(name, name));
}

const degree = document.querySelector('#degree');
const cgpa = document.querySelector('#cgpa');
const academicYear = document.querySelector('#academic-year');
const branch = document.querySelector('#branch');
const sampleRequirements = {
  Internships: [{label:'BTech or BSc degree', input:degree, meets:value => ['BTech','BSc'].includes(value)}],
  Scholarships: [{label:'CGPA of at least 7 out of 10', input:cgpa, meets:value => Number(value) >= 7}],
  Hackathons: [{label:'Second academic year or later', input:academicYear, meets:value => Number(value) >= 2}],
  Certifications: [{label:'Computing or other engineering branch', input:branch, meets:value => ['computing','engineering'].includes(value)}],
  'Open source': [{label:'Second academic year or later', input:academicYear, meets:value => Number(value) >= 2}],
  'Global opportunities': [
    {label:'Second academic year or later', input:academicYear, meets:value => Number(value) >= 2},
    {label:'CGPA of at least 7.5 out of 10', input:cgpa, meets:value => Number(value) >= 7.5},
  ],
};

function eligibilityDetails(categoryName) {
  const requirements = sampleRequirements[categoryName];
  if (!requirements) return '<p>No eligibility requirements listed for this sample.</p>';
  const checks = requirements.map(({label,input,meets}) => {
    const outcome = !input.value || !input.validity.valid
      ? 'More information needed'
      : meets(input.value) ? 'Meets requirement' : 'Does not meet requirement';
    return '<li>' + label + ' · ' + outcome + '</li>';
  });
  return '<details><summary>Sample eligibility</summary><ul>' + checks.join('') + '</ul></details>';
}

const savedOnly = document.querySelector('#saved-only');
const trackingMessage = document.querySelector('#tracking-message');
const trackingKey = 'nxtup_applications-v1';
const statuses = ['Interested','Preparing','Applied','Closed'];
let tracking = {};

try {
  const stored = JSON.parse(localStorage.getItem(trackingKey) || '{}');
  tracking = Object.fromEntries(Object.entries(stored || {}).filter(([,status]) => statuses.includes(status)));
} catch {
  trackingMessage.textContent = 'Saved opportunities are unavailable in this browser.';
}

const reminders = document.querySelector('#deadline-reminders');

function calendarDate(date) {
  return [String(date.getFullYear()), String(date.getMonth() + 1).padStart(2,'0'),
    String(date.getDate()).padStart(2,'0')].join('');
}

function officialCalendarFile(entry) {
  const dateOnly = (entry.slug || entry.id) === 'pm-usp-csss-2026';
  const stamp = date => date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  const eventTime = dateOnly
    ? ['DTSTART;VALUE=DATE:' + entry.reminderDate.replaceAll('-',''),
      'DTEND;VALUE=DATE:' + new Date(Date.parse(entry.reminderDate) + 86400000).toISOString().slice(0,10).replaceAll('-','')]
    : ['DTSTART:' + stamp(new Date(entry.deadline)),'DURATION:PT15M'];
  const escape = value => value.replaceAll('\\','\\\\').replaceAll('\n','\\n').replaceAll(';','\\;').replaceAll(',','\\,');
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//NxtUp//Opportunity Tracker//EN','BEGIN:VEVENT',
    'UID:' + entry.id + '-deadline@nxtup.local','DTSTAMP:' + stamp(new Date()),
    ...eventTime,'SUMMARY:' + escape(entry.title + ' application deadline'),'URL:' + entry.applicationUrl,
    'BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:-P1D','DESCRIPTION:Application deadline tomorrow','END:VALARM',
    'END:VEVENT','END:VCALENDAR',''].join('\r\n');
}

function downloadCalendar(content,name) {
  const url = URL.createObjectURL(new Blob([content],{type:'text/calendar;charset=utf-8'}));
  const download = document.createElement('a');
  download.href = url;
  download.download = name;
  download.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}

function calendarFile(item) {
  const end = new Date(item.deadline);
  end.setDate(end.getDate() + 1);
  const stamp = new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  const id = item.id.toLowerCase().replace(/[^a-z0-9]+/g,'-');
  return [
    'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//NxtUp//Opportunity Tracker//EN',
    'BEGIN:VEVENT','UID:demo-' + id + '-' + calendarDate(item.deadline) + '@nxtup.local',
    'DTSTAMP:' + stamp,'DTSTART;VALUE=DATE:' + calendarDate(item.deadline),
    'DTEND;VALUE=DATE:' + calendarDate(end),'SUMMARY:Demo deadline - ' + item.title,
    'URL:' + item.url,'BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:-P1D',
    'DESCRIPTION:Sample deadline tomorrow','END:VALARM','END:VEVENT','END:VCALENDAR','',
  ].join('\r\n');
}

function renderReminders() {
  const today = new Date();
  today.setHours(0,0,0,0);
  const through = new Date(today);
  through.setDate(today.getDate() + 7);
  const due = visibleOpportunities.filter(item => tracking[item.id] && tracking[item.id] !== 'Closed' &&
    item.deadline >= today && item.deadline <= through);
  reminders.replaceChildren();
  if (!due.length) return;
  const heading = document.createElement('h2');
  heading.textContent = 'Saved deadlines in the next seven days';
  const list = document.createElement('ul');
  for (const item of due) {
    const row = document.createElement('li');
    row.textContent = item.title + ' · ' + dateFormat.format(item.deadline);
    list.append(row);
  }
  reminders.append(heading,list);
}

function trackingControls(item) {
  const status = tracking[item.id];
  const button = '<button type="button" data-save="' + item.id + '">' + (status ? 'Remove saved opportunity' : 'Save opportunity') + '</button>';
  if (!status) return button;
  const options = statuses.map(value => '<option' + (value === status ? ' selected' : '') + '>' + value + '</option>').join('');
  return '<label>Application status<select data-status="' + item.id + '">' + options + '</select></label>' + button + ' <button type="button" data-calendar="' + item.id + '">Download calendar event</button>';
}

let signedIn = false;
let trackingWrites = Promise.resolve();
const accountForm = document.querySelector('#account-form');
const logout = document.querySelector('#logout');
const accountMessage = document.querySelector('#account-message');

async function accountRequest(route,method='GET',data) {
  const options = method === 'GET' ? {} : {
    method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(data || {}),
  };
  const response = await nxtupData.request('/api/account' + route,options);
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

const reminderSettings = document.querySelector('#reminder-settings');
const reminderToggle = document.querySelector('#reminders-enabled');
const refreshOutboxButton = document.querySelector('#refresh-outbox');
const outbox = document.querySelector('#reminder-outbox');
const outboxStatus = document.querySelector('#outbox-status');
let reminderRequest = 0;

async function updateOutbox(enabled) {
  const current = ++reminderRequest;
  reminderToggle.disabled = true;
  refreshOutboxButton.disabled = true;
  try {
    const state = enabled === undefined
      ? await accountRequest('/reminders')
      : await accountRequest('/reminders','PUT',{enabled});
    if (current !== reminderRequest || !signedIn) return;
    reminderToggle.checked = state.enabled;
    outbox.replaceChildren();
    for (const message of state.outbox) {
      const row = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = message.subject;
      const body = document.createElement('p');
      body.textContent = message.body;
      row.append(title,body);
      outbox.append(row);
    }
    outboxStatus.textContent = state.outbox.length
      ? state.outbox.length + (nxtupData.cloud ? ' pending reminders.' : ' prepared demo reminders.')
      : 'No prepared reminders.';
  } catch {
    if (current === reminderRequest) outboxStatus.textContent = 'Could not load reminder settings.';
  } finally {
    if (current === reminderRequest) {
      reminderToggle.disabled = false;
      refreshOutboxButton.disabled = false;
    }
  }
}

reminderToggle.addEventListener('change',() => updateOutbox(reminderToggle.checked));
refreshOutboxButton.addEventListener('click',() => updateOutbox());

async function updateReviewLink() {
  const link = document.querySelector('#review-link');
  link.hidden = true;
  if (!signedIn) return;
  const response = await nxtupData.request('/api/reviewer');
  if (!response.ok || !(await response.json()).active || !signedIn) return;
  link.textContent = 'Review';
  link.hidden = false;
}

// Guest saves use slugs; database records use their own ids.
function adoptGuestSaves() {
  if (!nxtupData.cloud || signedIn) return;
  let changed = false;
  for (const entry of officialEntries) {
    if (!entry.slug || entry.slug === entry.id || !tracking[entry.slug]) continue;
    tracking[entry.id] ||= tracking[entry.slug];
    delete tracking[entry.slug];
    changed = true;
  }
  if (changed) try { localStorage.setItem(trackingKey,JSON.stringify(tracking)); } catch {}
}

function showAccount(account) {
  signedIn = Boolean(account.name);
  tracking = signedIn ? account.tracking : JSON.parse(localStorage.getItem(trackingKey) || '{}');
  accountForm.hidden = signedIn || nxtupData.cloud;
  cloudAuth.hidden = !nxtupData.cloud || signedIn;
  importButton.hidden = !nxtupData.cloud || !signedIn || !localTrackingSources().length;
  logout.hidden = !signedIn;
  reminderSettings.hidden = !signedIn;
  if (nxtupData.cloud) updateReviewLink();
  if (signedIn) updateOutbox();
  else { reminderRequest++; outbox.replaceChildren(); }
  adoptGuestSaves();
  accountMessage.textContent = signedIn ? 'Signed in as ' + account.name : nxtupData.cloud ? 'Use an email link to sign in or recover access.' : 'Use a fictitious username and demo passphrase.';
  render();
}

const cloudAuth = document.querySelector('#cloud-auth');
const googleAuth = document.querySelector('#google-auth');
const importButton = document.querySelector('#import-local');

function localTrackingSources() {
  return Object.keys(localStorage).filter(key => key === trackingKey).flatMap(key => {
    try {
      const entries = JSON.parse(localStorage.getItem(key) || '{}');
      return entries && typeof entries === 'object' && Object.keys(entries).length ? [{key,entries}] : [];
    } catch { return []; }
  });
}

if (nxtupData.cloud) {
  document.querySelector('#catalog-mode').textContent = 'Verified opportunities with official links.';
  document.querySelector('#account-heading').textContent = 'Student account';
  document.querySelector('#review-link').hidden = true;
  document.querySelector('#eligibility-panel summary').textContent = 'Check eligibility';
  document.querySelector('#eligibility-panel p').textContent = 'These optional values stay on this page. They apply to listings with published requirements.';
  document.querySelector('#reminders-label').textContent = 'Email me about saved deadlines';
  document.querySelector('#reminders-description').textContent = 'Receive one email per eligible saved deadline when delivery is enabled. Change this preference at any time.';
  accountForm.hidden = true;
  cloudAuth.hidden = false;
  googleAuth.hidden = !nxtupData.google;
  cloudAuth.addEventListener('submit',async event => {
    event.preventDefault();
    const button = cloudAuth.querySelector('[type=submit]');
    button.disabled = true;
    try {
      await nxtupData.otp(cloudAuth.elements.email.value.trim());
      accountMessage.textContent = 'Check your email for the sign-in link.';
    } catch {
      accountMessage.textContent = 'Could not send a sign-in link. You can keep saving opportunities in this browser and try again later.';
    } finally { button.disabled = false; }
  });
  googleAuth.addEventListener('click',async () => {
    try { await nxtupData.googleSignIn(); }
    catch { accountMessage.textContent = 'Google sign-in is unavailable. Try an email link.'; }
  });
  importButton.addEventListener('click',async () => {
    importButton.disabled = true;
    try {
      const sources = localTrackingSources();
      const imported = await nxtupData.importLocal(Object.assign({},...sources.map(source => source.entries)));
      for (const {key,entries} of sources) {
        for (const id of imported) delete entries[id];
        if (Object.keys(entries).length) localStorage.setItem(key,JSON.stringify(entries));
        else localStorage.removeItem(key);
      }
      showAccount(await accountRequest(''));
      const remaining = localTrackingSources().length;
      accountMessage.textContent = imported.length + ' saved records imported.' +
        (remaining ? ' Unmatched demo entries remain on this browser.' : '');
    } catch { accountMessage.textContent = 'Import failed. Your local entries are still available.'; }
    finally { importButton.disabled = false; }
  });
}

if (nxtupData.guest) {
  document.querySelector('#catalog-mode').textContent = 'Verified opportunities with official links. Saved items stay in this browser.';
  for (const selector of ['#review-link','#community-open','#eligibility-panel','#cost-filter','.sidebar']) document.querySelector(selector).hidden = true;
  document.querySelector('.workspace-grid').style.gridTemplateColumns = 'minmax(0,1fr)';
}

if (served && !nxtupData.guest) {
  document.querySelector('#account-panel').hidden = false;
  accountRequest('').then(showAccount).catch(() => {
    accountMessage.textContent = 'Local account service is unavailable. Guest tracking still works.';
  });
  accountForm.addEventListener('submit',async event => {
    event.preventDefault();
    const values = new FormData(accountForm);
    const action = event.submitter?.value || 'login';
    for (const button of accountForm.querySelectorAll('button')) button.disabled = true;
    try {
      showAccount(await accountRequest('/' + action,'POST',{
        name:values.get('name'),password:values.get('password'),
      }));
      accountForm.reset();
      logout.focus();
    } catch (error) {
      accountMessage.textContent = error.message === '409' ? 'That demo username already exists.' :
        'Sign-in or account creation failed. Check the details and try again.';
    } finally {
      for (const button of accountForm.querySelectorAll('button')) button.disabled = false;
    }
  });
  logout.addEventListener('click',async () => {
    try {
      await trackingWrites;
      await accountRequest('/logout','POST');
      showAccount({name:null});
      accountForm.elements.name.focus();
    } catch {
      accountMessage.textContent = 'Sign-out could not be completed.';
    }
  });
}

function updateTracking(id, status) {
  if (status) tracking[id] = status;
  else delete tracking[id];
  if (signedIn) {
    trackingWrites = trackingWrites.catch(() => {}).then(async () => {
      await accountRequest('/tracking','PUT',{id,status});
      trackingMessage.textContent = 'Application tracking synced.';
      updateOutbox();
    });
    trackingWrites.catch(() => { trackingMessage.textContent = 'Sync failed. Reload to restore the saved account state.'; });
    return;
  }
  try {
    localStorage.setItem(trackingKey,JSON.stringify(tracking));
    trackingMessage.textContent = status ? 'Application tracking updated.' : 'Opportunity removed from saved items.';
  } catch {
    trackingMessage.textContent = 'Changes are available until this page is closed.';
  }
}

savedOnly.addEventListener('change',render);
const workspaceBody = document.querySelector('.workspace-body');
workspaceBody.addEventListener('click',event => {
  const officialId = event.target.dataset.officialCalendar;
  if (officialId) {
    const official = officialEntries.find(entry => entry.id === officialId && entry.reminderDate);
    if (official) downloadCalendar(officialCalendarFile(official),'nxtup-' + official.id + '.ics');
    return;
  }
  const calendarId = event.target.dataset.calendar;
  if (calendarId) {
    const item = visibleOpportunities.find(entry => entry.id === calendarId);
    if (!item) return;
    downloadCalendar(calendarFile(item),'nxtup-demo-deadline.ics');
    return;
  }
  const id = event.target.dataset.save;
  if (!id) return;
  updateTracking(id,tracking[id] ? null : 'Interested');
  render();
  (Array.from(workspaceBody.querySelectorAll('[data-save]')).find(button => button.dataset.save === id) || savedOnly).focus();
});
workspaceBody.addEventListener('change',event => {
  const id = event.target.dataset.status;
  if (id && statuses.includes(event.target.value)) {
    updateTracking(id,event.target.value);
    renderReminders();
  }
});

function render() {
  renderReminders();
  const officialCount = renderOfficialOpportunities();
  const term = query.value.trim().toLowerCase();
  const matches = visibleOpportunities.filter(item =>
    (!savedOnly.checked || tracking[item.id]) &&
    (!category.value || item.category === category.value) &&
    (!cost.value || item.cost === cost.value) &&
    [item.category,item.title,item.description,item.source].join(' ').toLowerCase().includes(term)
  );
  count.textContent = published ? (officialCount ? officialCount + ' verified opportunities' : 'No opportunities match these filters.') : matches.length ? matches.length + ' sample opportunities' : officialCount ? 'No sample listings match.' : 'No matches. Try another search or filter.';
  results.className = view.value;
  results.innerHTML = matches.map(item => {
    const cover = view.value === 'cards' ? '<div class="cover cover-' + (opportunities.findIndex(entry => entry.id === item.id) % 3) + '" aria-hidden="true"><span>' + item.category + '</span></div>' : '';
    const date = dateFormat.format(item.deadline);
    const details = '<small>' + item.category + ' · ' + (item.reviewed ? 'Demo approved in review' : 'Demo') + '</small><h2>' + item.title + '</h2><p>' + item.description + '</p><p>' + item.cost + ' · Sample deadline ' + date + '</p>';
    return '<article>' + cover + (view.value === 'calendar' ? '<strong>' + date + '</strong>' : '') + details +
      '<details><summary>Source details</summary><p>' + directoryNotice + '</p><p>Program website · ' + item.source + '</p><a href="' + item.url + '">Visit official website</a></details>' + eligibilityDetails(item.category) + trackingControls(item) + '<details><summary>Report a listing issue</summary><form data-report="' + item.id + '"><label>Reason<select required name="reason"><option value="">Choose a reason</option><option>Incorrect details</option><option>Suspicious listing</option><option>Broken official link</option></select></label><button type="submit">Submit demo report</button></form></details></article>';
  }).join('');
}

function setTheme(dark) {
  document.documentElement.classList.toggle('dark',dark);
  theme.setAttribute('aria-pressed',String(dark));
}
setTheme(matchMedia('(prefers-color-scheme: dark)').matches);
theme.addEventListener('click',() => setTheme(!document.documentElement.classList.contains('dark')));
query.addEventListener('input',render);
for (const field of [degree,cgpa,academicYear,branch]) field.addEventListener('input',render);
for (const filter of [category,view,cost]) filter.addEventListener('change',render);
render();
refreshReviewState();
window.addEventListener('pageshow',refreshReviewState);
const discovery = document.querySelector('#discovery');
document.querySelector('[data-discovery]').addEventListener('click',event => {
  event.preventDefault();
  discovery.focus({preventScroll:true});
  discovery.scrollIntoView({block:'start'});
});
workspaceBody.addEventListener('submit',async event => {
  const form = event.target;
  if (!form.dataset.report) return;
  event.preventDefault();
  const reason = new FormData(form).get('reason');
  if (!reason) return;
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const response = await nxtupData.request('/api/demo-reports',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id:form.dataset.report,reason}),
    });
    if (!response.ok) throw new Error('Report failed');
    form.reset();
    trackingMessage.textContent = nxtupData.cloud ? 'Report sent to the review queue.' : 'Demo report sent to the review queue.';
  } catch {
    trackingMessage.textContent = 'Could not submit the report. Try again from the running preview.';
  } finally {
    button.disabled = false;
  }
});

function renderOfficialOpportunities() {
  const term = query.value.trim().toLowerCase();
  const entries = officialEntries.filter(entry =>
    (!savedOnly.checked || tracking[entry.id]) &&
    (!category.value || entry.category === category.value) &&
    (!cost.value || (cost.value === 'Free' ? /^free$/i.test(entry.fee || '') : !/^free$/i.test(entry.fee || ''))) &&
    [entry.title,entry.category,entry.description,entry.eligibility].join(' ').toLowerCase().includes(term)
  );
  officialSection.hidden = !entries.length;
  officialCards.className = view.value;
  officialCards.replaceChildren();
  for (const entry of entries) {
    const card = document.createElement('article');
    const heading = document.createElement('h3');
    heading.textContent = entry.title;
    const categoryLabel = document.createElement('small');
    categoryLabel.textContent = entry.category;
    const details = document.createElement('p');
    details.textContent = entry.description + ' ' + entry.eligibility;
    const dates = document.createElement('p');
    const hasOpening = entry.opens && Number.isFinite(Date.parse(entry.opens));
    const hasDeadline = entry.deadline && Number.isFinite(Date.parse(entry.deadline));
    dates.textContent = entry.timing || (hasDeadline
      ? (hasOpening ? 'Applications: ' + officialDate.format(new Date(entry.opens)) + ' to ' : 'Application deadline: ') +
        officialDate.format(new Date(entry.deadline)) + ' IST.'
      : 'See the official website for availability.');
    card.append(categoryLabel,heading,details,dates);
    const eligibility = officialEligibility(entry);
    if (eligibility) card.append(eligibility);
    const links = new Map();
    for (const [label,url] of [['Official website',entry.applicationUrl],['Official dates',entry.timelineUrl],['Eligibility and terms',entry.eligibilityUrl]]) {
      if (url && !links.has(url)) links.set(url,label);
    }
    for (const [url,label] of links) {
      const link = document.createElement('a');
      link.textContent = label;
      link.href = url;
      card.append(link);
    }
    const controls = document.createElement('div');
    const saved = tracking[entry.id];
    if (saved) {
      const label = document.createElement('label');
      label.textContent = 'Application status';
      const select = document.createElement('select');
      select.dataset.status = entry.id;
      for (const value of statuses) select.add(new Option(value,value,false,value === saved));
      label.append(select);
      controls.append(label);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.save = entry.id;
    button.textContent = saved ? 'Remove saved opportunity' : 'Save opportunity';
    controls.append(button);
    if (saved && entry.reminderDate) {
      const calendar = document.createElement('button');
      calendar.type = 'button';
      calendar.dataset.officialCalendar = entry.id;
      calendar.textContent = 'Download deadline';
      controls.append(' ',calendar);
    }
    const sourceNotice = document.createElement('details');
    const sourceSummary = document.createElement('summary');
    sourceSummary.textContent = 'Directory disclaimer';
    const sourceText = document.createElement('p');
    sourceText.textContent = directoryNotice;
    sourceNotice.append(sourceSummary,sourceText);
    card.append(sourceNotice,controls);
    if (nxtupData.cloud) card.append(buildOfficialReport(entry));
    officialCards.append(card);
  }
  return entries.length;
}

async function loadOfficialOpportunities() {
  if (!served) return;
  try {
    const response = await nxtupData.request('/api/official-sources');
    if (!response.ok) throw new Error('Official sources unavailable');
    officialEntries = (await response.json()).filter(entry => entry.verifiedAt);
    if (!published) {
      const intake = await nxtupData.request('/api/intake/catalog');
      if (intake.ok) officialEntries.push(...await intake.json());
    }
    adoptGuestSaves();
    render();
  } catch {
    officialEntries = [];
    render();
  }
}

loadOfficialOpportunities();
window.addEventListener('pageshow',loadOfficialOpportunities);
function officialEligibility(entry) {
  const rules = entry.requirements || {};
  const conditions = [
    [rules.degree,degree,'Degree'],
    [rules.branch,branch,'Branch'],
    [rules.year,academicYear,'Academic year'],
  ].filter(([values]) => Array.isArray(values) && values.length)
    .map(([values,input,label]) => [input,label+': '+values.join(', '),value=>values.map(String).includes(value)]);
  if (typeof rules.min_cgpa === 'number') {
    conditions.push([cgpa,'Minimum CGPA: '+rules.min_cgpa,value=>Number(value)>=rules.min_cgpa]);
  }
  if (!conditions.length) return null;
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Check eligibility';
  const list = document.createElement('ul');
  for (const [input,label,matches] of conditions) {
    const row = document.createElement('li');
    const outcome = !input.value || !input.validity.valid ? 'More information needed' :
      matches(input.value) ? 'Meets requirement' : 'Does not meet requirement';
    row.textContent = label+' · '+outcome;
    list.append(row);
  }
  details.append(summary,list);
  return details;
}

function buildOfficialReport(entry) {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Report a listing issue';
  const form = document.createElement('form');
  form.dataset.report = entry.id;
  const label = document.createElement('label');
  label.textContent = 'Reason';
  const select = document.createElement('select');
  select.name = 'reason';
  select.required = true;
  select.add(new Option('Choose a reason',''));
  for (const reason of ['Incorrect details','Suspicious listing','Broken official link']) select.add(new Option(reason,reason));
  label.append(select);
  const button = document.createElement('button');
  button.type = 'submit';
  button.textContent = 'Submit report';
  form.append(label,button);
  details.append(summary,form);
  return details;
}
