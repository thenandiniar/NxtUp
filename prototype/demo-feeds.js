function demoFeeds() {
const base = {
  url:'https://internship.aicte-india.org/',
  title:'Campus research internship',
  eligibility:'BSc or BTech',
  fee:'Free',
  deadline:'2099-01-05T23:59:00+05:30',
};
return [
  [base, {...base}, {...base, url:'https://www.sih.gov.in/', title:'Expired demo listing', deadline:'2000-01-01T00:00:00+05:30'}],
  [{...base, deadline:'2099-01-10T23:59:00+05:30'}],
];
}
if (typeof module !== 'undefined') module.exports = demoFeeds;
