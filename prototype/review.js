const feeds = demoFeeds();
const listings = new Map();
const deadlineFormat = new Intl.DateTimeFormat('en-IN',{
  dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata',
});
const importButton = document.querySelector('#import');
const status = document.querySelector('#status');
let batch = 0;
let history = [];
let lastCollection = null;

function logReview(action,title) {
  history = [{action,title,at:new Date().toISOString()},...history].slice(0,20);
}

const reviewKey = 'nextstop-demo-review-v1';
const allowedSources = new Set(feeds.flat().map(record => record.url));

async function restoreReview() {
  try {
        let saved = JSON.parse(localStorage.getItem(reviewKey) || 'null');
    if (location.protocol === 'http:') {
      const response = await nextstopData.request('/api/demo-review');
      if (!response.ok) throw new Error('Review read failed');
      const persisted = await response.json();
      saved = persisted;
    }
    if (!saved || !Array.isArray(saved.records)) return;
    lastCollection = saved.lastCollection || null;
    if (Array.isArray(saved.history)) history = saved.history.slice(0,20);
    if (Number.isInteger(saved.batch) && saved.batch >= 0) batch = saved.batch;
    for (const record of saved.records) {
      if (!record || !allowedSources.has(record.url) || !Number.isFinite(Date.parse(record.deadline))) continue;
      const retrievedAt = new Date(record.retrievedAt);
      const verifiedAt = record.verifiedAt ? new Date(record.verifiedAt) : null;
      if (!Number.isFinite(retrievedAt.getTime()) || (verifiedAt && !Number.isFinite(verifiedAt.getTime()))) continue;
      if (!isExpired(record)) listings.set(record.url,{...record,retrievedAt,verifiedAt});
    }
  } catch {
    status.textContent = 'Previous demo review state could not be restored.';
  }
}

let writes = Promise.resolve();

async function writeReview(state) {
  const response = await nextstopData.request('/api/demo-review',{
    method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(state),
  });
  if (!response.ok) throw new Error('Review write failed');
}

function saveReview() {
  const state = {batch,records:[...listings.values()],history,lastCollection};
  if (location.protocol === 'http:') {
    writes = writes.catch(() => {}).then(() => writeReview(state));
    writes.catch(() => { status.textContent += ' Server storage unavailable. Check this browser for your saved review.'; });
  }
  try {
    localStorage.setItem(reviewKey,JSON.stringify({batch,records:[...listings.values()],history,lastCollection}));
  } catch {
    status.textContent += ' Changes are available until this page is closed.';
  }
}

function isExpired(record, now = Date.now()) {
  return Date.parse(record.deadline) <= now;
}

function ingest(records) {
  let added = 0;
  let duplicates = 0;
  let expired = 0;
  for (const record of records) {
    if (isExpired(record)) {
      expired++;
      continue;
    }
    const prior = listings.get(record.url);
    if (prior && ['title','eligibility','fee','deadline'].every(field => prior[field] === record[field])) {
      duplicates++;
      continue;
    }
    listings.set(record.url,{...record, retrievedAt:new Date(), verifiedAt:null});
    added++;
  }
  return {added,duplicates,expired};
}

