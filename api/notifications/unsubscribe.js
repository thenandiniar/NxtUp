const {deployment} = require('../../prototype/deployment.cjs');
const {unsubscribe} = require('../../prototype/notifications/routes.cjs');
module.exports = (request,response) => unsubscribe(deployment())(request,response);
