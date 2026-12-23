const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');
const { getStorageMode } = require('./config/db');

const app = express();
const port = Number(process.env.APP_PORT || process.env.DEFAULT_APP_PORT) || 3000;
const clientDistPath = path.resolve(__dirname, '../client/dist');

app.set('trust proxy', 1);
app.disable('x-powered-by');

// Lightweight security headers (no X-Frame-Options so AI Studio preview iframe works).
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  next();
});

const allowedOrigins = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
  ...(process.env.CLIENT_ORIGIN ? [process.env.CLIENT_ORIGIN] : []),
  ...(process.env.APP_URL ? [process.env.APP_URL.replace(/\/+$/, '')] : []),
  ...(process.env.NG_ALLOWED_HOSTS
    ? process.env.NG_ALLOWED_HOSTS.split(',').map((h) => h.trim()).filter(Boolean).map((h) => `https://${h}`)
    : []),
]);

const isOriginAllowed = (origin, req) => {
  if (!origin) return true;
  if (allowedOrigins.has(origin)) return true;
  try {
    const originHost = new URL(origin).host;
    const forwardedHost = req.headers['x-forwarded-host'];
    const requestHost = typeof forwardedHost === 'string'
      ? forwardedHost.split(',')[0].trim()
      : req.headers.host;
    return Boolean(requestHost && originHost === requestHost);
  } catch {
    return false;
  }
};

app.use((req, res, next) => {
  cors({
    origin(origin, callback) {
      if (isOriginAllowed(origin, req)) return callback(null, true);
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    credentials: true,
  })(req, res, next);
});

// Block cross-origin state-changing API requests (CSRF safeguard for cookie auth).
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin, req)) {
      return res.status(403).json({ error: 'Cross-origin request blocked.' });
    }
  }
  return next();
});

// Strict request payload size limit.
app.use(express.json({ limit: '16kb' }));

app.get('/api/health', (req, res) => {
  const mode = getStorageMode();
  const statusCode = mode === 'unavailable' ? 503 : 200;

  res.status(statusCode).json({
    server: 'ok',
    database: mode === 'mongo' ? 'connected' : mode === 'memory' ? 'in-memory' : 'unavailable',
  });
});

app.use('/api/profile', require('./routes/profile'));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/coach', require('./routes/coach'));

// Unknown API routes return JSON 404 before SPA fallback.
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

// Serve built React frontend.
app.use(express.static(clientDistPath));

// Express 5-safe SPA fallback for client-side routes.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  return res.sendFile(path.join(clientDistPath, 'index.html'), (error) => {
    if (error) next(error);
  });
});

app.use((error, req, res, next) => {
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }

  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  if (error.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid identifier provided.' });
  }

  if (error.name === 'ValidationError') {
    return res.status(400).json({ error: 'Submitted data failed validation.' });
  }

  if (error.code === 11000) {
    return res.status(409).json({ error: 'A record with that value already exists.' });
  }

  if (
    error.name === 'MongooseError' ||
    error.name === 'MongoNetworkError' ||
    (error.message && error.message.includes('buffering timed out'))
  ) {
    console.error('[CreditWise] Database unavailable during request.');
    return res.status(503).json({
      error: 'Database is currently unavailable. Your changes were not saved.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  console.error('[CreditWise] Unhandled request error:', error.name || 'Error');
  return res.status(500).json({ error: 'An unexpected server error occurred.' });
});

const startServer = async () => {
  const connected = await connectDB();
  if (!connected && process.env.REQUIRE_MONGO === 'true') {
    console.error('[CreditWise] MongoDB is unavailable while REQUIRE_MONGO=true — persistence endpoints will return 503 until MongoDB connects.');
  }
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`CreditWise server listening on http://0.0.0.0:${port} (storage: ${getStorageMode()})`);
  });
  server.on('error', (error) => {
    console.error('[CreditWise] Server failed to bind port:', error.message);
    process.exitCode = 1;
  });
};

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
