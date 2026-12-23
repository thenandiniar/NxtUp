const {deployment} = require('../../prototype/deployment.cjs');
const {intakeRoutes} = require('../../prototype/ingestion/routes.cjs');
const config = deployment();
const handle = config.cloud && intakeRoutes({origin:config.siteUrl,cloud:config.cloud,isReviewer:()=>false});
module.exports = (request,response) => {
  if (!handle) return response.writeHead(503,{'Content-Type':'application/json'})
    .end('{"error":"Configure hosted Supabase to enable intake."}');
  request.url = request.url.split('?')[0];
  return handle(request,response).catch(() => {
    if (!response.headersSent) response.writeHead(500,{'Content-Type':'application/json'}).end('{"error":"Intake service unavailable."}');
  });
};
