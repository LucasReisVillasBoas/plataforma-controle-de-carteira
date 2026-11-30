export type Unit = {
  id: string;
  scopeId: string;
  ownerId: string | null;
  cnpj: string;
  company: string;
  insurer: string;
  branch: string;
  number: string;
  subsidiary: string;
  lives: number | null;
  livesDate: string | null;
  version: number;
  contractStatus?: ContractStatus;
  ownerName?: string;
  needsOwner?: boolean;
  scheduled?: { effectiveDate: string; ownerId: string; scopeId: string }[];
};
export const contractStatuses = { active: 'Ativo', inactive: 'Inativo', unconfirmed: 'A confirmar' } as const;
export type ContractStatus = keyof typeof contractStatuses;
export const statuses = {
  open: 'Aberta',
  collecting: 'Em coleta',
  waiting: 'Aguardando retorno',
  discrepancy: 'Com divergência',
  checking: 'Em conferência',
  checked: 'Conferida',
  sent: 'Enviada',
  cancelled: 'Cancelada',
} as const;
export type Status = keyof typeof statuses;
export const documentStates = { required: 'Pendente', received: 'Recebido', verified: 'Conferido' } as const;
export type InvoiceDocument = { name: string; status: keyof typeof documentStates; reference?: string };
export type Invoice = {
  documents?: InvoiceDocument[];
  contactName?: string;
  followUp?: string;
  id: string;
  unitIds: string[];
  scopeId: string;
  ownerId: string | null;
  competence: string;
  dueDate: string | null;
  sendBy: string | null;
  cutoff: string | null;
  status: Status;
  pending: string | null;
  nextAction: string | null;
  evidence: string | null;
  lastContact: string | null;
  sentAt: string | null;
  version: number;
  returnDate?: string | null;
  ownerName?: string;
  needsOwner?: boolean;
  summaryOnly?: boolean;
  billingKey?: string;
  returnOwnerId?: string | null;
  returnScopeId?: string | null;
  references?: { id: string; company: string; number: string; subsidiary: string }[];
};
export type Scope = { id: string; name: string; actions: string[] };
export type Person = { id: string; name: string; scopeId: string };
export type History = {
  id: string;
  at: string;
  operation: string;
  reason: string;
  unitId: string | null;
  invoiceId: string | null;
  fromOwnerId?: string;
  toOwnerId?: string;
  fromOwnerName?: string;
  toOwnerName?: string;
  actorName?: string;
  itemLabel?: string;
  effectiveDate?: string;
  changes?: {
    before: { contractStatus: ContractStatus; lives: number | null; livesDate: string | null };
    after: { contractStatus: ContractStatus; lives: number | null; livesDate: string | null };
  };
};
export type Workspace = {
  units: Unit[];
  invoices: Invoice[];
  people: Person[];
  scopes: Scope[];
  history: History[];
};
export type PanelProps = { data: Workspace; userId: string; changed: (notice: string) => void };
export const closed = (invoice: Invoice) => ['sent', 'cancelled'].includes(invoice.status);
export const permits = (scope: Scope | undefined, action: string) => Boolean(scope?.actions.includes(action));
export const can = (data: Workspace, scopeId: string, action: string) =>
  permits(
    data.scopes.find((s) => s.id === scopeId),
    action,
  );
export const personName = (data: Workspace, id: string | null) =>
  id ? data.people.find((p) => p.id === id)?.name || 'Responsável com vínculo restrito' : 'Sem responsável';
export const scopeName = (data: Workspace, id: string) => data.scopes.find((s) => s.id === id)?.name || 'Equipe';
export function localDay() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  return ['year', 'month', 'day'].map((key) => parts.find((p) => p.type === key)?.value).join('-');
}
export const day = (iso?: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : 'Sem data');
export function invoiceName(data: Workspace, invoice: Invoice) {
  const unit = invoice.references?.[0] || data.units.find((u) => u.id === invoice.unitIds[0]);
  const label = unit ? unit.company + ' · ' + unit.number : 'Fatura ' + invoice.id.slice(0, 8);
  return label + (invoice.unitIds.length > 1 ? ' (agrupada)' : '');
}
export function matches(unit: Unit, search: string) {
  const normalize = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const parts = [unit.company, unit.cnpj, unit.insurer, unit.number, unit.subsidiary, unit.branch].join(' ');
  return (
    normalize(parts).includes(normalize(search.trim())) ||
    (/[./-]/.test(search) && unit.cnpj.includes(search.replace(/\D/g, '') || '!'))
  );
}
