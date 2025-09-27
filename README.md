# OpenRouter Chatbot - n8n Style
# Cortexa AI

A powerful, modular chatbot application that integrates with OpenRouter API to provide access to multiple AI models including GPT-4, Claude, LLaMA, Mixtral, and more. **Now featuring n8n-style Chat Model interface** with comprehensive parameter controls, dynamic model loading, and professional-grade configuration options.

## 🌟 n8n OpenRouter Chat Model Features

🎯 **n8n-Style Interface**: Professional parameter controls matching n8n's OpenRouter Chat Model node
🔄 **Dynamic Model Loading**: Automatically loads available models from OpenRouter API
⚙️ **Comprehensive Parameters**: Full control over temperature, tokens, penalties, and response format
📊 **Detailed Metadata**: Token usage, costs, performance metrics, and response analysis
🔧 **Advanced Options**: Timeout controls, retry mechanisms, and error handling
📝 **JSON & Text Modes**: Support for both simple text and structured JSON responses
💻 **Dual CLI Support**: Both traditional and n8n-style command interfaces
🌐 **Professional Web UI**: Modern interface with parameter validation and real-time feedback

## Features

🤖 **Multi-Model Support**: Access to 9+ AI models from different providers
🔄 **Intelligent Fallbacks**: Automatic model switching when errors occur
💾 **Conversation Memory**: Persistent conversation history with session management
📊 **Cost Tracking**: Monitor token usage and API costs
🖥️ **Dual Interfaces**: Both CLI and web-based interfaces
🛡️ **Error Handling**: Robust error handling with retry mechanisms
📝 **Comprehensive Logging**: Detailed logging of all interactions
⚡ **Performance Monitoring**: Real-time performance and health metrics

## Supported Models

### Premium Models
- **GPT-4**: OpenAI's most capable model
- **GPT-4 Turbo**: Faster GPT-4 with larger context window
- **Claude 3 Opus**: Anthropic's most powerful model

### Balanced Models
- **Claude 3 Sonnet**: Great balance of capability and speed
- **GPT-3.5 Turbo**: Fast and cost-effective

### Budget Models
- **Claude 3 Haiku**: Fast and economical
- **LLaMA 3 70B**: Meta's open-source model
- **Mixtral 8x7B**: Mistral AI's mixture of experts
- **Gemini Pro**: Google's multimodal model

## Quick Start

### Prerequisites

