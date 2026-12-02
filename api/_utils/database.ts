import postgres from 'postgres';
import { ApiError } from './http.js';

type SqlClient = ReturnType<typeof postgres> | any;
type Write = { kind: 'set' | 'create' | 'update' | 'delete'; ref: DocumentReference; data?: any; merge?: boolean };
type Filter = { field: string; op: string; value: any };
type Ordering = { field: string; direction: 'asc' | 'desc' };

const MAX_TRANSACTION_ATTEMPTS = 5;

function transactionBackoffMs(attempt: number) {
  const base = Math.min(120, 15 * (2 ** attempt));
  const jitter = Math.floor(Math.random() * Math.max(1, Math.floor(base * 0.5)));
  return Math.min(120, Math.max(15, base + jitter - Math.floor(base * 0.25)));
}

let client: ReturnType<typeof postgres> | null = null;

function getClient() {
  const url = process.env.SUPABASE_DATABASE_URL;
  if (!url) throw new ApiError(503, 'database_unconfigured', 'SUPABASE_DATABASE_URL is not configured');
  if (!client) {
    client = postgres(url, {
      prepare: false,
      max: Math.max(1, Math.floor(Number(process.env.PG_POOL_MAX || 4)) || 4),
      idle_timeout: 20,
      max_lifetime: 60,
      connect_timeout: 10,
      ssl: 'require',
    });
  }
  return client;
}

function clean(value: any) {
  return JSON.parse(JSON.stringify(value ?? {}));
}

export function decodeDocument(value: any) {
  let decoded = value;
  if (Array.isArray(decoded) && decoded.every((item) => typeof item === 'string')) {
    const parts = decoded.map((item) => {
      try {
        const parsed = JSON.parse(item);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
      } catch {
        return null;
      }
    });
    if (parts.every(Boolean)) decoded = Object.assign({}, ...parts);
    else {
      try { decoded = JSON.parse(decoded.join('')); }
      catch {}
    }
  }
  for (let depth = 0; depth < 2 && typeof decoded === 'string'; depth += 1) {
    try {
      decoded = JSON.parse(decoded);
    } catch {
      break;
    }
  }
  return decoded;
}

function validatePath(path: string) {
  const normalized = String(path || '').replace(/^\/+|\/+$/g, '');
  if (!normalized || normalized.split('/').some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error('Invalid document path');
  }
  return normalized;
}

function validateField(field: string) {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(field)) throw new Error(`Invalid query field: ${field}`);
  return field;
}

function collectionOf(path: string) {
  return path.slice(0, path.lastIndexOf('/'));
}

export class DocumentSnapshot {
  readonly ref: DocumentReference;
  private readonly value: any;
  private readonly present: boolean;

  constructor(ref: DocumentReference, value: any = null, present = value !== null) {
    this.ref = ref;
    this.present = present;
    this.value = present ? decodeDocument(value) : null;
  }

  get id() { return this.ref.id; }
  get exists() { return this.present; }
  data() { return this.exists ? clean(this.value) : undefined; }
}

export class QuerySnapshot {
  constructor(readonly docs: DocumentSnapshot[]) {}
  get empty() { return this.docs.length === 0; }
  get size() { return this.docs.length; }
}

export class DocumentReference {
  readonly path: string;

  constructor(path: string) {
    this.path = validatePath(path);
  }

  get id() { return this.path.split('/').at(-1) as string; }
  collection(name: string) { return new CollectionReference(`${this.path}/${name}`); }
  async get() { return readDocument(getClient(), this, false); }
  async set(data: any, options?: { merge?: boolean }) { return writeDocument(getClient(), { kind: 'set', ref: this, data, merge: options?.merge }); }
  async update(data: any) { return writeDocument(getClient(), { kind: 'update', ref: this, data }); }
  async create(data: any) { return writeDocument(getClient(), { kind: 'create', ref: this, data }); }
}

