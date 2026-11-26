import { Buffer } from "node:buffer";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

// The G4 OS sources chosen for this app, read through the App Builder that runs it. The address and the token come
// from the environment of this run of the dev server (no VITE_ prefix, so they never reach the bundle), and the
// credentials of the sources stay in the G4 OS.

const MAX_BODY_BYTES = 1024 * 1024;
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const OPEN_G4OS = {
  code: "g4os_unavailable",
  error: "Abra o G4 OS para carregar estes dados.",
};

export function g4Sources(): Plugin {
  return {
    name: "g4-sources",
    configureServer(server) {
      server.middlewares.use("/api/g4/tool", (req, res) => {
        void handle(req, res);
      });
    },
  };
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  if (!isFromThisComputer(req))
    return send(res, 403, {
      code: "forbidden",
      error: "The G4 OS sources only answer this app on this computer.",
    });
  if (req.method !== "POST")
    return send(res, 405, { code: "method", error: "Use POST." });
  if (!req.headers["content-type"]?.startsWith("application/json"))
    return send(res, 415, {
      code: "content_type",
      error: "Send the body as application/json.",
    });
  const body = await readBody(req);
  if (body === null)
    return send(res, 413, {
      code: "too_large",
      error: "The request body is too large.",
    });
  const { G4OS_BRIDGE_URL, G4OS_BRIDGE_TOKEN, G4OS_APP_ID } = process.env;
  if (!G4OS_BRIDGE_URL || !G4OS_BRIDGE_TOKEN || !G4OS_APP_ID)
    return send(res, 503, OPEN_G4OS);
  try {
    const answer = await fetch(G4OS_BRIDGE_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-g4os-app-id": G4OS_APP_ID,
        "x-g4os-bridge-token": G4OS_BRIDGE_TOKEN,
      },
      body,
    });
    send(res, answer.status, await answer.json());
  } catch {
    send(res, 503, OPEN_G4OS);
  }
}

// Being on loopback is not enough by itself: a page of another site open in the browser would also call from here,
// so its Origin has to be this computer too.
function isFromThisComputer(req: IncomingMessage): boolean {
  if (!LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? "")) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return LOOPBACK_HOSTNAMES.has(new URL(origin).hostname);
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

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}
