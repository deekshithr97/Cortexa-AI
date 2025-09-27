const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

class ConversationMemory {
  constructor(options = {}) {
    this.maxHistory = options.maxHistory || 50;
    this.persistToDisk = options.persistToDisk || true;
    this.memoryDirectory = options.memoryDirectory || path.join(process.cwd(), 'data', 'conversations');
    this.sessions = new Map();
    this.contextWindow = options.contextWindow || 4096;
    
    this.ensureDirectoryExists();
    if (this.persistToDisk) {
      this.loadExistingSessions();
    }
  }

  ensureDirectoryExists() {
    if (this.persistToDisk && !fs.existsSync(this.memoryDirectory)) {
      fs.mkdirSync(this.memoryDirectory, { recursive: true });
    }
  }

  loadExistingSessions() {
    try {
      if (fs.existsSync(this.memoryDirectory)) {
        const files = fs.readdirSync(this.memoryDirectory)
          .filter(file => file.endsWith('.json'));
        
        for (const file of files) {
          const sessionId = path.basename(file, '.json');
          const filePath = path.join(this.memoryDirectory, file);
          try {
            const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            this.sessions.set(sessionId, data);
          } catch (error) {
            logger.warn(`Failed to load session ${sessionId}`, { error: error.message });
          }
        }
        
        logger.info(`Loaded ${this.sessions.size} existing conversation sessions`);
      }
    } catch (error) {
      logger.error('Failed to load existing sessions', { error: error.message });
    }
  }

  createSession(sessionId, options = {}) {
    const session = {
      id: sessionId,
      messages: [],
      metadata: {
        createdAt: new Date().toISOString(),
        lastActive: new Date().toISOString(),
        currentModel: options.model || process.env.DEFAULT_MODEL || 'gpt-3.5-turbo',
        totalTokens: 0,
        totalCost: 0,
        messageCount: 0,
        ...options.metadata
      },
      context: {
        systemPrompt: options.systemPrompt || null,
        temperature: options.temperature || 0.7,
        maxTokens: options.maxTokens || 1000,
        ...options.context
      }
    };

    this.sessions.set(sessionId, session);
    
    if (this.persistToDisk) {
      this.saveSession(sessionId);
    }

    logger.info('New conversation session created', {
      sessionId,
      model: session.metadata.currentModel
    });

    return session;
  }

  getSession(sessionId) {
    return this.sessions.get(sessionId);
  }

  hasSession(sessionId) {
    return this.sessions.has(sessionId);
  }

  addMessage(sessionId, message, options = {}) {
    let session = this.getSession(sessionId);
    
    if (!session) {
      session = this.createSession(sessionId, options);
    }

    // Add timestamp if not present
    if (!message.timestamp) {
      message.timestamp = new Date().toISOString();
    }

    session.messages.push(message);
    session.metadata.lastActive = new Date().toISOString();
    session.metadata.messageCount++;

    // Update token count if provided
    if (options.tokens) {
      session.metadata.totalTokens += options.tokens;
    }

    // Update cost if provided
    if (options.cost) {
      session.metadata.totalCost += options.cost;
    }

    // Trim history if it exceeds max length
    this.trimHistory(sessionId);

    if (this.persistToDisk) {
      this.saveSession(sessionId);
    }

    logger.debug('Message added to conversation', {
      sessionId,
      role: message.role,
      messageLength: message.content.length,
      totalMessages: session.messages.length
    });

    return session;
  }

  getMessages(sessionId, options = {}) {
    const session = this.getSession(sessionId);
    if (!session) {
      return [];
    }

    let messages = [...session.messages];

    // Apply filters
    if (options.role) {
      messages = messages.filter(msg => msg.role === options.role);
    }

    if (options.since) {
      const sinceDate = new Date(options.since);
      messages = messages.filter(msg => new Date(msg.timestamp) >= sinceDate);
    }

    if (options.limit) {
      messages = messages.slice(-options.limit);
    }

    return messages;
  }

  getContextualMessages(sessionId, options = {}) {
    const session = this.getSession(sessionId);
    if (!session) {
      return [];
    }

    const { maxTokens = this.contextWindow, includeSystem = true } = options;
    const messages = [...session.messages];
    const contextMessages = [];
    let tokenCount = 0;

    // Add system prompt if it exists and should be included
    if (includeSystem && session.context.systemPrompt) {
      contextMessages.push({
        role: 'system',
        content: session.context.systemPrompt
      });
      tokenCount += this.estimateTokens(session.context.systemPrompt);
    }

    // Add messages from most recent backwards until we hit token limit
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i];
      const messageTokens = this.estimateTokens(message.content);
      
      if (tokenCount + messageTokens > maxTokens && contextMessages.length > 1) {
        break;
      }
      
