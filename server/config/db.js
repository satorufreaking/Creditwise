const mongoose = require('mongoose');

// Fail fast instead of buffering operations when MongoDB is offline.
mongoose.set('bufferCommands', false);

const isDbConnected = () => mongoose.connection.readyState === 1;
const isPreviewMemoryMode = () => process.env.PREVIEW_MEMORY_MODE === 'true';
const isMongoConfigured = () => Boolean((process.env.MONGO_URI || '').trim());
const isMongoRequired = () => !isPreviewMemoryMode() && (process.env.REQUIRE_MONGO === 'true' || isMongoConfigured());

/**
 * Returns the active storage backend:
 * - 'memory'      -> When PREVIEW_MEMORY_MODE=true, or when MONGO_URI is unset and REQUIRE_MONGO is not true
 * - 'mongo'       -> MongoDB is connected and ready
 * - 'unavailable' -> MongoDB is configured/required, but currently disconnected
 */
const getStorageMode = () => {
  if (isPreviewMemoryMode()) return 'memory';
  if (isDbConnected()) return 'mongo';
  if (!isMongoRequired()) return 'memory';
  return 'unavailable';
};

const connectDB = async () => {
  if (isPreviewMemoryMode()) {
    console.warn('[CreditWise] Temporary in-memory preview mode enabled (PREVIEW_MEMORY_MODE=true) — data will NOT survive server restarts.');
    return false;
  }

  const mongoUri = (process.env.MONGO_URI || '').trim();

  if (!mongoUri) {
    if (process.env.REQUIRE_MONGO === 'true') {
      console.error('[CreditWise] REQUIRE_MONGO=true but MONGO_URI is not configured.');
      return false;
    }
    console.warn('[CreditWise] MONGO_URI is not configured — running with in-memory storage (data resets on restart).');
    return false;
  }

  mongoose.connection.removeAllListeners('error');
  mongoose.connection.removeAllListeners('disconnected');

  let connecting = true;
  mongoose.connection.on('error', (error) => {
    if (!connecting) {
      console.error('[CreditWise] MongoDB connection error:', error.message);
    }
  });

  mongoose.connection.on('disconnected', () => {
    if (!connecting) {
      console.warn('[CreditWise] MongoDB disconnected.');
    }
  });

  try {
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
    connecting = false;
    console.log('[CreditWise] MongoDB connected.');
    return true;
  } catch (error) {
    connecting = false;
    console.error('[CreditWise] MongoDB connection failed:', error.message);
    return false;
  }
};

module.exports = connectDB;
module.exports.isDbConnected = isDbConnected;
module.exports.isMongoConfigured = isMongoConfigured;
module.exports.isMongoRequired = isMongoRequired;
module.exports.getStorageMode = getStorageMode;
