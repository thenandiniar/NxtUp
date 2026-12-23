const {deployment} = require('../prototype/deployment.cjs');
const {legalRoute} = require('../prototype/legal.cjs');
module.exports = (request,response) => {
  const config = deployment();
  return legalRoute({origin:config.siteUrl,cloud:config.cloud})(request,response);
};
