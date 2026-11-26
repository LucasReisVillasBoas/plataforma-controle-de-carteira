import { Buffer } from "node:buffer";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Plugin } from "vite";

type SQLValue = null | number | bigint | string | Uint8Array;
type Statement = {
  sql: string;
  params?: SQLValue[] | Record<string, SQLValue>;
};

const MAX_BODY_BYTES = 10 * 1024 * 1024;
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

// The App Builder writes this file while it takes the data to the G4 OS cloud (`migrando`, with its pid), once they
// live there (`na_nuvem`) and while it brings them back to the SQLite (`saindo`, with its pid). Do not edit it.
export const CLOUD_FILE = path.join("data", "cloud.json");

export type CloudMarker =
  | { state: "migrando"; pid: number }
  | { state: "na_nuvem" }
  | { state: "saindo"; pid: number };

// The marker in force: a `migrando` whose App Builder is gone (it crashed mid-way) no longer locks the app, and a
// `saindo` whose App Builder is gone leaves the data in the cloud.
export function cloudMarker(root: string): CloudMarker | undefined {
  try {
    const marker = JSON.parse(
      fs.readFileSync(path.join(root, CLOUD_FILE), "utf8"),
    );
    if (marker?.state === "na_nuvem") return marker;
    if (
      (marker?.state === "migrando" || marker?.state === "saindo") &&
      isAlive(marker.pid)
    )
      return marker;
    if (marker?.state === "saindo") return { state: "na_nuvem" };
  } catch {}
  return undefined;
}

function isAlive(pid: unknown): boolean {
  if (!Number.isInteger(pid)) return false;
  try {
    process.kill(pid as number, 0);
    return true;
  } catch (error) {
    return (error as { code?: string }).code === "EPERM";
  }
}

// With the data in the cloud, the SQLite file stays on this computer as a copy, renamed and never deleted.
export function retireDatabase(root: string) {
  const file = path.join(root, "data", "app.db");
  if (!fs.existsSync(file)) return;
  const copy = `${file}.copia-nuvem-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  for (const suffix of ["", "-wal", "-shm"])
    if (fs.existsSync(file + suffix))
      fs.renameSync(file + suffix, copy + suffix);
}

export function appDatabase(): Plugin {
  let opening: Promise<DatabaseSync> | undefined;
  const close = async () => {
    const closing = opening;
    opening = undefined;
    (await closing?.catch(() => undefined))?.close();
  };
  return {
    name: "app-database",
    configureServer(server) {
      const root = server.config.root;
      server.middlewares.use("/api/app", (req, res) => {
        void toCloud(req, res, root);
      });
      server.middlewares.use("/api/db", async (req, res) => {
        const marker = cloudMarker(root);
        if (marker?.state === "saindo")
          return send(res, 423, {
            error:
              "The App Builder is bringing this app's data back from the G4 OS cloud; the database comes back when it ends.",
          });
        if (marker?.state === "na_nuvem") {
          await close();
          try {
            retireDatabase(root);
          } catch {}
          return send(res, 409, {
            error:
              "The data of this app is in the G4 OS cloud now: its API is on in the App Builder.",
          });
        }
        return handle(
          req,
          res,
          root,
          () => (opening ??= openDatabase(root)),
          marker?.state === "migrando",
        );
      });
    },
    closeBundle: close,
  };
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  root: string,
  database: () => Promise<DatabaseSync>,
  migrating = false,
) {
  if (!isFromThisComputer(req))
    return send(res, 403, {
      error: "The database only answers this app on this computer.",
    });
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  if (!req.headers["content-type"]?.startsWith("application/json"))
    return send(res, 415, { error: "Send the body as application/json." });
  try {
    const body = await readBody(req);
    if (body === null)
      return send(res, 413, { error: "The request body is too large." });
    const statements = parseStatements(body);
    if (!statements)
      return send(res, 400, {
        error: "Send { statements: [{ sql, params }] }.",
      });
    const db = await database();
    if (migrating) return send(res, 200, { results: readOnly(db, statements) });
    applyMigrations(db, root);
    send(res, 200, { results: inTransaction(db, () => run(db, statements)) });
  } catch (error) {
    if (
      migrating &&
      (error as { errcode?: number }).errcode === SQLITE_READONLY
    )
      return send(res, 423, {
        error:
          "The App Builder is taking this app's data to the G4 OS cloud; writing comes back when it ends.",
      });
    const isRequestError =
      error instanceof SyntaxError ||
      (error as { code?: string }).code === "ERR_SQLITE_ERROR";
    send(res, isRequestError ? 400 : 500, {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

const OPEN_G4OS = {
  code: "g4os_unavailable",
  error: "Abra o G4 OS para carregar estes dados.",
};
const CLOUD_METHODS = new Set(["GET", "POST", "PATCH", "DELETE"]);

// With the data in the G4 OS cloud, `src/lib/api.ts` reads and writes the records here. The call goes, with the token
// of this run, to the App Builder that runs the app, and from it to the G4 OS, which adds the person's session: the app
// never sees a credential. Before that, the app is in its SQLite and this route answers 409.
async function toCloud(
  req: IncomingMessage,
  res: ServerResponse,
  root: string,
) {
  if (!isFromThisComputer(req))
    return send(res, 403, {
      code: "forbidden",
      error: "The API of this app only answers this app on this computer.",
    });
  const state = cloudMarker(root)?.state;
  const method = req.method ?? "GET";
  if (state === "saindo" && method !== "GET")
    return send(res, 423, {
      code: "leaving_cloud",
      error:
        "The App Builder is bringing this app's data back to its SQLite; writing comes back when it ends.",
    });
  if (state !== "na_nuvem" && state !== "saindo")
    return send(res, 409, {
      code: "not_in_cloud",
      error:
        "This app's data is in its SQLite: read and write it with src/lib/db.ts.",
    });
  if (!CLOUD_METHODS.has(method))
    return send(res, 405, {
      code: "method",
      error: "Use GET, POST, PATCH or DELETE.",
    });
  let body: unknown;
  if (method === "POST" || method === "PATCH") {
    if (!req.headers["content-type"]?.startsWith("application/json"))
      return send(res, 415, {
        code: "content_type",
        error: "Send the body as application/json.",
      });
    const text = await readBody(req);
    if (text === null)
      return send(res, 413, {
        code: "too_large",
        error: "The request body is too large.",
      });
    try {
      body = JSON.parse(text);
    } catch {
      return send(res, 400, { code: "invalid_request", error: "Send JSON." });
    }
  }
  const { G4OS_BRIDGE_URL, G4OS_BRIDGE_TOKEN, G4OS_APP_ID } = process.env;
  if (!G4OS_BRIDGE_URL || !G4OS_BRIDGE_TOKEN || !G4OS_APP_ID)
    return send(res, 503, OPEN_G4OS);
  try {
    // The App Builder's data bridge sits next to its sources bridge (G4OS_BRIDGE_URL ends in /g4-bridge/tool).
    const answer = await fetch(new URL("app-api", G4OS_BRIDGE_URL), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-g4os-app-id": G4OS_APP_ID,
        "x-g4os-bridge-token": G4OS_BRIDGE_TOKEN,
      },
      body: JSON.stringify({ method, path: req.url, body }),
    });
    send(res, answer.status, await answer.json());
  } catch {
    send(res, 503, OPEN_G4OS);
  }
}

function isFromThisComputer(req: IncomingMessage): boolean {
  if (!LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? "")) return false;
  // These routes run before Vite's host check: a same-origin GET of another site's name (DNS rebinding) has no Origin.
  if (!isLoopbackUrl(`http://${req.headers.host}`)) return false;
  const origin = req.headers.origin;
  return !origin || isLoopbackUrl(origin);
}

