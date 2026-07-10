import { describe, expect, it } from 'vitest';
import { apiErrorMessage } from '../../src/store/apiError';

describe('API error messages', () => {
  it('formats FlowerCraft API errors', () => {
    expect(apiErrorMessage({ error: 'invalid_authorization', message: 'Invalid Telegram authorization' }, 401))
      .toBe('Invalid Telegram authorization (invalid_authorization)');
  });

  it('formats nested Vercel function errors', () => {
    expect(apiErrorMessage({ error: { code: 'FUNCTION_INVOCATION_FAILED', message: 'Function crashed' } }, 500))
      .toBe('Function crashed (FUNCTION_INVOCATION_FAILED)');
  });

  it('never stringifies unknown objects', () => {
    expect(apiErrorMessage({ error: { detail: true } }, 503)).toBe('Request failed (503)');
  });
});