export class Query {
  constructor(
    readonly path: string,
    private readonly filters: Filter[] = [],
    private readonly ordering: Ordering | null = null,
    private readonly rowLimit: number | null = null,
    private readonly rowOffset = 0,
  ) {}

  where(field: string, op: string, value: any) {
    validateField(field);
    if (!['==', '>=', '<=', 'array-contains', 'in'].includes(op)) throw new Error(`Unsupported query operator: ${op}`);
    if (op === 'in' && (!Array.isArray(value) || value.length > 500)) throw new Error('Membership query requires an array of at most 500 values');
    return new Query(this.path, [...this.filters, { field, op, value }], this.ordering, this.rowLimit, this.rowOffset);
  }

  orderBy(field: string, direction: 'asc' | 'desc' = 'asc') {
    validateField(field);
    return new Query(this.path, this.filters, { field, direction: direction === 'desc' ? 'desc' : 'asc' }, this.rowLimit, this.rowOffset);
  }

  limit(value: number) { return new Query(this.path, this.filters, this.ordering, Math.max(0, Math.floor(value)), this.rowOffset); }
  offset(value: number) { return new Query(this.path, this.filters, this.ordering, this.rowLimit, Math.max(0, Math.floor(value))); }

  async get() {
    const sql = getClient();
    const parameters: any[] = [this.path];
    const clauses = ['collection_path = $1'];
    for (const filter of this.filters) {
      const field = validateField(filter.field);
      parameters.push(filter.value);
      const index = parameters.length;
      if (filter.op === 'array-contains') clauses.push(`(data -> '${field}') @> $${index}::jsonb`);
      else if (filter.op === 'in') clauses.push(`(data ->> '${field}') in (select jsonb_array_elements_text($${index}::jsonb))`);
      else if (filter.op === '>=') clauses.push(`coalesce((data ->> '${field}')::numeric, 0) >= $${index}`);
      else if (filter.op === '<=') clauses.push(`coalesce((data ->> '${field}')::numeric, 0) <= $${index}`);
      else clauses.push(`data ->> '${field}' = $${index}`);
      if (filter.op === 'array-contains') parameters[index - 1] = JSON.stringify([filter.value]);
      else if (filter.op === 'in') parameters[index - 1] = JSON.stringify(Array.isArray(filter.value) ? filter.value.map(String) : []);
      else if (filter.op === '==') parameters[index - 1] = String(filter.value);
    }
    const order = this.ordering
      ? `order by coalesce((data ->> '${validateField(this.ordering.field)}')::numeric, 0) ${this.ordering.direction}, path asc`
      : 'order by path asc';
    if (this.rowLimit !== null) parameters.push(this.rowLimit);
    const limit = this.rowLimit !== null ? `limit $${parameters.length}` : '';
    if (this.rowOffset) parameters.push(this.rowOffset);
    const offset = this.rowOffset ? `offset $${parameters.length}` : '';
    const rows = await sql.unsafe(
      `select path, data from public.edenica_documents where ${clauses.join(' and ')} ${order} ${limit} ${offset}`,
      parameters,
    );
    return new QuerySnapshot(rows.map((row: any) => new DocumentSnapshot(new DocumentReference(row.path), row.data, true)));
  }
}

export class CollectionReference extends Query {
  constructor(path: string) { super(validatePath(path)); }
  doc(id: string) { return new DocumentReference(`${this.path}/${id}`); }
}

async function readDocument(sql: SqlClient, ref: DocumentReference, lock: boolean) {
  const rows = await sql.unsafe(
    `select data from public.edenica_documents where path = $1${lock ? ' for update' : ''}`,
    [ref.path],
  );
  return new DocumentSnapshot(ref, rows.length ? rows[0].data : null, rows.length > 0);
}

