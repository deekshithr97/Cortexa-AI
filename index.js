const ChatbotCore = require('./src/chatbotCore');
const logger = require('./src/utils/logger');

async function main() {
  try {
    logger.info('🤖 Starting OpenRouter Chatbot...');
    
    const chatbot = new ChatbotCore();
    await chatbot.initialize();
    
    console.log('🎉 Chatbot initialized successfully!');
    console.log('💡 Available interfaces:');
    console.log('   CLI: npm run cli');
    console.log('   Web: npm run web');
    console.log('');
    console.log('📚 For help, run: node cli.js --help');
    
    // Example usage
    console.log('\n🔧 Example usage:');
    const sessionId = 'example-session';
    const response = await chatbot.sendMessage(
      sessionId,
      'Hello! Can you tell me about yourself?',
      { model: 'gpt-3.5-turbo' }
    );
    
    if (response.success) {
      console.log('\n📤 Example Query: Hello! Can you tell me about yourself?');
      console.log(`🤖 Response (${response.model}): ${response.message}`);
      console.log(`💰 Cost: $${response.cost.toFixed(4)}`);
      console.log(`⏱️  Duration: ${response.duration}ms`);
    } else {
      console.log('❌ Example failed:', response.error);
    }
    
    // Show available models
    console.log('\n📋 Available models:');
    const models = chatbot.getAvailableModels();
    models.slice(0, 5).forEach(model => {
      const info = chatbot.getModelInfo(model);
      console.log(`   ${model} (${info.provider})`);
    });
    if (models.length > 5) {
      console.log(`   ... and ${models.length - 5} more`);
    }
    
    // Cleanup
    await chatbot.shutdown();
    
  } catch (error) {
    console.error('❌ Failed to start chatbot:', error.message);
    
    if (error.message.includes('API key')) {
      console.log('\n💡 Setup Instructions:');
      console.log('1. Get an API key from https://openrouter.ai');
      console.log('2. Copy .env.example to .env');
      console.log('3. Add your API key: OPENROUTER_API_KEY=your_key_here');
    }
    
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = main;