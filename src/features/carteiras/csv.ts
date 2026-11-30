import type { Unit, Workspace } from './model';
import { contractStatuses, personName, scopeName } from './model';
const columns = [
  'cnpj',
  'company',
  'insurer',
  'branch',
  'number',
  'subsidiary',
  'ownerId',
  'lives',
  'livesDate',
  'contractStatus',
] as const;
type Column = (typeof columns)[number];
export type ImportRow = Partial<Record<Column, string | number>>;
export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const cell = (v: unknown) => {
    const s = String(v ?? '');
    return '"' + (/^[\s\uFEFF]*[=+@\-\t\r]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"';
  };
  const body = rows.map((r) => r.map(cell).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', body], { type: 'text/csv;charset=utf-8' }));
  const el = document.createElement('a');
  el.href = url;
  el.download = name;
  el.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function downloadTemplate() {
  downloadCsv('modelo-unidades-tua.csv', [[...columns]]);
}
export function exportUnits(units: Unit[], data: Workspace) {
  downloadCsv('carteiras-tua.csv', [
    [
      'Empresa',
      'CNPJ',
      'Seguradora',
      'Ramo',
      'Contrato',
      'Filial',
      'Equipe',
      'Responsável',
      'Vidas',
      'Data das vidas',
      'Situação do contrato',
    ],
    ...units.map((u) => [
      u.company,
      u.cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5'),
      u.insurer,
      u.branch,
      u.number,
      u.subsidiary,
      scopeName(data, u.scopeId),
      u.ownerName || personName(data, u.ownerId),
      u.lives,
      u.livesDate,
      contractStatuses[u.contractStatus || 'unconfirmed'],
    ]),
  ]);
}
export function parseImport(text: string): ImportRow[] {
  text = text.replace(/^\uFEFF/, '');
  const sep = text.split(/\r?\n/, 1)[0].includes(';') ? ';' : ',';
  const lines: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  let afterQuote = false;
  function push() {
    row.push(value.trim());
    value = '';
    afterQuote = false;
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        value += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        afterQuote = true;
      } else value += c;
    } else if (c === sep) {
      push();
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      push();
      if (row.some(Boolean)) lines.push(row);
      row = [];
    } else if (c === '"' && !value && !afterQuote) quoted = true;
    else {
      if (afterQuote || c === '"') throw new Error('Aspas inválidas no CSV.');
      value += c;
    }
  }
  if (quoted) throw new Error('Aspas incompletas no CSV.');
  push();
  if (row.some(Boolean)) lines.push(row);
  const header = lines.shift() as Column[] | undefined;
  if (
    !header ||
    !['cnpj', 'company', 'insurer', 'branch', 'number', 'subsidiary'].every((c) => header.includes(c as Column)) ||
    new Set(header).size !== header.length ||
    header.some((c) => !columns.includes(c))
  )
    throw new Error('Utilize apenas as colunas do modelo de unidades. O arquivo foi recusado antes do envio.');
  if (!lines.length || lines.length > 1000) throw new Error('Cada lote deve conter de 1 a 1.000 unidades.');
  return lines.map((line, index) => {
    if (line.length !== header.length)
      throw new Error('Quantidade de colunas incorreta na linha ' + (index + 2) + '.');
    const result: ImportRow = {};
    header.forEach((key, i) => {
      const raw = line[i];
      if (!raw) return;
      if (key === 'lives' && !/^\d+$/.test(raw)) throw new Error('Vidas inválidas na linha ' + (index + 2) + '.');
      result[key] = key === 'lives' ? Number(raw) : key === 'cnpj' ? raw.replace(/[.\-/]/g, '') : raw;
    });
    return result;
  });
}
