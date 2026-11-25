import express from 'express';
import cors from 'cors';
import { config } from './config/env';
import { sessionMiddleware } from './config/session';
import { requestLogger } from './middleware/requestLogger';
import { requireAuth, requireAdmin } from './middleware/authMiddleware';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { BULL_BOARD_BASE_PATH, createBullBoardRouter } from './queues/bullBoard';
import apiRouter from './routes/index';

const app = express();

// Trust reverse proxy in production for secure cookies
if (config.isProduction) {
  app.set('trust proxy', 1);
}

// CORS
app.use(
  cors({
    origin: config.frontendUrl,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Server-side session & HTTP-only cookie
app.use(sessionMiddleware);

// Request logging
app.use(requestLogger);

// Bull Board admin dashboard (authenticated + admin-protected)
app.use(BULL_BOARD_BASE_PATH, requireAuth, requireAdmin, createBullBoardRouter());

// API routes
app.use('/api', apiRouter);

// 404 handler (must come after all routes)
app.use(notFoundHandler);

// Centralized error handler (must be last middleware)
app.use(errorHandler);

export default app;
