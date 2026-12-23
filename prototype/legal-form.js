const form = document.querySelector('#legal-request');
const status = document.querySelector('#legal-status');

form.addEventListener('submit',async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const response = await nextstopData.request('/api/legal',{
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
