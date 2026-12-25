const path = require('node:path');
const cookieParser = require('cookie-parser');
const express = require('express');
const helmet = require('helmet');
const config = require('./config');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const requestContext = require('./middleware/requestContext');
const createApiRouter = require('./routes');

module.exports = function createApp() {
  const app = express();
  app.set('trust proxy', config.trustProxyHops);
  app.use(requestContext);
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(config.isProduction && { upgradeInsecureRequests: [] }),
      },
    },
    strictTransportSecurity: config.isProduction,
  }));

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api/v1', express.json({ limit: '100kb' }), cookieParser(), createApiRouter());
  app.use('/api', notFoundHandler);
  app.use(express.static(path.join(__dirname, '../../frontend'), { cacheControl: false }));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};
