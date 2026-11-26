export const policy = { version: 1, mode: 'DEMO', locale: 'pt-BR', currency: 'BRL', timezone: 'America/Sao_Paulo', leadTime: 10, calendar: 'calendar_days_provisional', tolerance: 0, financialSources: ['manual_import'], flags: { catalog: false, financial: false, job: false, ai: false } } as const;
export const clock = () => '2026-11-26';
export function offset(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10);
}
export const target = (c: BillingCase) => offset(c.due, -policy.leadTime);
export const dateLabel = (s: string) => s.split('-').reverse().join('/');
export const monthLabel = (s: string) => s.split('-').reverse().join('/');
export const money = (n: number | null) => n === null ? 'Não informado' : new Intl.NumberFormat(policy.locale, { style: 'currency', currency: policy.currency }).format(n / 100);
export const states = { collect: 'A coletar', checking: 'Em conferência', ready: 'Pronto para revisão', reviewed: 'Revisado internamente', pending: 'Pendência' };
export type Stage = keyof typeof states;
export type Doc = 'Boleto' | 'Demonstrativo' | 'Coparticipação';
export type Issue = { type: string; reason: string; owner: string; due: string; next: string };
export type BillingCase = { contract: string; month: string; sub: string; due: string; client: string; operator: string; owner: string; portfolio: string; stage: Stage; expected: number | null; billed: number | null; previous: number | null; docs: Partial<Record<Doc, number>>; versions: Partial<Record<Doc, number>>; evidence: number | null; issue: Issue | null; approved: string | null; origin: string; updated: string; history: string[] };
export type Demo = { cases: BillingCase[]; blocked: boolean; updated: string; batches: { date: string; added: number }[] };
export const key = (c: BillingCase) => JSON.stringify(['demo-workspace', c.contract, c.month, c.sub]);
export const gap = (c: BillingCase) => c.billed === null || c.expected === null ? null : c.billed - c.expected;
export const monthly = (c: BillingCase) => c.billed === null || c.previous === null ? null : c.billed - c.previous;
export const checklist = (c: BillingCase): Doc[] => c.contract === 'DEMO-002' ? ['Boleto', 'Demonstrativo', 'Coparticipação'] : ['Boleto', 'Demonstrativo'];
export const isLate = (c: BillingCase, today = clock()) => target(c) < today && c.stage !== 'reviewed';
export const isToday = (c: BillingCase, today = clock()) => target(c) === today && c.stage !== 'reviewed';
export function fixtureEvidence(c: BillingCase) {
  if (!c.docs.Demonstrativo) return null;
  if (c.contract === 'DEMO-001') return { category: 'Faixa etária', value: 6500, section: 'Página 2 · Composição do prêmio', text: 'Mudança de faixa etária: acréscimo de R$ 65,00.', uncertainty: 'Nenhuma lacuna na fixture.' };
  if (c.contract === 'DEMO-002') return { category: 'Reajuste', value: 55000, section: 'Página 2 · Ajuste aplicado', text: 'Reajuste aplicado difere da regra contratual sintética.', uncertainty: 'Confirmar a cobrança com a operadora.' };
  return null;
}
export function reviewBlock(c: BillingCase): string | null {
  if (c.issue) return 'Resolva a pendência antes de avançar.';
  if (checklist(c).some(d => !c.docs[d])) return 'Checklist documental incompleto.';
  const difference = gap(c);
  if (difference === null) return 'Esperado ou cobrado não informado.';
  if (Math.abs(difference) > policy.tolerance) return 'Divergência de cobrança não resolvida.';
  const change = monthly(c);
  if (change === null) return 'Referência anterior não informada.';
  if (change !== 0 && (!c.evidence || c.evidence !== c.docs.Demonstrativo || fixtureEvidence(c)?.value !== change)) return 'Confirme uma evidência válida para a variação mensal.';
  return null;
}
export function event(c: BillingCase, note: string, patch: Partial<BillingCase>): BillingCase {
  return { ...c, ...patch, updated: clock(), history: [...c.history, `${dateLabel(clock())} · Operadora DEMO · ${note}`] };
}
export function advanceReview(c: BillingCase) {
  if (reviewBlock(c)) return c;
  if (c.stage === 'checking') return event(c, 'Conferência preparada para revisão.', { stage: 'ready' });
  if (c.stage === 'ready') return event(c, 'Revisão humana interna concluída.', { stage: 'reviewed', approved: clock() });
  return c;
}
export function documentChange(c: BillingCase, doc: Doc, action: 'add' | 'replace' | 'remove') {
  if ((action === 'add' && c.docs[doc]) || (action !== 'add' && !c.docs[doc])) return c;
  const version = (c.versions[doc] ?? 0) + 1;
  const docs = { ...c.docs }; if (action === 'remove') delete docs[doc]; else docs[doc] = version;
  const billed = doc !== 'Boleto' ? c.billed : action === 'remove' ? null : c.contract === 'DEMO-001' ? 183000 : c.contract === 'DEMO-002' ? 2095000 : null;
  return event(c, `${doc}: ${action === 'remove' ? 'anexo removido' : `fixture v${version} vinculada`}. Análise e revisão invalidadas.`, { docs, billed, versions: action === 'remove' ? c.versions : { ...c.versions, [doc]: version }, evidence: null, approved: null, stage: c.issue ? 'pending' : checklist(c).every(d => docs[d]) ? 'checking' : 'collect' });
}
export const owners = ['Ana Martins', 'Beatriz Costa', 'Camila Lima'];
const catalog = [
  ['Clínica Horizonte', 'Porto Saúde', owners[0], 'PME'], ['Grupo Aurora', 'Bradesco Saúde', owners[1], 'Empresarial'], ['Studio Vereda', 'SulAmérica', owners[2], 'PME'], ['Núcleo Atlântico', 'Amil', owners[0], 'Empresarial'], ['Editora Ipê', 'Porto Saúde', owners[2], 'PME'], ['Oficina Vértice', 'SulAmérica', owners[1], 'PME'], ['Rede Lagoa', 'Bradesco Saúde', owners[0], 'Empresarial'], ['Casa Cedro', 'Amil', owners[2], 'PME'],
];
function base(index: number, due: string, month = '2026-11'): BillingCase {
  const [client, operator, owner, portfolio] = catalog[index];
  return { client, operator, owner, portfolio, contract: `DEMO-00${index + 1}`, sub: '', month, due, stage: 'collect', docs: {}, versions: {}, previous: null, expected: null, billed: null, evidence: null, issue: null, approved: null, origin: 'Fixture', updated: clock(), history: ['26/11/2026 · Caso sintético carregado.'] };
}
export const chargeIssue = (c: BillingCase): Issue => ({ type: 'Divergência de cobrança', reason: 'Reajuste aplicado diferente da regra de referência.', owner: c.owner, due: offset(clock(), 2), next: 'Comparar o reajuste com a regra contratual e confirmar a cobrança.' });
export const seed: Demo = { blocked: false, updated: clock(), batches: [], cases: [
  { ...base(1, '2026-12-02'), stage: 'pending', expected: 2040000, billed: 2095000, previous: 2000000, docs: { Boleto: 1, Demonstrativo: 1, Coparticipação: 1 }, versions: { Boleto: 1, Demonstrativo: 1, Coparticipação: 1 }, issue: chargeIssue(base(1, '2026-12-02')) },
  { ...base(2, '2026-12-04'), stage: 'pending', issue: { type: 'Documento faltante', reason: 'Demonstrativo não disponível na coleta.', owner: owners[2], due: clock(), next: 'Solicitar o demonstrativo da competência.' } },
  { ...base(0, '2026-12-06'), stage: 'ready', expected: 183000, billed: 183000, previous: 176500, docs: { Boleto: 1, Demonstrativo: 1 }, versions: { Boleto: 1, Demonstrativo: 1 }, evidence: 1 },
  base(3, '2026-12-06'), { ...base(4, '2026-12-08'), stage: 'checking', docs: { Boleto: 1 }, versions: { Boleto: 1 } }, base(5, '2026-12-09'), base(6, '2026-12-11'), base(7, '2026-12-12'),
] };

