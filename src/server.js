// src/server.js
const path = require('path');
const dotenv = require('dotenv');
dotenv.config({ path: path.resolve(__dirname, '../.env') }); // Asegúrate que .env esté en la raíz del backend

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const amazonRouter = require('./routes/amazon');

const app = express();

app.use(helmet());
app.use(cors({ origin: 'http://localhost:5173', credentials: true }));
app.use(express.json());
app.use(morgan('dev'));

// Verifica que el backend ve la key (sin imprimirla)
console.log('[ENV] RAPIDAPI_KEY present?', Boolean(process.env.RAPIDAPI_KEY));
console.log('[ENV] RAPIDAPI_HOST:', process.env.RAPIDAPI_HOST || '(default: real-time-amazon-data.p.rapidapi.com)');
console.log('[ENV] RAPIDAPI_BASE_URL:', process.env.RAPIDAPI_BASE_URL || '(default: https://real-time-amazon-data.p.rapidapi.com)');

app.get('/health', (_req, res) => res.json({ ok: true }));

app.use('/api/amazon', amazonRouter);

// 404 + error handler
app.use((_req, res) => res.status(404).json({ error: 'Not Found' }));
app.use((err, _req, res, _next) => {
  console.error('[SERVER ERROR]', err);
  res.status(500).json({ error: 'Internal Server Error' });
});

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => {
  console.log(`Backend listening on http://localhost:${port}`);
});
