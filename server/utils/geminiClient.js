const { GoogleGenAI } = require('@google/genai');

const DEFAULT_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const DEFAULT_TIMEOUT_MS = 25000;
const MAX_RETRIES = 2;

class CoachServiceError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.name = 'CoachServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

let cachedClient = null;
let cachedApiKey = null;

const getGeminiClient = (apiKeyOverride) => {
  const apiKey = (apiKeyOverride !== undefined ? apiKeyOverride : process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new CoachServiceError(
      503,
      'MISSING_API_KEY',
      'CreditWise Coach is not configured yet. Add GEMINI_API_KEY to server/.env or Settings > Secrets and restart the server.'
    );
  }

  if (cachedClient && cachedApiKey === apiKey) {
    return cachedClient;
  }

  cachedApiKey = apiKey;
  cachedClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return cachedClient;
};

const extractErrorStatus = (error) => {
  if (!error) return null;
  if (typeof error.status === 'number') return error.status;
  if (typeof error.statusCode === 'number') return error.statusCode;
  if (typeof error.code === 'number') return error.code;
  const msg = String(error.message || '');
  if (/\b429\b|RESOURCE_EXHAUSTED/i.test(msg)) return 429;
  if (/\b403\b|PERMISSION_DENIED/i.test(msg)) return 403;
  if (/\b401\b|UNAUTHENTICATED/i.test(msg)) return 401;
  if (/API_KEY_INVALID|\b400\b/i.test(msg)) return 400;
  if (/\b404\b|NOT_FOUND/i.test(msg)) return 404;
  if (/\b503\b|UNAVAILABLE/i.test(msg)) return 503;
  if (/\b504\b|DEADLINE_EXCEEDED/i.test(msg)) return 504;
  return null;
};

const isRetryableError = (error) => {
  if (!error) return false;
  if (error.name === 'AbortError' || error.code === 'TIMEOUT') return false;
  const status = extractErrorStatus(error);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) return true;
  const code = String(error.code || '');
  return ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND'].includes(code);
};

const mapUpstreamError = (error) => {
  if (error instanceof CoachServiceError) return error;

  if (error?.name === 'AbortError' || error?.code === 'ETIMEDOUT') {
    return new CoachServiceError(
      504,
      'TIMEOUT',
      'The AI coach took too long to respond. Please try again.'
    );
  }

  const status = extractErrorStatus(error);
  const message = String(error?.message || '');

  if (status === 429) {
    return new CoachServiceError(
      429,
      'RATE_LIMITED',
      'CreditWise Coach is receiving too many requests right now. Please wait a moment and try again.'
    );
  }

  if (status === 403 || status === 401 || /API_KEY_INVALID/i.test(message)) {
    return new CoachServiceError(
      502,
      'INVALID_API_KEY',
      'Unable to authenticate with Gemini. Check GEMINI_API_KEY in server/.env or Settings > Secrets.'
    );
  }

  if (status === 404) {
    return new CoachServiceError(
      502,
      'MODEL_NOT_FOUND',
      'The configured Gemini model could not be found. Check GEMINI_MODEL in your server environment.'
    );
  }

  return new CoachServiceError(
    502,
    'UPSTREAM_ERROR',
    'CreditWise Coach could not generate a response right now. Please try again.'
  );
};

const buildInteractionInput = (message, history = []) => {
  if (!Array.isArray(history) || history.length === 0) {
    return message;
  }

  const steps = history.map((turn) => {
    if (turn.role === 'assistant') {
      return {
        type: 'model_output',
        content: [{ type: 'text', text: turn.content }],
      };
    }
    return {
      type: 'user_input',
      content: [{ type: 'text', text: turn.content }],
    };
  });

  steps.push({
    type: 'user_input',
    content: [{ type: 'text', text: message }],
  });

  return steps;
};

const withTimeout = (promise, timeoutMs) => {
  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error('Gemini request timed out.');
      err.name = 'AbortError';
      reject(err);
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timerId);
  });
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const generateCoachReply = async ({
  message,
  history = [],
  systemInstruction,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxRetries = MAX_RETRIES,
  apiKeyOverride,
  createInteractionFn,
  sleepFn = sleep,
}) => {
  const execute = createInteractionFn || (async (params) => {
    const client = getGeminiClient(apiKeyOverride);
    return client.interactions.create(params);
  });

  const thinkingLevel = process.env.GEMINI_THINKING_LEVEL || 'minimal';
  const payload = {
    model: process.env.GEMINI_MODEL || DEFAULT_MODEL,
    input: buildInteractionInput(message, history),
    system_instruction: systemInstruction,
    generation_config: { thinking_level: thinkingLevel },
    store: false,
  };

  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const interaction = await withTimeout(execute(payload), timeoutMs);
      const reply = typeof interaction?.output_text === 'string' ? interaction.output_text.trim() : '';
      if (!reply) {
        throw new CoachServiceError(
          502,
          'EMPTY_RESPONSE',
          'CreditWise Coach returned an empty response. Please try rephrasing your question.'
        );
      }
      return reply;
    } catch (error) {
      lastError = error;
      if (error instanceof CoachServiceError && error.code === 'MISSING_API_KEY') {
        throw error;
      }
      if (attempt < maxRetries && isRetryableError(error)) {
        const delayMs = 300 * (2 ** attempt);
        await sleepFn(delayMs);
        continue;
      }
      throw mapUpstreamError(error);
    }
  }

  throw mapUpstreamError(lastError);
};

module.exports = {
  CoachServiceError,
  getGeminiClient,
  buildInteractionInput,
  generateCoachReply,
};
