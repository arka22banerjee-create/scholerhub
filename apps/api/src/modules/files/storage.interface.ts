export interface StoredObjectStat {
  size: number;
}

export interface ByteRange {
  start: number;
  end: number;
}

export interface StorageService {
  save(key: string, data: Buffer): Promise<void>;
  readBuffer(key: string): Promise<Buffer>;
  stat(key: string): Promise<StoredObjectStat>;
  openReadStream(key: string, range?: ByteRange): NodeJS.ReadableStream;
  delete(key: string): Promise<void>;
}

export const STORAGE_SERVICE = Symbol('STORAGE_SERVICE');
