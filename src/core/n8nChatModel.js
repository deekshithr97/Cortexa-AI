const logger = require('../utils/logger');

class N8nOpenRouterChatModel {
  constructor(apiClient, modelManager) {
    this.apiClient = apiClient;
    this.modelManager = modelManager;
    
    // n8n-style default parameters
    this.defaultParams = {
      model: 'gpt-3.5-turbo',
      temperature: 0.7,
      maxTokens: 1000,
      topP: 1,
      frequencyPenalty: 0,
      presencePenalty: 0,
      responseFormat: 'text', // 'text' or 'json'
      timeout: 30000,
      maxRetries: 3
    };
  }

  /**
   * n8n-style chat completion with comprehensive parameter support
   */
  async invoke(messages, options = {}) {
    const params = this.validateAndMergeParams(options);
    const sessionId = options.sessionId || 'n8n-session';
    
    try {
      logger.info('n8n OpenRouter Chat Model invoked', {
        sessionId,
        model: params.model,
        messageCount: messages.length,
        parameters: this.sanitizeParams(params)
      });

      // Validate model availability
      if (!this.modelManager.validateModel(params.model)) {
        throw new Error(`Model '${params.model}' is not available`);
      }

      const modelConfig = this.modelManager.getModel(params.model);
      
      // Prepare request data in OpenRouter format
      const requestData = {
        model: modelConfig.id,
        messages: this.formatMessages(messages),
        max_tokens: Math.min(params.maxTokens, modelConfig.maxTokens),
        temperature: params.temperature,
        top_p: params.topP,
        frequency_penalty: params.frequencyPenalty,
        presence_penalty: params.presencePenalty,
        stream: false // n8n typically doesn't use streaming
      };

      // Add response format if specified
      if (params.responseFormat === 'json') {
        requestData.response_format = { type: 'json_object' };
      }

      // Make the API request
      const response = await this.apiClient.makeRequest('/chat/completions', requestData, {
        sessionId,
        maxRetries: params.maxRetries,
        timeout: params.timeout
      });

      const result = this.formatResponse(response, params, sessionId);
      
      logger.info('n8n Chat Model response generated', {
        sessionId,
        model: params.model,
        responseLength: result.content.length,
        tokensUsed: result.usage.total_tokens,
        cost: result.cost
      });

      return result;

    } catch (error) {
      logger.error('n8n Chat Model error', {
        sessionId,
        model: params.model,
        error: error.message,
        parameters: this.sanitizeParams(params)
      });
      
      throw this.formatError(error, params.model);
    }
  }

  /**
   * Validate and merge parameters with defaults (n8n style)
   */
  validateAndMergeParams(options) {
    const params = { ...this.defaultParams, ...options };

    // Validate numeric parameters
    if (params.temperature < 0 || params.temperature > 2) {
      throw new Error('Temperature must be between 0 and 2');
    }
    
    if (params.topP < 0 || params.topP > 1) {
      throw new Error('Top P must be between 0 and 1');
    }
    
    if (params.frequencyPenalty < -2 || params.frequencyPenalty > 2) {
      throw new Error('Frequency Penalty must be between -2 and 2');
    }
    
    if (params.presencePenalty < -2 || params.presencePenalty > 2) {
      throw new Error('Presence Penalty must be between -2 and 2');
    }
    
    if (params.maxTokens < 1 || params.maxTokens > 32768) {
      throw new Error('Max Tokens must be between 1 and 32768');
    }
    
    if (!['text', 'json'].includes(params.responseFormat)) {
      throw new Error('Response Format must be either "text" or "json"');
    }

    return params;
  }

  /**
   * Format messages for OpenRouter API
   */
  formatMessages(messages) {
    if (!Array.isArray(messages)) {
      throw new Error('Messages must be an array');
    }

    return messages.map(msg => {
      if (typeof msg === 'string') {
        return { role: 'user', content: msg };
      }
      
      if (!msg.role || !msg.content) {
        throw new Error('Each message must have role and content properties');
      }
      
      if (!['system', 'user', 'assistant', 'function'].includes(msg.role)) {
        throw new Error('Message role must be system, user, assistant, or function');
      }
      
      return {
        role: msg.role,
        content: msg.content,
        ...(msg.name && { name: msg.name }),
        ...(msg.function_call && { function_call: msg.function_call })
      };
    });
  }

