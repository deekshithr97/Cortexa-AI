#!/usr/bin/env node

const { Command } = require('commander');
const inquirer = require('inquirer');
const chalk = require('chalk');
const fs = require('fs');
const path = require('path');
const ChatbotCore = require('./src/chatbotCore');
const logger = require('./src/utils/logger');

class ChatbotCLI {
  constructor() {
    this.chatbot = null;
    this.currentSessionId = 'cli-session';
    this.isInteractiveMode = false;
    this.program = new Command();
    this.setupCommands();
  }

  setupCommands() {
    this.program
      .name('cortexa-ai')
      .description('Cortexa AI - Multi-Model Chatbot CLI')
      .version('1.0.0');

    // Interactive chat command
    this.program
      .command('chat')
      .description('Start interactive chat session')
      .option('-m, --model <model>', 'specify AI model to use')
      .option('-s, --session <id>', 'specify session ID', this.currentSessionId)
      .option('-t, --temperature <temp>', 'set temperature (0.0-2.0)', parseFloat)
      .option('--max-tokens <tokens>', 'set max tokens', parseInt)
      .action(async (options) => {
        await this.startInteractiveChat(options);
      });

    // One-shot message command
    this.program
      .command('ask <message>')
      .description('Send a single message and get response')
      .option('-m, --model <model>', 'specify AI model to use')
      .option('-s, --session <id>', 'specify session ID', this.currentSessionId)
      .option('-t, --temperature <temp>', 'set temperature (0.0-2.0)', parseFloat)
      .option('--max-tokens <tokens>', 'set max tokens', parseInt)
      .option('-o, --output <file>', 'save response to file')
      .action(async (message, options) => {
        await this.sendSingleMessage(message, options);
      });

    // Model management commands
    this.program
      .command('models')
      .description('List available models')
      .option('-c, --category <cat>', 'filter by category (premium, balanced, budget)')
      .option('-d, --details', 'show detailed model information')
      .action(async (options) => {
        await this.listModels(options);
      });

    // Session management commands
    this.program
      .command('sessions')
      .description('Manage conversation sessions')
      .option('-l, --list', 'list all sessions')
      .option('-c, --clear <id>', 'clear session history')
      .option('-d, --delete <id>', 'delete session')
      .option('-e, --export <id>', 'export session')
      .option('-f, --format <fmt>', 'export format (json, txt)', 'json')
      .action(async (options) => {
        await this.manageSessions(options);
      });

    // Configuration commands
    this.program
      .command('config')
      .description('Manage configuration')
      .option('--set-model <model>', 'set default model')
      .option('--show', 'show current configuration')
      .option('--validate', 'validate API key and configuration')
      .action(async (options) => {
        await this.manageConfig(options);
      });

    // n8n-style invoke command
    this.program
      .command('n8n-invoke')
      .description('n8n-style chat model invocation with comprehensive parameters')
      .option('-m, --model <model>', 'AI model to use')
      .option('-t, --temperature <temp>', 'sampling temperature (0.0-2.0)', parseFloat)
      .option('--max-tokens <tokens>', 'maximum number of tokens', parseInt)
      .option('--top-p <value>', 'nucleus sampling parameter (0.0-1.0)', parseFloat)
      .option('--frequency-penalty <value>', 'frequency penalty (-2.0 to 2.0)', parseFloat)
      .option('--presence-penalty <value>', 'presence penalty (-2.0 to 2.0)', parseFloat)
      .option('--response-format <format>', 'response format (text|json)', 'text')
      .option('--timeout <ms>', 'request timeout in milliseconds', parseInt)
      .option('--max-retries <count>', 'maximum retry attempts', parseInt)
      .option('-f, --file <path>', 'read messages from JSON file')
      .argument('[message]', 'message to send (or use --file)')
      .action(async (message, options) => {
        await this.n8nInvoke(message, options);
      });

    // List n8n models command
    this.program
      .command('n8n-models')
      .description('List available models in n8n format')
      .action(async () => {
        await this.listN8nModels();
      });
  }

