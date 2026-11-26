import { z } from 'zod';
import { billingToday, offset } from './prazos.ts';

export const agendaDates = (now = new Date()) => {
  const today = billingToday(now);
  return { today, target: offset(today, 10) };
};

const name = z.string().trim().min(1).nullish();
const detail = z.object({ benefit_contract: z.object({
  id: z.number().int().positive(), contract_number: z.string().trim().min(1),
  seq: z.string().trim().nullish(), due_day: z.string().trim().nullish(),
  stipulator_name: name, substipulator_name: name,
}) });

export type AgendaRow = { id: number; contract: string; sequence: string | null; stipulator: string | null; substipulator: string | null };
export type AgendaResult = { date: string; rows: AgendaRow[]; checked: number; unresolved: number };

/** Projeta apenas o necessário. Recebe respostas obtidas para IDs ativos já autorizados no servidor. */
export function projectAgenda(date: string, responses: readonly { id: number; body: unknown }[]): AgendaResult {
  const result: AgendaResult = { date, rows: [], checked: 0, unresolved: 0 };
  const day = Number(date.slice(8));
  const seen = new Set<number>();
  for (const { id, body } of responses) {
    if (seen.has(id)) continue;
    seen.add(id);
    const record = detail.safeParse(body);
    if (!record.success || record.data.benefit_contract.id !== id) { result.unresolved++; continue; }
    const contract = record.data.benefit_contract;
    const nominal = contract.due_day ?? '';
    if (!/^(0?[1-9]|[12]\d|3[01])$/.test(nominal) || (!contract.stipulator_name && !contract.substipulator_name)) { result.unresolved++; continue; }
    // Não desloca dias inexistentes para o fim do mês sem uma regra validada.
    if (!offset(`${date.slice(0, 7)}-01`, Number(nominal) - 1).startsWith(date.slice(0, 7))) { result.unresolved++; continue; }
    result.checked++;
    if (Number(nominal) !== day) continue;
    result.rows.push({ id, contract: contract.contract_number, sequence: contract.seq || null, stipulator: contract.stipulator_name ?? null, substipulator: contract.substipulator_name ?? null });
  }
  return result;
}
