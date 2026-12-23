const crypto = require('crypto');

const jwtSecret = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

if (!process.env.JWT_SECRET) {
  console.warn('[CreditWise] JWT_SECRET not set — using an ephemeral in-memory secret for this session.');
}

module.exports = { jwtSecret };
