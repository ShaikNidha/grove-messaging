import { createReadStream } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import type { Readable } from 'node:stream';
import { StorageNotFoundError, type StorageProvider } from './storage.js';

/**
 * The ONLY module that knows about the filesystem. Keys are server-generated and opaque
 * (yyyy/mm/<uuid>); they never contain user input, so path traversal is impossible — but
 * we still confine every resolved path under the root as defence in depth.
 */
export class LocalDiskStorage implements StorageProvider {
  private readonly root: string;

  constructor(rootDir: string) {
    this.root = resolve(rootDir);
  }

  private pathFor(key: string): string {
    const full = resolve(this.root, key);
    if (full !== this.root && !full.startsWith(this.root + sep)) {
      throw new Error('resolved storage path escapes root');
    }
    return full;
  }

  async put(key: string, data: Buffer | Readable): Promise<void> {
    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    if (Buffer.isBuffer(data)) {
      await writeFile(path, data);
    } else {
      await pipeline(data, createWriteStream(path));
    }
  }

  async get(key: string): Promise<Readable> {
    const path = this.pathFor(key);
    const stream = createReadStream(path);
    return new Promise((resolveStream, reject) => {
      stream.on('open', () => resolveStream(stream));
      stream.on('error', (err: NodeJS.ErrnoException) => {
        reject(err.code === 'ENOENT' ? new StorageNotFoundError(key) : err);
      });
    });
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true }); // force: no error if missing
  }
}