function isLoopbackUrl(url: string): boolean {
  try {
    return LOOPBACK_HOSTNAMES.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseStatements(body: string): Statement[] | null {
  const { statements } = JSON.parse(body) ?? {};
  const valid =
    Array.isArray(statements) &&
    statements.length > 0 &&
    statements.every(
      (statement) =>
        typeof statement?.sql === "string" &&
        (statement.params === undefined ||
          typeof statement.params === "object"),
    );
  return valid ? statements : null;
}

async function openDatabase(root: string): Promise<DatabaseSync> {
  const sqlite = await import("node:sqlite").catch(() => {
    throw new Error(
      `The app database needs Node.js 22.13 or newer; this app runs on ${process.version}.`,
    );
  });
  const dir = path.join(root, "data");
  fs.mkdirSync(dir, { recursive: true });
  const db = new sqlite.DatabaseSync(path.join(dir, "app.db"));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS _migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  return db;
}

function applyMigrations(db: DatabaseSync, root: string) {
  const dir = path.join(root, "db", "migrations");
  if (!fs.existsSync(dir)) return;
  const applied = new Set(
    db
      .prepare("SELECT name FROM _migrations")
      .all()
      .map((row) => row.name),
  );
  const pending = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".sql") && !applied.has(name))
    .sort();
  for (const name of pending)
    inTransaction(db, () => {
      db.exec(fs.readFileSync(path.join(dir, name), "utf8"));
      db.prepare("INSERT INTO _migrations (name) VALUES (?)").run(name);
    });
}

function run(db: DatabaseSync, statements: Statement[]) {
  return statements.map(({ sql, params = [] }) => {
    const statement = db.prepare(sql);
    return Array.isArray(params)
      ? statement.all(...params)
      : statement.all(params);
  });
}

const SQLITE_READONLY = 8;

// While the App Builder takes the data to the cloud it holds the write lock: reads go on, every write is refused.
function readOnly(db: DatabaseSync, statements: Statement[]) {
  db.exec("PRAGMA query_only = ON");
  db.exec("BEGIN");
  try {
    return run(db, statements);
  } finally {
    db.exec("ROLLBACK");
    db.exec("PRAGMA query_only = OFF");
  }
}

function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}