      contextMessages.unshift(message);
      tokenCount += messageTokens;
    }

    logger.debug('Context messages prepared', {
      sessionId,
      messageCount: contextMessages.length,
      estimatedTokens: tokenCount,
      maxTokens
    });

    return contextMessages;
  }

  updateSessionModel(sessionId, newModel) {
    const session = this.getSession(sessionId);
    if (session) {
      const oldModel = session.metadata.currentModel;
      session.metadata.currentModel = newModel;
      session.metadata.lastActive = new Date().toISOString();
      
      if (this.persistToDisk) {
        this.saveSession(sessionId);
      }

      logger.logModelSwitch(sessionId, oldModel, newModel, 'user_request');
    }
  }

  updateSessionContext(sessionId, contextUpdates) {
    const session = this.getSession(sessionId);
    if (session) {
      session.context = { ...session.context, ...contextUpdates };
      session.metadata.lastActive = new Date().toISOString();
      
      if (this.persistToDisk) {
        this.saveSession(sessionId);
      }
    }
  }

  trimHistory(sessionId) {
    const session = this.getSession(sessionId);
    if (session && session.messages.length > this.maxHistory) {
      const removedCount = session.messages.length - this.maxHistory;
      session.messages = session.messages.slice(-this.maxHistory);
      
      logger.debug('Conversation history trimmed', {
        sessionId,
        removedMessages: removedCount,
        remainingMessages: session.messages.length
      });
    }
  }

  clearSession(sessionId) {
    const session = this.getSession(sessionId);
    if (session) {
      session.messages = [];
      session.metadata.messageCount = 0;
      session.metadata.totalTokens = 0;
      session.metadata.totalCost = 0;
      session.metadata.lastActive = new Date().toISOString();
      
      if (this.persistToDisk) {
        this.saveSession(sessionId);
      }

      logger.info('Conversation session cleared', { sessionId });
    }
  }

  deleteSession(sessionId) {
    if (this.sessions.has(sessionId)) {
      this.sessions.delete(sessionId);
      
      if (this.persistToDisk) {
        const filePath = path.join(this.memoryDirectory, `${sessionId}.json`);
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      }

      logger.info('Conversation session deleted', { sessionId });
      return true;
    }
    return false;
  }

  saveSession(sessionId) {
    if (!this.persistToDisk) return;

    const session = this.getSession(sessionId);
    if (session) {
      try {
        const filePath = path.join(this.memoryDirectory, `${sessionId}.json`);
        fs.writeFileSync(filePath, JSON.stringify(session, null, 2));
      } catch (error) {
        logger.error('Failed to save session', { sessionId, error: error.message });
      }
    }
  }

  getSessionStats(sessionId) {
    const session = this.getSession(sessionId);
    if (!session) {
      return null;
    }

    return {
      id: sessionId,
      messageCount: session.metadata.messageCount,
      totalTokens: session.metadata.totalTokens,
      totalCost: session.metadata.totalCost,
      currentModel: session.metadata.currentModel,
      createdAt: session.metadata.createdAt,
      lastActive: session.metadata.lastActive,
      duration: this.calculateSessionDuration(session)
    };
  }

  getSessionMessages(sessionId) {
    const session = this.getSession(sessionId);
    return session ? session.messages : [];
  }

  getAllSessions() {
    return Array.from(this.sessions.keys());
  }

  getActiveSessionsStats() {
    const sessions = Array.from(this.sessions.values());
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    return {
      total: sessions.length,
      active: sessions.filter(s => new Date(s.metadata.lastActive) > oneHourAgo).length,
      totalMessages: sessions.reduce((sum, s) => sum + s.metadata.messageCount, 0),
      totalTokens: sessions.reduce((sum, s) => sum + s.metadata.totalTokens, 0),
      totalCost: sessions.reduce((sum, s) => sum + s.metadata.totalCost, 0)
    };
  }

  calculateSessionDuration(session) {
    const start = new Date(session.metadata.createdAt);
    const end = new Date(session.metadata.lastActive);
    return Math.round((end - start) / 1000); // Duration in seconds
  }

  estimateTokens(text) {
    // Simple token estimation (roughly 4 characters per token)
    return Math.ceil(text.length / 4);
  }

  // Export conversation data
  exportSession(sessionId, format = 'json') {
    const session = this.getSession(sessionId);
    if (!session) {
      throw new Error(`Session ${sessionId} not found`);
    }

    if (format === 'json') {
      return JSON.stringify(session, null, 2);
    } else if (format === 'txt') {
      let output = `Conversation Session: ${sessionId}\n`;
      output += `Created: ${session.metadata.createdAt}\n`;
      output += `Model: ${session.metadata.currentModel}\n`;
      output += `Messages: ${session.metadata.messageCount}\n\n`;
      
      for (const message of session.messages) {
        output += `[${message.role.toUpperCase()}] ${message.content}\n\n`;
      }
      
      return output;
    }

    throw new Error(`Unsupported export format: ${format}`);
  }
}

module.exports = ConversationMemory;