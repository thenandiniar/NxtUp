const {deployment} = require('../prototype/deployment.cjs');
module.exports = (_request,response) => {
  const config = deployment();
  const browser = {...config.browser,guest:!config.cloud};
  response.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'})
    .end('globalThis.NxtUpConfig = '+JSON.stringify(browser)+';');
};
