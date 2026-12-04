/**
 * Minimal service-role client for route tests that write: insert (with
 * `.select().single()`), update, delete, and select with eq / in / is /
 * order / range. Rows are plain objects in the shared tables. Tests only.
 */

type Row = Record<string, unknown>;
export type AdminTables = Record<string, Row[]>;

let sequence = 0;

class Query implements PromiseLike<{ data: unknown; error: null }> {
  private op: "select" | "insert" | "update" | "delete" = "select";
  private payload: Row = {};
  private readonly filters: ((row: Row) => boolean)[] = [];
  private readonly orders: { column: string; ascending: boolean }[] = [];
  private window: [number, number] | null = null;
  private returning = false;

  constructor(
    private readonly tables: AdminTables,
    private readonly table: string,
  ) {}

  insert(row: Row): this {
    this.op = "insert";
    this.payload = row;
    return this;
  }
  update(patch: Row): this {
    this.op = "update";
    this.payload = patch;
    return this;
  }
  delete(): this {
    this.op = "delete";
    return this;
  }
  select(): this {
    if (this.op === "insert") this.returning = true;
    return this;
  }
  eq(column: string, value: unknown): this {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  in(column: string, values: unknown[]): this {
    this.filters.push((row) => values.includes(row[column]));
    return this;
  }
  is(column: string, value: null): this {
    this.filters.push((row) => (row[column] ?? null) === value);
    return this;
  }
  order(column: string, options: { ascending?: boolean } = {}): this {
    this.orders.push({ column, ascending: options.ascending ?? true });
    return this;
  }
  range(from: number, to: number): this {
    this.window = [from, to];
    return this;
  }

  private rows(): Row[] {
    const rows = this.tables[this.table];
    if (rows === undefined) throw new Error(`fake admin: unexpected table ${this.table}`);
    return rows;
  }

  private run(): unknown {
    const rows = this.rows();
    if (this.op === "insert") {
      sequence += 1;
      const row: Row = {
        id: `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
        created_at: new Date(Date.UTC(2026, 11, 4, 10, 0, sequence)).toISOString(),
        ...this.payload,
      };
      rows.push(row);
      return this.returning ? row : null;
    }
    const matched = rows.filter((row) => this.filters.every((filter) => filter(row)));
    if (this.op === "update") {
      for (const row of matched) Object.assign(row, this.payload);
      return matched;
    }
    if (this.op === "delete") {
      this.tables[this.table] = rows.filter((row) => !matched.includes(row));
      return matched;
    }
    const sorted = [...matched].sort((a, b) => {
      for (const { column, ascending } of this.orders) {
        const x = String(a[column] ?? "");
        const y = String(b[column] ?? "");
        if (x !== y) return (x < y ? -1 : 1) * (ascending ? 1 : -1);
      }
      return 0;
    });
    return this.window === null ? sorted : sorted.slice(this.window[0], this.window[1] + 1);
  }

  async single(): Promise<{ data: unknown; error: null }> {
    return { data: this.run(), error: null };
  }
  then<A = { data: unknown; error: null }, B = never>(
    resolve?: ((value: { data: unknown; error: null }) => A | PromiseLike<A>) | null,
    reject?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => ({ data: this.run(), error: null as null }))
      .then(resolve, reject);
  }
}

export function adminFrom(tables: AdminTables) {
  return { from: (table: string) => new Query(tables, table) };
}
