import { failure, headers, readBody } from "../_shared/user-request.ts";

Deno.serve(async (req) => {
  const reply = (status: number, data: unknown) =>
    Response.json(data, { status, headers });
  if (req.method === "OPTIONS")
    return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply(405, { error: "method" });
  const authorization = req.headers.get("authorization") || "";
  if (!/^Bearer [^\s,]+$/i.test(authorization))
    return reply(401, { error: "auth" });
  const base = Deno.env.get("SUPABASE_URL"),
    apikey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!base || !apikey) return reply(503, { error: "config" });
  const init = {
    headers: { authorization, apikey, "Content-Type": "application/json" },
    redirect: "error" as const,
    signal: AbortSignal.timeout(12000),
  };
  try {
    const user = await fetch(base + "/auth/v1/user", init);
    if (!user.ok)
      throw failure([401, 403].includes(user.status) ? 401 : 503, "auth");
    const identity = await user.json();
    if (!identity.id || identity.is_anonymous === true)
      throw failure(403, "auth");
    const { op, args = {} } = await readBody(req, 4096);
    if (
      ![
        "fila",
        "vinculos",
        "vincular",
        "conexoes",
        "solicitar",
        "revisar",
      ].includes(op)
    )
      throw failure(422, "operation");
    const res = await fetch(base + "/rest/v1/rpc/tua_faturamento", {
      ...init,
      method: "POST",
      body: JSON.stringify({ op, args }),
    });
    if (!res.ok)
      throw failure(
        [400, 401, 403, 404, 409, 422].includes(res.status) ? res.status : 503,
        "operation",
      );
    return reply(200, { data: await res.json() });
  } catch (e) {
    const err = e as { status?: number };
    return reply(err.status || 503, { error: "operacao_indisponivel" });
  }
});
