const axios = require('axios');
const logger = require('../utils/logger');

class OpenRouterAPI {
  constructor(apiKey, baseURL = 'https://openrouter.ai/api/v1') {
    this.apiKey = apiKey;
    this.baseURL = baseURL;
    this.client = this.createAxiosClient();
  }

  createAxiosClient() {
    return axios.create({
      baseURL: this.baseURL,
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://github.com/yourusername/openrouter-chatbot',
        'X-Title': 'OpenRouter Chatbot'
      },
      timeout: parseInt(process.env.REQUEST_TIMEOUT) || 30000
    });
  }

  async makeRequest(endpoint, data, options = {}) {
    const startTime = Date.now();
    const { retries = 0, maxRetries = 3, sessionId = 'unknown' } = options;

    try {
      logger.debug(`Making API request to ${endpoint}`, {
        sessionId,
        model: data.model,
        attempt: retries + 1,
        maxRetries: maxRetries + 1
      });

      const response = await this.client.post(endpoint, data);
      const duration = Date.now() - startTime;

      logger.logPerformance(
        sessionId,
        data.model,
        duration,
        response.data.usage?.total_tokens || 0
      );

      return response.data;
    } catch (error) {
      const duration = Date.now() - startTime;
      
      logger.error(`API request failed`, {
        sessionId,
        model: data.model,
        endpoint,
        attempt: retries + 1,
        duration,
        error: error.message,
        status: error.response?.status,
        statusText: error.response?.statusText
      });

      // Handle specific error types
      if (this.shouldRetry(error, retries, maxRetries)) {
        const delay = this.calculateRetryDelay(retries);
        logger.warn(`Retrying request after ${delay}ms`, {
          sessionId,
          model: data.model,
          attempt: retries + 2,
          reason: this.getErrorReason(error)
        });
        
        await this.sleep(delay);
        return this.makeRequest(endpoint, data, { 
          ...options, 
          retries: retries + 1 
        });
      }

      throw this.createCustomError(error, sessionId, data.model);
    }
  }

  shouldRetry(error, retries, maxRetries) {
    if (retries >= maxRetries) return false;

    const status = error.response?.status;
    const retryableStatuses = [429, 500, 502, 503, 504];
    
    return retryableStatuses.includes(status) || 
           error.code === 'ECONNRESET' ||
           error.code === 'ETIMEDOUT';
  }

  calculateRetryDelay(retries) {
    const baseDelay = parseInt(process.env.RETRY_DELAY) || 1000;
    return baseDelay * Math.pow(2, retries); // Exponential backoff
  }

  getErrorReason(error) {
    const status = error.response?.status;
    if (status === 429) return 'rate_limit';
    if (status >= 500) return 'server_error';
    if (error.code === 'ETIMEDOUT') return 'timeout';
    if (error.code === 'ECONNRESET') return 'connection_reset';
    return 'unknown';
  }

  createCustomError(error, sessionId, model) {
    const status = error.response?.status;
    const data = error.response?.data;

    let customError;
    
    if (status === 429) {
      const retryAfter = error.response.headers['retry-after'] || 60;
      logger.logRateLimit(sessionId, model, retryAfter);
      customError = new Error(`Rate limit exceeded. Retry after ${retryAfter} seconds`);
      customError.type = 'RATE_LIMIT';
      customError.retryAfter = retryAfter;
    } else if (status === 401) {
      customError = new Error('Invalid API key');
      customError.type = 'AUTH_ERROR';
    } else if (status === 400) {
      customError = new Error(`Bad request: ${data?.error?.message || 'Invalid parameters'}`);
      customError.type = 'BAD_REQUEST';
    } else if (status >= 500) {
      customError = new Error(`Server error: ${status}`);
      customError.type = 'SERVER_ERROR';
    } else if (error.code === 'ETIMEDOUT') {
      customError = new Error('Request timeout');
      customError.type = 'TIMEOUT';
    } else {
      customError = new Error(`API request failed: ${error.message}`);
      customError.type = 'UNKNOWN';
    }

    customError.originalError = error;
    customError.sessionId = sessionId;
    customError.model = model;
    
    return customError;
  }

  async chatCompletion(messages, model, options = {}) {
    const data = {
      model,
      messages,
      max_tokens: options.maxTokens || 1000,
      temperature: options.temperature || 0.7,
      stream: options.stream || false,
      ...options.additionalParams
    };

    return this.makeRequest('/chat/completions', data, options);
  }

  async getModels() {
    try {
      const response = await this.client.get('/models');
      return response.data.data || [];
    } catch (error) {
      logger.error('Failed to fetch available models', { error: error.message });
      throw new Error(`Failed to fetch models: ${error.message}`);
    }
  }

  async validateApiKey() {
    try {
      await this.getModels();
      return true;
    } catch (error) {
      return false;
    }
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = OpenRouterAPI;