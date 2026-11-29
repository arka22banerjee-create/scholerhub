import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';

const STATUS_CODE_MAP: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'PAYLOAD_TOO_LARGE',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMIT_EXCEEDED',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const raw = exception.getResponse();

      if (status === HttpStatus.PAYLOAD_TOO_LARGE) {
        const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
        response.status(status).json({
          code: typeof record['code'] === 'string' ? record['code'] : 'FILE_TOO_LARGE',
          message: typeof record['message'] === 'string' ? record['message'] : 'Uploaded file exceeds maximum allowed size',
          details: typeof record['details'] === 'object' && record['details'] !== null ? record['details'] : {},
        });
        return;
      }

      if (typeof raw === 'object' && raw !== null) {
        const record = raw as Record<string, unknown>;
        if (typeof record['code'] === 'string' && typeof record['message'] === 'string') {
          response.status(status).json({
            code: record['code'],
            message: record['message'],
            details:
              typeof record['details'] === 'object' && record['details'] !== null
                ? record['details']
                : {},
          });
          return;
        }

        if (status === HttpStatus.BAD_REQUEST && Array.isArray(record['message'])) {
          response.status(status).json({
            code: 'VALIDATION_ERROR',
            message: 'Validation failed',
            details: { errors: record['message'] },
          });
          return;
        }

        const msg =
          typeof record['message'] === 'string' ? record['message'] : exception.message;
        response.status(status).json({
          code: STATUS_CODE_MAP[status] ?? 'HTTP_ERROR',
          message: msg,
          details: {},
        });
        return;
      }

      response.status(status).json({
        code: STATUS_CODE_MAP[status] ?? 'HTTP_ERROR',
        message: typeof raw === 'string' ? raw : exception.message,
        details: {},
      });
      return;
    }

    console.error('Unhandled API error:', exception);
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      details: {},
    });
  }
}
