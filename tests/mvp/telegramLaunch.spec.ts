import { describe, expect, it } from 'vitest';
import { normalizeTelegramLaunch } from '../../src/store/telegramLaunch';

describe('Telegram launch normalization', () => {
  it('keeps raw signed init data and the SDK launch parameter', () => {
    const launch = normalizeTelegramLaunch('query_id=abc&hash=signed', {
      tgWebAppPlatform: 'android',
      tgWebAppStartParam: 'REF123',
      tgWebAppData: { startParam: 'fallback' },
    });
    expect(launch).toEqual({ initData: 'query_id=abc&hash=signed', startParam: 'REF123', telegram: true });
  });

  it('falls back to the start parameter inside parsed init data', () => {
    const launch = normalizeTelegramLaunch(undefined, {
      tgWebAppPlatform: 'ios',
      tgWebAppData: { startParam: 'REF456' },
    });
    expect(launch.initData).toBe('');
    expect(launch.startParam).toBe('REF456');
    expect(launch.telegram).toBe(true);
  });
});
