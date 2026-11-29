import { createReadStream } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ByteRange, StorageService, StoredObjectStat } from './storage.interface.js';

@Injectable()
export class LocalDiskStorageService implements StorageService {
  private readonly baseDir: string;

  constructor(configService: ConfigService) {
    const rawDir = configService.getOrThrow<string>('STORAGE_DIR');
    this.baseDir = path.resolve(process.cwd(), rawDir);
  }

  private resolveSafePath(key: string): string {
    const normalized = key.replace(/^[/\\]+/, '');
    const target = path.resolve(this.baseDir, normalized);
    const relative = path.relative(this.baseDir, target);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new NotFoundException({
        code: 'FILE_NOT_FOUND',
        message: 'Invalid storage path',
        details: {},
      });
    }
    return target;
  }

  async save(key: string, data: Buffer): Promise<void> {
    const fullPath = this.resolveSafePath(key);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, data);
  }

  async readBuffer(key: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(key);
    try {
      return await readFile(fullPath);
    } catch {
      throw new NotFoundException({
        code: 'FILE_NOT_FOUND',
        message: 'Stored file not found',
        details: {},
      });
    }
  }

  async stat(key: string): Promise<StoredObjectStat> {
    const fullPath = this.resolveSafePath(key);
    try {
      const info = await stat(fullPath);
      if (!info.isFile()) {
        throw new Error('Not a file');
      }
      return { size: info.size };
    } catch {
      throw new NotFoundException({
        code: 'FILE_NOT_FOUND',
        message: 'Stored file not found',
        details: {},
      });
    }
  }

  openReadStream(key: string, range?: ByteRange): NodeJS.ReadableStream {
    const fullPath = this.resolveSafePath(key);
    return createReadStream(
      fullPath,
      range ? { start: range.start, end: range.end } : undefined,
    );
  }

  async delete(key: string): Promise<void> {
    const fullPath = this.resolveSafePath(key);
    await rm(fullPath, { force: true });
  }
}
