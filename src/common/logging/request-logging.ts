import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  runWithRequestContext,
  updateRequestLogContext,
} from './request-context';

function resolveRouteTemplate(request: Request): string {
  const routePath = (request.route as { path?: unknown } | undefined)?.path;
  if (typeof routePath !== 'string' || routePath.length === 0) {
    return 'unmatched';
  }
  const baseUrl = typeof request.baseUrl === 'string' ? request.baseUrl : '';
  if (baseUrl && !routePath.startsWith(baseUrl)) {
    return `${baseUrl}${routePath}`;
  }
  return routePath;
}

export function requestContext(request: Request, response: Response) {
  let requestId = response.getHeader('X-Request-ID');
  if (typeof requestId !== 'string') {
    requestId = randomUUID();
    response.setHeader('X-Request-ID', requestId);
  }
  // Modèles de routes uniquement : ne jamais journaliser query strings, URLs brutes, headers ou corps.
  return {
    requestId,
    method: request.method,
    route: resolveRouteTemplate(request),
  };
}

const logger = new Logger('HttpRequest');

export function logRequest(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  const started = Date.now();
  const initial = requestContext(request, response);

  runWithRequestContext(
    {
      requestId: initial.requestId,
      method: initial.method,
      route: initial.route,
    },
    () => {
      response.once('finish', () => {
        const finalContext = requestContext(request, response);
        updateRequestLogContext(finalContext);
        const durationMs = Date.now() - started;
        logger.log(
          JSON.stringify({
            event: 'HTTP_REQUEST',
            message: `${finalContext.method} ${finalContext.route} ${response.statusCode} (${durationMs}ms)`,
            ...finalContext,
            status: response.statusCode,
            durationMs,
          }),
        );
      });
      next();
    },
  );
}
