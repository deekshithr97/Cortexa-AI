const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const ChatbotCore = require('./src/chatbotCore');
const logger = require('./src/utils/logger');

class WebServer {
  constructor(options = {}) {
    this.app = express();
    this.port = options.port || process.env.PORT || 3000;
    this.host = options.host || process.env.HOST || 'localhost';
    this.chatbot = null;
    
    this.setupMiddleware();
    this.setupRoutes();
    this.setupErrorHandling();
  }

  setupMiddleware() {
    // Security middleware
    this.app.use(helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://cdnjs.cloudflare.com"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          connectSrc: ["'self'"]
        }
      }
    }));

    // CORS
    this.app.use(cors({
      origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : 
             [`http://${this.host}:${this.port}`, 'http://localhost:3000'],
      credentials: true
    }));

    // Body parsing
    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ extended: true }));

    // Static files
    this.app.use(express.static(path.join(__dirname, 'public')));

    // Request logging
    this.app.use((req, res, next) => {
      logger.debug(`${req.method} ${req.path}`, {
        ip: req.ip,
        userAgent: req.get('User-Agent')
      });
      next();
    });
  }

  setupRoutes() {
    // API Routes
    this.app.get('/api/health', this.handleHealthCheck.bind(this));
    this.app.post('/api/chat', this.handleChatMessage.bind(this));
    this.app.post('/api/n8n-invoke', this.handleN8nInvoke.bind(this));
    this.app.get('/api/models', this.handleGetModels.bind(this));
    this.app.get('/api/n8n-models', this.handleGetN8nModels.bind(this));
    this.app.get('/api/n8n-parameters', this.handleGetN8nParameters.bind(this));
    this.app.get('/api/sessions', this.handleGetSessions.bind(this));
    this.app.get('/api/sessions/:id', this.handleGetSession.bind(this));
    this.app.get('/api/sessions/:id/messages', this.handleGetSessionMessages.bind(this));
    this.app.post('/api/sessions', this.handleCreateSession.bind(this));
    this.app.delete('/api/sessions/:id', this.handleDeleteSession.bind(this));
    this.app.post('/api/sessions/:id/clear', this.handleClearSession.bind(this));
    this.app.get('/api/sessions/:id/export', this.handleExportSession.bind(this));
    this.app.get('/api/stats', this.handleGetStats.bind(this));

    // Serve the main web interface
    this.app.get('/', (req, res) => {
      res.sendFile(path.join(__dirname, 'public', 'index.html'));
    });

    // Serve n8n-style interface
    this.app.get('/n8n', (req, res) => {
      res.sendFile(path.join(__dirname, 'public', 'n8n.html'));
    });

    // Catch-all route
    this.app.get('*', (req, res) => {
      res.status(404).json({ error: 'Route not found' });
    });
  }

  setupErrorHandling() {
    this.app.use((error, req, res, next) => {
      logger.error('Express error:', {
        error: error.message,
        stack: error.stack,
        url: req.url,
        method: req.method
      });

      res.status(500).json({
        error: 'Internal server error',
        message: process.env.NODE_ENV === 'development' ? error.message : 'Something went wrong'
      });
    });
  }

  async handleHealthCheck(req, res) {
    try {
      const health = await this.chatbot.healthCheck();
      res.json(health);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  async handleChatMessage(req, res) {
    try {
      const { message, sessionId, model, options = {} } = req.body;

      if (!message || !sessionId) {
        return res.status(400).json({ 
          error: 'Missing required fields: message and sessionId' 
        });
      }

      const response = await this.chatbot.sendMessage(sessionId, message, {
        model,
        ...options
      });

      res.json(response);

    } catch (error) {
      logger.error('Chat message error:', { error: error.message });
      res.status(500).json({ error: error.message });
    }
  }

  async handleN8nInvoke(req, res) {
    try {
      const { messages, options = {} } = req.body;

      if (!messages || !Array.isArray(messages)) {
        return res.status(400).json({ 
          error: 'Missing required field: messages (must be array)' 
        });
      }

      const result = await this.chatbot.n8nInvoke(messages, {
        sessionId: 'web-n8n-session',
        ...options
      });

      res.json({
        success: true,
        result
      });

    } catch (error) {
      logger.error('n8n invoke error:', { error: error.message });
      res.status(500).json({ 
        success: false,
        error: error.message,
        type: error.type || 'UNKNOWN'
      });
    }
  }

  async handleGetModels(req, res) {
    try {
      const { category, details } = req.query;
      let models;

      if (category) {
        models = this.chatbot.getModelsByCategory(category);
      } else {
        models = this.chatbot.getAllModels();
      }

      if (details === 'true') {
        const modelInfo = Object.keys(models).map(key => 
          this.chatbot.getModelInfo(key)
        );
        res.json({ models: modelInfo });
      } else {
        res.json({ models: Object.keys(models) });
      }

    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  async handleGetN8nModels(req, res) {
    try {
      const models = await this.chatbot.getN8nModels();
      res.json({ models });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  async handleGetN8nParameters(req, res) {
    try {
      const parameters = this.chatbot.getN8nParameters();
      res.json({ parameters });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  async handleGetSessions(req, res) {
    try {
      const sessions = this.chatbot.conversationMemory.getAllSessions();
      const sessionStats = sessions.map(id => ({
        id,
        ...this.chatbot.getSessionStats(id)
      }));

      res.json({ sessions: sessionStats });

    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  async handleGetSession(req, res) {
    try {
      const { id } = req.params;
      const session = this.chatbot.getSession(id);
      
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      res.json({ session });

    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  async handleGetSessionMessages(req, res) {
    try {
      const { id } = req.params;
      const messages = this.chatbot.getSessionMessages(id);
      
      res.json({ messages });

    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  async handleCreateSession(req, res) {
    try {
      const { sessionId, options = {} } = req.body;

      if (!sessionId) {
        return res.status(400).json({ error: 'sessionId is required' });
      }

      const session = this.chatbot.createSession(sessionId, options);
      res.json({ session });

    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  async handleDeleteSession(req, res) {
    try {
      const { id } = req.params;
      const deleted = this.chatbot.deleteSession(id);

      if (deleted) {
        res.json({ message: 'Session deleted successfully' });
      } else {
        res.status(404).json({ error: 'Session not found' });
      }

    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  async handleClearSession(req, res) {
    try {
      const { id } = req.params;
      this.chatbot.clearSession(id);
      res.json({ message: 'Session cleared successfully' });

    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  async handleExportSession(req, res) {
    try {
      const { id } = req.params;
      const { format = 'json' } = req.query;

      const data = this.chatbot.exportSession(id, format);
      const filename = `session_${id}_${Date.now()}.${format}`;

      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Type', format === 'json' ? 'application/json' : 'text/plain');
      res.send(data);

    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  async handleGetStats(req, res) {
    try {
      const globalStats = this.chatbot.getAllSessionsStats();
      const modelStats = this.chatbot.getModelStats();

      res.json({
        sessions: globalStats,
        models: modelStats,
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        timestamp: new Date().toISOString()
      });

    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  async initialize() {
    try {
      logger.info('Initializing web server...');
      
      this.chatbot = new ChatbotCore();
      await this.chatbot.initialize();
      
      logger.info('Web server initialized successfully');
      return true;
    } catch (error) {
      logger.error('Failed to initialize web server:', { error: error.message });
      throw error;
    }
  }

  async start() {
    await this.initialize();

    return new Promise((resolve, reject) => {
      const server = this.app.listen(this.port, this.host, (error) => {
        if (error) {
          logger.error('Failed to start server:', { error: error.message });
          reject(error);
        } else {
          logger.info(`🚀 Web server running at http://${this.host}:${this.port}`);
          console.log(`🌐 Open your browser to http://${this.host}:${this.port}`);
          resolve(server);
        }
      });

      // Graceful shutdown
      process.on('SIGTERM', () => this.shutdown(server));
      process.on('SIGINT', () => this.shutdown(server));
    });
  }

  async shutdown(server) {
    logger.info('Shutting down web server...');
    
    if (this.chatbot) {
      await this.chatbot.shutdown();
    }

    server.close(() => {
      logger.info('Web server shut down complete');
      process.exit(0);
    });
  }
}

// Run server if this file is executed directly
if (require.main === module) {
  const server = new WebServer();
  server.start().catch(error => {
    console.error('Failed to start server:', error.message);
    process.exit(1);
  });
}

module.exports = WebServer;