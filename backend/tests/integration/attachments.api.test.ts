import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { StorageProvider } from '../../src/storage/storage.js';

const TEST_DB = process.env.TEST_DATABASE_URL;
const d = TEST_DB ? describe : describe.skip;

// A minimal valid 1x1 PNG (real magic bytes).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  'base64',
);

d('attachments + unread API', () => {
  let app: Express;
  let storage: StorageProvider;
  let uploadDir: string;

  const unique = () => `at_${Date.now()}_${Math.random().toString(36).slice(2)}@example.com`;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function makeUser() {
    const res = await request(app).post('/api/v1/auth/register').send({ name: 'U', email: unique(), password: 'password123' });
    return { token: res.body.accessToken as string, id: res.body.user.id as string };
  }
  async function directWith(aToken: string, bId: string) {
    return (await request(app).post('/api/v1/conversations/direct').set(auth(aToken)).send({ userId: bId })).body.conversationId as string;
  }

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'grove-test-'));
    process.env.DATABASE_URL = TEST_DB!;
    process.env.JWT_ACCESS_SECRET ??= 'test-secret-test-secret-test-secret-123456';
    process.env.ADMIN_INVITE_SECRET ??= 'test-invite-test-invite-test-invite-123456';
    process.env.UPLOAD_DIR = uploadDir;
    process.env.MAX_ATTACHMENT_BYTES = '500'; // small, so we can trigger 413
    const { loadEnv } = await import('../../src/config/env.js');
    const { createDb } = await import('../../src/db/client.js');
    const { runMigrations } = await import('../../src/db/migrate.js');
    const { createApp } = await import('../../src/app.js');
    const { LocalDiskStorage } = await import('../../src/storage/local-disk-storage.js');
    await runMigrations();
    const { db } = createDb(loadEnv());
    storage = new LocalDiskStorage(uploadDir);
    app = createApp({ config: loadEnv(), db, storage });
  });

  it('uploads a valid image, links it to a message, and streams identical bytes back to a member', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const send = await request(app)
      .post(`/api/v1/conversations/${conv}/messages`)
      .set(auth(a.token))
      .attach('files', PNG, 'pixel.png');
    expect(send.status).toBe(201);
    const att = send.body.message.attachments[0];
    expect(att.mimeType).toBe('image/png');

    const dl = await request(app).get(`/api/v1/attachments/${att.id}`).set(auth(b.token)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toContain('image/png');
    expect(Buffer.compare(dl.body as Buffer, PNG)).toBe(0);
  });

  it('non-member download → 404', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const outsider = await makeUser();
    const conv = await directWith(a.token, b.id);
    const send = await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(a.token)).attach('files', PNG, 'pixel.png');
    const attId = send.body.message.attachments[0].id;
    expect((await request(app).get(`/api/v1/attachments/${attId}`).set(auth(outsider.token))).status).toBe(404);
  });

  it('rejects a spoofed/unverifiable file with 415 and persists nothing', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const before = (await readdir(uploadDir)).length;
    const res = await request(app)
      .post(`/api/v1/conversations/${conv}/messages`)
      .set(auth(a.token))
      .attach('files', Buffer.from('this is plain text, not a real image'), 'fake.png');
    expect(res.status).toBe(415);
    // No new top-level date folder / file should have been created beyond what existed.
    const after = (await readdir(uploadDir)).length;
    expect(after).toBe(before);
  });

  it('rejects an oversize file with 413', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const big = Buffer.alloc(600, 1); // > MAX_ATTACHMENT_BYTES (500)
    const res = await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(a.token)).attach('files', big, 'big.png');
    expect(res.status).toBe(413);
  });

  it('persists voice metadata (duration + waveform) through send and history', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const send = await request(app)
      .post(`/api/v1/conversations/${conv}/messages`)
      .set(auth(a.token))
      .field('durationMs', '12000')
      .field('waveform', '[10,200,255,30]')
      .attach('files', PNG, 'clip.webm'); // PNG bytes stand in for the file; exercises the metadata path
    expect(send.status).toBe(201);
    const att = send.body.message.attachments[0];
    expect(att.durationMs).toBe(12000);
    expect(att.waveformPeaks).toEqual([10, 200, 255, 30]);

    // survives round-trip via history for the recipient
    const hist = await request(app).get(`/api/v1/conversations/${conv}/messages`).set(auth(b.token));
    const histAtt = hist.body.messages.at(-1).attachments[0];
    expect(histAtt.durationMs).toBe(12000);
    expect(histAtt.waveformPeaks).toEqual([10, 200, 255, 30]);
  });

  it('rejects an out-of-range waveform by storing null (never persists garbage)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const send = await request(app)
      .post(`/api/v1/conversations/${conv}/messages`)
      .set(auth(a.token))
      .field('durationMs', '5000')
      .field('waveform', '[999,-4]') // invalid → parseWaveform returns null
      .attach('files', PNG, 'clip.webm');
    expect(send.status).toBe(201);
    expect(send.body.message.attachments[0].waveformPeaks).toBeNull();
    expect(send.body.message.attachments[0].durationMs).toBe(5000);
  });

  it('mark-read never regresses (GREATEST) and clears unread', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    for (const t of ['m1', 'm2', 'm3']) {
      await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(a.token)).field('body', t);
    }
    const hist = await request(app).get(`/api/v1/conversations/${conv}/messages`).set(auth(b.token));
    const maxSeq = Math.max(...hist.body.messages.map((m: { seq: number }) => m.seq));

    await request(app).post(`/api/v1/conversations/${conv}/messages/read`).set(auth(b.token)).send({ seq: maxSeq });
    let list = await request(app).get('/api/v1/conversations').set(auth(b.token));
    expect(list.body.conversations.find((c: { id: string }) => c.id === conv).unreadCount).toBe(0);

    // A stale, lower mark-read must NOT lower the cursor.
    await request(app).post(`/api/v1/conversations/${conv}/messages/read`).set(auth(b.token)).send({ seq: maxSeq - 2 });
    list = await request(app).get('/api/v1/conversations').set(auth(b.token));
    expect(list.body.conversations.find((c: { id: string }) => c.id === conv).unreadCount).toBe(0);
  });
});
