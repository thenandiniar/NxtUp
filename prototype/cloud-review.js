if (nextstopData.cloud) {
  const tools = document.querySelector('#cloud-review');
  const state = document.querySelector('#reviewer-status');
  const rows = document.querySelector('#cloud-opportunities');
  const inbox = document.querySelector('#cloud-reports');
  const importForm = document.querySelector('#cloud-import');

  function action(label,callback) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click',async () => {
      button.disabled = true;
      try { await callback(); }
      catch { state.textContent = 'The change could not be saved.'; }
      finally { button.disabled = false; }
    });
    return button;
  }

  function link(url,label) {
    const anchor = document.createElement('a');
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') throw new Error('Invalid source URL');
    anchor.href = parsed.href;
    anchor.textContent = label;
    return anchor;
  }

  async function refreshCloudReview() {
    const [opportunities,reports] = await Promise.all([nextstopData.reviewRows(),nextstopData.reports()]);
    rows.replaceChildren();
    inbox.replaceChildren();
    for (const entry of opportunities) {
      const card = document.createElement('article');
      const title = document.createElement('h3');
      title.textContent = entry.title;
      const detail = document.createElement('p');
      detail.textContent = entry.category+' · '+entry.status+' · '+(entry.fee_text || 'Fee not listed');
      const edit = document.createElement('form');
      const label = document.createElement('label');
      label.textContent = 'Fee information ';
      const fee = document.createElement('input');
      fee.value = entry.fee_text || '';
      fee.maxLength = 180;
      label.append(fee);
      const save = document.createElement('button');
      save.textContent = 'Save fee';
      edit.append(label,save);
      edit.addEventListener('submit',async event => {
        event.preventDefault();
        save.disabled = true;
        try {
          await nextstopData.updateOpportunity(entry.id,{fee_text:fee.value.trim() || null});
          state.textContent = 'Fee information saved.';
          await refreshCloudReview();
        } catch { state.textContent = 'The fee change could not be saved.'; }
        finally { save.disabled = false; }
      });
      const approved = entry.status === 'approved';
      const toggle = action(approved ? 'Withdraw' : 'Approve',async () => {
        await nextstopData.updateOpportunity(entry.id,{status:approved ? 'withdrawn' : 'approved'});
        state.textContent = approved ? 'Opportunity withdrawn.' : 'Opportunity approved.';
        await refreshCloudReview();
      });
      if (!approved && entry.deadline && Date.parse(entry.deadline) <= Date.now()) toggle.disabled = true;
      card.append(title,detail,link(entry.official_url,'Official source'),edit,toggle);
      rows.append(card);
    }
    for (const report of reports) {
      const card = document.createElement('article');
      const heading = document.createElement('h3');
      heading.textContent = (report.opportunities?.title || report.listing_reference || 'Opportunity')+' · '+report.issue_type;
      const description = document.createElement('p');
      description.textContent = report.description || report.status;
      card.append(heading,description);
      if (report.status === 'open') card.append(action('Resolve report',async () => {
        await nextstopData.resolveReport(report.id);
        state.textContent = 'Report resolved.';
        await refreshCloudReview();
      }));
      inbox.append(card);
    }
    if (!reports.length) inbox.textContent = 'No listing reports.';
  }

  importForm.addEventListener('submit',async event => {
    event.preventDefault();
    const submit = importForm.querySelector('button');
    submit.disabled = true;
    try {
      const input = JSON.parse(importForm.elements.entries.value);
      if (!Array.isArray(input)) throw new Error('Expected array');
      const counts = await nextstopData.importOpportunities(input);
      state.textContent = counts.queued+' queued, '+counts.duplicates+' unchanged, '+counts.expired+' expired.';
      await refreshCloudReview();
    } catch { state.textContent = 'Import rejected. Check the JSON format and required opportunity fields.'; }
    finally { submit.disabled = false; }
  });

  (async () => {
    const response = await nextstopData.request('/api/reviewer');
    if (!response.ok || !(await response.json()).active) {
      state.textContent = 'Sign in on Discovery with a reviewer or admin account to access review.';
      return;
    }
    tools.hidden = false;
    state.textContent = 'Reviewer workspace';
    await refreshCloudReview();
  })().catch(() => { state.textContent = 'Could not load the reviewer workspace.'; });
}
