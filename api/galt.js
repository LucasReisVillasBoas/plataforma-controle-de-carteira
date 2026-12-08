import { createHash, timingSafeEqual } from "node:crypto";
import {
  validateResult,
  statuses,
  profiles,
  availability,
} from "../server/galt-result.cjs";

const hash = (s) => createHash("sha256").update(s).digest();
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
export default async function galt(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  if (
    process.env.VERCEL_ENV === "preview" &&
    (!process.env.TUA_SUPABASE_URL ||
      new URL(process.env.TUA_SUPABASE_URL).hostname ===
        "ppnlkjsoxhjrhutzivng.supabase.co")
  )
    return res.status(503).json({ error: "configure_banco_de_previa" });
  const reject = (status, error) => res.status(status).json({ error });
  const roles = ["cadastro", "conferencia"];
  const configs = roles.map((role) => ({
    role,
    token: process.env["GALT_" + role.toUpperCase() + "_TOKEN"],
    scope: process.env["GALT_" + role.toUpperCase() + "_SCOPE"],
  }));
  if (configs[0].token && configs[0].token === configs[1].token)
    return reject(503, "configuracao");
  const config = configs.find(
    (c) =>
      c.token?.length >= 32 &&
      timingSafeEqual(
        hash(String(req.headers.authorization || "")),
        hash("Bearer " + c.token),
      ),
  );
  if (!config) return reject(401, "autenticacao");
  if (
    !uuid.test(config.scope || "") ||
    !process.env.TUA_SUPABASE_KEY ||
    !process.env.TUA_SUPABASE_URL
  )
    return reject(503, "configuracao");
  const query = new URL(req.url, "https://central.invalid").searchParams;
  const id = query.get("pedido");
  if (id !== null && !uuid.test(id)) return reject(422, "pedido");
  let operation,
    reservation = null,
    payload = null;
  if (req.method === "GET")
    operation = query.get("teste") === "1" ? "teste" : "consultar";
  else if (req.method === "POST") {
    const input = req.body;
    if (
      !input ||
      typeof input !== "object" ||
      JSON.stringify(input).length > 4096
    )
      return reject(422, "corpo");
    if (query.get("acao") === "reservar") operation = "reservar";
    else {
      operation = "concluir";
      reservation = input.reserva;
      if (
        !id ||
        !uuid.test(reservation) ||
        Object.keys(input).some((k) => !["reserva", "resultado"].includes(k))
      )
        return reject(422, "reserva");
      try {
        if (config.role === "cadastro")
          payload = validateResult(input.resultado);
        else {
          const r = input.resultado;
          if (
            !r ||
            !["conferido", "revisao"].includes(r.situacao) ||
            typeof r.parecer !== "string" ||
            !r.parecer.trim() ||
            r.parecer.length > 900 ||
            typeof r.referencia !== "string" ||
            !r.referencia.trim() ||
            r.referencia.length > 200 ||
            Object.keys(r).some(
              (k) => !["situacao", "parecer", "referencia"].includes(k),
            )
          )
            throw Error();
          payload = {
            situacao: r.situacao,
            parecer: r.parecer,
            referencia: r.referencia,
          };
        }
      } catch {
        return reject(422, "resultado");
      }
    }
  } else return reject(405, "metodo");
  try {
    const key = process.env.TUA_SUPABASE_KEY;
    const headers = { apikey: key, "Content-Type": "application/json" };
    if (!key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + key;
    const upstream = await fetch(
      new URL("/rest/v1/rpc/tua_fat_galt", process.env.TUA_SUPABASE_URL),
      {
        method: "POST",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          operation,
          team: config.scope,
          specialist: config.role,
          job_id: id,
          reservation,
          payload,
        }),
      },
    );
    if (!upstream.ok)
      return reject(
        [404, 409, 422].includes(upstream.status) ? upstream.status : 503,
        "pedido_indisponivel",
      );
    const data = await upstream.json();
    if (data.pedido && ["reservar", "consultar"].includes(operation)) {
      data.instrucao =
        config.role === "cadastro"
          ? "Confira contrato, operadora e produto na fonte autorizada. Registre a URL pública e a disponibilidade dos campos com origem. Preserve os valores de acesso no sistema de origem."
          : "Confira os valores das duas competências e a diferença em centavos. Vincule o parecer à referência documental. Na ausência de evidência marque revisao.";
      data.campos =
        config.role === "cadastro"
          ? {
              situacao: statuses,
              perfil: profiles,
              url_login: "URL HTTPS pública confirmada ou texto vazio",
              usuario_cadastrado: availability,
              senha_cadastrada: availability,
              origem: [
                "conexao_moltrio",
                "confirmacao_operador",
                "sem_evidencia",
              ],
            }
          : {
              situacao: ["conferido", "revisao"],
              parecer: "Síntese da diferença com base nas evidências",
              referencia: "Documento e página ou linha",
            };
      data.retorno = "/api/galt?pedido=" + data.pedido;
    }
    return res.status(200).json(data);
  } catch {
    return reject(503, "servico_indisponivel");
  }
}