async function writeDocument(sql: SqlClient, write: Write) {
  const { ref } = write;
  if (write.kind === 'delete') {
    await sql`delete from public.edenica_documents where path = ${ref.path}`;
    return;
  }
  const value = JSON.stringify(clean(write.data));
  if (write.kind === 'create') {
    await sql.unsafe(
      'insert into public.edenica_documents(path, collection_path, data) values ($1, $2, $3::jsonb)',
      [ref.path, collectionOf(ref.path), value],
    );
    return;
  }
  if (write.kind === 'update') {
    const rows = await sql.unsafe(
      'update public.edenica_documents set data = data || $2::jsonb, updated_at = now() where path = $1 returning path',
      [ref.path, value],
    );
    if (!rows.length) throw new Error(`Document does not exist: ${ref.path}`);
    return;
  }
  const update = write.merge ? 'data = edenica_documents.data || excluded.data' : 'data = excluded.data';
  await sql.unsafe(
    `insert into public.edenica_documents(path, collection_path, data) values ($1, $2, $3::jsonb)
     on conflict(path) do update set ${update}, collection_path = excluded.collection_path, updated_at = now()`,
    [ref.path, collectionOf(ref.path), value],
  );
}

export class Transaction {
  private readonly writes: Write[] = [];
  constructor(private readonly sql: SqlClient) {}
  get(ref: DocumentReference) { return readDocument(this.sql, ref, true); }
  set(ref: DocumentReference, data: any, options?: { merge?: boolean }) { this.writes.push({ kind: 'set', ref, data, merge: options?.merge }); }
  create(ref: DocumentReference, data: any) { this.writes.push({ kind: 'create', ref, data }); }
  update(ref: DocumentReference, data: any) { this.writes.push({ kind: 'update', ref, data }); }
  delete(ref: DocumentReference) { this.writes.push({ kind: 'delete', ref }); }
  async flush() { for (const write of this.writes) await writeDocument(this.sql, write); }
}

export class Database {
  collection(name: string) { return new CollectionReference(name); }
  async getAll(...refs: DocumentReference[]) {
    if (!refs.length) return [];
    if (refs.length === 1) return [await refs[0].get()];
    const sql = getClient();
    const paths = [...new Set(refs.map((ref) => ref.path))];
    const rows = await sql.unsafe(
      'select path, data from public.edenica_documents where path = any($1::text[])',
      [paths],
    );
    const byPath = new Map<string, any>();
    for (const row of rows) byPath.set(String(row.path), row.data);
    return refs.map((ref) => new DocumentSnapshot(ref, byPath.has(ref.path) ? byPath.get(ref.path) : null, byPath.has(ref.path)));
  }
  async runTransaction<T>(callback: (tx: Transaction) => Promise<T>) {
    const sql = getClient();
    for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        return await sql.begin('isolation level serializable', async (connection: SqlClient) => {
          const transaction = new Transaction(connection);
          const result = await callback(transaction);
          await transaction.flush();
          return result;
        }) as T;
      } catch (error: any) {
        if (attempt < MAX_TRANSACTION_ATTEMPTS - 1 && ['40001', '40P01', '23505'].includes(error?.code)) {
          await new Promise((resolve) => setTimeout(resolve, transactionBackoffMs(attempt)));
          continue;
        }
        throw error;
      }
    }
    throw new Error('Transaction retry limit exceeded');
  }
}

export async function pingDatabase() {
  const rows = await getClient().unsafe(
    `select
       to_regclass('public.edenica_documents') is not null as documents_ready,
       exists(select 1 from storage.buckets where id = 'flower-previews' and public = false) as private_previews_ready,
       exists(select 1 from storage.buckets where id = 'minted-flower-previews' and public = true) as public_previews_ready`,
    [],
  );
  const status = rows?.[0];
  if (!status?.documents_ready || !status?.private_previews_ready || !status?.public_previews_ready) {
    throw new ApiError(503, 'database_schema_unready', 'Database or preview Storage migrations are incomplete');
  }
}

export const db = new Database();
