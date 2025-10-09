// /**
//  * Express application setup with middleware and routing
//  * 
//  * Responsibilities:
//  * - Configure Express app with security middleware
//  * - Mount API route handlers
//  * - Setup global error handling
//  * - Export configured app for server.js
//  * 
//  * @module app
//  */

// const express = require('express');
// const cors = require('cors');
// const helmet = require('helmet');
// const morgan = require('morgan');
// const { requestLogger } = require('./src/middlewares/requestLogger.js');

// // Import route handlers
// const marketplacesRouter = require('./src/routes/marketplaces.routes.js');
// const govRouter = require('./src/routes/gov.routes.js');
// const debugRouter = require('./src/routes/debug.routes.js');
// // const carImageRoutes = require('./src/routes/carImage.js'); // Disabled for now
// const oemRoutes = require('./src/routes/oem.routes.js');

// const app = express();

// // Disable ETag generation for all routes (prevents 304 responses for API endpoints)
// app.disable('etag');

// // Security and middleware setup
// app.use(helmet());

// // Robust CORS configuration
// const allowed = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173')
//   .split(',')
//   .map(s => s.trim());

// app.use(cors({
//   origin(origin, cb) {
//     if (!origin || allowed.includes(origin) || allowed.includes('*')) return cb(null, true);
//     return cb(new Error(`CORS: origin not allowed: ${origin}`));
//   },
//   methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
//   allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
//   credentials: true,
// }));

// // Preflight for all routes
// app.options('*', cors());
// app.use(express.json());
// app.use(requestLogger); // minimal request logs with requestId
// app.use(morgan('dev'));

// // Log CORS configuration on startup
// console.log('[CORS] ALLOWED_ORIGINS:', allowed.join(', '));
// console.log('----------------------------------------------------------------');

// // Log market flags and feature toggles at boot (masked)
// console.log('[FLAGS] Market Provider Status (via aggregator only):');
// console.log('  MARKET_AMAZON_ENABLED:', process.env.MARKET_AMAZON_ENABLED !== 'false' ? 'true' : 'false');
// console.log('  MARKET_EBAY_ENABLED:', process.env.MARKET_EBAY_ENABLED !== 'false' ? 'true' : 'false');
// console.log('  MARKET_TEMU_ENABLED:', process.env.MARKET_TEMU_ENABLED !== 'false' ? 'true' : 'false');
// console.log('  MARKET_ALI_EXPRESS_ENABLED:', process.env.MARKET_ALI_EXPRESS_ENABLED !== 'false' ? 'true' : 'false');
// console.log('  MARKET_MADE_IN_CHINA_ENABLED:', process.env.MARKET_MADE_IN_CHINA_ENABLED !== 'false' ? 'true' : 'false');
// console.log('[FLAGS] Feature Toggles:');
// console.log('  MARKET_DEBUG:', process.env.MARKET_DEBUG === 'true' ? 'true' : 'false');
// console.log('  OEM_SEARCH_ENABLED:', process.env.OEM_SEARCH_ENABLED !== 'false' ? 'true' : 'false');
// console.log('  OPENAI_VETTING_ENABLED: false (forced off for no-gating flow)');
// console.log('[MIGRATION] Legacy provider endpoints return 410 Gone (use POST /api/marketplaces)');
// console.log('----------------------------------------------------------------');

