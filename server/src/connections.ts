// LinkedIn connections: read LinkedIn's Connections.csv export, store it, and find people at a company.
import type pg from "pg";

export interface Connection {
  firstName: string;
  lastName: string;
  url: string | null;
  email: string | null;
  company: string;
  position: string;
  connectedOn: string | null;
}

// "Stripe, Inc." -> "stripe", "Amazon Web Services (AWS)" -> "amazon web services"
export function companyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[.,]/g, " ")
    .replace(/\b(inc|llc|llp|ltd|corp|corporation|co|company|technologies|technology|labs|group|holdings|plc|gmbh)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Same company? Exact key match, or one is the start of the other ("scale" vs "scale ai").
export function sameCompany(a: string, b: string): boolean {
  const x = companyKey(a);
  const y = companyKey(b);
  if (!x || !y) return false;
  return x === y || (x.length >= 4 && y.startsWith(`${x} `)) || (y.length >= 4 && x.startsWith(`${y} `));
}

// Splits one CSV line, handling "quoted, fields" and "" escapes.
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

// LinkedIn's file starts with a few "Notes:" lines, then the header row "First Name,Last Name,URL,...".
export function parseConnectionsCsv(csv: string): Connection[] {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/);
  const headerAt = lines.findIndex((l) => /^"?first name"?\s*,/i.test(l));
  if (headerAt === -1) throw new Error('This doesn\'t look like LinkedIn\'s Connections.csv (no "First Name" header row).');
  const header = splitCsvLine(lines[headerAt]).map((h) => h.toLowerCase());
  const col = (name: string) => header.indexOf(name);
  const idx = {
    first: col("first name"), last: col("last name"), url: col("url"), email: col("email address"),
    company: col("company"), position: col("position"), connected: col("connected on"),
  };
  const rows: Connection[] = [];
  for (const line of lines.slice(headerAt + 1)) {
    if (!line.trim()) continue;
    const f = splitCsvLine(line);
    const get = (i: number) => (i >= 0 ? f[i] ?? "" : "");
    if (!get(idx.first) && !get(idx.last)) continue;
    rows.push({
      firstName: get(idx.first).slice(0, 100),
      lastName: get(idx.last).slice(0, 100),
      url: get(idx.url) || null,
      email: get(idx.email) || null,
      company: get(idx.company).slice(0, 200),
      position: get(idx.position).slice(0, 200),
      connectedOn: get(idx.connected) || null,
    });
  }
  return rows;
}

export interface ConnectionStore {
  replaceAll(rows: Connection[]): Promise<number>;
  atCompany(company: string): Promise<Connection[]>;
  summary(): Promise<{ count: number; importedAt: string | null }>;
}

// Each person has their own imported connections (user_id).
export function pgConnectionStore(pool: pg.Pool, userId: number): ConnectionStore {
  const fromRow = (r: Record<string, any>): Connection => ({
    firstName: r.first_name, lastName: r.last_name, url: r.url, email: r.email,
    company: r.company, position: r.position, connectedOn: r.connected_on,
  });
  return {
    async replaceAll(rows) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN"); // all or nothing: a failed import keeps the old list
        await client.query("DELETE FROM connections WHERE user_id = $1", [userId]);
        for (const c of rows) {
          await client.query(
            `INSERT INTO connections (first_name, last_name, url, email, company, company_key, position, connected_on, user_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [c.firstName, c.lastName, c.url, c.email, c.company, companyKey(c.company), c.position, c.connectedOn, userId],
          );
        }
        await client.query("COMMIT");
        return rows.length;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
    async atCompany(company) {
      const key = companyKey(company);
      if (!key) return [];
      // Narrow down in SQL by the first word, then apply the exact rule in TypeScript.
      const first = key.split(" ")[0];
      const { rows } = await pool.query(
        "SELECT * FROM connections WHERE user_id = $2 AND company_key LIKE $1 ORDER BY first_name LIMIT 200",
        [`${first}%`, userId],
      );
      return rows.map(fromRow).filter((c) => sameCompany(c.company, company));
    },
    async summary() {
      const { rows } = await pool.query("SELECT count(*)::int AS count, max(imported_at) AS at FROM connections WHERE user_id = $1", [userId]);
      return { count: rows[0].count, importedAt: rows[0].at ? new Date(rows[0].at).toISOString() : null };
    },
  };
}
