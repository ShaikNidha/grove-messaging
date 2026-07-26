import { describe, expect, it } from 'vitest';
import { ALLOWED_MIME, isVoiceAttachment } from '../../src/features/attachments/mime.js';
import { parseWaveform } from '../../src/features/messages/messages.schemas.js';

describe('voice MIME allowlist', () => {
  it('admits the audio containers voice messages use', () => {
    for (const m of ['audio/webm', 'video/webm', 'audio/ogg', 'audio/mp4']) {
      expect(ALLOWED_MIME.has(m)).toBe(true);
    }
  });
});

describe('isVoiceAttachment', () => {
  it('is true only for audio-ish MIME WITH a duration', () => {
    expect(isVoiceAttachment('audio/webm', 12000)).toBe(true);
    expect(isVoiceAttachment('video/webm', 12000)).toBe(true); // audio-only webm reports as video/webm
    expect(isVoiceAttachment('audio/ogg', 3000)).toBe(true);
    expect(isVoiceAttachment('audio/webm', null)).toBe(false); // no duration → not a voice message
    expect(isVoiceAttachment('image/png', 12000)).toBe(false); // not audio-ish
  });
});

describe('parseWaveform', () => {
  it('accepts a valid peaks array', () => {
    expect(parseWaveform('[0,128,255,64]')).toEqual([0, 128, 255, 64]);
  });
  it('rejects malformed JSON, out-of-range, and over-long arrays → null', () => {
    expect(parseWaveform('not json')).toBeNull();
    expect(parseWaveform('[0,300]')).toBeNull(); // 300 > 255
    expect(parseWaveform('[-1]')).toBeNull();
    expect(parseWaveform(JSON.stringify(new Array(200).fill(10)))).toBeNull(); // > 128 entries
    expect(parseWaveform(undefined)).toBeNull();
  });
});
