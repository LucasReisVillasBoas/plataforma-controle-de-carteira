export type Kind = "cadastro" | "conferencia";
export type Job = {
  id: string;
  tipo: Kind;
  criado: string;
  concluido: string | null;
  revisado: string | null;
  tentativas: number;
  reservado: boolean;
  resultado: Record<string, string> | null;
  evidencias?: Record<string, string>;
  variacaoCentavos?: number;
};
export type Account = {
  id: number;
  unidade: string;
  empresa: string;
  sub: string;
  numero: string;
  operadora: string;
  produto: string;
  dia: number | null;
  pendencias: { data: string; competencia: string }[];
  pedidos: Partial<Record<Kind, Job>>;
};
export type Snapshot = { atualizado: string | null; itens: Account[] };
export const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
    new Date(),
  );
export function plus(date: string, days: number) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const dateLabel = (date: string) =>
  date.slice(0, 10).split("-").reverse().join("/");
export function rows(accounts: Account[], base: string) {
  return accounts
    .flatMap((a) => {
      const confirmed = a.pendencias.filter(
        (p) => p.data >= base && p.data <= plus(base, 10),
      );
      if (confirmed.length)
        return confirmed.map((p) => ({
          account: a,
          due: p.data,
          period: p.competencia,
          source: "Confirmado",
        }));
      if (!a.dia)
        return a.pendencias.length
          ? []
          : [{ account: a, due: "", period: "", source: "Sem data" }];
      for (let offset = 0; offset <= 10; offset++) {
        const day = plus(base, offset);
        if (
          Number(day.slice(-2)) === a.dia &&
          !a.pendencias.some((p) => p.data.slice(0, 7) === day.slice(0, 7))
        )
          return [{ account: a, due: day, period: "", source: "Previsto" }];
      }
      return [];
    })
    .sort(
      (a, b) =>
        (a.due || "9999").localeCompare(b.due || "9999") ||
        a.account.empresa.localeCompare(b.account.empresa),
    );
}
export const status = (job?: Job) =>
  !job
    ? "Solicitar consulta"
    : job.concluido
      ? {
          localizado: "Cadastro localizado",
          cadastro_incompleto: "Cadastro incompleto",
          ambiguo: "Revisar correspondência",
          fonte_indisponivel: "Fonte indisponível",
          conferido: job.revisado ? "Revisado" : "Aguardando revisão",
          revisao: "Requer revisão",
        }[job.resultado?.situacao || ""] || "Concluído"
      : job.reservado
        ? "Em consulta"
        : job.tentativas >= 3
          ? "Tentativas esgotadas"
          : "Na fila";
export const fixture: Snapshot = {
  atualizado: "2026-12-07T10:00:00Z",
  itens: [
    {
      id: 1,
      unidade: "demo-1",
      empresa: "Aurora Design",
      sub: "",
      numero: "DEMO-01",
      operadora: "Operadora exemplo",
      produto: "Saúde coletivo",
      dia: 10,
      pendencias: [{ data: "2026-12-10", competencia: "2026-12" }],
      pedidos: {},
    },
    {
      id: 2,
      unidade: "demo-2",
      empresa: "Casa Maré",
      sub: "",
      numero: "DEMO-02",
      operadora: "Operadora exemplo",
      produto: "Saúde PME",
      dia: 17,
      pendencias: [],
      pedidos: {},
    },
    {
      id: 3,
      unidade: "demo-3",
      empresa: "Estúdio Ipê",
      sub: "",
      numero: "DEMO-03",
      operadora: "Operadora exemplo",
      produto: "Odontológico",
      dia: null,
      pendencias: [],
      pedidos: {},
    },
  ],
};
