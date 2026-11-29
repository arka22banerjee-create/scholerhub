import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

@Injectable()
export class RealIpThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    const request = req as unknown as Request;
    const clientIp =
      (Array.isArray(request.ips) && request.ips.length > 0 ? request.ips[0] : undefined) ||
      request.ip ||
      'unknown';
    return Promise.resolve(clientIp);
  }
}
