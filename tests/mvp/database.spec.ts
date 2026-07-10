import { afterEach, describe, expect, it } from 'vitest';
import { db } from '../../api/_utils/database';

describe('Supabase database adapter', () => {
  const originalUrl = process.env.SUPABASE_DATABASE_URL;
  afterEach(() => {
    if (originalUrl === undefined) delete process.env.SUPABASE_DATABASE_URL;
    else process.env.SUPABASE_DATABASE_URL = originalUrl;
  });

  it('fails explicitly when the server pooler URL is missing', async () => {
    delete process.env.SUPABASE_DATABASE_URL;
    await expect(db.collection('users').doc('42').get()).rejects.toMatchObject({
      status: 503,
      code: 'database_unconfigured',
    });
  });
});