function render() {
  document.querySelector('#collection-status').textContent = lastCollection ? 'Last collection: ' + deadlineFormat.format(new Date(lastCollection.at)) + ' IST · ' + lastCollection.summary : 'No collections recorded.';
  const pending = document.querySelector('#pending');
  const approved = document.querySelector('#approved');
  pending.replaceChildren();
  approved.replaceChildren();
  for (const listing of listings.values()) {
    if (isExpired(listing)) continue;
    const card = document.createElement('article');
    const title = document.createElement('h3');
    const source = document.createElement('a');
    const details = document.createElement('p');
    title.textContent = listing.title;
    source.href = listing.url;
    source.textContent = 'Open official source';
    details.textContent = [listing.eligibility, listing.fee,
      'Deadline ' + deadlineFormat.format(new Date(listing.deadline)) + ' IST',
      'Retrieved ' + deadlineFormat.format(listing.retrievedAt) + ' IST',
    ].join(' · ');
    card.append(title,details,source);
    const edit = document.createElement('form');
    const editLabel = document.createElement('label');
    const fee = document.createElement('select');
    editLabel.textContent = 'Demo fee ';
    for (const value of ['Free','Varies']) fee.add(new Option(value,value));
    fee.value = listing.fee;
    editLabel.append(fee);
    const editButton = document.createElement('button');
    editButton.textContent = 'Save fee for review';
    edit.append(editLabel,editButton);
    edit.addEventListener('submit',event => {
      event.preventDefault();
      if (listing.fee === fee.value) return;
      listing.fee = fee.value;
      listing.verifiedAt = null;
      logReview('Fee changed',listing.title);
      status.textContent = 'Fee changed. The demo listing needs re-review.';
      saveReview();
      render();
      importButton.focus();
    });
    card.append(edit);
    if (listing.verifiedAt) {
      const verified = document.createElement('p');
      verified.textContent = 'Approved ' + deadlineFormat.format(listing.verifiedAt) + ' IST';
      card.append(verified);
      approved.append(card);
    } else {
      const controls = document.createElement('p');
      const approve = document.createElement('button');
      approve.type = 'button';
      approve.textContent = 'Approve demo listing';
      approve.addEventListener('click',() => {
        if (!isExpired(listing)) {
          listing.verifiedAt = new Date();
          logReview('Approved',listing.title);
          status.textContent = listing.title + ' approved in this preview.';
          saveReview();
        }
        render();
        importButton.focus();
      });
      controls.append(approve);
      card.append(controls);
      pending.append(card);
    }
  }
  const historyList = document.querySelector('#history');
  historyList.replaceChildren();
  for (const event of history) {
    const row = document.createElement('li');
    row.textContent = event.action + ' · ' + event.title + ' · ' + deadlineFormat.format(new Date(event.at)) + ' IST';
    historyList.append(row);
  }
  if (!pending.childElementCount) pending.textContent = 'No listings awaiting review.';
  if (!approved.childElementCount) approved.textContent = 'No approved listings.';
}

importButton.addEventListener('click',() => {
  const result = ingest(feeds[batch % feeds.length]);
  batch++;
  const summary = result.added + ' queued, ' + result.duplicates + ' duplicates, ' + result.expired + ' expired';
  lastCollection = {at:new Date().toISOString(),summary};
  logReview('Feed imported',summary);
  status.textContent = result.added + ' queued, ' + result.duplicates + ' duplicates, ' + result.expired + ' expired.';
  saveReview();
  render();
});
const reports = document.querySelector('#reports');
const reportsStatus = document.querySelector('#reports-status');
const refreshReports = document.querySelector('#refresh-reports');

async function showReports() {
  refreshReports.disabled = true;
  try {
    const response = await nextstopData.request('/api/demo-reports',{cache:'no-store'});
    if (!response.ok) throw new Error('Reports unavailable');
    const entries = await response.json();
    reports.replaceChildren();
    for (const entry of entries) {
      const item = document.createElement('li');
      item.textContent = (entry.listing_reference || entry.id) + ' · ' + entry.reason + '' + (entry.description ? ' · ' + entry.description : '') + ' · ' + entry.count +
                (entry.count === 1 ? ' report' : ' reports') + (entry.resolvedAt ? ' · Resolved' : ' · Open');
      if (!entry.resolvedAt) {
        const resolve = document.createElement('button');
        resolve.type = 'button';
        resolve.textContent = 'Mark resolved';
        resolve.setAttribute('aria-label','Mark resolved: ' + entry.id + ', ' + entry.reason);
        resolve.addEventListener('click',async () => {
          resolve.disabled = true;
          try {
            const reply = await nextstopData.request('/api/demo-reports',{
              method:'PATCH',headers:{'Content-Type':'application/json'},
              body:JSON.stringify({id:entry.id,reason:entry.reason}),
            });
            if (!reply.ok) throw new Error('Resolution failed');
            await Promise.all([showReports(),showOfficialSources()]);
            refreshReports.focus();
            reportsStatus.textContent = 'Listing report resolved.';
          } catch {
            reportsStatus.textContent = 'Could not resolve the report.';
            resolve.disabled = false;
          }
        });
        item.append(' ',resolve);
      }
      reports.append(item);
    }
    reportsStatus.textContent = entries.length ? 'Listing reports updated.' : 'No listing reports.';
  } catch {
    reportsStatus.textContent = 'Reports are available on the running local preview.';
  } finally {
    refreshReports.disabled = false;
  }
}

refreshReports.addEventListener('click',showReports);

