const {deployment} = require('../prototype/deployment.cjs');
module.exports = (_request,response) => {
  const browser = deployment().browser;
  response.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'})
    .end('globalThis.NextStopConfig = '+JSON.stringify(browser)+';');
};