  // n8n-style invoke method
  async n8nInvoke(message, options) {
    await this.initialize();

    try {
      let messages;
      
      // Handle file input
      if (options.file) {
        const fileContent = fs.readFileSync(options.file, 'utf8');
        messages = JSON.parse(fileContent);
        if (!Array.isArray(messages)) {
          throw new Error('File must contain an array of messages');
        }
      } else if (message) {
        messages = [{ role: 'user', content: message }];
      } else {
        throw new Error('Either provide a message or use --file option');
      }

      console.log(chalk.blue('🔧 n8n OpenRouter Chat Model Invoke'));
      console.log(chalk.gray('─'.repeat(50)));

      // Prepare n8n-style options
      const n8nOptions = {
        model: options.model || 'gpt-3.5-turbo',
        temperature: options.temperature || 0.7,
        maxTokens: options.maxTokens || 1000,
        topP: options.topP || 1,
        frequencyPenalty: options.frequencyPenalty || 0,
        presencePenalty: options.presencePenalty || 0,
        responseFormat: options.responseFormat || 'text',
        timeout: options.timeout || 30000,
        maxRetries: options.maxRetries || 3,
        sessionId: 'n8n-cli-session'
      };

      console.log(chalk.cyan('Parameters:'));
      console.log(chalk.white(`  Model: ${n8nOptions.model}`));
      console.log(chalk.white(`  Temperature: ${n8nOptions.temperature}`));
      console.log(chalk.white(`  Max Tokens: ${n8nOptions.maxTokens}`));
      console.log(chalk.white(`  Top P: ${n8nOptions.topP}`));
      console.log(chalk.white(`  Frequency Penalty: ${n8nOptions.frequencyPenalty}`));
      console.log(chalk.white(`  Presence Penalty: ${n8nOptions.presencePenalty}`));
      console.log(chalk.white(`  Response Format: ${n8nOptions.responseFormat}`));
      console.log(chalk.white(`  Timeout: ${n8nOptions.timeout}ms`));
      console.log(chalk.white(`  Max Retries: ${n8nOptions.maxRetries}`));
      console.log();

      console.log(chalk.yellow('🤖 Processing...'));
      const startTime = Date.now();
      
      const result = await this.chatbot.n8nInvoke(messages, n8nOptions);
      const duration = Date.now() - startTime;

      console.log(chalk.green('✅ Response generated'));
      console.log(chalk.gray('─'.repeat(50)));
      
      // Display result in n8n style
      console.log(chalk.blue('📤 Content:'));
      if (typeof result.content === 'object') {
        console.log(JSON.stringify(result.content, null, 2));
      } else {
        console.log(chalk.white(result.content));
      }
      
      console.log();
      console.log(chalk.cyan('📊 Metadata:'));
      console.log(chalk.white(`  Model Used: ${result.model}`));
      console.log(chalk.white(`  Role: ${result.role}`));
      console.log(chalk.white(`  Finish Reason: ${result.finishReason}`));
      console.log(chalk.white(`  Prompt Tokens: ${result.usage.prompt_tokens}`));
      console.log(chalk.white(`  Completion Tokens: ${result.usage.completion_tokens}`));
      console.log(chalk.white(`  Total Tokens: ${result.usage.total_tokens}`));
      console.log(chalk.white(`  Cost: $${result.cost.toFixed(6)}`));
      console.log(chalk.white(`  Duration: ${duration}ms`));
      console.log(chalk.white(`  Timestamp: ${result.timestamp}`));

    } catch (error) {
      console.error(chalk.red('❌ n8n Invoke Error:'), error.message);
      if (error.type) {
        console.error(chalk.red(`   Type: ${error.type}`));
      }
      if (error.model) {
        console.error(chalk.red(`   Model: ${error.model}`));
      }
    }
  }

  // List models in n8n format
  async listN8nModels() {
    await this.initialize();

    try {
      console.log(chalk.cyan('📋 n8n OpenRouter Models'));
      console.log(chalk.gray('─'.repeat(50)));
      
      const models = await this.chatbot.getN8nModels();
      
      if (models.length === 0) {
        console.log(chalk.yellow('No models available'));
        return;
      }

      models.forEach(model => {
        console.log(chalk.white(`${model.name}`));
        console.log(chalk.gray(`  Value: ${model.value}`));
        console.log(chalk.gray(`  Description: ${model.description}`));
        console.log();
      });
      
      console.log(chalk.green(`✅ Total models available: ${models.length}`));
      
    } catch (error) {
      console.error(chalk.red('❌ Failed to load n8n models:'), error.message);
    }
  }

