const {candidate} = require('./engine.cjs');

async function submitCommunity(input,save,now = Date.now()) {
  const row = candidate(input,'community',now);
  if (!row) throw Error('Choose a deadline in the future.');
  return save(row);
}
module.exports = submitCommunity;
