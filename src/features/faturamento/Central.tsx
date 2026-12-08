import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getSupabaseClient } from "@/lib/supabase/client";
import { CalendarDays, ChevronRight, RefreshCw } from "lucide-react";
import { Conferencia } from "./Conferencia";
import { Conexao } from "./Conexao";
import {
  dateLabel,
  fixture,
  plus,
  rows,
  status,
  today,
  type Account,
  type Job,
  type Kind,
  type Snapshot,
} from "./model";
import "./central.css";

async function call<T>(
  op: string,
  args: Record<string, unknown> = {},
  signal?: AbortSignal,
): Promise<T> {
  const { data, error, response } = await getSupabaseClient().functions.invoke(
    "tua-faturamento",
    { body: { op, args }, signal },
  );
  if (error && [401, 403].includes(response?.status || 0)) {
    window.dispatchEvent(new Event("tua-access-recheck"));
    throw Object.assign(Error("Verifique o acesso à sua carteira."), {
      revoked: true,
    });
  }
  if (error)
    throw Error(
      response?.status === 403
        ? "Sua conta não pode realizar esta operação."
        : response?.status === 409
          ? "Já existe um pedido com outros dados. Atualize a fila."
          : "O serviço de faturamento está indisponível. Tente atualizar.",
    );
  return data.data;
}
const displayed: Record<string, string> = {
  perfil: "Perfil",
  url_login: "Endereço do portal",
  usuario_cadastrado: "Usuário cadastrado",
  senha_cadastrada: "Senha cadastrada",
  origem: "Fonte",
  parecer: "Parecer",
  referencia: "Referência",
};
export function Central({ demo = false }: { demo?: boolean }) {
  const [params, setParams] = useSearchParams();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(
    demo ? fixture : null,
  );
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [version, refresh] = useState(0);
  const unit = params.get("unidade"),
    q = params.get("busca") || "",
    filter = params.get("fonte") || "Todas";
  const base = demo ? "2026-12-07" : today();
  const update = useCallback(() => refresh((v) => v + 1), []);
  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    void call<Snapshot>("fila", {}, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setSnapshot(result);
          setError("");
        }
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          if (reason.revoked) setSnapshot(null);
          setError(reason.message);
        }
      });
    return () => controller.abort();
  }, [version, demo]);
  const acc = snapshot?.itens.find((a) => a.unidade === unit);
  const waiting =
    acc &&
    Object.values(acc.pedidos).some(
      (j) => !j.concluido && (j.reservado || j.tentativas < 3),
    );
  useEffect(() => {
    if (demo || !waiting) return;
    const timer = setInterval(update, 6000);
    return () => clearInterval(timer);
  }, [demo, waiting, update]);
  function change(k: string, v: string, replace = false) {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k === "unidade" && !v) {
      next.delete("vencimento");
      next.delete("competencia");
    }
    setParams(next, { replace });
  }
  function open(a: Account, due: string, period: string) {
    const next = new URLSearchParams(params);
    next.set("unidade", a.unidade);
    next.set("vencimento", due);
    next.set("competencia", period);
    setParams(next);
  }
  async function request(
    a: Account,
    tipo: Kind,
    evidencias?: Record<string, string>,
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (demo) {
        const job: Job = {
          id: "simulado-" + tipo,
          tipo,
          tentativas: 1,
          reservado: false,
          criado: new Date().toISOString(),
          concluido: new Date().toISOString(),
          revisado: null,
          evidencias,
          variacaoCentavos: evidencias
            ? Number(evidencias.centavosAtual) -
              Number(evidencias.centavosAnterior)
            : undefined,
          resultado:
            tipo === "cadastro"
              ? { situacao: "fonte_indisponivel", origem: "sem_evidencia" }
              : {
                  situacao: "revisao",
                  parecer:
                    "Dados de ensaio. Diferença de " +
                    (Number(evidencias?.centavosAtual) -
                      Number(evidencias?.centavosAnterior)) +
                    " centavos.",
                  referencia: evidencias?.atual || "",
                },
        };
        setSnapshot(
          (s) =>
            s && {
              ...s,
              itens: s.itens.map((i) =>
                i.unidade === a.unidade
                  ? { ...i, pedidos: { ...i.pedidos, [tipo]: job } }
                  : i,
              ),
            },
        );
      } else {
        await call("solicitar", { unidade: a.unidade, tipo, evidencias });
        update();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function approve(job: Job) {
    setBusy(true);
    try {
      await call("revisar", { unidade: unit, pedido: job.id });
      update();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const all = rows(snapshot?.itens || [], base);
  const visible = all.filter(
    ({ account, source }) =>
      (filter === "Todas" || filter === source) &&
      [account.empresa, account.numero, account.operadora]
        .join(" ")
        .toLocaleLowerCase("pt-BR")
        .includes(q.toLocaleLowerCase("pt-BR")),
  );
  const demoTag = demo && (
    <p className="fat-demo">Demonstração · dados fictícios · 07/12/2026</p>
  );
  const notice = error && (
    <div className="fat-notice" role="alert">
      {error} <button onClick={update}>Atualizar</button>
    </div>
  );
  if (demo && params.get("secao") === "galts") return <Conexao demo />;
  if (unit && snapshot && !acc)
    return (
      <section className="fat-page">
        {notice}
        <h1>Cobrança indisponível</h1>
        <button onClick={() => change("unidade", "")}>Voltar à fila</button>
      </section>
    );
  if (acc)
    return (
      <section className="fat-page">
        {demoTag}
        <button className="fat-back" onClick={() => change("unidade", "")}>
          ← Voltar à fila
        </button>
        <header>
          <p className="fat-kicker">Detalhe da cobrança</p>
          <h1>{acc.empresa}</h1>
          <p>
            {acc.numero} · {acc.operadora} · {acc.produto}
          </p>
          <p>
            Vencimento{" "}
            {dateLabel(params.get("vencimento") || "") || "a conferir"} ·
            Competência {params.get("competencia") || "a confirmar"}
          </p>
        </header>
        {notice}
        {(["cadastro", "conferencia"] as const).map((tipo) => {
          const job = acc.pedidos[tipo];
          return (
            <section className="fat-card" key={tipo}>
              <h2>
                {tipo === "cadastro"
                  ? "Acesso ao portal"
                  : "Conferência de competências"}
              </h2>
              {job && (
                <>
                  <p className="fat-chip">{status(job)}</p>
                  <p>
                    Pedido {job.id} · {dateLabel(job.criado)}
                  </p>
                  {job.resultado && (
                    <dl>
                      {Object.entries(job.resultado)
                        .filter(([k]) => displayed[k])
                        .map(([k, v]) => (
                          <div key={k}>
                            <dt>{displayed[k]}</dt>
                            <dd>{v?.replace(/_/g, " ") || "A conferir"}</dd>
                          </div>
                        ))}
                    </dl>
                  )}
                </>
              )}
              {job?.evidencias && (
                <dl>
                  {[
                    [
                      "Anterior",
                      job.evidencias.mesAnterior,
                      job.evidencias.centavosAnterior,
                      job.evidencias.anterior,
                    ],
                    [
                      "Atual",
                      job.evidencias.mesAtual,
                      job.evidencias.centavosAtual,
                      job.evidencias.atual,
                    ],
                  ].map(([label, mes, cents, ref]) => (
                    <div key={label}>
                      <dt>
                        {label} · {mes}
                      </dt>
                      <dd>
                        {Number(cents) / 100} BRL · {ref}
                      </dd>
                    </div>
                  ))}
                  <div>
                    <dt>Variação</dt>
                    <dd>{Number(job.variacaoCentavos) / 100} BRL</dd>
                  </div>
                </dl>
              )}
              {(!job ||
                job.concluido ||
                (!job.reservado && job.tentativas >= 3)) &&
                (tipo === "cadastro" ? (
                  <button disabled={busy} onClick={() => request(acc, tipo)}>
                    {job ? "Consultar novamente" : "Solicitar consulta ao Galt"}
                  </button>
                ) : (
                  <Conferencia
                    demo={demo}
                    busy={busy}
                    submit={(e) => request(acc, tipo, e)}
                  />
                ))}
              {job?.resultado?.situacao === "conferido" && !job.revisado && (
                <button disabled={busy} onClick={() => approve(job)}>
                  Aprovar conferência
                </button>
              )}
            </section>
          );
        })}
        <Link to="?secao=galts">Configuração dos Galts</Link>
      </section>
    );
  return (
    <section className="fat-page">
      {demoTag}
      <header>
        <p className="fat-kicker">Faturamento</p>
        <h1>Fila de vencimentos</h1>
        <p>
          <CalendarDays size={16} /> {dateLabel(base)} a{" "}
          {dateLabel(plus(base, 10))}
        </p>
      </header>
      {notice}
      <div className="fat-stats">
        {["Confirmado", "Previsto", "Sem data"].map((f) => (
          <button
            key={f}
            aria-pressed={f === filter}
            onClick={() => change("fonte", filter === f ? "" : f)}
          >
            <span>
              {f === "Confirmado"
                ? "Confirmados"
                : f === "Previsto"
                  ? "Previstos"
                  : f}
            </span>
            <strong>
              {snapshot ? all.filter((r) => r.source === f).length : "—"}
            </strong>
          </button>
        ))}
      </div>
      <section className="fat-card">
        <div className="fat-line">
          <h2>Carteira de cobrança</h2>
          {!demo && (
            <button className="fat-back" onClick={update}>
              <RefreshCw size={15} /> Atualizar
            </button>
          )}
        </div>
        <div className="fat-filters">
          <label>
            Buscar
            <input
              value={q}
              placeholder="Empresa, operadora ou contrato"
              onChange={(e) => change("busca", e.target.value, true)}
            />
          </label>
          <label>
            Origem do vencimento
            <select
              value={filter}
              onChange={(e) => change("fonte", e.target.value)}
            >
              {["Todas", "Confirmado", "Previsto", "Sem data"].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
        </div>
        {!snapshot ? (
          <p role="status">
            {error ? "Aguardando conexão." : "Carregando a carteira…"}
          </p>
        ) : visible.length === 0 ? (
          <p>
            {snapshot.atualizado
              ? "Nenhuma cobrança para esta carteira e estes filtros."
              : "Aguardando a primeira sincronização da Moltrio."}
          </p>
        ) : (
          <div className="fat-scroll">
            <table>
              <thead>
                <tr>
                  <th>Empresa / contrato</th>
                  <th>Operadora</th>
                  <th>Vencimento</th>
                  <th>Cadastro</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visible.map(({ account: a, due, source, period }, n) => (
                  <tr key={[a.unidade, due, period, n].join("/")}>
                    <td>
                      <button
                        className="fat-back"
                        onClick={() => open(a, due, period)}
                      >
                        {a.empresa}
                      </button>
                      <small>{a.numero}</small>
                    </td>
                    <td>{a.operadora}</td>
                    <td>
                      {due ? dateLabel(due) : "A conferir"}
                      <small>{source}</small>
                    </td>
                    <td>{status(a.pedidos.cadastro)}</td>
                    <td>
                      <button
                        aria-label={"Abrir " + a.empresa}
                        onClick={() => open(a, due, period)}
                      >
                        <ChevronRight size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {!demo &&
        snapshot?.atualizado &&
        new Intl.DateTimeFormat("sv-SE", {
          timeZone: "America/Sao_Paulo",
        }).format(new Date(snapshot.atualizado)) < base && (
          <p className="fat-notice">
            Carga anterior ao dia de hoje. Confira o vencimento na fonte antes
            de agir.
          </p>
        )}
      {snapshot?.atualizado && (
        <p className="fat-muted">
          Última carga completa ·{" "}
          {new Date(snapshot.atualizado).toLocaleString("pt-BR", {
            timeZone: "America/Sao_Paulo",
          })}
        </p>
      )}
    </section>
  );
}