// // Environment configuration validation (for debugging)
// console.log('[ENV] AMAZON_RAPIDAPI_HOST present?', Boolean(process.env.AMAZON_RAPIDAPI_HOST));
// console.log('[ENV] AMAZON_RAPIDAPI_HOST:', process.env.AMAZON_RAPIDAPI_HOST || '(default: real-time-amazon-data.p.rapidapi.com)');
// console.log('[ENV] AMAZON_RAPIDAPI_BASE_URL:', process.env.AMAZON_RAPIDAPI_BASE_URL || '(default: https://real-time-amazon-data.p.rapidapi.com)');
// console.log('----------------------------------------------------------------');
// console.log('[ENV] EBAY_RAPIDAPI_HOST present?', Boolean(process.env.EBAY_RAPIDAPI_HOST));
// console.log('[ENV] EBAY_RAPIDAPI_HOST:', process.env.EBAY_RAPIDAPI_HOST || '(default: ebay-data-scraper.p.rapidapi.com)');
// console.log('[ENV] EBAY_RAPIDAPI_BASE_URL:', process.env.EBAY_RAPIDAPI_BASE_URL || '(default: https://ebay-data-scraper.p.rapidapi.com)');
// console.log('----------------------------------------------------------------');
// console.log('[ENV] TEMU_RAPIDAPI_HOST present?', Boolean(process.env.TEMU_RAPIDAPI_HOST));
// console.log('[ENV] TEMU_RAPIDAPI_HOST:', process.env.TEMU_RAPIDAPI_HOST || '(default: temu.p.rapidapi.com)');
// console.log('[ENV] TEMU_RAPIDAPI_BASE_URL:', process.env.TEMU_RAPIDAPI_BASE_URL || '(default: https://temu.p.rapidapi.com)');
// console.log('----------------------------------------------------------------');
// console.log('[ENV] ALI_EXPRESS_RAPIDAPI_HOST present?', Boolean(process.env.ALI_EXPRESS_RAPIDAPI_HOST));
// console.log('[ENV] ALI_EXPRESS_RAPIDAPI_HOST:', process.env.ALI_EXPRESS_RAPIDAPI_HOST || '(default: aliexpress-datahub.p.rapidapi.com)');
// console.log('[ENV] ALI_EXPRESS_RAPIDAPI_BASE_URL:', process.env.ALI_EXPRESS_RAPIDAPI_BASE_URL || '(default: https://aliexpress-datahub.p.rapidapi.com)');
// console.log('----------------------------------------------------------------');
// console.log('[ENV] MADE_IN_CHINA_RAPIDAPI_HOST present?', Boolean(process.env.MADE_IN_CHINA_RAPIDAPI_HOST));
// console.log('[ENV] MADE_IN_CHINA_RAPIDAPI_HOST:', process.env.MADE_IN_CHINA_RAPIDAPI_HOST || '(default: made-in-china.p.rapidapi.com)');
// console.log('[ENV] MADE_IN_CHINA_RAPIDAPI_BASE_URL:', process.env.MADE_IN_CHINA_RAPIDAPI_BASE_URL || '(default: https://made-in-china.p.rapidapi.com)');
// console.log('----------------------------------------------------------------');
// console.log('[ENV] CARS_RAPIDAPI_HOST present?', Boolean(process.env.CARS_RAPIDAPI_HOST));
// console.log('[ENV] CARS_RAPIDAPI_HOST:', process.env.CARS_RAPIDAPI_HOST || '(default: cars-database-with-image.p.rapidapi.com)');
// console.log('[ENV] CARS_RAPIDAPI_BASE_URL:', process.env.CARS_RAPIDAPI_BASE_URL || '(default: https://cars-database-with-image.p.rapidapi.com)');
// console.log('----------------------------------------------------------------');
// console.log('[ENV] GOV_API_BASE_URL present?', Boolean(process.env.GOV_API_BASE_URL));
// console.log('[ENV] GOV_API_BASE_URL:', process.env.GOV_API_BASE_URL || '(default: https://data.gov.il/api/3/action/datastore_search)');
// console.log('[ENV] GOV_RESOURCE_ID:', process.env.GOV_RESOURCE_ID || '(default: 053cea08-09bc-40ec-8f7a-156f0677aff3)');
// console.log('----------------------------------------------------------------');

// // Root endpoints
// app.head('/', (_req, res) => res.sendStatus(200));
// app.get('/', (_req, res) => res.send('OK carPartsSearcherBack'));

// // Stable /health endpoint
// app.get('/health', (req, res) => {
//   res.setHeader('Cache-Control', 'no-store');
//   res.status(200).json({
//     ok: true,
//     services: { api: 'up' },
//     timestamp: new Date().toISOString(),
//   });
// });

// // API routes mounting
// app.use('/api/marketplaces', marketplacesRouter);
// app.use('/api/gov', govRouter);
// app.use('/api/oem', oemRoutes); // Now CommonJS compatible
// app.use('/api/__debug', debugRouter); // Development debugging routes
// // app.use("/api/car-image", carImageRoutes); // Disabled for now
// // app.use("/api/verify", verifyListingsRoutes); // TODO: Add verifyListingsRoutes import

// // Deprecation stub for legacy provider endpoints (410 Gone)
// // Remove this after migration period is complete
// app.use(['/api/amazon', '/api/ebay', '/api/temu', '/api/aliexpress', '/api/madeinchina'], (_req, res) => {
//   res.status(410).json({ 
//     error: { 
//       code: 'DEPRECATED', 
//       message: 'Use POST /api/marketplaces instead. Legacy provider endpoints have been removed.',
//       migrationGuide: 'https://docs.example.com/api-migration' // Replace with actual docs URL
//     } 
//   });
// });