- Node.js 16.0 or higher
- OpenRouter API key (get one at [openrouter.ai](https://openrouter.ai))

### Installation

1. **Clone or download the project**
   ```bash
   cd chatbot
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure environment**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and add your OpenRouter API key:
   ```
   OPENROUTER_API_KEY=your_api_key_here
   ```

4. **Run the application**

   **n8n-Style Interface (Recommended):**
   ```bash
   npm run web
   # then open http://localhost:3000/n8n
   ```

   **Traditional Chat Interface:**
   ```bash
   npm run web
   # then open http://localhost:3000
   ```

   **CLI Interface:**
   ```bash
   npm run cli
   # or
   node cli.js chat
   ```

   **n8n-Style CLI:**
   ```bash
   node cli.js n8n-invoke "Hello, how are you?"
   ```

## Usage

### n8n-Style Interface (Recommended)

The n8n-style interface provides professional-grade parameter controls and matches the behavior of n8n's OpenRouter Chat Model node.

#### Web Interface
Access the n8n-style interface at `http://localhost:3000/n8n`

**Features:**
- **Model Selection**: Choose from dynamically loaded OpenRouter models
- **Generation Parameters**: Temperature, max tokens, top-p, frequency/presence penalties
- **Response Format**: Text or JSON output
- **Advanced Options**: Timeout and retry controls
- **Dual Input Modes**: Simple text or JSON message arrays
- **Detailed Metadata**: Token usage, costs, and performance metrics

#### n8n-Style CLI Commands

```bash
# Basic n8n invoke
node cli.js n8n-invoke "Explain quantum computing"

# With comprehensive parameters
node cli.js n8n-invoke "Write a poem" \
  --model gpt-4 \
  --temperature 0.9 \
  --max-tokens 500 \
  --frequency-penalty 0.5 \
  --response-format text

# Using JSON input file
node cli.js n8n-invoke --file messages.json

# List available models in n8n format
node cli.js n8n-models
```

**Example JSON file (messages.json):**
```json
[
  {"role": "system", "content": "You are a helpful assistant."},
  {"role": "user", "content": "What is machine learning?"}
]
```

### CLI Interface

The CLI provides several commands for different use cases:

#### Interactive Chat
```bash
# Start interactive chat with default model
node cli.js chat

# Start with specific model
node cli.js chat --model gpt-4

# Start with custom session ID
node cli.js chat --session my-session --model claude-3-sonnet
```

#### One-shot Messages
```bash
# Send a single message
node cli.js ask "What is the capital of France?"

# With specific model and save to file
node cli.js ask "Explain quantum computing" --model gpt-4 --output response.txt
```

#### Model Management
```bash
# List all available models
node cli.js models

# List models with details
node cli.js models --details

# List models by category
node cli.js models --category premium
```

#### Session Management
```bash
# List all sessions
node cli.js sessions --list

# Clear session history
node cli.js sessions --clear session-id

# Export session
node cli.js sessions --export session-id --format txt
```

#### Configuration
```bash
# Show current configuration
node cli.js config --show

# Validate API key
node cli.js config --validate

# Set default model
node cli.js config --set-model gpt-4
```

### Web Interface

The web interface provides a modern chat experience with:

- **Real-time Chat**: Interactive conversation with AI models
- **Model Selection**: Choose from available models or use auto-selection
- **Session Management**: View statistics, clear history, export conversations
- **System Monitoring**: Real-time health and performance metrics
- **Cost Tracking**: Monitor API usage and costs

Access the web interface at `http://localhost:3000` after running:
```bash
npm run web
```

### Interactive Commands (CLI)

When in interactive mode, use these commands:
- `!help` - Show available commands
- `!model <name>` - Switch to a different model
- `!models` - List available models
- `!stats` - Show session statistics
- `!clear` - Clear conversation history
- `!export` - Export conversation to file
- `exit` - Quit the chat

## Configuration

### Environment Variables

```bash
# Required
OPENROUTER_API_KEY=your_openrouter_api_key_here

# Optional Configuration
DEFAULT_MODEL=gpt-3.5-turbo
MAX_RETRIES=3
RETRY_DELAY=1000
REQUEST_TIMEOUT=30000
MAX_HISTORY=50
LOG_LEVEL=info

# Web Server (for web interface)
PORT=3000
HOST=localhost
```

### Model Configuration

Models are configured in `config/models.json`. You can:
- Add new models
- Modify pricing information
- Update capabilities
- Customize fallback chains

### Application Settings

General settings are in `config/app.json`:
- Logging configuration
- Chat settings
- Security options
- Feature toggles

## Architecture

The application follows a modular architecture:

```
src/
├── api/                 # API clients
│   └── openrouter.js   # OpenRouter API integration
├── core/               # Core business logic
│   ├── modelManager.js       # Model selection and management
│   ├── conversationMemory.js # Conversation persistence
│   └── errorHandler.js       # Error handling and fallbacks
├── utils/              # Utilities
│   └── logger.js       # Logging system
└── chatbotCore.js      # Main orchestrator

config/                 # Configuration files
├── models.json        # Model definitions
└── app.json          # Application settings

public/                # Web interface assets
└── index.html        # Single-page web app

cli.js                 # Command-line interface
web-server.js         # Web server
```

## API Reference

### Core Methods

```javascript
const ChatbotCore = require('./src/chatbotCore');

const chatbot = new ChatbotCore();
await chatbot.initialize();

// Send a message
const response = await chatbot.sendMessage(sessionId, message, {
  model: 'gpt-4',
  temperature: 0.7,
  maxTokens: 1000
});

// Manage sessions
chatbot.createSession(sessionId, options);
chatbot.clearSession(sessionId);
chatbot.deleteSession(sessionId);

// Get information
chatbot.getAvailableModels();
chatbot.getModelInfo(model);
chatbot.getSessionStats(sessionId);
```

### Web API Endpoints

```
POST   /api/chat                 # Send a chat message
GET    /api/models               # List available models
GET    /api/sessions             # List all sessions
POST   /api/sessions             # Create new session
DELETE /api/sessions/:id         # Delete session
POST   /api/sessions/:id/clear   # Clear session history
GET    /api/sessions/:id/export  # Export session
GET    /api/stats                # Get system statistics
GET    /api/health               # Health check
```

## Error Handling & Fallbacks

The system includes sophisticated error handling:

### Automatic Fallbacks
- **Rate Limits**: Switch to different provider
- **Server Errors**: Try alternative models
- **Timeouts**: Use faster models
- **API Failures**: Follow predefined fallback chains

### Fallback Chains
Each model has a predefined fallback chain:
```javascript
"gpt-4": ["gpt-4-turbo", "gpt-3.5-turbo", "claude-3-sonnet"]
"claude-3-opus": ["claude-3-sonnet", "claude-3-haiku", "gpt-4"]
```

### Error Types
- `RATE_LIMIT`: API rate limit exceeded
- `SERVER_ERROR`: Provider server issues
- `TIMEOUT`: Request timeout
- `AUTH_ERROR`: Authentication failure
- `BAD_REQUEST`: Invalid request format

## Logging

Comprehensive logging captures:
- All user queries and AI responses
- Model switches and fallback events
- API costs and performance metrics
- Error details and debugging information

Logs are written to:
- `logs/combined.log` - All log levels
- `logs/error.log` - Error level only
- Console output with colored formatting

## Cost Management

Track API usage with:
- **Per-message Costs**: Calculated based on token usage
- **Session Totals**: Cumulative costs per conversation
- **Model Comparisons**: Cost-effectiveness analysis
- **Budget Alerts**: Monitor spending (configurable)

## Performance

Optimizations include:
- **Connection Pooling**: Reuse HTTP connections
- **Request Batching**: Efficient API usage
- **Memory Management**: Automatic conversation trimming
- **Caching**: Model configurations and metadata

## Security

Security measures:
- **API Key Protection**: Environment variable storage
- **Request Validation**: Input sanitization
- **Rate Limiting**: Prevent abuse
- **CORS Protection**: Secure web interface
- **Helmet.js**: Security headers

## Troubleshooting

### Common Issues

**"Invalid API key"**
- Ensure your OpenRouter API key is correctly set in `.env`
- Verify the key has sufficient credits

**"Model not found"**
- Check if the model is available on OpenRouter
- Update `config/models.json` if needed

**"Connection timeout"**
- Increase `REQUEST_TIMEOUT` in `.env`
- Check your internet connection

**"Rate limit exceeded"**
- The system will automatically fallback to other models
- Consider upgrading your OpenRouter plan

### Debug Mode

Enable detailed logging:
```bash
LOG_LEVEL=debug npm start
```

### Health Check

Check system status:
```bash
node cli.js health
```

Or visit `/api/health` in the web interface.

## Development

### Running in Development

```bash
# Install dependencies
npm install

# Run with auto-reload
npm run dev

# Run tests (when available)
npm test

# Lint code
npm run lint
```

### Adding New Models

1. Update `config/models.json` with model details
2. Add fallback chains if needed
3. Test with the new model
4. Update documentation

### Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

This project is licensed under the MIT License. See the LICENSE file for details.

## Support

For support:
1. Check this README and troubleshooting section
2. Review the logs in the `logs/` directory
3. Open an issue on the project repository

## Changelog

### Version 1.0.0
- Initial release
- Multi-model support with OpenRouter
- CLI and web interfaces
- Automatic fallbacks and error handling
- Conversation memory and export
- Comprehensive logging and monitoring

---

**Happy Chatting! 🤖**