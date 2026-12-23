const form = document.querySelector('#legal-request');
const status = document.querySelector('#legal-status');

if (nxtupData.guest) {
  const link = document.createElement('a');
  link.href = 'https://github.com/thenandiniar/NxtUp/issues/new';
  link.textContent = 'Open a request on GitHub';
  const note = document.createElement('p');
  note.append(link,'. Requests there are public, so leave out personal information.');
  form.replaceWith(note);
}

form.addEventListener('submit',async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const response = await nxtupData.request('/api/legal',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    const body = await response.json();
    if (!response.ok) throw Error(body.error || 'Please try again.');
    form.reset();
    status.textContent = 'Request sent to reviewers.';
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
});