// // Error handling middleware
// const { errorHandler, notFoundHandler } = require('./src/middlewares/errorHandler.js');
// app.use(notFoundHandler);
// app.use(errorHandler);

// module.exports = app;
/**
 * Express application setup with middleware and routing
 *
 * Responsibilities:
 * - Configure Express app with security middleware
 * - Mount API route handlers
 * - Setup global error handling
 * - Export configured app for server.js
 *
 * @module app
 */

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const requestIdMiddleware = require('./src/middlewares/requestId.js');
const { requestLogger } = require('./src/middlewares/requestLogger.js');
const { config } = require('./src/config/env'); // usar allowlist centralizada

// Import route handlers
const marketplacesRouter = require('./src/routes/marketplaces.routes.js');
const govRouter = require('./src/routes/gov.routes.js');
const debugRouter = require('./src/routes/debug.routes.js');
// const carImageRoutes = require('./src/routes/carImage.js'); // Disabled for now
const oemRoutes = require('./src/routes/oem.routes.js');

const app = express();

// Disable ETag generation for all routes (prevents 304 responses for API endpoints)
app.disable('etag');

// --------------------------
// CORS (colocar antes de rutas)
// --------------------------
const allowlist = new Set(
  (config.cors?.allowedOrigins && Array.isArray(config.cors.allowedOrigins))
    ? config.cors.allowedOrigins.map(s => s.trim())
    : (process.env.ALLOWED_ORIGINS || 'http://localhost:5173').split(',').map(s => s.trim())
);

// Añadir Vary: Origin para caches/CDN
app.use((req, res, next) => {
  res.setHeader('Vary', 'Origin');
  next();
});

