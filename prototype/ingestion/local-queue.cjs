const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

function queue(filename = path.join(__dirname,'..','.demo-ingestion.json')) {
  function read() {
    try { return JSON.parse(fs.readFileSync(filename,'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  function write(rows) {
    fs.writeFileSync(filename+'.tmp',JSON.stringify(rows));
    fs.renameSync(filename+'.tmp',filename);
  }
  function save(row) {
    const rows = read();
    const existing = rows.find(item => item.slug === row.slug);
    const now = new Date().toISOString();
    if (existing) existing.last_seen_at = now;
    else rows.unshift({...row,id:randomUUID(),created_at:now,last_seen_at:now});
    write(rows);
    return existing ? 'duplicates' : 'queued';
  }
  function publicRows() {
    return read().filter(row => row.status === 'approved' && (!row.deadline || Date.parse(row.deadline) > Date.now()));
  }
  function review(id,update) {
    const rows = read();
    const record = rows.find(item => item.id === id);
    if (!record) return false;
    Object.assign(record,update);
    if (record.status === 'approved') record.reviewed_at = new Date().toISOString();
    write(rows);
    return true;
  }
  function dismissExpired(now = Date.now()) {
    const rows = read();
    let count = 0;
    for (const row of rows) {
      if (row.status === 'pending' && row.deadline && Date.parse(row.deadline) <= now) {
        row.status = 'expired';
        count++;
      }
    }
    if (count) write(rows);
    return count;
  }
  return {read,save,publicRows,review,dismissExpired};
}
module.exports = queue;
