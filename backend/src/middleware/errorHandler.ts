import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/AppError';
import { config } from '../config/env';

interface BodyParserError extends Error {
  status?: number;
  statusCode?: number;
  expose?: boolean;
  type?: string;
}

function isBodyParserError(err: Error): err is BodyParserError {
  return 'expose' in err && (err as BodyParserError).expose === true;
}

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      ...(config.isDevelopment && { stack: err.stack }),
    });
    return;
  }

  // Handle body-parser / JSON parse errors (SyntaxError with expose=true)
  if (isBodyParserError(err)) {
    const status = err.status ?? err.statusCode ?? 400;
    res.status(status).json({
      success: false,
      message: 'Invalid request body',
    });
    return;
  }

  // Unexpected errors
  console.error('[ErrorHandler] Unhandled error:', err);

  res.status(500).json({
    success: false,
    message: 'Internal server error',
    ...(config.isDevelopment && { stack: err.stack }),
  });
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}