  async initialize() {
    try {
      console.log(chalk.blue('🤖 Initializing OpenRouter Chatbot...'));
      
      this.chatbot = new ChatbotCore();
      await this.chatbot.initialize();
      
      console.log(chalk.green('✅ Chatbot initialized successfully!'));
      return true;
    } catch (error) {
      console.error(chalk.red('❌ Failed to initialize chatbot:'), error.message);
      
      if (error.message.includes('API key')) {
        console.log(chalk.yellow('💡 Please ensure your OpenRouter API key is set in the .env file'));
      }
      
      process.exit(1);
    }
  }

  async startInteractiveChat(options) {
    await this.initialize();
    
    this.currentSessionId = options.session;
    this.isInteractiveMode = true;

    console.log(chalk.cyan('\n🎯 Interactive Chat Mode'));
    console.log(chalk.gray('Type "exit" to quit, "!help" for commands'));
    
    if (options.model) {
      console.log(chalk.blue(`Using model: ${options.model}`));
    }
    
    console.log(chalk.gray('─'.repeat(50)));

    while (this.isInteractiveMode) {
      try {
        const { message } = await inquirer.prompt([{
          type: 'input',
          name: 'message',
          message: chalk.green('You:'),
          validate: (input) => input.trim() !== '' || 'Please enter a message'
        }]);

        const trimmedMessage = message.trim();

        // Handle special commands
        if (trimmedMessage.toLowerCase() === 'exit') {
          this.isInteractiveMode = false;
          break;
        }

        if (trimmedMessage === '!help') {
          this.showInteractiveHelp();
          continue;
        }

        if (trimmedMessage.startsWith('!')) {
          await this.handleInteractiveCommand(trimmedMessage);
          continue;
        }

        // Send message to chatbot
        console.log(chalk.yellow('🤔 Thinking...'));
        
        const response = await this.chatbot.sendMessage(this.currentSessionId, trimmedMessage, {
          model: options.model,
          temperature: options.temperature,
          maxTokens: options.maxTokens
        });

        this.displayResponse(response);

      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
      }
    }

    console.log(chalk.cyan('👋 Goodbye!'));
  }

  async sendSingleMessage(message, options) {
    await this.initialize();

    console.log(chalk.blue('📤 Sending message...'));
    
    const response = await this.chatbot.sendMessage(options.session, message, {
      model: options.model,
      temperature: options.temperature,
      maxTokens: options.maxTokens
    });

    this.displayResponse(response);

    // Save to file if requested
    if (options.output && response.success) {
      fs.writeFileSync(options.output, response.message);
      console.log(chalk.green(`💾 Response saved to ${options.output}`));
    }
  }

  async listModels(options) {
    await this.initialize();

    let models;
    if (options.category) {
      models = this.chatbot.getModelsByCategory(options.category);
    } else {
      models = this.chatbot.getAllModels();
    }

    console.log(chalk.cyan(`\n📋 Available Models${options.category ? ` (${options.category})` : ''}`));
    console.log(chalk.gray('─'.repeat(50)));

    Object.entries(models).forEach(([key, model]) => {
      console.log(chalk.white(`${key}`));
      if (options.details) {
        console.log(chalk.gray(`  Provider: ${model.provider}`));
        console.log(chalk.gray(`  Context: ${model.contextLength} tokens`));
        console.log(chalk.gray(`  Capabilities: ${model.capabilities.join(', ')}`));
        console.log(chalk.gray(`  Cost: $${model.pricing.prompt}/1K prompt, $${model.pricing.completion}/1K completion`));
        console.log();
      }
    });
  }