const reviewerLogin = document.querySelector('#reviewer-login');
const reviewerLogout = document.querySelector('#reviewer-logout');
const reviewerTools = document.querySelector('#reviewer-tools');
const reviewerStatus = document.querySelector('#reviewer-status');

async function sessionRequest(method = 'GET',key) {
  const options = method === 'GET' ? {} : {
    method,headers:{'Content-Type':'application/json'},body:JSON.stringify({key}),
  };
  const response = await nextstopData.request('/api/reviewer',options);
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

async function openReview() {
  reviewerLogin.hidden = true;
  reviewerTools.hidden = false;
  reviewerStatus.textContent = 'Review unlocked.';
  importButton.disabled = true;
  await restoreReview();
  render();
  importButton.disabled = false;
  await Promise.all([showReports(),showOfficialSources()]);
}

function lockReview() {
  reviewerLogin.hidden = false;
  reviewerTools.hidden = true;
  reviewerStatus.textContent = 'Enter the key from the local .demo-reviewer-key file to open the review queue.';
  listings.clear();
  history = [];
  lastCollection = null;
  batch = 0;
  render();
  reports.replaceChildren();
  document.querySelector("#official-review").replaceChildren();
}

reviewerLogin.addEventListener('submit',async event => {
  event.preventDefault();
  const button = reviewerLogin.querySelector('button');
  button.disabled = true;
  try {
    await sessionRequest('POST',reviewerLogin.elements.key.value.trim());
    reviewerLogin.reset();
    await openReview();
    reviewerLogout.focus();
  } catch (error) {
    reviewerStatus.textContent = error.message === '429' ? 'Wait a minute and try again.' : 'Could not unlock review. Check the local reviewer key.';
    reviewerLogin.elements.key.focus();
  } finally { button.disabled = false; }
});

reviewerLogout.addEventListener('click',async () => {
  try {
    await writes;
  } catch {
    // A failed write should not prevent locking the review view.
  }
  try {
    await sessionRequest('DELETE');
    lockReview();
    reviewerLogin.elements.key.focus();
  } catch { reviewerStatus.textContent = 'Could not lock review. Try again.'; }
});

if (!nextstopData.cloud && location.protocol === 'http:') {
  sessionRequest().then(session => session.active ? openReview() : lockReview())
    .catch(() => { reviewerStatus.textContent = 'The local reviewer service is unavailable.'; });
} else if (!nextstopData.cloud) {
  reviewerStatus.textContent = 'Open the running NextStop preview to access review.';
}
async function showOfficialSources() {
  const list = document.querySelector('#official-review');
  const status = document.querySelector('#official-review-status');
  try {
    const response = await nextstopData.request('/api/official-sources');
    if (!response.ok) throw new Error('Official sources unavailable');
    const entries = await response.json();
    list.replaceChildren();
    if (!entries.length) status.textContent = 'No active official-source records.';
    for (const entry of entries) {
      const card = document.createElement('article');
      const title = document.createElement('h3');
      title.textContent = entry.title;
      const state = document.createElement('p');
      state.textContent = entry.verifiedAt ? 'Approved for Discovery' : 'Awaiting review';
      const timeline = document.createElement('a');
      timeline.href = entry.timelineUrl;
      timeline.textContent = 'Check the official timeline';
      const eligibility = document.createElement('a');
      eligibility.href = entry.eligibilityUrl;
      eligibility.textContent = 'Check official eligibility';
      const controls = document.createElement('p');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = entry.verifiedAt ? 'Withdraw from Discovery' : 'Approve for Discovery';
      controls.append(button);
      button.addEventListener('click',async () => {
        button.disabled = true;
        try {
          const reply = await nextstopData.request('/api/official-sources',{
            method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({id:entry.id,version:entry.version,action:entry.verifiedAt ? 'withdraw' : 'approve'}),
          });
          if (!reply.ok) throw new Error('Review failed');
          status.textContent = entry.verifiedAt ? 'Opportunity withdrawn.' : 'Opportunity approved.';
          await showOfficialSources();
          list.querySelector('button')?.focus();
        } catch {
          status.textContent = 'Could not update the source review.';
          button.disabled = false;
        }
      });
      card.append(title,state,timeline,' · ',eligibility,controls);
      list.append(card);
    }
  } catch { status.textContent = 'Could not load official-source records.'; }
}
