const winston = require('winston');
const path = require('path');
const fs = require('fs');

class Logger {
  constructor() {
    this.ensureLogDirectory();
    this.logger = this.createLogger();
  }

  ensureLogDirectory() {
    const logDir = path.join(process.cwd(), 'logs');
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }
  }

  createLogger() {
    const logFormat = winston.format.combine(
      winston.format.timestamp({
        format: 'YYYY-MM-DD HH:mm:ss'
      }),
      winston.format.errors({ stack: true }),
      winston.format.json(),
      winston.format.prettyPrint()
    );

    const consoleFormat = winston.format.combine(
      winston.format.colorize(),
      winston.format.timestamp({
        format: 'HH:mm:ss'
      }),
      winston.format.printf(({ timestamp, level, message, ...meta }) => {
        let metaString = '';
        if (Object.keys(meta).length > 0) {
          metaString = '\n' + JSON.stringify(meta, null, 2);
        }
        return `${timestamp} [${level}]: ${message}${metaString}`;
      })
    );

    return winston.createLogger({
      level: process.env.LOG_LEVEL || 'info',
      format: logFormat,
      transports: [
        // File transport for all logs
        new winston.transports.File({
          filename: path.join('logs', 'error.log'),
          level: 'error',
          maxsize: 10 * 1024 * 1024, // 10MB
          maxFiles: 5,
          tailable: true
        }),
        new winston.transports.File({
          filename: path.join('logs', 'combined.log'),
          maxsize: 10 * 1024 * 1024, // 10MB
          maxFiles: 5,
          tailable: true
        }),
        // Console transport with colored output
        new winston.transports.Console({
          format: consoleFormat,
          level: process.env.NODE_ENV === 'production' ? 'warn' : 'debug'
        })
      ]
    });
  }

  // Convenience methods
  debug(message, meta = {}) {
    this.logger.debug(message, meta);
  }

  info(message, meta = {}) {
    this.logger.info(message, meta);
  }

  warn(message, meta = {}) {
    this.logger.warn(message, meta);
  }

  error(message, meta = {}) {
    this.logger.error(message, meta);
  }

  // Specialized logging methods for chatbot events
  logQuery(sessionId, model, query, metadata = {}) {
    this.info('User query received', {
      sessionId,
      model,
      queryLength: query.length,
      timestamp: new Date().toISOString(),
      ...metadata
    });
  }

  logResponse(sessionId, model, response, metadata = {}) {
    this.info('AI response generated', {
      sessionId,
      model,
      responseLength: response.length,
      timestamp: new Date().toISOString(),
      ...metadata
    });
  }

  logModelSwitch(sessionId, fromModel, toModel, reason) {
    this.warn('Model switched', {
      sessionId,
      fromModel,
      toModel,
      reason,
      timestamp: new Date().toISOString()
    });
  }

  logError(sessionId, model, error, context = {}) {
    this.error('Error occurred', {
      sessionId,
      model,
      error: error.message,
      stack: error.stack,
      context,
      timestamp: new Date().toISOString()
    });
  }

  logFallback(sessionId, originalModel, fallbackModel, reason) {
    this.warn('Fallback triggered', {
      sessionId,
      originalModel,
      fallbackModel,
      reason,
      timestamp: new Date().toISOString()
    });
  }

  logCost(sessionId, model, tokens, cost) {
    this.info('API cost logged', {
      sessionId,
      model,
      tokens,
      cost,
      timestamp: new Date().toISOString()
    });
  }

  logRateLimit(sessionId, model, retryAfter) {
    this.warn('Rate limit encountered', {
      sessionId,
      model,
      retryAfter,
      timestamp: new Date().toISOString()
    });
  }

  logPerformance(sessionId, model, duration, tokens) {
    this.info('Performance metrics', {
      sessionId,
      model,
      duration,
      tokens,
      tokensPerSecond: tokens / (duration / 1000),
      timestamp: new Date().toISOString()
    });
  }
}

// Create singleton instance
const logger = new Logger();

module.exports = logger;