  async manageSessions(options) {
    await this.initialize();

    if (options.list) {
      const sessions = this.chatbot.conversationMemory.getAllSessions();
      console.log(chalk.cyan('\n📊 Active Sessions'));
      console.log(chalk.gray('─'.repeat(50)));
      
      if (sessions.length === 0) {
        console.log(chalk.gray('No active sessions'));
        return;
      }

      for (const sessionId of sessions) {
        const stats = this.chatbot.getSessionStats(sessionId);
        console.log(chalk.white(`${sessionId}`));
        console.log(chalk.gray(`  Messages: ${stats.messageCount}`));
        console.log(chalk.gray(`  Model: ${stats.currentModel}`));
        console.log(chalk.gray(`  Cost: $${stats.totalCost.toFixed(4)}`));
        console.log(chalk.gray(`  Last active: ${new Date(stats.lastActive).toLocaleString()}`));
        console.log();
      }
    }

    if (options.clear) {
      this.chatbot.clearSession(options.clear);
      console.log(chalk.green(`✅ Session ${options.clear} cleared`));
    }

    if (options.delete) {
      const deleted = this.chatbot.deleteSession(options.delete);
      if (deleted) {
        console.log(chalk.green(`✅ Session ${options.delete} deleted`));
      } else {
        console.log(chalk.red(`❌ Session ${options.delete} not found`));
      }
    }

    if (options.export) {
      try {
        const data = this.chatbot.exportSession(options.export, options.format);
        const filename = `session_${options.export}_${Date.now()}.${options.format}`;
        fs.writeFileSync(filename, data);
        console.log(chalk.green(`💾 Session exported to ${filename}`));
      } catch (error) {
        console.error(chalk.red('❌ Export failed:'), error.message);
      }
    }
  }

  async manageConfig(options) {
    await this.initialize();

    if (options.show) {
      const stats = this.chatbot.getModelStats();
      console.log(chalk.cyan('\n⚙️  Current Configuration'));
      console.log(chalk.gray('─'.repeat(50)));
      console.log(chalk.white(`Default Model: ${process.env.DEFAULT_MODEL || 'gpt-3.5-turbo'}`));
      console.log(chalk.white(`Total Models: ${stats.totalModels}`));
      console.log(chalk.white(`Providers: ${stats.providers.join(', ')}`));
      console.log(chalk.white(`Log Level: ${process.env.LOG_LEVEL || 'info'}`));
    }

    if (options.setModel) {
      const availableModels = this.chatbot.getAvailableModels();
      if (availableModels.includes(options.setModel)) {
        // Update .env file
        this.updateEnvFile('DEFAULT_MODEL', options.setModel);
        console.log(chalk.green(`✅ Default model set to ${options.setModel}`));
      } else {
        console.error(chalk.red(`❌ Model ${options.setModel} not available`));
      }
    }

    if (options.validate) {
      const health = await this.chatbot.healthCheck();
      console.log(chalk.cyan('\n🔍 Validation Results'));
      console.log(chalk.gray('─'.repeat(50)));
      console.log(health.status === 'healthy' ? chalk.green('✅ Healthy') : chalk.red('❌ Unhealthy'));
      console.log(chalk.white(`API Key: ${health.apiKey}`));
      console.log(chalk.white(`Initialized: ${health.initialized}`));
    }
  }

  async healthCheck() {
    await this.initialize();

    const health = await this.chatbot.healthCheck();
    const stats = this.chatbot.getAllSessionsStats();

    console.log(chalk.cyan('\n🏥 Health Check'));
    console.log(chalk.gray('─'.repeat(50)));
    console.log(`Status: ${health.status === 'healthy' ? chalk.green('Healthy') : chalk.red('Unhealthy')}`);
    console.log(`API Key: ${health.apiKey === 'valid' ? chalk.green('Valid') : chalk.red('Invalid')}`);
    console.log(`Active Sessions: ${chalk.white(stats.active)}`);
    console.log(`Total Messages: ${chalk.white(stats.totalMessages)}`);
    console.log(`Total Cost: ${chalk.white('$' + stats.totalCost.toFixed(4))}`);
    console.log(`Uptime: ${chalk.white(Math.floor(health.uptime))}s`);
    console.log(`Memory Usage: ${chalk.white(Math.round(health.memory.heapUsed / 1024 / 1024))}MB`);
  }

