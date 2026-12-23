const fs = require('node:fs');
const {randomUUID} = require('node:crypto');

const types = new Set(['takedown_request','correction']);

function validateRequest(input) {
  const reference = typeof input?.listing_reference === 'string' ? input.listing_reference.trim() : '';
  const description = typeof input?.description === 'string' ? input.description.trim() : '';
  if (!types.has(input?.issue_type) || reference.length < 2 || reference.length > 500 ||
      description.length < 3 || description.length > 2000) throw Error('Choose a request type and fill in the listing reference and details.');
  return {issue_type:input.issue_type,listing_reference:reference,description};
}

function appendLegalReport(filename,input,now = new Date()) {
  let rows;
  try { rows = JSON.parse(fs.readFileSync(filename,'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; rows = []; }
  rows.unshift({id:randomUUID(),reason:input.issue_type,listing_reference:input.listing_reference,
    description:input.description,count:1,updatedAt:now.toISOString()});
  fs.writeFileSync(filename+'.tmp',JSON.stringify(rows),'utf8');
  fs.renameSync(filename+'.tmp',filename);
}

async function jsonBody(request,limit = 12000) {
  if (request.body && typeof request.body === 'object' && !Buffer.isBuffer(request.body)) return request.body;
  let text = typeof request.body === 'string' ? request.body : '';
  if (!text) for await (const chunk of request) {
    text += chunk.toString('utf8');
    if (text.length > limit) throw Error('Request is too large.');
  }
  if (text.length > limit) throw Error('Request is too large.');
  return JSON.parse(text || '{}');
}

function legalRoute({origin,cloud,filename,fetchImpl = fetch}) {
  return async (request,response) => {
    const reply = (code,body) => response.writeHead(code,{
      'Content-Type':'application/json','Cache-Control':'no-store',
    }).end(JSON.stringify(body));
    if (request.method !== 'POST') return reply(405,{error:'Use the request form.'});
    if (request.headers.origin !== origin || request.headers['content-type']?.split(';')[0] !== 'application/json')
      return reply(403,{error:'Use the same-origin NextStop request form.'});
    let input;
    try { input = validateRequest(await jsonBody(request)); }
    catch (error) { return reply(400,{error:error.message}); }
    try {
      if (cloud) {
        const upstream = await fetchImpl(new URL('/rest/v1/rpc/submit_legal_report',cloud.url),{
          method:'POST',headers:{apikey:cloud.key,'Content-Type':'application/json',
            ...(request.headers.authorization ? {Authorization:request.headers.authorization} : {})},
          body:JSON.stringify({details:input}),signal:AbortSignal.timeout(10000),
        });
        if (!upstream.ok) throw Error('Database rejected request');
      } else if (filename) appendLegalReport(filename,input);
      else return reply(503,{error:'Reports are unavailable until storage is configured.'});
      return reply(201,{ok:true});
    } catch { return reply(503,{error:'The request could not be saved. Please try again.'}); }
  };
}

module.exports = {types,validateRequest,appendLegalReport,jsonBody,legalRoute};
