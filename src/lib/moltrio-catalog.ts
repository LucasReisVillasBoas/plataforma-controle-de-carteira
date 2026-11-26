import { z } from 'zod';
import { callSourceTool, G4osUnavailableError } from './g4.ts';

const tool = 'mcp__moltrio-tua-seguros__api_moltrio-tua-seguros';
const catalogSchema = z.object({ insurers: z.array(z.object({
  id: z.number().int().positive(),
  person_id: z.number().int().positive(),
  name: z.string().trim().min(1).max(200),
  abbr_name: z.string().trim().min(1).max(120).nullable(),
  status: z.literal('active'),
})).max(1) });
export type Insurer = z.infer<typeof catalogSchema>['insurers'][number];

const denied = /AccessControl::Unauthorized|\b(?:HTTP\s+)?(?:401|403)\b/i;
const unavailable = 'Não foi possível consultar o catálogo Moltrio. A fila manual não foi alterada.';
const accessDenied = 'O Moltrio recusou o acesso ao catálogo. Confira a permissão da conexão com a TI. A consulta não será repetida automaticamente.';

export function parseCatalog(response: string): Insurer[] {
  const match = /^HTTP\s+(\d{3})\b[^\r\n]*(?:\r?\n|$)/i.exec(response.trimStart());
  const body = match ? response.trimStart().slice(match[0].length) : response;
  const status = match ? Number(match[1]) : null;
  if (status !== null && status !== 200) throw new Error(status === 401 || status === 403 || /AccessControl::Unauthorized/i.test(body) ? accessDenied : unavailable);
  try { return catalogSchema.parse(JSON.parse(body)).insurers; }
  catch { throw new Error('O catálogo retornou um formato inesperado. Nenhum dado foi aplicado à fila.'); }
}

export async function readMoltrioCatalog() {
  let response: string;
  try {
    response = await callSourceTool(tool, { method: 'GET', path: '/insurers', params: { active: true, name: 'Porto Saúde', area: 'benefits', limit: 1 } });
  } catch (error) {
    if (error instanceof G4osUnavailableError) throw new Error(error.message);
    throw new Error(error instanceof Error && denied.test(error.message) ? accessDenied : unavailable);
  }
  if (typeof response !== 'string') throw new Error('O catálogo retornou um formato inesperado. Nenhum dado foi aplicado à fila.');
  return parseCatalog(response);
}

/** Checks the API index only; does not prove access to any resource. */
export async function checkMoltrioAvailability() {
  let response: string;
  try {
    response = await callSourceTool(tool, { method: 'GET', path: '/' });
  } catch (error) {
    if (error instanceof G4osUnavailableError) throw error;
    throw new Error('Não foi possível verificar a conexão Moltrio. Confira Recursos no App Builder.');
  }
  try {
    const match = /^HTTP\s+(\d{3})\b[^\r\n]*(?:\r?\n|$)/i.exec(response.trimStart());
    if (match && match[1] !== '200') throw new Error();
    const body = JSON.parse(match ? response.trimStart().slice(match[0].length) : response);
    z.object({ links: z.object({ benefit_contracts: z.string().url() }) }).parse(body);
  } catch {
    throw new Error('O índice da API Moltrio não pôde ser confirmado. Nenhum dado de faturamento foi consultado.');
  }
}
