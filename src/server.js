import path from 'path';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { requestLogger } from './middlewares/requestLogger.js';

// Import route handlers
import amazonRouter from './routes/amazon.js';
import ebayRoutes from './routes/ebay.js';
import temuRoutes from './routes/temu.js';
// import carImageRoutes from './routes/carImage.js'; // Disabled for now
import oemRoutes from './routes/oem.js';

const app = express();

// Security and middleware setup
app.use(helmet());
app.use(cors({ origin: 'http://localhost:5173', credentials: true }));
app.use(express.json());
app.use(requestLogger); // minimal request logs with requestId
app.use(morgan('dev'));

// Environment configuration validation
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
console.log('[ENV] CARS_RAPIDAPI_HOST present?', Boolean(process.env.CARS_RAPIDAPI_HOST));
console.log('[ENV] CARS_RAPIDAPI_HOST:', process.env.CARS_RAPIDAPI_HOST || '(default: cars-database-with-image.p.rapidapi.com)');
console.log('[ENV] CARS_RAPIDAPI_BASE_URL:', process.env.CARS_RAPIDAPI_BASE_URL || '(default: https://cars-database-with-image.p.rapidapi.com)');
console.log('----------------------------------------------------------------');

// API routes
app.get('/health', (_req, res) => res.json({ ok: true }));
app.use('/api/ebay', ebayRoutes);
app.use('/api/temu', temuRoutes);
app.use('/api/amazon', amazonRouter);
// app.use("/api/car-image", carImageRoutes); // Disabled for now
app.use("/api/oem", oemRoutes);
// app.use("/api/verify", verifyListingsRoutes); // TODO: Add verifyListingsRoutes import
// Error handling middleware
app.use((_req, res) => res.status(404).json({ error: 'Not Found' }));
app.use((err, _req, res, _next) => {
  console.error('[SERVER ERROR]', err);
  res.status(500).json({ error: 'Internal Server Error' });
});

// Start server
const port = Number(process.env.PORT) || 3001;
app.listen(port, () => {
  console.log(`Backend listening on http://localhost:${port}`);
});
