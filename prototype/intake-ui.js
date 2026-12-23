(() => {
  const dialog = document.querySelector('#community-dialog');
  const opener = document.querySelector('#community-open');
  const form = document.querySelector('#community-form');
  const notice = document.querySelector('#community-status');
  const request = async (route,input) => {
    const options = input === undefined ? {} : {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),
    };
    const response = await nxtupData.request('/api/intake/'+route,options);
    const payload = await response.json();
    if (!response.ok) throw Error(payload.error || 'Request failed.');
    return payload;
  };

  if (dialog) {
    const localLabel = Intl.DateTimeFormat().resolvedOptions().timeZone;
    document.querySelector('#community-zone').textContent = 'Deadline time zone: '+localLabel;
    const toggleDeadline = () => {
      form.elements.deadline.disabled = form.elements.evergreen.checked;
      form.elements.deadline.required = !form.elements.evergreen.checked;
    };
    form.elements.evergreen.addEventListener('change',toggleDeadline);
    opener.addEventListener('click',()=>{notice.textContent='';dialog.showModal();form.elements.title.focus()});
    document.querySelector('#community-cancel').addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>opener.focus());
    form.addEventListener('submit',async event => {
      event.preventDefault();
      const submit = form.querySelector('[type=submit]');
      submit.disabled = true;
      try {
        const data = Object.fromEntries(new FormData(form));
        const result = await request('community',{
          title:data.title,organization:data.organization,category:data.category,official_url:data.official_url,
          apply_url:data.apply_url,deadline:data.deadline ? new Date(data.deadline).toISOString() : null,
          is_evergreen:form.elements.evergreen.checked,eligibility:{notes:data.notes},fee_text:data.fee_text,
        });
        form.reset();
        toggleDeadline();
        notice.textContent = result.outcome === 'duplicates'
          ? 'This opportunity is already in NxtUp. Its last-seen date was refreshed.'
          : 'Opportunity submitted to NxtUp for review.';
      } catch (error) { notice.textContent = error.message; }
      finally { submit.disabled = false; }
    });
  }

  const panel = document.querySelector('#intake-panel');
  if (!panel) return;
  const status = document.querySelector('#intake-status');
  const list = document.querySelector('#intake-entries');
  const gates = [document.querySelector('#reviewer-tools'),document.querySelector('#cloud-review')];
  const show = async () => {
    list.replaceChildren();
    const rows = await request('queue');
    for (const row of rows) {
      const card = document.createElement('article');
      const heading = document.createElement('h3');
      heading.textContent = row.title;
      const meta = document.createElement('p');
      const provider = row.metadata?.provider || row.source;
      meta.textContent = '['+provider+'] '+row.organization+' · '+row.category+
        (row.metadata?.locations ? ' · '+row.metadata.locations : '');
      const timing = document.createElement('p');
      timing.textContent = row.deadline ? 'Deadline: '+new Date(row.deadline).toLocaleString() :
        row.is_evergreen ? 'Evergreen' : 'Deadline not supplied by source.';
      card.append(heading,meta,timing);
      for (const [label,value] of [['Official source',row.official_url],['Application page',row.apply_url],['Source repository',row.metadata?.source_repo]]) {
        if (!value || !/^https:\/\//i.test(value)) continue;
        const link = document.createElement('a');
        link.href = value;
        link.textContent = label;
        card.append(link,' ');
      }
      if (row.metadata?.license) {
        const licensing = document.createElement('p');
        licensing.textContent = 'Source license: '+row.metadata.license;
        card.append(licensing);
      }
      const preview = document.createElement('p');
      preview.textContent = 'Eligibility: '+(row.eligibility?.notes || 'Check the official source.')+' · Fee: '+(row.fee_text || 'Unconfirmed');
      card.append(preview);
      const expired = row.deadline && Date.parse(row.deadline)<=Date.now();
      const decide = async (decision,changes = {}) => {
        await request('review',{id:row.id,decision,...changes});
        await show();
      };
      const action = (label,callback) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.addEventListener('click',async () => {
          button.disabled = true;
          try { await callback(); status.textContent = 'Queue updated.'; }
          catch (error) { status.textContent = error.message; }
          finally { button.disabled = false; }
        });
        return button;
      };
      if (!expired) card.append(action('Approve',()=>decide('approve')),' ');
      card.append(action('Reject',()=>decide('reject')));
      if (!expired) {
        const editor = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = 'Edit & approve';
        editor.append(summary);
        const fields = new Map();
        for (const [name,label,value,type,max] of [
          ['notes','Eligibility notes',row.eligibility?.notes,'text',1500],['fee_text','Fee',row.fee_text,'text',180],
          ['official_url','Official URL',row.official_url,'url',2048],['apply_url','Application link',row.apply_url,'url',2048],
        ]) {
          const wrapper = document.createElement('label');
          wrapper.textContent = label+' ';
          const input = document.createElement('input');
          input.type = type;
          input.maxLength = max;
          input.value = value || '';
          fields.set(name,input);
          wrapper.append(input);
          editor.append(wrapper);
        }
        editor.append(action('Save edits and approve',()=>decide('approve',
          Object.fromEntries([...fields].map(([name,input])=>[name,input.value])))));
        card.append(editor);
      }
      list.append(card);
    }
    if (!rows.length) list.textContent = 'No opportunities awaiting intake review.';
  };
  async function updateGate() {
    const visible = gates.some(gate=>gate && !gate.hidden);
    panel.hidden = !visible;
    if (visible) {
      try { await show(); }
      catch (error) { status.textContent = error.message; }
    } else list.replaceChildren();
  }
  for (const gate of gates) if (gate) new MutationObserver(updateGate).observe(gate,{attributes:true,attributeFilter:['hidden']});
  updateGate();
  for (const [id,callback] of [
    ['intake-run',async () => {
      const report = await request('run',{});
      const sources = report.sources.map(source=>source.provider+': '+(source.error || source.received+' read')).join(' · ');
      return report.queued+' queued, '+report.duplicates+' duplicates, '+report.expired+' expired, '+report.invalid+' invalid. '+sources;
    }],
    ['intake-dismiss',async () => (await request('dismiss',{})).dismissed+' expired records dismissed.'],
  ]) {
    const button = document.querySelector('#'+id);
    button.addEventListener('click',async () => {
      button.disabled = true;
      status.textContent = 'Working…';
      try { status.textContent = await callback(); await show(); }
      catch (error) { status.textContent = error.message; }
      finally { button.disabled = false; }
    });
  }
})();
