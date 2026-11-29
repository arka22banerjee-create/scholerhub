import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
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

  async saveValidatedPdf(
    uploadedById: string,
    file: { buffer: Buffer; originalname: string; mimetype: string; size: number } | undefined,
  ) {
    const MAX_PDF_BYTES = 20 * 1024 * 1024;
    if (!file || !file.buffer || file.size === 0) {
      throw new BadRequestException({
        code: 'MISSING_FILE',
        message: 'A PDF file is required',
        details: {},
      });
    }
    if (file.size > MAX_PDF_BYTES || file.buffer.length > MAX_PDF_BYTES) {
      throw new PayloadTooLargeException({
        code: 'FILE_TOO_LARGE',
        message: 'PDF must not exceed 20 MB',
        details: { maxBytes: MAX_PDF_BYTES, size: file.size },
      });
    }
    if (file.mimetype !== 'application/pdf') {
      throw new BadRequestException({
        code: 'INVALID_FILE_TYPE',
        message: 'Only application/pdf uploads are allowed',
        details: { mimeType: file.mimetype },
      });
    }
    if (file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new BadRequestException({
        code: 'INVALID_PDF_SIGNATURE',
        message: 'Uploaded file does not have a valid %PDF- signature',
        details: {},
      });
    }

    const storageKey = `submissions/${randomUUID()}.pdf`;
    await this.storage.save(storageKey, file.buffer);
    const checksum = createHash('sha256').update(file.buffer).digest('hex');

    const stored = await this.prisma.storedFile.create({
      data: {
        storageKey,
        originalName: file.originalname.slice(0, 255) || 'manuscript.pdf',
        size: file.buffer.length,
        mimeType: 'application/pdf',
        checksum,
        uploadedById,
      },
      select: {
        id: true,
        originalName: true,
        size: true,
        mimeType: true,
        createdAt: true,
      },
    });

    return stored;
  }

  async issueStoredFileUrl(
    fileId: string,
    disposition: 'inline' | 'attachment' = 'inline',
  ) {
    const file = await this.prisma.storedFile.findUnique({
      where: { id: fileId },
      select: { id: true, storageKey: true, originalName: true },
    });
    if (!file) {
      throw new NotFoundException({
        code: 'FILE_NOT_FOUND',
        message: 'Stored file not found',
        details: { fileId },
      });
    }
    const exp = Date.now() + TOKEN_TTL_MS;
    const token = this.signDownloadToken({
      fileId: file.id,
      storageKey: file.storageKey,
      originalName: file.originalName,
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