  displayResponse(response) {
    console.log(); // Empty line
    
    if (response.success) {
      console.log(chalk.blue('🤖 Assistant:'));
      console.log(chalk.white(response.message));
      
      // Show metadata
      const metadata = [];
      if (response.wasFallback) {
        metadata.push(chalk.yellow(`Fallback: ${response.originalModel} → ${response.model}`));
      } else {
        metadata.push(chalk.gray(`Model: ${response.model}`));
      }
      
      if (response.cost > 0) {
        metadata.push(chalk.gray(`Cost: $${response.cost.toFixed(4)}`));
      }
      
      if (response.duration) {
        metadata.push(chalk.gray(`Duration: ${response.duration}ms`));
      }
      
      if (metadata.length > 0) {
        console.log(chalk.gray(`[${metadata.join(' | ')}]`));
      }
    } else {
      console.log(chalk.red('❌ Error:'), response.error);
    }
    
    console.log(); // Empty line
  }

  showInteractiveHelp() {
    console.log(chalk.cyan('\n🆘 Interactive Commands'));
    console.log(chalk.gray('─'.repeat(50)));
    console.log(chalk.white('!help          - Show this help'));
    console.log(chalk.white('!model <name>  - Switch model'));
    console.log(chalk.white('!models        - List available models'));
    console.log(chalk.white('!stats         - Show session statistics'));
    console.log(chalk.white('!clear         - Clear conversation history'));
    console.log(chalk.white('!export        - Export conversation'));
    console.log(chalk.white('exit           - Quit chat'));
    console.log();
  }

  async handleInteractiveCommand(command) {
    const parts = command.slice(1).split(' ');
    const cmd = parts[0];
    const args = parts.slice(1);

    switch (cmd) {
      case 'model':
        if (args.length === 0) {
          console.log(chalk.red('Usage: !model <model_name>'));
          return;
        }
        try {
          this.chatbot.setSessionModel(this.currentSessionId, args[0]);
          console.log(chalk.green(`✅ Switched to model: ${args[0]}`));
        } catch (error) {
          console.error(chalk.red('❌'), error.message);
        }
        break;

      case 'models':
        const models = this.chatbot.getAvailableModels();
        console.log(chalk.cyan('Available models:'));
        models.forEach(model => console.log(chalk.white(`  ${model}`)));
        break;

      case 'stats':
        const stats = this.chatbot.getSessionStats(this.currentSessionId);
        if (stats) {
          console.log(chalk.cyan('Session Statistics:'));
          console.log(chalk.white(`  Messages: ${stats.messageCount}`));
          console.log(chalk.white(`  Model: ${stats.currentModel}`));
          console.log(chalk.white(`  Tokens: ${stats.totalTokens}`));
          console.log(chalk.white(`  Cost: $${stats.totalCost.toFixed(4)}`));
        }
        break;

      case 'clear':
        this.chatbot.clearSession(this.currentSessionId);
        console.log(chalk.green('✅ Conversation history cleared'));
        break;

      case 'export':
        try {
          const data = this.chatbot.exportSession(this.currentSessionId, 'txt');
          const filename = `chat_export_${Date.now()}.txt`;
          fs.writeFileSync(filename, data);
          console.log(chalk.green(`💾 Conversation exported to ${filename}`));
        } catch (error) {
          console.error(chalk.red('❌ Export failed:'), error.message);
        }
        break;

      default:
        console.log(chalk.red(`Unknown command: ${cmd}`));
        this.showInteractiveHelp();
    }
  }

  updateEnvFile(key, value) {
    const envPath = path.join(process.cwd(), '.env');
    let envContent = '';
    
    if (fs.existsSync(envPath)) {
      envContent = fs.readFileSync(envPath, 'utf8');
    }

    const lines = envContent.split('\n');
    let updated = false;

    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith(`${key}=`)) {
        lines[i] = `${key}=${value}`;
        updated = true;
        break;
      }
    }

    if (!updated) {
      lines.push(`${key}=${value}`);
    }

    fs.writeFileSync(envPath, lines.join('\n'));
  }

  async run() {
    await this.program.parseAsync(process.argv);
  }
}

// Run CLI if this file is executed directly
if (require.main === module) {
  const cli = new ChatbotCLI();
  cli.run().catch(error => {
    console.error(chalk.red('Fatal error:'), error.message);
    process.exit(1);
  });
}

module.exports = ChatbotCLI;