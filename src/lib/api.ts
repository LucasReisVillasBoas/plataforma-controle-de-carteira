// The only way this app reads and writes its data once its API is on in the App Builder: the records live in the G4 OS
// cloud, and the dev server passes each call to the G4 OS, which adds the person's session. Never put a token, key or
// credential in the code, in .env or in the bundle.

export type AppRecord = Record<string, unknown>;
export type Page<T> = { data: T[]; next_cursor: string | null };

// The app-api's error: `status` and `code` (such as 400 `invalid_request` with the `field`, 404 `not_found`, 409
// `conflict`), or 503 `g4os_unavailable` when the G4 OS is not open.
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

export const noAccess = (error: unknown) =>
  error instanceof ApiError && (error.status === 403 || error.status === 404);

const NO_ACCESS = "Sem acesso";
const NO_ACCESS_DETAIL =
  "Sua conta do G4 OS não tem acesso a este app. Peça acesso à dona do app.";
const SIGN_IN_TITLE = "Não foi possível entrar";
const CALLBACK = "/oauth/callback";
const TOKEN = "g4os.token";
const SIGN_IN = "g4os.sign-in";
const SIGN_IN_FAILED =
  "O login no G4 OS não terminou. Recarregue a página para entrar de novo.";

type SignIn = {
  verifier: string;
  state: string;
  client_id: string;
  issuer: string;
};

const page = () => document.documentElement.style;

function showScreen(title: string, detail: string) {
  page().visibility = "hidden";
  const screen = document.createElement("main");
  screen.setAttribute(
    "style",
    "visibility:visible;position:fixed;inset:0;z-index:2147483647;display:grid;place-content:center;gap:8px;padding:24px;text-align:center;font-family:system-ui,sans-serif;background:#fff;color:#111",
  );
  const heading = document.createElement("h1");
  heading.setAttribute("style", "margin:0;font-size:20px;font-weight:600");
  heading.textContent = title;
  const text = document.createElement("p");
  text.setAttribute("style", "margin:0;font-size:14px;color:#555");
  text.textContent = detail;
  screen.append(heading, text);
  document.body.replaceChildren(screen);
}

function publishedApiBase() {
  const app = import.meta.env.VITE_G4OS_APP_ID;
  const api = import.meta.env.VITE_G4OS_APP_API_URL;
  return app && api ? `${api.replace(/\/+$/, "")}/apps/${app}` : undefined;
}

const stored = <T>(key: string): T | undefined => {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "");
  } catch {
    return undefined;
  }
};

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
const redirectUri = () => `${location.origin}${CALLBACK}`;

