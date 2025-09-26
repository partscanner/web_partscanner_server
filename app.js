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
const { requestLogger } = require('./src/middlewares/requestLogger.js');

// Import route handlers
const amazonRouter = require('./src/routes/amazon.routes.js');
const ebayRouter = require('./src/routes/ebay.routes.js');
const temuRouter = require('./src/routes/temu.routes.js');
const aliexpressRouter = require('./src/routes/aliexpress.routes.js');
const madeinchinaRouter = require('./src/routes/madeinchina.routes.js');
const govRouter = require('./src/routes/gov.routes.js');
// const carImageRoutes = require('./src/routes/carImage.js'); // Disabled for now
const oemRoutes = require('./src/routes/oem.routes.js');

const app = express();

// Disable ETag generation for all routes (prevents 304 responses for API endpoints)
app.disable('etag');

// Security and middleware setup
app.use(helmet());

// CORS allowlist configuration
const raw = process.env.CORS_ORIGIN || '';
const allowlist = raw.split(',').map(s => s.trim()).filter(Boolean);

app.use(cors({
  origin(origin, cb) {
    if (!origin) return cb(null, true); // curl/Postman
    if (allowlist.includes(origin)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET','POST','PUT','PATCH','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization']
}));
app.options('*', cors());
app.use(express.json());
app.use(requestLogger); // minimal request logs with requestId
app.use(morgan('dev'));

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

// Global health endpoint - shows service status without detailed checks
app.get('/health', (_req, res) => {
  try {
    // Check service enablement without making actual API calls
    const amazonConfig = require('./src/config/amazon.config.js');
    const ebayConfig = require('./src/config/ebay.config.js'); 
    const temuConfig = require('./src/config/temu.config.js');
    const aliexpressConfig = require('./src/config/aliexpress.config.js');
    const madeinchinaConfig = require('./src/config/madeinchina.config.js');
    const govConfig = require('./src/config/gov.config.js');

    const services = {
      amazon: amazonConfig.enabled ? 'enabled' : 'disabled',
      ebay: ebayConfig.enabled ? 'enabled' : 'disabled',
      temu: temuConfig.enabled ? 'enabled' : 'disabled',
      aliexpress: aliexpressConfig.enabled ? 'enabled' : 'disabled',
      madeinchina: madeinchinaConfig.enabled ? 'enabled' : 'disabled',
      gov: govConfig.enabled ? 'enabled' : 'disabled'
    };

    res.json({ 
      ok: true, 
      services, 
      timestamp: new Date().toISOString() 
    });
  } catch (error) {
    // Fallback if config loading fails
    res.json({ 
      ok: true, 
      services: { status: 'config_error' },
      timestamp: new Date().toISOString() 
    });
  }
});

// API routes mounting
app.use('/api/amazon', amazonRouter);
app.use('/api/ebay', ebayRouter);
app.use('/api/temu', temuRouter);
app.use('/api/aliexpress', aliexpressRouter);
app.use('/api/madeinchina', madeinchinaRouter);
app.use('/api/gov', govRouter);
app.use('/api/oem', oemRoutes); // Now CommonJS compatible
// app.use("/api/car-image", carImageRoutes); // Disabled for now
// app.use("/api/verify", verifyListingsRoutes); // TODO: Add verifyListingsRoutes import

// Error handling middleware
const { errorHandler, notFoundHandler } = require('./src/middlewares/errorHandler.js');
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
