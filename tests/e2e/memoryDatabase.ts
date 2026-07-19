type Filter = { field: string; op: string; value: any };
type Ordering = { field: string; direction: 'asc' | 'desc' };
type Write = {
  kind: 'set' | 'create' | 'update' | 'delete';
  ref: DocumentReference;
  data?: any;
  merge?: boolean;
};

const documents = new Map<string, any>();

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const collectionPath = (path: string) => path.slice(0, path.lastIndexOf('/'));

function normalizedPath(path: string) {
  const normalized = String(path || '').replace(/^\/+|\/+$/g, '');
  if (!normalized || normalized.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error('Invalid document path');
  }
  return normalized;
}

function valueAt(record: any, field: string) {
  return record?.[field];
}

function matches(record: any, filter: Filter) {
  const current = valueAt(record, filter.field);
  if (filter.op === '==') return String(current) === String(filter.value);
  if (filter.op === 'array-contains') return Array.isArray(current) && current.some((item) => String(item) === String(filter.value));
  if (filter.op === 'in') return Array.isArray(filter.value) && filter.value.some((item) => String(item) === String(current));
  if (filter.op === '>=') return Number(current || 0) >= Number(filter.value);
  if (filter.op === '<=') return Number(current || 0) <= Number(filter.value);
  throw new Error(`Unsupported query operator: ${filter.op}`);
}

function applyWrite(write: Write) {
  const existing = documents.get(write.ref.path);
  if (write.kind === 'delete') {
    documents.delete(write.ref.path);
    return;
  }
  if (write.kind === 'create') {
    if (existing !== undefined) throw new Error(`Document already exists: ${write.ref.path}`);
    documents.set(write.ref.path, clone(write.data || {}));
    return;
  }
  if (write.kind === 'update') {
    if (existing === undefined) throw new Error(`Document does not exist: ${write.ref.path}`);
    documents.set(write.ref.path, clone({ ...existing, ...(write.data || {}) }));
    return;
  }
  documents.set(write.ref.path, clone(write.merge && existing !== undefined
    ? { ...existing, ...(write.data || {}) }
    : (write.data || {})));
}

export class DocumentSnapshot {
  constructor(readonly ref: DocumentReference, private readonly value: any = null) {}
  get id() { return this.ref.id; }
  get exists() { return this.value !== null; }
  data() { return this.exists ? clone(this.value) : undefined; }
}

export class QuerySnapshot {
  constructor(readonly docs: DocumentSnapshot[]) {}
  get empty() { return this.docs.length === 0; }
  get size() { return this.docs.length; }
}

export class DocumentReference {
  readonly path: string;

  constructor(path: string) {
    this.path = normalizedPath(path);
  }

  get id() { return this.path.split('/').at(-1) as string; }
  collection(name: string) { return new CollectionReference(`${this.path}/${name}`); }
  async get() { return new DocumentSnapshot(this, documents.has(this.path) ? documents.get(this.path) : null); }
  async set(data: any, options?: { merge?: boolean }) { applyWrite({ kind: 'set', ref: this, data, merge: options?.merge }); }
  async update(data: any) { applyWrite({ kind: 'update', ref: this, data }); }
  async create(data: any) { applyWrite({ kind: 'create', ref: this, data }); }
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
    return new Query(this.path, [...this.filters, { field, op, value }], this.ordering, this.rowLimit, this.rowOffset);
  }

  orderBy(field: string, direction: 'asc' | 'desc' = 'asc') {
    return new Query(this.path, this.filters, { field, direction }, this.rowLimit, this.rowOffset);
  }

  limit(value: number) {
    return new Query(this.path, this.filters, this.ordering, Math.max(0, Math.floor(value)), this.rowOffset);
  }

  offset(value: number) {
    return new Query(this.path, this.filters, this.ordering, this.rowLimit, Math.max(0, Math.floor(value)));
  }

  async get() {
    let rows = [...documents.entries()]
      .filter(([path, record]) => collectionPath(path) === this.path && this.filters.every((filter) => matches(record, filter)));
    if (this.ordering) {
      const { field, direction } = this.ordering;
      rows.sort(([leftPath, left], [rightPath, right]) => {
        const leftValue = Number(valueAt(left, field) || 0);
        const rightValue = Number(valueAt(right, field) || 0);
        const ordered = leftValue === rightValue ? leftPath.localeCompare(rightPath) : leftValue - rightValue;
        return direction === 'desc' && leftValue !== rightValue ? -ordered : ordered;
      });
    } else {
      rows.sort(([left], [right]) => left.localeCompare(right));
    }
    rows = rows.slice(this.rowOffset, this.rowLimit === null ? undefined : this.rowOffset + this.rowLimit);
    return new QuerySnapshot(rows.map(([path, value]) => new DocumentSnapshot(new DocumentReference(path), value)));
  }
}

export class CollectionReference extends Query {
  constructor(path: string) { super(normalizedPath(path)); }
  doc(id: string) { return new DocumentReference(`${this.path}/${id}`); }
}

export class Transaction {
  private readonly writes: Write[] = [];

  get(ref: DocumentReference) { return ref.get(); }
  set(ref: DocumentReference, data: any, options?: { merge?: boolean }) { this.writes.push({ kind: 'set', ref, data, merge: options?.merge }); }
  create(ref: DocumentReference, data: any) { this.writes.push({ kind: 'create', ref, data }); }
  update(ref: DocumentReference, data: any) { this.writes.push({ kind: 'update', ref, data }); }
  delete(ref: DocumentReference) { this.writes.push({ kind: 'delete', ref }); }
  flush() { this.writes.forEach(applyWrite); }
}

export class Database {
  collection(name: string) { return new CollectionReference(name); }
  async getAll(...refs: DocumentReference[]) { return Promise.all(refs.map((ref) => ref.get())); }
  async runTransaction<T>(callback: (tx: Transaction) => Promise<T>) {
    const transaction = new Transaction();
    const result = await callback(transaction);
    transaction.flush();
    return result;
  }
}

export const db = new Database();

export const memoryDatabase = {
  reset() { documents.clear(); },
  read(path: string) { return documents.has(path) ? clone(documents.get(path)) : null; },
  replace(path: string, value: any) { documents.set(normalizedPath(path), clone(value)); },
};
