require('dotenv').config();
const OpenRouterAPI = require('./api/openrouter');
const ModelManager = require('./core/modelManager');
const ConversationMemory = require('./core/conversationMemory');
const ErrorHandler = require('./core/errorHandler');
const N8nOpenRouterChatModel = require('./core/n8nChatModel');
const logger = require('./utils/logger');

class ChatbotCore {
  constructor(options = {}) {
    this.validateEnvironment();
    
    // Initialize components
    this.apiClient = new OpenRouterAPI(process.env.OPENROUTER_API_KEY);
    this.modelManager = new ModelManager();
    this.conversationMemory = new ConversationMemory({
      maxHistory: parseInt(process.env.MAX_HISTORY) || 50,
      persistToDisk: options.persistConversations !== false
    });
    this.errorHandler = new ErrorHandler(this.modelManager, this.apiClient);
    
    // n8n-style chat model interface
    this.n8nChatModel = new N8nOpenRouterChatModel(this.apiClient, this.modelManager);
    
    // Default settings
    this.defaultModel = process.env.DEFAULT_MODEL || 'gpt-3.5-turbo';
    this.isInitialized = false;
    
    logger.info('Chatbot core initialized', {
      defaultModel: this.defaultModel,
      modelsAvailable: this.modelManager.getAvailableModels().length
    });
  }

  validateEnvironment() {
    const requiredEnvVars = ['OPENROUTER_API_KEY'];
    const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);
    
