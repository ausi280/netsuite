/**
 * Production entry point used by `npm start` (Azure App Service runs `npm start`).
 *
 * Deliberately needs nothing but `node`: the old start script ran `cross-env`, so when Azure's
 * deploy-time build skipped `npm install` the container died with "cross-env: not found"
 * (exit 127) before any of our code could run. Here we set NODE_ENV ourselves, install the
 * runtime dependencies if they are missing (scripts/ensure-deps.js), then load the server.
 */
process.env.NODE_ENV = process.env.NODE_ENV || 'production';

require('./ensure-deps');
require('../server');