  /**
   * Format response in n8n style
   */
  formatResponse(response, params, sessionId) {
    const choice = response.choices[0];
    const message = choice.message;
    
    let content = message.content;
    
    // Parse JSON if response format is JSON
    if (params.responseFormat === 'json') {
      try {
        content = JSON.parse(content);
      } catch (error) {
        logger.warn('Failed to parse JSON response', { sessionId, error: error.message });
        // Return as text if JSON parsing fails
      }
    }

    const usage = response.usage || {};
    const cost = this.modelManager.calculateCost(
      params.model,
      usage.prompt_tokens || 0,
      usage.completion_tokens || 0
    );

    return {
      content,
      role: message.role,
      usage: {
        prompt_tokens: usage.prompt_tokens || 0,
        completion_tokens: usage.completion_tokens || 0,
        total_tokens: usage.total_tokens || 0
      },
      model: params.model,
      cost,
      finishReason: choice.finish_reason,
      sessionId,
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Format error for n8n consumption
   */
  formatError(error, model) {
    const errorMap = {
      'RATE_LIMIT': 'Rate limit exceeded. Please try again later.',
      'AUTH_ERROR': 'Authentication failed. Please check your API key.',
      'BAD_REQUEST': 'Invalid request parameters.',
      'SERVER_ERROR': 'OpenRouter server error. Please try again.',
      'TIMEOUT': 'Request timeout. Please try again.',
      'UNKNOWN': 'An unexpected error occurred.'
    };

    const message = errorMap[error.type] || error.message;
    
    const formattedError = new Error(message);
    formattedError.type = error.type || 'UNKNOWN';
    formattedError.model = model;
    formattedError.originalError = error;
    
    return formattedError;
  }

  /**
   * Get available models (n8n style - dynamic loading)
   */
  async getAvailableModels() {
    try {
      // Load dynamic models from OpenRouter
      await this.modelManager.loadAvailableModels(this.apiClient);
      
      const models = this.modelManager.getAllModels();
      
      // Format for n8n dropdown
      return Object.entries(models).map(([key, model]) => ({
        name: `${model.name} (${model.provider})`,
        value: key,
        description: `Context: ${model.contextLength} tokens | Cost: $${model.pricing.prompt}/1K prompt`
      }));
    } catch (error) {
      logger.error('Failed to load available models', { error: error.message });
      return [];
    }
  }

  /**
   * Sanitize parameters for logging
   */
  sanitizeParams(params) {
    return {
      model: params.model,
      temperature: params.temperature,
      maxTokens: params.maxTokens,
      topP: params.topP,
      frequencyPenalty: params.frequencyPenalty,
      presencePenalty: params.presencePenalty,
      responseFormat: params.responseFormat
    };
  }

  /**
   * n8n-style parameter descriptions for UI
   */
  getParameterDescriptions() {
    return {
      model: {
        displayName: 'Model',
        name: 'model',
        type: 'options',
        description: 'The model to use for completion',
        required: true,
        default: 'gpt-3.5-turbo'
      },
      temperature: {
        displayName: 'Sampling Temperature',
        name: 'temperature',
        type: 'number',
        description: 'Controls randomness. Higher values create more diverse output',
        default: 0.7,
        typeOptions: {
          minValue: 0,
          maxValue: 2,
          numberStepSize: 0.1
        }
      },
      maxTokens: {
        displayName: 'Maximum Number of Tokens',
        name: 'maxTokens',
        type: 'number',
        description: 'Maximum number of tokens to generate',
        default: 1000,
        typeOptions: {
          minValue: 1,
          maxValue: 32768
        }
      },
      topP: {
        displayName: 'Top P',
        name: 'topP',
        type: 'number',
        description: 'Nucleus sampling parameter',
        default: 1,
        typeOptions: {
          minValue: 0,
          maxValue: 1,
          numberStepSize: 0.1
        }
      },
      frequencyPenalty: {
        displayName: 'Frequency Penalty',
        name: 'frequencyPenalty',
        type: 'number',
        description: 'Reduce chance of repeating tokens',
        default: 0,
        typeOptions: {
          minValue: -2,
          maxValue: 2,
          numberStepSize: 0.1
        }
      },
      presencePenalty: {
        displayName: 'Presence Penalty',
        name: 'presencePenalty',
        type: 'number',
        description: 'Increase chance of talking about new topics',
        default: 0,
        typeOptions: {
          minValue: -2,
          maxValue: 2,
          numberStepSize: 0.1
        }
      },
      responseFormat: {
        displayName: 'Response Format',
        name: 'responseFormat',
        type: 'options',
        description: 'Format of the response',
        options: [
          { name: 'Text', value: 'text' },
          { name: 'JSON', value: 'json' }
        ],
        default: 'text'
      },
      timeout: {
        displayName: 'Timeout',
        name: 'timeout',
        type: 'number',
        description: 'Maximum request time in milliseconds',
        default: 30000,
        typeOptions: {
          minValue: 1000,
          maxValue: 300000
        }
      },
      maxRetries: {
        displayName: 'Max Retries',
        name: 'maxRetries',
        type: 'number',
        description: 'Maximum number of retry attempts',
        default: 3,
        typeOptions: {
          minValue: 0,
          maxValue: 10
        }
      }
    };
  }
}

module.exports = N8nOpenRouterChatModel;