    if (missingVars.length > 0) {
      throw new Error(`Missing required environment variables: ${missingVars.join(', ')}`);
    }
  }

  async initialize() {
    try {
      // Validate API key
      const isValidKey = await this.apiClient.validateApiKey();
      if (!isValidKey) {
        throw new Error('Invalid OpenRouter API key');
      }

      // Load available models dynamically (n8n style)
      await this.modelManager.loadAvailableModels(this.apiClient);

      // Log initialization success
      logger.info('Chatbot successfully initialized', {
        apiKeyValid: true,
        defaultModel: this.defaultModel,
        totalModels: this.modelManager.getAvailableModels().length
      });

      this.isInitialized = true;
      return true;
    } catch (error) {
      logger.error('Failed to initialize chatbot', { error: error.message });
      throw error;
    }
  }

  async sendMessage(sessionId, message, options = {}) {
    if (!this.isInitialized) {
      await this.initialize();
    }

    const startTime = Date.now();
    const model = options.model || this.getSessionModel(sessionId) || this.defaultModel;

    try {
      // Validate model
      if (!this.modelManager.validateModel(model)) {
        throw new Error(`Invalid model: ${model}`);
      }

      // Get or create conversation session
      let session = this.conversationMemory.getSession(sessionId);
      if (!session) {
        session = this.conversationMemory.createSession(sessionId, {
          model,
          ...options.sessionOptions
        });
      }

      // Add user message to conversation
      this.conversationMemory.addMessage(sessionId, {
        role: 'user',
        content: message
      });

      // Log the query
      logger.logQuery(sessionId, model, message, {
        messageLength: message.length,
        sessionMessageCount: session.messages.length
      });

      // Get contextual messages for the API call
      const contextMessages = this.conversationMemory.getContextualMessages(sessionId, {
        maxTokens: options.contextWindow || 4096,
        includeSystem: true
      });

      // Attempt the request with fallback handling
      const result = await this.errorHandler.handleRequestWithFallback(
        sessionId,
        contextMessages,
        model,
        {
          maxTokens: options.maxTokens,
          temperature: options.temperature,
          maxFallbackAttempts: options.maxFallbackAttempts || 3,
          ...options.requestOptions
        }
      );

      if (result.success) {
        const response = result.response;
        const assistantMessage = response.choices[0].message.content;

        // Add assistant response to conversation
        this.conversationMemory.addMessage(sessionId, {
          role: 'assistant',
          content: assistantMessage
        }, {
          tokens: response.usage?.total_tokens,
          cost: result.cost
        });

        // Update session model if fallback was used
        if (result.wasFallback) {
          this.conversationMemory.updateSessionModel(sessionId, result.modelUsed);
        }

        // Log the response
        logger.logResponse(sessionId, result.modelUsed, assistantMessage, {
          originalModel: model,
          wasFallback: result.wasFallback,
          attempts: result.attempts,
          duration: result.duration,
          cost: result.cost,
          tokens: response.usage?.total_tokens
        });

        // Log cost if available
        if (result.cost > 0) {
          logger.logCost(sessionId, result.modelUsed, response.usage?.total_tokens, result.cost);
        }

        return {
          success: true,
          message: assistantMessage,
          model: result.modelUsed,
          originalModel: model,
          wasFallback: result.wasFallback,
          attempts: result.attempts,
          duration: result.duration,
          cost: result.cost,
          usage: response.usage,
          sessionStats: this.conversationMemory.getSessionStats(sessionId)
        };
      } else {
        // All fallbacks failed
        const errorMessage = this.errorHandler.createUserFriendlyError(
          result.error,
          sessionId,
          model
        );

        logger.error('All fallback attempts failed', {
          sessionId,
          originalModel: model,
          attempts: result.attempts,
          fallbacksAttempted: result.fallbacksAttempted,
          error: result.error.message
        });

        return {
          success: false,
          error: errorMessage,
          originalModel: model,
          attempts: result.attempts,
          fallbacksAttempted: result.fallbacksAttempted,
          duration: result.duration
        };
      }
    } catch (error) {
      const duration = Date.now() - startTime;
      
      logger.logError(sessionId, model, error, {
        message: message.substring(0, 100) + '...',
        duration
      });

      return {
        success: false,
        error: `An unexpected error occurred: ${error.message}`,
        model,
        duration
      };
    }
  }

  // Session management methods
  createSession(sessionId, options = {}) {
    return this.conversationMemory.createSession(sessionId, options);
  }

  getSession(sessionId) {
    return this.conversationMemory.getSession(sessionId);
  }

  getSessionMessages(sessionId) {
    return this.conversationMemory.getSessionMessages(sessionId);
  }

  clearSession(sessionId) {
    this.conversationMemory.clearSession(sessionId);
    this.errorHandler.resetSessionAttempts(sessionId);
    return true;
  }

  deleteSession(sessionId) {
    const deleted = this.conversationMemory.deleteSession(sessionId);
    if (deleted) {
      this.errorHandler.resetSessionAttempts(sessionId);
    }
    return deleted;
  }

  getSessionModel(sessionId) {
    const session = this.conversationMemory.getSession(sessionId);
    return session?.metadata.currentModel;
  }

  setSessionModel(sessionId, model) {
    if (!this.modelManager.validateModel(model)) {
      throw new Error(`Invalid model: ${model}`);
    }
    this.conversationMemory.updateSessionModel(sessionId, model);
    return true;
  }

  // Model management methods
  getAvailableModels() {
    return this.modelManager.getAvailableModels();
  }

  getAllModels() {
    return this.modelManager.getAllModels();
  }

  getModelInfo(model) {
    return this.modelManager.getModelInfo(model);
  }

  getModelsByCategory(category) {
    return this.modelManager.getModelsByCategory(category);
  }

  getRecommendedModels(task = 'general') {
    return this.modelManager.getRecommendedModels(task);
  }

  compareModels(models) {
    return this.modelManager.compareModels(models);
  }

  // Statistics and monitoring
  getSessionStats(sessionId) {
    return this.conversationMemory.getSessionStats(sessionId);
  }

  getAllSessionsStats() {
    return this.conversationMemory.getActiveSessionsStats();
  }

  getModelStats() {
    return this.modelManager.getModelStats();
  }

  // Conversation export
  exportSession(sessionId, format = 'json') {
    return this.conversationMemory.exportSession(sessionId, format);
  }

  // Health check
  async healthCheck() {
    try {
      const isApiValid = await this.apiClient.validateApiKey();
      const stats = this.getAllSessionsStats();
      
      return {
        status: 'healthy',
        apiKey: isApiValid ? 'valid' : 'invalid',
        initialized: this.isInitialized,
        activeSessions: stats.active,
        totalSessions: stats.total,
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error.message,
        timestamp: new Date().toISOString()
      };
    }
  }

  // n8n-style chat completion method
  async n8nInvoke(messages, options = {}) {
    if (!this.isInitialized) {
      await this.initialize();
    }

    return await this.n8nChatModel.invoke(messages, options);
  }

  // Get available models for n8n dropdown
  async getN8nModels() {
    if (!this.isInitialized) {
      await this.initialize();
    }

    return await this.n8nChatModel.getAvailableModels();
  }

  // Get n8n parameter descriptions
  getN8nParameters() {
    return this.n8nChatModel.getParameterDescriptions();
  }

  // Graceful shutdown
  async shutdown() {
    logger.info('Shutting down chatbot core...');
    
    // Save any pending conversations
    const sessions = this.conversationMemory.getAllSessions();
    for (const sessionId of sessions) {
      this.conversationMemory.saveSession(sessionId);
    }
    
    logger.info('Chatbot core shutdown complete');
  }
}

module.exports = ChatbotCore;