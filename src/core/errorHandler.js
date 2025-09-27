const logger = require('../utils/logger');

class ErrorHandler {
  constructor(modelManager, apiClient) {
    this.modelManager = modelManager;
    this.apiClient = apiClient;
    this.fallbackAttempts = new Map(); // Track fallback attempts per session
  }

  async handleRequestWithFallback(sessionId, messages, model, options = {}) {
    const startTime = Date.now();
    let currentModel = model;
    let lastError = null;
    let attempts = 0;
    const maxAttempts = options.maxFallbackAttempts || 3;

    // Get fallback chain for the model
    const fallbackChain = this.modelManager.getFallbackChain(currentModel);
    const allModelsToTry = [currentModel, ...fallbackChain];

    for (const modelToTry of allModelsToTry) {
      attempts++;
      
      if (attempts > maxAttempts) {
        logger.error('Max fallback attempts exceeded', {
          sessionId,
          originalModel: model,
          attempts,
          lastError: lastError?.message
        });
        break;
      }

      try {
        logger.debug(`Attempting request with model: ${modelToTry}`, {
          sessionId,
          attempt: attempts,
          originalModel: model
        });

        // Validate model exists
        if (!this.modelManager.validateModel(modelToTry)) {
          throw new Error(`Model ${modelToTry} not found in configuration`);
        }

        // Get model configuration
        const modelConfig = this.modelManager.getModel(modelToTry);
        
        // Prepare request options
        const requestOptions = {
          ...options,
          sessionId,
          maxTokens: Math.min(options.maxTokens || 1000, modelConfig.maxTokens),
          temperature: options.temperature || modelConfig.temperature
        };

        // Make the API request
        const response = await this.apiClient.chatCompletion(
          messages,
          modelConfig.id,
          requestOptions
        );

        // Success - log if we used a fallback
        if (modelToTry !== model) {
          logger.logFallback(sessionId, model, modelToTry, 'successful_fallback');
        }

        // Calculate cost
        const cost = this.calculateResponseCost(modelToTry, response);

        return {
          success: true,
          response,
          modelUsed: modelToTry,
          originalModel: model,
          attempts,
          cost,
          duration: Date.now() - startTime,
          wasFallback: modelToTry !== model
        };

      } catch (error) {
        lastError = error;
        
        logger.logError(sessionId, modelToTry, error, {
          attempt: attempts,
          originalModel: model,
          fallbackChain
        });

        // Determine if we should continue trying fallbacks
        if (!this.shouldAttemptFallback(error, attempts, maxAttempts)) {
          break;
        }

        // Log fallback attempt
        if (attempts < allModelsToTry.length) {
          const nextModel = allModelsToTry[attempts];
          logger.logFallback(
            sessionId, 
            modelToTry, 
            nextModel, 
            this.getErrorReason(error)
          );
        }

        // Wait before retry for rate limits
        if (error.type === 'RATE_LIMIT') {
          const delay = Math.min(error.retryAfter * 1000 || 5000, 30000);
          logger.warn(`Rate limited, waiting ${delay}ms before fallback`, {
            sessionId,
            model: modelToTry,
            retryAfter: error.retryAfter
          });
          await this.sleep(delay);
        }
      }
    }

    // All fallbacks failed
    return {
      success: false,
      error: lastError,
      modelUsed: null,
      originalModel: model,
      attempts,
      duration: Date.now() - startTime,
      fallbacksAttempted: allModelsToTry.slice(1, attempts)
    };
  }

  shouldAttemptFallback(error, attempts, maxAttempts) {
    // Don't attempt fallback if we've exceeded max attempts
    if (attempts >= maxAttempts) {
      return false;
    }

    // Don't fallback for authentication errors
    if (error.type === 'AUTH_ERROR') {
      return false;
    }

    // Don't fallback for bad requests (likely won't work with other models either)
    if (error.type === 'BAD_REQUEST') {
      return false;
    }

    // Attempt fallback for these error types
    const fallbackableErrors = [
      'RATE_LIMIT',
      'SERVER_ERROR',
      'TIMEOUT',
      'UNKNOWN'
    ];

    return fallbackableErrors.includes(error.type);
  }

  getErrorReason(error) {
    const reasonMap = {
      'RATE_LIMIT': 'rate_limit_exceeded',
      'SERVER_ERROR': 'server_unavailable',
      'TIMEOUT': 'request_timeout',
      'AUTH_ERROR': 'authentication_failed',
      'BAD_REQUEST': 'invalid_request',
      'UNKNOWN': 'unknown_error'
    };

    return reasonMap[error.type] || 'unknown_error';
  }

  calculateResponseCost(modelKey, response) {
    try {
      const usage = response.usage;
      if (!usage) return 0;

      return this.modelManager.calculateCost(
        modelKey,
        usage.prompt_tokens || 0,
        usage.completion_tokens || 0
      );
    } catch (error) {
      logger.warn('Failed to calculate response cost', {
        modelKey,
        error: error.message
      });
      return 0;
    }
  }

