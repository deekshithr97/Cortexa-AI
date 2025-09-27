const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

class ModelManager {
  constructor() {
    this.models = {};
    this.fallbackChains = {};
    this.loadModelConfig();
  }

  loadModelConfig() {
    try {
      const configPath = path.join(process.cwd(), 'config', 'models.json');
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      
      this.models = config.models;
      this.fallbackChains = config.fallbackChains;
      this.modelCategories = config.modelCategories;
      
      logger.info('Model configuration loaded', {
        totalModels: Object.keys(this.models).length,
        categories: Object.keys(this.modelCategories).length
      });
    } catch (error) {
      logger.error('Failed to load model configuration', { error: error.message });
      throw new Error(`Failed to load model configuration: ${error.message}`);
    }
  }

  getModel(modelKey) {
    // Try direct key lookup first
    if (this.models[modelKey]) {
      return this.models[modelKey];
    }
    
    // Try formatted key lookup
    const formattedKey = this.formatModelKey(modelKey);
    if (this.models[formattedKey]) {
      return this.models[formattedKey];
    }
    
    // Try lookup by model ID (for dynamic models)
    const modelEntry = Object.entries(this.models).find(([key, model]) => model.id === modelKey);
    if (modelEntry) {
      return modelEntry[1];
    }
    
    throw new Error(`Model '${modelKey}' not found in configuration`);
  }

  getAllModels() {
    return this.models;
  }

  getModelsByCategory(category) {
    const modelKeys = this.modelCategories[category];
    if (!modelKeys) {
      throw new Error(`Category '${category}' not found`);
    }
    
    return modelKeys.reduce((result, key) => {
      result[key] = this.models[key];
      return result;
    }, {});
  }

  getAvailableModels() {
    return Object.keys(this.models);
  }

  getFallbackChain(modelKey) {
    return this.fallbackChains[modelKey] || this.fallbackChains.default || [];
  }

  selectOptimalModel(requirements = {}) {
    const {
      budget = 'balanced',
      capability = 'text',
      contextLength = 0,
      speed = 'normal'
    } = requirements;

    let candidates = Object.entries(this.models);

    // Filter by capability
    if (capability !== 'text') {
      candidates = candidates.filter(([key, model]) => 
        model.capabilities.includes(capability)
      );
    }

    // Filter by context length requirement
    if (contextLength > 0) {
      candidates = candidates.filter(([key, model]) => 
        model.contextLength >= contextLength
      );
    }

    // Filter by budget category
    if (budget !== 'balanced') {
      const categoryModels = this.modelCategories[budget] || [];
      candidates = candidates.filter(([key, model]) => 
        categoryModels.includes(key)
      );
    }

    if (candidates.length === 0) {
      logger.warn('No models match requirements, falling back to default', requirements);
      return process.env.DEFAULT_MODEL || 'gpt-3.5-turbo';
    }

    // Sort by cost-effectiveness (lower cost per token is better)
    candidates.sort(([keyA, modelA], [keyB, modelB]) => {
      const costA = (modelA.pricing.prompt + modelA.pricing.completion) / 2;
      const costB = (modelB.pricing.prompt + modelB.pricing.completion) / 2;
      return costA - costB;
    });

    const selectedModel = candidates[0][0];
    logger.info('Model selected based on requirements', {
      selectedModel,
      requirements,
      candidatesCount: candidates.length
    });

    return selectedModel;
  }

  // n8n-style dynamic model loading from OpenRouter
  async loadAvailableModels(apiClient) {
    try {
      logger.info('Loading available models from OpenRouter...');
      const models = await apiClient.getModels();
      
      // Filter and format models in n8n style
      const formattedModels = {};
      
      for (const model of models) {
        // Only include chat models
        if (model.id && model.id.includes('chat') || model.context_length > 0) {
          const key = this.formatModelKey(model.id);
          formattedModels[key] = {
            id: model.id,
            name: model.name || model.id,
            provider: this.extractProvider(model.id),
            contextLength: model.context_length || 4096,
            pricing: {
              prompt: parseFloat(model.pricing?.prompt || '0'),
              completion: parseFloat(model.pricing?.completion || '0')
            },
            capabilities: this.inferCapabilities(model),
            maxTokens: Math.min(model.context_length || 4096, 4096),
            temperature: 0.7,
            available: true
          };
        }
      }
      
      // Merge with static configuration
      this.models = { ...this.models, ...formattedModels };
      
      logger.info('Dynamic model loading completed', {
        staticModels: Object.keys(this.models).length - Object.keys(formattedModels).length,
        dynamicModels: Object.keys(formattedModels).length,
        totalModels: Object.keys(this.models).length
      });
      
      return formattedModels;
    } catch (error) {
      logger.warn('Failed to load dynamic models, using static configuration', {
        error: error.message
      });
      return {};
    }
  }

  formatModelKey(modelId) {
    return modelId.replace(/[^a-zA-Z0-9-]/g, '-').toLowerCase();
  }

  extractProvider(modelId) {
    const parts = modelId.split('/');
    if (parts.length > 1) {
      const provider = parts[0];
      return provider.charAt(0).toUpperCase() + provider.slice(1);
    }
    return 'Unknown';
  }

