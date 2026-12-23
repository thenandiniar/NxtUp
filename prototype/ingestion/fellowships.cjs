const {fetchText,rssItems,explicitDeadline} = require('./feeds.cjs');

function parseFunding(xml,feedUrl,defaultOrganization) {
  return rssItems(xml).filter(row => row.title && row.url && /scholarship|fellowship|student grant|open.source mentorship/i.test(row.title+' '+row.category))
    .map(row => ({
      title:row.title,organization:row.organization || defaultOrganization,official_url:row.url,
      category:/open.source|mentorship/i.test(row.title+' '+row.category) ? 'Open source' : 'Scholarships',
      deadline:explicitDeadline(row.deadline),is_evergreen:false,
      metadata:{provider:'Funding RSS',feed_url:feedUrl,kind:/fellowship/i.test(row.title) ? 'Fellowship' : 'Funding'},
    }));
}

const adapter = (name,url,organization) => ({
  name,load:async () => parseFunding(await fetchText(url),url,organization),
});
module.exports = {parseFunding,adapter};
