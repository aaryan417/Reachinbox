import app from './app';
import { config } from './config/env';
import { disconnectDatabase } from './config/database';
import { closeSessionStore } from './config/session';
import { closeEmailQueue, reconcilePendingEmails } from './queues/emailQueue';
import { closeRateLimiter } from './services/rateLimiterService';
import { closeElasticsearchClients } from './services/elasticsearchService';
import { closeSlackDedupRedis } from './services/slackService';
import { startEmailWorker, stopEmailWorker } from './workers/emailWorker';

const server = app.listen(config.port, () => {
  console.log(`[Server] ReachInbox API running on port ${config.port}`);
  console.log(`[Server] Environment: ${config.nodeEnv}`);
  console.log(`[Server] CORS origin: ${config.frontendUrl}`);

  startEmailWorker();
  void reconcilePendingEmails()
    .then((count) => {
      if (count > 0) {
        console.log(`[Worker] Reconciled ${count} pending email(s) on startup`);
      }
    })
    .catch((err: unknown) => {
      console.error('[Worker] Startup reconciliation failed:', err);
    });
});

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[Server] Port ${config.port} is already in use`);
  } else {
    console.error('[Server] Failed to start:', error.message);
  }
  process.exit(1);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[Server] ${signal} received. Shutting down gracefully...`);
  try {
    await stopEmailWorker();
    await closeEmailQueue();
    await closeRateLimiter();
    await closeSlackDedupRedis();
    await closeElasticsearchClients();
    await closeSessionStore();
    await disconnectDatabase();
  } catch (err) {
    console.error('[Server] Error during resource shutdown:', err);
  } finally {
    server.close(() => {
      console.log('[Server] Server closed.');
      process.exit(0);
    });
  }
}

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

export default server;
