import type { Readable } from 'node:stream';

/**
 * Storage abstraction (LOCKED_PLAN §4.4). Local disk for v1; an S3 impl is a drop-in
 * replacement. No route/service code outside the impl may assume the filesystem.
 */
export interface StorageProvider {
  put(key: string, data: Buffer | Readable): Promise<void>;
  get(key: string): Promise<Readable>; // throws StorageNotFoundError if absent
  delete(key: string): Promise<void>; // idempotent
}

export class StorageNotFoundError extends Error {
  constructor(key: string) {
    super(`storage key not found: ${key}`);
    this.name = 'StorageNotFoundError';
  }
}
