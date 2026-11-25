import type { Request, Response } from 'express';
import { config } from '../config/env';
import { checkDatabaseHealth } from '../config/database';

interface HealthResponse {
  success: boolean;
  message: string;
  timestamp: string;
}

interface ReadinessResponse {
  success: boolean;
  message: string;
  timestamp: string;
  services: {
    database: ServiceStatus;
    redis: ServiceStatus;
    elasticsearch: ServiceStatus;
  };
}

interface ServiceStatus {
  configured: boolean;
  status: 'connected' | 'disconnected' | 'not_configured';
}

export function getHealth(_req: Request, res: Response): void {
  const response: HealthResponse = {
    success: true,
    message: 'ReachInbox API is running',
    timestamp: new Date().toISOString(),
  };
  res.status(200).json(response);
}

export async function getReadiness(_req: Request, res: Response): Promise<void> {
  const dbConfigured = Boolean(config.database.url);
  const redisConfigured = Boolean(config.redis.host);
  const esConfigured = Boolean(config.elasticsearch.url);

  const dbConnected = dbConfigured ? await checkDatabaseHealth() : false;

  const services = {
    database: {
      configured: dbConfigured,
      status: (!dbConfigured
        ? 'not_configured'
        : dbConnected
          ? 'connected'
          : 'disconnected') as ServiceStatus['status'],
    },
    redis: {
      configured: redisConfigured,
      status: (redisConfigured
        ? 'disconnected'
        : 'not_configured') as ServiceStatus['status'],
    },
    elasticsearch: {
      configured: esConfigured,
      status: (esConfigured
        ? 'disconnected'
        : 'not_configured') as ServiceStatus['status'],
    },
  };

  const allConfigured = dbConfigured && dbConnected && redisConfigured && esConfigured;
  const statusCode = allConfigured ? 200 : 503;

  const response: ReadinessResponse = {
    success: allConfigured,
    message: allConfigured
      ? 'Application is ready'
      : 'Application is not fully configured',
    timestamp: new Date().toISOString(),
    services,
  };

  res.status(statusCode).json(response);
}
