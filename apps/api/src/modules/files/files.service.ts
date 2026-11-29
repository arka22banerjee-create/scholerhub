import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import type { AuthUser } from '../../common/types/auth-user.js';
import { canAccessArticlePdf } from '../../common/utils/article-access.js';
import { EventType } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { STORAGE_SERVICE, type StorageService } from './storage.interface.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_TTL_MS = 60_000;

export interface FileTokenPayload {
  fileId: string;
  storageKey: string;
  originalName: string;
  disposition: 'inline' | 'attachment';
  exp: number;
}

@Injectable()
export class FilesService {
  private readonly fileTokenSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
  ) {
    this.fileTokenSecret = this.configService.getOrThrow<string>('FILE_TOKEN_SECRET');
  }

  signDownloadToken(payload: FileTokenPayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = createHmac('sha256', this.fileTokenSecret)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  verifyDownloadToken(token: string | undefined): FileTokenPayload {
    if (!token || !token.includes('.')) {
      throw new UnauthorizedException({
        code: 'INVALID_FILE_TOKEN',
        message: 'Download token is missing or malformed',
        details: {},
      });
    }

    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new UnauthorizedException({
        code: 'INVALID_FILE_TOKEN',
        message: 'Download token is malformed',
        details: {},
      });
    }

    const [encoded, providedSig] = parts;
    const expectedSig = createHmac('sha256', this.fileTokenSecret)
      .update(encoded)
      .digest('base64url');

    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
      throw new UnauthorizedException({
        code: 'INVALID_FILE_TOKEN',
        message: 'Download token signature is invalid',
        details: {},
      });
    }

    let payload: FileTokenPayload;
    try {
      payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as FileTokenPayload;
    } catch {
      throw new UnauthorizedException({
        code: 'INVALID_FILE_TOKEN',
        message: 'Download token payload is invalid',
        details: {},
      });
    }

    if (
      !payload.storageKey ||
      !payload.fileId ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now()
    ) {
      throw new UnauthorizedException({
        code: 'EXPIRED_FILE_TOKEN',
        message: 'Download token has expired',
        details: {},
      });
    }

    return payload;
  }

  async issueArticlePdfUrl(
    articleId: string,
    user?: AuthUser | null,
    disposition: 'inline' | 'attachment' = 'attachment',
  ) {
    if (!UUID_REGEX.test(articleId)) {
      throw new NotFoundException({
        code: 'ARTICLE_NOT_FOUND',
        message: 'Article not found',
        details: { id: articleId },
      });
    }

    const article = await this.prisma.article.findUnique({
      where: { id: articleId },
      include: {
        issue: { select: { venueId: true } },
        authors: { select: { userId: true } },
        file: {
          select: {
            id: true,
            storageKey: true,
            originalName: true,
          },
        },
      },
    });

    if (!article) {
      throw new NotFoundException({
        code: 'ARTICLE_NOT_FOUND',
        message: 'Article not found',
        details: { id: articleId },
      });
    }

    if (!canAccessArticlePdf(article, user)) {
      throw new ForbiddenException({
        code: 'PDF_ACCESS_DENIED',
        message: 'Subscriber, author, editor, or admin access required for this PDF',
        details: {},
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.event.create({
        data: { type: EventType.download, articleId: article.id },
      });
      await tx.article.update({
        where: { id: article.id },
        data: { downloadCount: { increment: 1 } },
      });
    });

    const exp = Date.now() + TOKEN_TTL_MS;
    const token = this.signDownloadToken({
      fileId: article.file.id,
      storageKey: article.file.storageKey,
      originalName: article.file.originalName,
      disposition,
      exp,
    });

    return {
      url: `/api/v1/files/download?token=${encodeURIComponent(token)}`,
      expiresAt: new Date(exp).toISOString(),
    };
  }

  async streamByToken(
    token: string | undefined,
    rangeHeader: string | undefined,
    res: Response,
  ): Promise<void> {
    const payload = this.verifyDownloadToken(token);
    const { size } = await this.storage.stat(payload.storageKey);
    const safeFilename = payload.originalName.replace(/[^a-zA-Z0-9._-]/g, '_');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `${payload.disposition}; filename="${safeFilename}"`,
    );

    if (rangeHeader && rangeHeader.startsWith('bytes=')) {
      const spec = rangeHeader.slice('bytes='.length).split(',')[0]?.trim() ?? '';
      const [rawStart, rawEnd] = spec.split('-');
      let start = rawStart ? Number.parseInt(rawStart, 10) : NaN;
      let end = rawEnd ? Number.parseInt(rawEnd, 10) : size - 1;

      if (Number.isNaN(start) && !Number.isNaN(end)) {
        // Suffix range bytes=-N
        start = Math.max(0, size - end);
        end = size - 1;
      }

      if (
        Number.isNaN(start) ||
        Number.isNaN(end) ||
        start < 0 ||
        end >= size ||
        start > end
      ) {
        res.status(416);
        res.setHeader('Content-Range', `bytes */${size}`);
        res.end();
        return;
      }

      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      const stream = this.storage.openReadStream(payload.storageKey, { start, end });
      stream.pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', String(size));
    const stream = this.storage.openReadStream(payload.storageKey);
    stream.pipe(res);
  }
}