export const columns = ['referencia_cliente', 'operadora', 'referencia_contrato', 'subfatura', 'competencia', 'vencimento', 'responsavel', 'valor_esperado', 'valor_cobrado_anterior', 'origem_valores'];
export const sample = `${columns.join(',')}\nClínica Horizonte,Porto Saúde,DEMO-001,,2026-12,2026-12-06,Ana Martins,1830.00,1765.00,fixture\nGrupo Aurora,Bradesco Saúde,DEMO-002,,2026-12,2026-12-02,Beatriz Costa,20400.00,20000.00,fixture`;
export type PreviewRow = { line: number; kind: 'Novo' | 'Repetido' | 'Conflito' | 'Rejeitado'; message: string; item?: BillingCase };
function cents(s: string) {
  if (!s) return null;
  const m = /^(\d{1,8})(?:\.(\d{2}))?$/.exec(s); if (!m) throw new Error('Valor inválido: use 1234.56.');
  return Number(m[1]) * 100 + Number(m[2] ?? 0);
}
function validDate(s: string) {
  return /^20\d\d-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
}
export function previewCsv(raw: string, demo: Demo): PreviewRow[] {
  if (raw.length > 32000) throw new Error('O CSV sintético deve ter até 32 mil caracteres.');
  const lines = raw.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const header = lines[0].split(',');
  if (header.some(h => !columns.includes(h)) || new Set(header).size !== header.length || columns.slice(0, 7).filter(h => h !== 'subfatura').some(h => !header.includes(h))) throw new Error('Cabeçalho inválido. Use as colunas do modelo, sem dados extras ou credenciais.');
  if (lines.length < 2 || lines.length > 101) throw new Error('Inclua de 1 a 100 linhas sintéticas.');
  const signature = (c: BillingCase) => JSON.stringify([c.due, c.expected, c.previous]);
  const seen = new Map(demo.cases.map(c => [key(c), c]));
  return lines.slice(1).map((line, i) => {
    try {
      const fields = line.split(',');
      if (fields.length !== header.length || fields.some(f => /^[=+\-@\t\r]/.test(f))) throw new Error('Linha inválida ou com fórmula.');
      const value = (h: string) => fields[header.indexOf(h)]?.trim() ?? '';
      const index = /^DEMO-00[1-8]$/.test(value('referencia_contrato')) ? Number(value('referencia_contrato').slice(-1)) - 1 : -1;
      if (index < 0) throw new Error('Resolver vínculo: contrato fora do catálogo sintético.');
      const month = value('competencia'), due = value('vencimento'), sub = value('subfatura');
      if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month) || !validDate(due) || !/^(?:SF-[1-9])?$/.test(sub)) throw new Error('Competência, vencimento ou subfatura inválida.');
      const c = base(index, due, month);
      if (c.client !== value('referencia_cliente') || c.operator !== value('operadora') || c.owner !== value('responsavel')) throw new Error('Resolver vínculo com os dados do catálogo DEMO.');
      c.sub = sub; c.expected = cents(value('valor_esperado')); c.previous = cents(value('valor_cobrado_anterior'));
      if ((c.expected !== null || c.previous !== null) && value('origem_valores') !== 'fixture') throw new Error('Informe fixture como origem dos valores sintéticos.');
      c.origin = 'CSV sintético'; c.history = [`${dateLabel(clock())} · Importação CSV sintética · linha ${i + 2}`];
      if (index === 1 && isLate(c)) { c.issue = { type: 'Documento faltante', reason: 'A carga não inclui documentos da competência.', owner: c.owner, due: clock(), next: 'Vincular as fixtures de boleto, demonstrativo e coparticipação.' }; c.stage = 'pending'; }
      const existing = seen.get(key(c));
      if (existing) return signature(c) === signature(existing) ? { line: i + 2, kind: 'Repetido', message: 'Registro existente preservado.' } : { line: i + 2, kind: 'Conflito', message: `Não aplicado: D‑10 atual ${dateLabel(target(existing))}; proposto ${dateLabel(target(c))}.` };
      seen.set(key(c), c); return { line: i + 2, kind: 'Novo', message: `${c.client} · D‑10 ${dateLabel(target(c))}`, item: c };
    } catch (e) { return { line: i + 2, kind: 'Rejeitado', message: (e as Error).message }; }
  });
}
export function classifySource(status: number, code = '', schemaValid = true) {
  if ([401, 403].includes(status) || (status === 500 && code.includes('AccessControl::Unauthorized'))) return 'blocked';
  if (status === 429 || status >= 500) return 'transient';
  return status === 200 && schemaValid ? 'ok' : 'invalid';
}
