import { config } from './config.js';
import { createServerApp } from './app.js';

async function main() {
  const { server, store, aiService, shutdown } = await createServerApp(config);

  server.listen(config.port, () => {
    console.log('==============================================');
    console.log(`🏏 Krikbuzz Live API listening on http://localhost:${config.port}`);
    console.log(`📡 WebSocket Hub ready on ws://localhost:${config.port}/ws`);
    console.log(`🗄️  Storage mode: ${store.kind}`);
    console.log(
      `🤖 Gemini AI: ${aiService.enabled ? `enabled (${aiService.model})` : 'grounded fallback (set GEMINI_API_KEY)'}`
    );
    console.log(`⚙️  Demo auto-simulator: ${config.autoStartSimulator ? `running (${config.simulatorIntervalMs}ms)` : 'off'}`);
    console.log('==============================================');
  });

  const handleExit = async (signal) => {
    console.log(`\nReceived ${signal}, shutting down gracefully...`);
    await shutdown();
    process.exit(0);
  };

  process.on('SIGINT', () => void handleExit('SIGINT'));
  process.on('SIGTERM', () => void handleExit('SIGTERM'));
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
