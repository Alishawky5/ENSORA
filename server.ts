import 'dotenv/config';
import { attachFrontendMiddleware, createKadrApp } from './server/app.ts';

async function startServer() {
  const { app, config, cleanup } = createKadrApp();
  await attachFrontendMiddleware(app, config.nodeEnv);

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`LINSORA Full-Stack server listening on http://0.0.0.0:${config.port}`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down cleanly...`);
    cleanup();
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start LINSORA server:', err);
  process.exit(1);
});