  // Smart model selection based on error patterns
  selectAlternativeModel(sessionId, failedModel, errorType) {
    const sessionKey = `${sessionId}_${failedModel}`;
    const attempts = this.fallbackAttempts.get(sessionKey) || 0;
    
    // Track fallback attempts
    this.fallbackAttempts.set(sessionKey, attempts + 1);

    // Clean up old attempts (older than 1 hour)
    this.cleanupOldAttempts();

    let alternatives = [];

    switch (errorType) {
      case 'RATE_LIMIT':
        // For rate limits, prefer models from different providers
        alternatives = this.getModelsByDifferentProvider(failedModel);
        break;
      
      case 'SERVER_ERROR':
        // For server errors, try models with better reliability
        alternatives = this.getReliableModels(failedModel);
        break;
      
      case 'TIMEOUT':
        // For timeouts, prefer faster models
        alternatives = this.getFasterModels(failedModel);
        break;
      
      default:
        // Use standard fallback chain
        alternatives = this.modelManager.getFallbackChain(failedModel);
    }

    // Filter out models we've already failed with recently
    const recentFailures = this.getRecentFailures(sessionId);
    alternatives = alternatives.filter(model => !recentFailures.includes(model));

    return alternatives[0] || this.modelManager.getRecommendedModels('general')[0];
  }

  getModelsByDifferentProvider(failedModel) {
    const failedModelConfig = this.modelManager.getModel(failedModel);
    const allModels = this.modelManager.getAllModels();
    
    return Object.entries(allModels)
      .filter(([key, model]) => 
        key !== failedModel && model.provider !== failedModelConfig.provider
      )
      .sort((a, b) => {
        // Sort by cost-effectiveness
        const costA = (a[1].pricing.prompt + a[1].pricing.completion) / 2;
        const costB = (b[1].pricing.prompt + b[1].pricing.completion) / 2;
        return costA - costB;
      })
      .map(([key]) => key);
  }

  getReliableModels(failedModel) {
    // Return models known for reliability (premium models)
    const reliable = this.modelManager.getModelsByCategory('premium');
    return Object.keys(reliable).filter(key => key !== failedModel);
  }

  getFasterModels(failedModel) {
    // Return budget models which are typically faster
    const fast = this.modelManager.getModelsByCategory('budget');
    return Object.keys(fast).filter(key => key !== failedModel);
  }

  getRecentFailures(sessionId) {
    // Return models that have failed recently for this session
    const oneHourAgo = Date.now() - (60 * 60 * 1000);
    const recentFailures = [];
    
    for (const [key, timestamp] of this.fallbackAttempts.entries()) {
      if (key.startsWith(sessionId) && timestamp > oneHourAgo) {
        const model = key.split('_').slice(1).join('_');
        recentFailures.push(model);
      }
    }
    
    return recentFailures;
  }

  cleanupOldAttempts() {
    const oneHourAgo = Date.now() - (60 * 60 * 1000);
    
    for (const [key, timestamp] of this.fallbackAttempts.entries()) {
      if (timestamp < oneHourAgo) {
        this.fallbackAttempts.delete(key);
      }
    }
  }

  // Handle specific error types
  async handleRateLimit(sessionId, model, retryAfter) {
    const delay = Math.min(retryAfter * 1000, 60000); // Max 1 minute wait
    
    logger.logRateLimit(sessionId, model, retryAfter);
    
    // Suggest alternative model for immediate use
    const alternative = this.selectAlternativeModel(sessionId, model, 'RATE_LIMIT');
    
    return {
      shouldRetry: true,
      retryDelay: delay,
      alternativeModel: alternative,
      message: `Rate limit exceeded for ${model}. Suggesting ${alternative} as alternative.`
    };
  }

  async handleServerError(sessionId, model, error) {
    logger.error('Server error encountered', {
      sessionId,
      model,
      error: error.message
    });

    const alternative = this.selectAlternativeModel(sessionId, model, 'SERVER_ERROR');
    
    return {
      shouldRetry: false, // Don't retry server errors immediately
      alternativeModel: alternative,
      message: `Server error with ${model}. Switching to ${alternative}.`
    };
  }

  async handleTimeout(sessionId, model) {
    logger.warn('Request timeout', { sessionId, model });

    const alternative = this.selectAlternativeModel(sessionId, model, 'TIMEOUT');
    
    return {
      shouldRetry: false,
      alternativeModel: alternative,
      message: `Request timeout with ${model}. Switching to faster model ${alternative}.`
    };
  }

  // Create user-friendly error messages
  createUserFriendlyError(error, sessionId, model) {
    const errorMessages = {
      'RATE_LIMIT': `I'm being rate limited by ${model}. Let me try a different model...`,
      'SERVER_ERROR': `${model} is currently unavailable. Switching to a backup model...`,
      'TIMEOUT': `${model} is taking too long to respond. Let me try a faster model...`,
      'AUTH_ERROR': 'There\'s an authentication issue with the API key. Please check your configuration.',
      'BAD_REQUEST': 'There was an issue with the request format. Please try rephrasing your message.',
      'UNKNOWN': 'An unexpected error occurred. Attempting to use a different model...'
    };

    return errorMessages[error.type] || 'An error occurred while processing your request.';
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Get error statistics
  getErrorStats(sessionId = null) {
    const stats = {
      totalAttempts: 0,
      successfulFallbacks: 0,
      failedModels: {},
      errorTypes: {},
      sessionStats: {}
    };

    // This would typically come from persistent storage
    // For now, return basic stats from current session
    return stats;
  }

  // Reset fallback attempts for a session
  resetSessionAttempts(sessionId) {
    const keysToDelete = [];
    for (const key of this.fallbackAttempts.keys()) {
      if (key.startsWith(sessionId)) {
        keysToDelete.push(key);
      }
    }
    
    keysToDelete.forEach(key => this.fallbackAttempts.delete(key));
    
    logger.info('Reset fallback attempts for session', { sessionId });
  }
}

module.exports = ErrorHandler;