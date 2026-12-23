const fs = require('node:fs');
const path = require('node:path');
const origin = 'http://127.0.0.1:'+(process.env.NEXTSTOP_PORT || 4175);

async function main() {
  const headers = {Origin:origin,'Content-Type':'application/json'};
  let cookie;
  try {
    if (process.env.NEXTSTOP_INGEST_TOKEN) headers.Authorization = 'Bearer '+process.env.NEXTSTOP_INGEST_TOKEN;
    else {
      const key = fs.readFileSync(path.join(__dirname,'../prototype/.demo-reviewer-key'),'utf8').trim();
      const session = await fetch(origin+'/api/reviewer',{method:'POST',headers,body:JSON.stringify({key})});
      if (!session.ok) throw Error('Could not unlock the local reviewer session.');
      cookie = session.headers.get('set-cookie').split(';')[0];
      headers.Cookie = cookie;
    }
    const response = await fetch(origin+'/api/intake/run',{method:'POST',headers,body:'{}',signal:AbortSignal.timeout(120000)});
    const stats = await response.json();
    if (!response.ok) throw Error(stats.error || 'Ingestion failed.');
    console.log(JSON.stringify(stats,null,2));
    if (stats.sources.every(source=>source.error)) throw Error('Every configured source failed.');
  } finally {
    if (cookie) await fetch(origin+'/api/reviewer',{method:'DELETE',headers,body:'{}'}).catch(()=>{});
  }
}
async function run() {
  try { await main(); }
  catch (error) {
    console.error(error.message);
    if (!process.argv.includes('--watch')) process.exitCode = 1;
  }
  if (process.argv.includes('--watch')) setTimeout(run,24*60*60*1000);
}
run();