  inferCapabilities(model) {
    const capabilities = ['text'];
    const modelName = (model.name || model.id).toLowerCase();
    
    if (modelName.includes('vision') || modelName.includes('gpt-4') && modelName.includes('turbo')) {
      capabilities.push('vision');
    }
    if (modelName.includes('code') || modelName.includes('copilot')) {
      capabilities.push('code');
    }
    if (modelName.includes('reasoning') || modelName.includes('claude')) {
      capabilities.push('reasoning');
    }
    
    return capabilities;
  }

  calculateCost(model, promptTokens, completionTokens) {
    const modelConfig = this.getModel(model);
    const promptCost = (promptTokens / 1000) * modelConfig.pricing.prompt;
    const completionCost = (completionTokens / 1000) * modelConfig.pricing.completion;
    return promptCost + completionCost;
  }

  getModelInfo(modelKey) {
    const model = this.getModel(modelKey);
    return {
      key: modelKey,
      name: model.name,
      provider: model.provider,
      contextLength: model.contextLength,
      capabilities: model.capabilities,
      pricing: model.pricing,
      maxTokens: model.maxTokens
    };
  }

  compareModels(modelKeys) {
    return modelKeys.map(key => this.getModelInfo(key));
  }

  validateModel(modelKey) {
    // Check if the model exists directly by key
    if (this.models.hasOwnProperty(modelKey)) {
      return true;
    }
    
    // Check if the model exists by formatted key
    const formattedKey = this.formatModelKey(modelKey);
    if (this.models.hasOwnProperty(formattedKey)) {
      return true;
    }
    
    // Check if the model exists by ID (for dynamic models)
    const modelById = Object.values(this.models).find(model => model.id === modelKey);
    return !!modelById;
  }

  getRecommendedModels(task = 'general') {
    const recommendations = {
      general: ['gpt-3.5-turbo', 'claude-3-haiku', 'mixtral-8x7b'],
      coding: ['gpt-4', 'claude-3-sonnet', 'llama-3-70b'],
      analysis: ['claude-3-opus', 'gpt-4-turbo', 'claude-3-sonnet'],
      creative: ['gpt-4', 'claude-3-opus', 'mixtral-8x7b'],
      budget: ['claude-3-haiku', 'mixtral-8x7b', 'gemini-pro'],
      premium: ['gpt-4-turbo', 'claude-3-opus', 'gpt-4']
    };

    return recommendations[task] || recommendations.general;
  }

  // Dynamic model selection based on conversation context
  selectModelForContext(messages, currentModel, options = {}) {
    const messageCount = messages.length;
    const totalTokens = this.estimateTokens(messages);
    const hasCode = messages.some(msg => 
      msg.content.includes('```') || 
      msg.content.includes('function') || 
      msg.content.includes('class')
    );

    let recommendedModel = currentModel;

    // Switch to more powerful model for complex conversations
    if (messageCount > 10 && !this.modelCategories.premium.includes(currentModel)) {
      recommendedModel = this.selectOptimalModel({ 
        budget: 'balanced', 
        capability: hasCode ? 'code' : 'text' 
      });
      logger.info('Suggesting model upgrade for complex conversation', {
        currentModel,
        recommendedModel,
        messageCount,
        hasCode
      });
    }

    // Switch to budget model for simple queries
    if (messageCount <= 2 && totalTokens < 500 && !hasCode) {
      recommendedModel = this.selectOptimalModel({ budget: 'budget' });
    }

    // Check context length requirements
    const modelConfig = this.getModel(currentModel);
    if (totalTokens > modelConfig.contextLength * 0.8) {
      const modelsWithLargerContext = Object.entries(this.models)
        .filter(([key, model]) => model.contextLength > modelConfig.contextLength)
        .sort((a, b) => a[1].contextLength - b[1].contextLength);
      
      if (modelsWithLargerContext.length > 0) {
        recommendedModel = modelsWithLargerContext[0][0];
        logger.warn('Context length approaching limit, suggesting model switch', {
          currentModel,
          recommendedModel,
          currentTokens: totalTokens,
          currentLimit: modelConfig.contextLength
        });
      }
    }

    return recommendedModel;
  }

  estimateTokens(messages) {
    // Simple token estimation (roughly 4 characters per token)
    return messages.reduce((total, msg) => 
      total + Math.ceil(msg.content.length / 4), 0
    );
  }

  // Get model statistics
  getModelStats() {
    const stats = {
      totalModels: Object.keys(this.models).length,
      providers: [...new Set(Object.values(this.models).map(m => m.provider))],
      categories: Object.keys(this.modelCategories),
      averageCost: 0,
      averageContextLength: 0
    };

    const costs = Object.values(this.models).map(m => 
      (m.pricing.prompt + m.pricing.completion) / 2
    );
    const contextLengths = Object.values(this.models).map(m => m.contextLength);

    stats.averageCost = costs.reduce((a, b) => a + b, 0) / costs.length;
    stats.averageContextLength = contextLengths.reduce((a, b) => a + b, 0) / contextLengths.length;

    return stats;
  }
}

module.exports = ModelManager;