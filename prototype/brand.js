((scope) => {
  const BRAND_NAME = 'NextStop';
  if (typeof module !== 'undefined') module.exports = BRAND_NAME;
  else {
    scope.BRAND_NAME = BRAND_NAME;
    for (const item of document.querySelectorAll('[data-brand]')) item.textContent = BRAND_NAME;
    if (document.body.dataset.title) document.title = BRAND_NAME + ' · ' + document.body.dataset.title;
  }
})(globalThis);
