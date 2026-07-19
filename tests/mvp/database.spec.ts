import { afterEach, describe, expect, it } from 'vitest';
import { db, DocumentReference, DocumentSnapshot } from '../../api/_utils/database';
import databaseSource from '../../api/_utils/database.ts?raw';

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

  it('decodes JSON-string document payloads returned by the pooler', () => {
    const snapshot = new DocumentSnapshot(
      new DocumentReference('users/42/growthReservations/reserve-1'),
      JSON.stringify({ status: 'reserved', allowedCells: 30 }),
    );

    expect(snapshot.exists).toBe(true);
    expect(snapshot.data()).toEqual({ status: 'reserved', allowedCells: 30 });
  });

  it('distinguishes a stored JSON null row from an absent document', () => {
    const ref = new DocumentReference('users/42/contextObjects/context-1');
    const absent = new DocumentSnapshot(ref, null);
    const storedNull = new DocumentSnapshot(ref, null, true);

    expect(absent.exists).toBe(false);
    expect(absent.data()).toBeUndefined();
    expect(storedNull.exists).toBe(true);
    expect(storedNull.data()).toEqual({});
    expect(databaseSource).toMatch(/new DocumentSnapshot\(ref, rows\.length \? rows\[0\]\.data : null, rows\.length > 0\)/);
  });

  it('uses document identity to stabilize equal ordered values across pages', () => {
    expect(databaseSource).toMatch(/order by coalesce\(\(data ->> '[^']+'\)::numeric, 0\) \$\{this\.ordering\.direction\}, path asc/);
  });

  it('supports bounded membership queries without interpolating values into SQL', () => {
    expect(databaseSource).toMatch(/'array-contains', 'in'/);
    expect(databaseSource).toMatch(/filter\.op === 'in'[\s\S]*jsonb_array_elements_text\(\$\$\{index\}::jsonb\)/);
    expect(databaseSource).toMatch(/JSON\.stringify\(Array\.isArray\(filter\.value\) \? filter\.value\.map\(String\) : \[\]\)/);
    expect(() => db.collection('auctions').where('nodeId', 'in', 'node-1')).toThrow(/array of at most 500/);
    expect(() => db.collection('auctions').where('nodeId', 'in', Array.from({ length: 501 }, (_, index) => `node-${index}`))).toThrow(/array of at most 500/);
  });
});
