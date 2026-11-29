import { Controller, Get, Headers, Param, Query, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard.js';
import type { AuthUser } from '../../common/types/auth-user.js';
import { FilesService } from './files.service.js';

@Controller()
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Get('articles/:id/pdf')
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  getArticlePdfUrl(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser | undefined,
    @Query('disposition') disposition?: string,
  ) {
    const safeDisposition = disposition === 'inline' ? 'inline' : 'attachment';
    return this.filesService.issueArticlePdfUrl(id, user, safeDisposition);
  }

  @Get('files/download')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  downloadByToken(
    @Query('token') token: string | undefined,
    @Headers('range') range: string | undefined,
    @Res() res: Response,
  ) {
    return this.filesService.streamByToken(token, range, res);
  }
}