async function finishSignIn() {
  const params = new URLSearchParams(location.search);
  const started = stored<SignIn>(SIGN_IN);
  sessionStorage.removeItem(SIGN_IN);
  history.replaceState(null, "", "/");
  const code = params.get("code");
  if (!started || !code || params.get("state") !== started.state)
    throw new ApiError(SIGN_IN_FAILED, 401, "sign_in_failed");
  const response = await fetch(`${started.issuer}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: started.client_id,
      redirect_uri: redirectUri(),
      code_verifier: started.verifier,
    }),
  }).catch(() => null);
  const answer = await response?.json().catch(() => null);
  if (!response?.ok || typeof answer?.access_token !== "string")
    throw new ApiError(SIGN_IN_FAILED, 401, "sign_in_failed");
  sessionStorage.setItem(
    TOKEN,
    JSON.stringify({
      value: answer.access_token,
      expires_at: answer.expires_in
        ? Date.now() + answer.expires_in * 1000
        : Number.MAX_SAFE_INTEGER,
    }),
  );
}

let finishingSignIn: Promise<void> | undefined;

export function completeG4SignIn() {
  if (!finishingSignIn && location.pathname === CALLBACK) finishingSignIn = finishSignIn();
  return finishingSignIn ?? Promise.resolve();
}

async function signIn(cloud: string): Promise<never> {
  const response = await fetch(`${cloud}/oauth-client`, {
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const client = await response?.json().catch(() => null);
  if (
    !response?.ok ||
    typeof client?.client_id !== "string" ||
    typeof client?.issuer !== "string"
  )
    throw new ApiError(
      client?.error ?? "Não foi possível abrir o login do G4 OS.",
      response?.status ?? 503,
      client?.code ?? "g4os_unavailable",
    );
  const verifier = random();
  const state = random();
  const issuer = client.issuer.replace(/\/+$/, "");
  const challenge = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
  );
  sessionStorage.setItem(
    SIGN_IN,
    JSON.stringify({
      verifier,
      state,
      client_id: client.client_id,
      issuer,
    } satisfies SignIn),
  );
  location.assign(
    `${issuer}/oauth/authorize?${new URLSearchParams({
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: redirectUri(),
      scope: "profile email",
      state,
      code_challenge: base64url(challenge),
      code_challenge_method: "S256",
    })}`,
  );
  return new Promise<never>(() => {});
}

let signingIn: Promise<never> | undefined;
const goSignIn = (cloud: string) =>
  (signingIn ??= signIn(cloud).catch((error) => {
    signingIn = undefined;
    showScreen(SIGN_IN_TITLE, error.message);
    throw error;
  }));

const validToken = () => {
  const token = stored<{ value: string; expires_at: number }>(TOKEN);
  return token && token.expires_at > Date.now() ? token.value : undefined;
};

async function bearer(cloud: string) {
  await finishingSignIn;
  return validToken() ?? goSignIn(cloud);
}

export const isG4LoginConfigured = () => Boolean(publishedApiBase());
export async function checkG4PlatformAccess(signal?: AbortSignal): Promise<'signed_out' | 'denied' | 'allowed'> {
  const cloud = publishedApiBase();
  const token = validToken();
  if (!cloud || !token) return 'signed_out';
  // Provision this record only behind a native, server-enforced single-user access policy.
  // A local OAuth token or a browser-side email comparison is not an access decision.
  const response = await fetch(`${cloud}/v1/platform_entry/1`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
  });
  if (response.status === 401) return 'signed_out';
  if (response.status === 403) return 'denied';
  if (!response.ok) throw new ApiError('A autorização da plataforma não pôde ser confirmada.', response.status);
  const entry = await response.json().catch(() => null);
  if (String(entry?.id) !== '1' || entry?.purpose !== 'platform_entry') throw new ApiError('A autorização da plataforma não pôde ser confirmada.', 503);
  return 'allowed';
}
export function beginG4SignIn() {
  const cloud = publishedApiBase();
  if (!cloud) return Promise.reject(new ApiError('O login do G4 OS não foi habilitado neste ambiente.', 503));
  return signIn(cloud);
}
export function clearLocalG4Session() {
  sessionStorage.removeItem(TOKEN);
  sessionStorage.removeItem(SIGN_IN);
  finishingSignIn = undefined;
}

async function outOfApp(cloud: string, path: string) {
  const [table, ...rest] = path.split("?")[0].slice(1).split("/");
  if (rest.length === 0) return true;
  const probe = await fetch(`${cloud}/v1/${table}?limit=1`, {
    headers: { authorization: `Bearer ${validToken()}` },
  }).catch(() => null);
  return probe?.status === 404;
}

async function call<T>(method: string, path: string, body?: unknown) {
  const cloud = publishedApiBase();
  const headers: Record<string, string> = {
    ...(cloud && { authorization: `Bearer ${await bearer(cloud)}` }),
    ...(body !== undefined && { "content-type": "application/json" }),
  };
  const response = await fetch(
    cloud ? `${cloud}/v1${path}` : `/api/app/v1${path}`,
    {
      method,
      ...(Object.keys(headers).length > 0 && { headers }),
      ...(body !== undefined && { body: JSON.stringify(body) }),
    },
  ).catch(() => null);
  const answer = await response?.json().catch(() => null);
  if (cloud && response?.status === 401) {
    sessionStorage.removeItem(TOKEN);
    if (!finishingSignIn) return goSignIn(cloud);
  } else if (response) finishingSignIn = undefined;
  if (!response)
    throw new ApiError(
      cloud
        ? "Não foi possível falar com o G4 OS. Tente de novo."
        : "Abra o G4 OS para carregar estes dados.",
      503,
      "g4os_unavailable",
    );
  const outside =
    cloud && response.status === 404 && (await outOfApp(cloud, path));
  if (outside) showScreen(NO_ACCESS, NO_ACCESS_DETAIL);
  if (!response.ok)
    throw new ApiError(
      outside || (cloud && response.status === 403)
        ? NO_ACCESS
        : (answer?.error ?? `A API respondeu ${response.status}.`),
      response.status,
      answer?.code,
      answer?.field,
    );
  return answer as T;
}

const id = (value: string | number) => encodeURIComponent(String(value));

// One page of a table, at most `limit` records (100), ordered by id. Any other key of `filters` is an equality filter
// on that column.
export function listRecords<T = AppRecord>(
  table: string,
  {
    limit,
    cursor,
    ...filters
  }: { limit?: number; cursor?: string } & Record<
    string,
    string | number | boolean | undefined
  > = {},
): Promise<Page<T>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ limit, cursor, ...filters }))
    if (value !== undefined) query.set(key, String(value));
  // URLSearchParams keeps `*` as is, and the G4 OS refuses it in the path.
  const search = query.size > 0 ? `?${query}`.replace(/\*/g, "%2A") : "";
  return call("GET", `/${table}${search}`);
}

// Every record of a table that matches the filters, page after page.
export async function listAll<T = AppRecord>(
  table: string,
  filters: Record<string, string | number | boolean | undefined> = {},
): Promise<T[]> {
  const records: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await listRecords<T>(table, {
      ...filters,
      limit: 100,
      cursor,
    });
    records.push(...page.data);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return records;
}

export const readRecord = <T = AppRecord>(
  table: string,
  recordId: string | number,
) => call<T>("GET", `/${table}/${id(recordId)}`);

// Returns the record as stored, with its id.
export const createRecord = <T = AppRecord>(table: string, record: AppRecord) =>
  call<T>("POST", `/${table}`, record);

// Changes only the fields sent.
export const updateRecord = <T = AppRecord>(
  table: string,
  recordId: string | number,
  fields: AppRecord,
) => call<T>("PATCH", `/${table}/${id(recordId)}`, fields);

export const deleteRecord = (table: string, recordId: string | number) =>
  call<unknown>("DELETE", `/${table}/${id(recordId)}`);

// A custom action of the app's API ("actions" in g4os-api.json): on one record when `recordId` is given
// (`POST /{table}/{id}/{action}`), on the table otherwise (`POST /{table}/{action}`). All its steps run together in the
// cloud: when one fails (409 with the rule's message), nothing is written. Returns the steps the action lists in
// "returns".
export const runAction = <T = Record<string, unknown>>(
  table: string,
  action: string,
  input: AppRecord = {},
  recordId?: string | number,
) =>
  call<T>(
    "POST",
    recordId === undefined
      ? `/${table}/${action}`
      : `/${table}/${id(recordId)}/${action}`,
    input,
  );
