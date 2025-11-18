import type { Request, Response, NextFunction } from 'express';

interface ApiError extends Error {
  status?: number;
  details?: unknown;
}

export function errorHandler(error: ApiError, _req: Request, res: Response, _next: NextFunction) {
  const status = error.status ?? 500;

  if (status >= 500) {
    console.error('[Server] Unhandled error:', error);
  }

  res.status(status).json({
    error: error.message || 'Internal server error',
    details: error.details,
  });
}

