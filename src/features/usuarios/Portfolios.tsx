import { useState } from 'react';
import { adminCall } from './api';
import type { Catalog, Detail } from './model';
import { ErrorNotice, QueryView } from './shared';
import { useCommand, useQuery } from './operations';

type Portfolio = { id: string; name: string; notes: string; version: number };
type EditableScope = Omit<Portfolio, 'notes'>;

function Notes({ item, onSaved }: { item: Portfolio | EditableScope; onSaved: () => void }) {
  const previous = 'notes' in item ? item.notes : undefined;
  const replacing = previous === undefined;
  const [draft, setDraft] = useState(previous ?? '');
  const [confirmed, setConfirmed] = useState(false);
  const [version] = useState(item.version);
  const { run, error, pending } = useCommand();
  return (
    <form
      className="adm-section"
      onSubmit={(e) => {
        e.preventDefault();
        if (replacing && !confirmed) return;
        void run('portfolio.edit', { id: item.id, version, notes: draft }, onSaved);
      }}
    >
      <label>
        Observações de {item.name}
        <textarea
          maxLength={10000}
          rows={4}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setConfirmed(false);
          }}
        />
      </label>
      {replacing && (
        <label className="adm-check">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          Confirmo a substituição integral das observações de {item.name}. Meu acesso permite editar sem
          consultar o conteúdo anterior.
        </label>
      )}
      <ErrorNotice error={error} />
      <button disabled={pending || draft === previous || (replacing && !confirmed)}>
        {replacing ? 'Confirmar substituição' : 'Salvar observações'}
      </button>
    </form>
  );
}

export function Portfolios({
  me,
  catalog,
  refreshCatalog,
}: {
  me: Detail;
  catalog: Catalog;
  refreshCatalog: () => void;
}) {
  const query = useQuery<{ items: Portfolio[]; editableOnly: EditableScope[] }>('portfolio.list');
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState('');
  const [notice, setNotice] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const { run, error, pending } = useCommand();
  const canExport = me.effective.some(
    (g) => g.action === 'export' && me.effective.some((r) => r.action === 'read' && r.scopeId === g.scopeId),
  );
  async function saveExport() {
    setExporting(true);
    setExportError('');
    setNotice('');
    try {
      const { items } = await adminCall<{ items: Portfolio[] }>('portfolio.export');
      if (!items.length) {
        setNotice('Nenhuma carteira disponível para exportação.');
        return;
      }
      const csvCell = (value: string) =>
        '"' + (/^[\s]*[=+@\-\t\r]/.test(value) ? "'" : '') + value.replace(/"/g, '""') + '"';
      const csv = [['Carteira', 'Observações'], ...items.map((p) => [p.name, p.notes || ''])]
        .map((row) => row.map(csvCell).join(';'))
        .join('\r\n');
      const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'carteiras-tua.csv';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Exportação gerada com ' + items.length + ' carteira(s).');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Falha na exportação.');
    } finally {
      setExporting(false);
    }
  }
  return (
    <>
      <header className="adm-heading">
        <h1>Equipes e observações</h1>
        <div className="adm-toolbar">
          {canExport && (
            <button disabled={exporting} onClick={() => void saveExport()}>
              Exportar CSV
            </button>
          )}
          {me.capabilities.owner && (
            <button className="adm-primary" onClick={() => setCreating(!creating)}>
              {creating ? 'Fechar cadastro' : 'Criar carteira'}
            </button>
          )}
        </div>
      </header>
      <ErrorNotice error={exportError} />
      {notice && (
        <p className="adm-notice" role="status">
          {notice}
        </p>
      )}
      {creating && (
        <form
          className="adm-card"
          onSubmit={(e) => {
            e.preventDefault();
            void run('scope.create', { name: name.trim() }, () => {
              setName('');
              setCreating(false);
              setNotice('Carteira criada. As permissões podem ser atribuídas na ficha do usuário.');
              query.refresh();
              refreshCatalog();
            });
          }}
        >
          <h2>Nova carteira</h2>
          <label>
            Nome da carteira
            <input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <ErrorNotice error={error} />
          <button className="adm-primary" disabled={pending || !name.trim()}>
            Salvar carteira
          </button>
        </form>
      )}
      {me.capabilities.owner && (
        <details className="adm-card">
          <summary>Carteiras cadastradas ({catalog.scopes.length})</summary>
          <ul className="adm-summary">
            {catalog.scopes.map((s) => (
              <li key={s.id}>{s.name}</li>
            ))}
          </ul>
        </details>
      )}
      <h2>Carteiras com leitura liberada</h2>
      <QueryView query={query}>
        {(data) =>
          data.items.length ? (
            data.items.map((item) => (
              <article className="adm-card" key={item.id}>
                <div className="adm-between">
                  <h3>{item.name}</h3>
                  {me.effective.some((g) => g.scopeId === item.id && g.action === 'edit') && (
                    <button onClick={() => setEditing(editing === item.id ? '' : item.id)}>
                      {editing === item.id ? 'Fechar edição' : 'Editar observações'}
                    </button>
                  )}
                </div>
                {editing === item.id ? (
                  <Notes
                    item={item}
                    onSaved={() => {
                      setEditing('');
                      setNotice('Observações salvas.');
                      query.refresh();
                    }}
                  />
                ) : (
                  <p style={{ whiteSpace: 'pre-wrap' }}>{item.notes || 'Sem observações.'}</p>
                )}
              </article>
            ))
          ) : (
            <p className="adm-empty">Nenhuma carteira disponível para leitura.</p>
          )
        }
      </QueryView>
      {query.data?.editableOnly?.length > 0 && (
        <section className="adm-section">
          <h2>Carteiras com permissão somente de edição</h2>
          {query.data.editableOnly.map((item) => (
            <article className="adm-card" key={item.id}>
              <div className="adm-between">
                <h3>{item.name}</h3>
                <button onClick={() => setEditing(editing === item.id ? '' : item.id)}>
                  {editing === item.id ? 'Fechar edição' : 'Substituir observações'}
                </button>
              </div>
              {editing === item.id && (
                <Notes
                  item={item}
                  onSaved={() => {
                    setEditing('');
                    setNotice('Observações substituídas.');
                    query.refresh();
                  }}
                />
              )}
            </article>
          ))}
        </section>
      )}
    </>
  );
}
