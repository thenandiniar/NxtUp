const {deployment} = require('../../prototype/deployment.cjs');
const {cron} = require('../../prototype/notifications/routes.cjs');
module.exports = (request,response) => cron(deployment())(request,response);
