import { useRef, useState } from 'react';
import { problem, useOperation } from './api';
import { downloadTemplate, parseImport, type ImportRow } from './csv';
import type { PanelProps } from './model';
type Preview = { count: number; issues: string[]; token: string };
export function ImportUnits({ data, changed }: PanelProps) {
  const [scopeId, setScope] = useState('');
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [fileKey, setFileKey] = useState(0);
  const latest = useRef(0);
  const op = useOperation();
  async function loadFile(file?: File) {
    const seq = ++latest.current;
    setRows([]);
    setPreview(null);
    setError('');
    if (!file) return;
    try {
      if (!/\.csv$/i.test(file.name) || file.size > 1024 * 1024) throw new Error('Selecione um CSV de até 1 MB.');
      const parsed = parseImport(await file.text());
      if (seq === latest.current) setRows(parsed);
    } catch (err) {
      if (seq === latest.current) setError(problem(err));
    }
  }
  return (
    <form
      className="adm-card"
      onSubmit={(e) => {
        e.preventDefault();
        if (!scopeId || !rows.length) return;
        if (!preview) void op.run<Preview>('import.preview', { scopeId, rows }, setPreview);
        else if (!preview.issues.length)
          void op.run('import.apply', { scopeId, rows, token: preview.token }, () => {
            setRows([]);
            setPreview(null);
            setFileKey((n) => n + 1);
            changed('Unidades importadas.');
          });
      }}
    >
      <div className="adm-between">
        <h2>Importar unidades</h2>
        <button type="button" onClick={downloadTemplate}>
          Baixar modelo CSV
        </button>
      </div>
      <p>
        Prepare uma cópia com as colunas do modelo. Use um CNPJ por unidade, datas no formato AAAA-MM-DD e a filial
        para distinguir subfaturas. Exclua credenciais e contatos pessoais.
      </p>
      <fieldset className="carteira-fields" disabled={op.busy}>
        <label>
          Equipe da carteira
          <select
            required
            value={scopeId}
            onChange={(e) => {
              setScope(e.target.value);
              setPreview(null);
            }}
          >
            <option value="">Selecione</option>
            {data.scopes
              .filter((s) => s.actions.includes('distribute') && s.actions.includes('read'))
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        </label>
        {scopeId && (
          <details>
            <summary>Identificadores de responsáveis para o CSV</summary>
            <ul className="adm-summary">
              {data.people
                .filter((p) => p.scopeId === scopeId)
                .map((p) => (
                  <li key={p.id}>
                    {p.name} · <code>{p.id}</code>
                  </li>
                ))}
            </ul>
            <p>
              Deixe ownerId vazio para encaminhar a unidade à distribuição. Para contractStatus, use active,
              inactive ou unconfirmed. Informe vidas junto com a data de referência.
            </p>
          </details>
        )}
        <label>
          Arquivo de unidades
          <input
            key={fileKey}
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void loadFile(e.target.files?.[0])}
          />
        </label>
      </fieldset>
      {rows.length > 0 && <p>{rows.length} linha(s) preparada(s) para conferência.</p>}
      {preview && (
        <div className="carteira-preview" role="status">
          <h3>Prévia da importação</h3>
          <p>
            {preview.count} unidade(s) no lote · {preview.issues.length} pendência(s).
          </p>
          {preview.issues.length > 0 && (
            <ul className="adm-summary">
              {preview.issues.map((issue, i) => (
                <li key={i}>{issue}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {(error || op.error) && (
        <p role="alert" className="adm-error">
          {error || op.error}
        </p>
      )}
      <div className="adm-toolbar">
        {preview && (
          <button type="button" disabled={op.busy} onClick={() => setPreview(null)}>
            Descartar prévia
          </button>
        )}
        <button
          className="adm-primary"
          disabled={op.busy || !rows.length || !scopeId || Boolean(preview?.issues.length)}
        >
          {preview ? 'Confirmar importação' : 'Conferir importação'}
        </button>
      </div>
    </form>
  );
}