const corsOptions = {
  origin(origin, cb) {
    // peticiones sin Origin (curl, SSR) se permiten
    if (!origin) return cb(null, true);
    if (allowlist.has(origin) || allowlist.has('*')) return cb(null, true);
    // No lanzar error -> evita 500. Simplemente no añadimos ACAO.
    return cb(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
};

app.use(cors(corsOptions));
// Preflight con las MISMAS opciones (si no, Render daba 500)
app.options('*', cors(corsOptions));

// --------------------------
// Seguridad, parsing y logging
// --------------------------
app.use(helmet());
app.use(express.json());
app.use(requestIdMiddleware); // Attach unique request ID for tracing
app.use(requestLogger); // minimal request logs with requestId
app.use(morgan('dev'));

// Log CORS configuration on startup
console.log('[CORS] ALLOWLIST:', Array.from(allowlist).join(', ') || '(none)');
console.log('----------------------------------------------------------------');

// Log market flags and feature toggles at boot (masked)
console.log('[FLAGS] Market Provider Status (via aggregator only):');
console.log('  MARKET_AMAZON_ENABLED:', config.amazon?.enabled);
console.log('  MARKET_EBAY_ENABLED:', config.ebay?.enabled);
console.log('  MARKET_TEMU_ENABLED:', config.temu?.enabled);
console.log('  MARKET_ALI_EXPRESS_ENABLED:', config.aliexpress?.enabled);
console.log('  MARKET_MADE_IN_CHINA_ENABLED:', config.madeInChina?.enabled);
console.log('[FLAGS] Feature Toggles:');
console.log('  MARKET_DEBUG:', config.features?.marketDebug === true);
console.log('  OEM_SEARCH_ENABLED:', config.features?.oemSearchEnabled === true);
console.log('  OPENAI_VETTING_ENABLED: false (forced off for no-gating flow)');
console.log('[MIGRATION] Legacy provider endpoints return 410 Gone (use POST /api/marketplaces)');
console.log('----------------------------------------------------------------');

// Environment configuration validation (for debugging)
console.log('[ENV] AMAZON_RAPIDAPI_HOST present?', Boolean(process.env.AMAZON_RAPIDAPI_HOST));
console.log('[ENV] AMAZON_RAPIDAPI_HOST:', process.env.AMAZON_RAPIDAPI_HOST || '(default: real-time-amazon-data.p.rapidapi.com)');
console.log('[ENV] AMAZON_RAPIDAPI_BASE_URL:', process.env.AMAZON_RAPIDAPI_BASE_URL || '(default: https://real-time-amazon-data.p.rapidapi.com)');
console.log('----------------------------------------------------------------');
console.log('[ENV] EBAY_RAPIDAPI_HOST present?', Boolean(process.env.EBAY_RAPIDAPI_HOST));
console.log('[ENV] EBAY_RAPIDAPI_HOST:', process.env.EBAY_RAPIDAPI_HOST || '(default: ebay-data-scraper.p.rapidapi.com)');
console.log('[ENV] EBAY_RAPIDAPI_BASE_URL:', process.env.EBAY_RAPIDAPI_BASE_URL || '(default: https://ebay-data-scraper.p.rapidapi.com)');
console.log('----------------------------------------------------------------');
console.log('[ENV] TEMU_RAPIDAPI_HOST present?', Boolean(process.env.TEMU_RAPIDAPI_HOST));
console.log('[ENV] TEMU_RAPIDAPI_HOST:', process.env.TEMU_RAPIDAPI_HOST || '(default: temu.p.rapidapi.com)');
console.log('[ENV] TEMU_RAPIDAPI_BASE_URL:', process.env.TEMU_RAPIDAPI_BASE_URL || '(default: https://temu.p.rapidapi.com)');
console.log('----------------------------------------------------------------');
console.log('[ENV] ALI_EXPRESS_RAPIDAPI_HOST present?', Boolean(process.env.ALI_EXPRESS_RAPIDAPI_HOST));
console.log('[ENV] ALI_EXPRESS_RAPIDAPI_HOST:', process.env.ALI_EXPRESS_RAPIDAPI_HOST || '(default: aliexpress-datahub.p.rapidapi.com)');
console.log('[ENV] ALI_EXPRESS_RAPIDAPI_BASE_URL:', process.env.ALI_EXPRESS_RAPIDAPI_BASE_URL || '(default: https://aliexpress-datahub.p.rapidapi.com)');
console.log('----------------------------------------------------------------');
console.log('[ENV] MADE_IN_CHINA_RAPIDAPI_HOST present?', Boolean(process.env.MADE_IN_CHINA_RAPIDAPI_HOST));
console.log('[ENV] MADE_IN_CHINA_RAPIDAPI_HOST:', process.env.MADE_IN_CHINA_RAPIDAPI_HOST || '(default: made-in-china.p.rapidapi.com)');
console.log('[ENV] MADE_IN_CHINA_RAPIDAPI_BASE_URL:', process.env.MADE_IN_CHINA_RAPIDAPI_BASE_URL || '(default: https://made-in-china.p.rapidapi.com)');
console.log('----------------------------------------------------------------');
console.log('[ENV] CARS_RAPIDAPI_HOST present?', Boolean(process.env.CARS_RAPIDAPI_HOST));
console.log('[ENV] CARS_RAPIDAPI_HOST:', process.env.CARS_RAPIDAPI_HOST || '(default: cars-database-with-image.p.rapidapi.com)');
console.log('[ENV] CARS_RAPIDAPI_BASE_URL:', process.env.CARS_RAPIDAPI_BASE_URL || '(default: https://cars-database-with-image.p.rapidapi.com)');
console.log('----------------------------------------------------------------');
console.log('[ENV] GOV_API_BASE_URL present?', Boolean(process.env.GOV_API_BASE_URL));
console.log('[ENV] GOV_API_BASE_URL:', process.env.GOV_API_BASE_URL || '(default: https://data.gov.il/api/3/action/datastore_search)');
console.log('[ENV] GOV_RESOURCE_ID:', process.env.GOV_RESOURCE_ID || '(default: 053cea08-09bc-40ec-8f7a-156f0677aff3)');
console.log('----------------------------------------------------------------');

// Root endpoints
app.head('/', (_req, res) => res.sendStatus(200));
app.get('/', (_req, res) => res.send('OK carPartsSearcherBack'));

// Stable /health endpoint
app.get('/health', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    services: { api: 'up' },
    timestamp: new Date().toISOString(),
  });
});

// API routes mounting
app.use('/api/marketplaces', marketplacesRouter);
app.use('/api/gov', govRouter);
app.use('/api/oem', oemRoutes); // Now CommonJS compatible
app.use('/api/__debug', debugRouter); // Development debugging routes
// app.use("/api/car-image", carImageRoutes); // Disabled for now
// app.use("/api/verify", verifyListingsRoutes); // TODO: Add verifyListingsRoutes import

// Deprecation stub for legacy provider endpoints (410 Gone)
app.use(['/api/amazon', '/api/ebay', '/api/temu', '/api/aliexpress', '/api/madeinchina'], (_req, res) => {
  res.status(410).json({
    error: {
      code: 'DEPRECATED',
      message: 'Use POST /api/marketplaces instead. Legacy provider endpoints have been removed.',
      migrationGuide: 'https://docs.example.com/api-migration' // Replace with actual docs URL
    }
  });
});

// Error handling middleware
const { errorHandler, notFoundHandler } = require('./src/middlewares/errorHandler.js');
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
