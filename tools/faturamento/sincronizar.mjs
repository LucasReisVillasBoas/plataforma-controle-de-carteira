import { pathToFileURL } from "node:url";
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function getJson(url, options) {
  for (let i = 0; i < 3; i++) {
    try {
      const response = await fetch(url, {
        ...options,
        redirect: "error",
        signal: AbortSignal.timeout(25000),
      });
      if (response.ok) return response.json();
      if (response.status < 500 && response.status !== 429)
        throw Object.assign(Error("HTTP " + response.status), {
          permanent: true,
        });
    } catch (error) {
      if (error.permanent || i === 2) throw Error("Fonte indisponível.");
    }
    await delay(1000 * 2 ** i);
  }
  throw Error("Leitura incompleta.");
}
export async function collect(read, policyCache) {
  const first = await read("/benefit_contracts?status=active");
  const all = [...first.contracts],
    total = Number(first.meta.total_entries),
    pages = Number(first.meta.total_pages);
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(pages) || pages < 0)
    throw Error("Paginação inválida.");
  for (let i = 2; i <= pages; i++) {
    const page = await read("/benefit_contracts?status=active&page=" + i);
    if (
      Number(page.meta.current_page) !== i ||
      Number(page.meta.total_entries) !== total
    )
      throw Error("Carga alterada durante a leitura.");
    all.push(...page.contracts);
  }
  if (
    all.length !== total ||
    new Set(all.map((c) => String(c.id))).size !== total
  )
    throw Error("Cobertura incompleta.");
  const policies = new Map(),
    uses = new Map();
  for (const contract of all) {
    const key = Number(contract.apolice_id);
    uses.set(key, (uses.get(key) || 0) + 1);
  }
  const items = [];
  for (const c of all) {
    if (!Number.isSafeInteger(Number(c.id)) || Number(c.id) < 1)
      throw Error("Contrato inválido.");
    const id = Number(c.apolice_id);
    if (id > 0 && !policies.has(id)) {
      let invoices = await policyCache?.get(id);
      if (!invoices) {
        const response = await read("/policies/" + id);
        const matches = response.policies.filter((p) => Number(p.id) === id);
        if (matches.length !== 1 || !Array.isArray(matches[0].pending_invoices))
          throw Error("Apólice incompleta.");
        invoices = matches[0].pending_invoices
          .filter((p) => p && p.still_pending !== false)
          .flatMap((p) => {
            const raw = String(p.due_date || "");
            const local = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
            const data = local
              ? local[3] + "-" + local[2] + "-" + local[1]
              : raw.slice(0, 10);
            return /^\d{4}-\d{2}-\d{2}$/.test(data)
              ? [{ data, competencia: String(p.scope_month || "") }]
              : [];
          });
        await policyCache?.set(id, invoices);
      }
      policies.set(id, invoices);
    }
    items.push({
      id: Number(c.id),
      empresa: c.stipulator_name || "",
      sub: c.substipulator_name || "",
      operadora: c.insurer_name || "",
      numero: String(c.number || c.id),
      produto: c.product_name || "",
      dia: Number(c.due_day) || null,
      pendencias: uses.get(id) === 1 ? policies.get(id) || [] : [],
    });
  }
  return items;
}
async function run() {
  const token = process.env.MOLTRIO_API_TOKEN,
    key = process.env.TUA_SUPABASE_KEY;
  if (!token || !key || !process.env.TUA_SUPABASE_URL)
    throw Error("Configuração de sincronização pendente.");
  const base = new URL(process.env.MOLTRIO_API_BASE);
  if (
    base.protocol !== "https:" ||
    !base.hostname.endsWith(".moltrio.com.br") ||
    base.username ||
    base.password
  )
    throw Error("Origem Moltrio inválida.");
  const read = (route) =>
    getJson(base.href.replace(/\/$/, "") + route, {
      headers: {
        Authorization: "Basic " + token.replace(/^Basic\s+/i, ""),
        Accept: "application/json",
      },
    });
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + key;
  const rpc = (name, body) =>
    getJson(new URL("/rest/v1/rpc/" + name, process.env.TUA_SUPABASE_URL), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  const started = new Date(),
    day = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/Sao_Paulo",
    }).format(started);
  const cached = new Map(
    Object.entries(await rpc("tua_fat_cache", { day_key: day })),
  );
  const items = await collect(read, {
    get: (id) => cached.get(String(id)),
    set: (id, rows) => rpc("tua_fat_cache", { day_key: day, policy: id, rows }),
  });
  await rpc("tua_fat_snapshot", { captured_at: started.toISOString(), items });
  console.log("Carga completa. Contratos: " + items.length);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  run().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
