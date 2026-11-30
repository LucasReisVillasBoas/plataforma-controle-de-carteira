import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Distribution } from './Distribution';
import { exportUnits } from './csv';
import { useOperation } from './api';
import { UnitUpdate } from './UnitUpdate';
import {
  can,
  contractStatuses,
  day,
  matches,
  personName,
  scopeName,
  statuses,
  type Unit,
  type PanelProps,
} from './model';
export function Units({ data, userId, changed, isMaster }: PanelProps & { isMaster: boolean }) {
  const [editingOwner, setEditingOwner] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const scope = params.get('equipe') || '';
  const owner = params.get('responsavel') || '';
  function changeFilter(key: 'equipe' | 'responsavel', value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === 'equipe') next.delete('responsavel');
    setParams(next, { replace: true });
  }
  const [insurer, setInsurer] = useState('');
  const [branch, setBranch] = useState('');
  const [contractStatus, setContractStatus] = useState('');
  const [exceptions, setExceptions] = useState('');
  const filtered = data.units.filter(
    (u) =>
      matches(u, search) &&
      (!scope || u.scopeId === scope) &&
      (!owner || (owner === 'pendente' ? !u.ownerId || u.needsOwner : u.ownerId === owner)) &&
      (!insurer || u.insurer === insurer) &&
      (!contractStatus || (u.contractStatus || 'unconfirmed') === contractStatus) &&
      (!branch || u.branch === branch) &&
      (!exceptions ||
        (exceptions === 'owner'
          ? u.needsOwner
          : exceptions === 'schedule'
            ? u.scheduled?.length
            : exceptions === 'zero'
              ? u.lives === 0
              : u.lives == null)),
  );
  const op = useOperation();
  const owners = new Set(data.units.filter((u) => !scope || u.scopeId === scope).map((u) => u.ownerId));
  for (const person of data.people) {
    if (!scope || person.scopeId === scope) owners.add(person.id);
  }
  owners.delete(null);
  owners.delete(userId);
  function download() {
    const selected = new Set(filtered.map((u) => u.id));
    void op.run<Unit[]>('export', {}, (units) => {
      const authorized = units.filter((u) => selected.has(u.id));
      if (authorized.length) exportUnits(authorized, data);
      changed(
        authorized.length
          ? 'Exportação gerada com ' + authorized.length + ' unidade(s) da seleção.'
          : 'Nenhuma unidade da seleção disponível para exportação.',
      );
    });
  }
  const [page, setPage] = useState(0);
  const index = Math.min(page, Math.max(0, Math.ceil(filtered.length / 30) - 1));
  return (
    <section className="adm-card">
      <div className="adm-between">
        <h2>Contratos da carteira</h2>
        {data.scopes.some((s) => s.actions.includes('export') && s.actions.includes('read')) && (
          <button disabled={op.busy || !filtered.length} onClick={download}>
            Exportar seleção em CSV
          </button>
        )}
      </div>
      {op.error && (
        <p className="adm-error" role="alert">
          {op.error}
        </p>
      )}
      <div className="adm-toolbar" onChange={() => setPage(0)}>
        <label>
          Buscar contrato
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Empresa, CNPJ ou contrato"
          />
        </label>
        <label>
          Equipe
          <select value={scope} onChange={(e) => changeFilter('equipe', e.target.value)}>
            <option value="">Todas</option>
            {data.scopes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Responsável
          <select value={owner} onChange={(e) => changeFilter('responsavel', e.target.value)}>
            <option value="">Todas</option>
            <option value={userId}>Minha carteira</option>
            <option value="pendente">Precisa de responsável</option>
            {[...owners].map((id) => (
              <option key={id} value={id}>
                {data.units.find((u) => u.ownerId === id)?.ownerName || personName(data, id)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Seguradora
          <select value={insurer} onChange={(e) => setInsurer(e.target.value)}>
            <option value="">Todas</option>
            {[...new Set(data.units.map((u) => u.insurer))].sort().map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Ramo
          <select value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="">Todos</option>
            {[...new Set(data.units.map((u) => u.branch))].sort().map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Situação do contrato
          <select value={contractStatus} onChange={(e) => setContractStatus(e.target.value)}>
            <option value="">Todas</option>
            {Object.entries(contractStatuses).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Revisar
          <select value={exceptions} onChange={(e) => setExceptions(e.target.value)}>
            <option value="">Todos os contratos</option>
            <option value="owner">Sem responsável elegível</option>
            <option value="zero">Zero vidas</option>
            <option value="lives">Sem informação de vidas</option>
            <option value="schedule">Distribuição agendada</option>
          </select>
        </label>
      </div>
      <p className="adm-muted">
        {filtered.length} unidade(s) · {new Set(filtered.map((u) => u.cnpj)).size} empresa(s)
      </p>
      <div className="carteira-rows">
        {filtered.slice(index * 30, index * 30 + 30).map((u) => (
          <details key={u.id}>
            <summary>
              {u.company}
              <small>
                {u.insurer} · {u.branch} · Contrato {u.number}
                {u.subsidiary ? ' · Filial ' + u.subsidiary : ''}
              </small>
              <small>{u.ownerName || personName(data, u.ownerId)}</small>
            </summary>
            <div className="carteira-detail">
              <dl className="carteira-facts">
                {[
                  ['CNPJ', u.cnpj],
                  ['Situação do contrato', contractStatuses[u.contractStatus || 'unconfirmed']],
                  ['Equipe', scopeName(data, u.scopeId)],
                  ['Responsável', u.ownerName || personName(data, u.ownerId)],
                  ['Vidas', u.lives ?? 'Sem informação'],
                  ['Referência das vidas', day(u.livesDate)],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              {u.needsOwner && (
                <p className="adm-notice">Este contrato precisa de uma responsável habilitada.</p>
              )}
              {can(data, u.scopeId, 'read') && can(data, u.scopeId, 'distribute') && (
                <>
                  <div className="adm-toolbar">
                    <button type="button" aria-expanded={editingOwner === u.id}
                      onClick={() => setEditingOwner(editingOwner === u.id ? null : u.id)}>
                      {editingOwner === u.id ? 'Fechar seleção' : u.ownerId ? 'Alterar responsável' : 'Definir responsável'}
                    </button>
                    {isMaster && !data.people.some((p) => p.scopeId === u.scopeId) && (
                      <Link to="?secao=carteiras&visao=governanca">Habilitar responsáveis</Link>
                    )}
                  </div>
                  {editingOwner === u.id && (
                    <Distribution data={data} userId={userId} unit={u} changed={(notice) => {
                      setEditingOwner(null);
                      changed(notice);
                    }} />
                  )}
                  <UnitUpdate key={u.version} unit={u} changed={changed} />
                </>
              )}
              {Boolean(u.scheduled?.length) && (
                <>
                  <h3>Próximas mudanças</h3>
                  <ul>
                    {u.scheduled.map((s) => (
                      <li key={s.effectiveDate}>
                        {day(s.effectiveDate)} · {personName(data, s.ownerId)} · {scopeName(data, s.scopeId)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <h3>Faturas vinculadas</h3>
              <ul className="adm-summary">
                {data.invoices
                  .filter((i) => i.unitIds.includes(u.id))
                  .map((i) => (
                    <li key={i.id}>
                      {i.competence.slice(0, 7)} · {i.billingKey || 'principal'} · {statuses[i.status]} ·{' '}
                      {i.ownerName || personName(data, i.ownerId)}
                    </li>
                  ))}
              </ul>
              {!data.invoices.some((i) => i.unitIds.includes(u.id)) && (
                <p className="adm-muted">Nenhuma fatura visível para esta unidade.</p>
              )}
            </div>
          </details>
        ))}
        {!filtered.length && (data.units.length || !isMaster
          ? <p className="adm-empty">Nenhuma unidade para os filtros selecionados.</p>
          : <p className="adm-empty">Ainda não há contratos visíveis. Você já pode <Link to="?secao=carteiras&visao=governanca">preparar a equipe responsável</Link>.</p>)}
      </div>
      {filtered.length > 30 && (
        <div className="adm-toolbar">
          <button disabled={index === 0} onClick={() => setPage(index - 1)}>
            Anterior
          </button>
          <span>
            Página {index + 1} de {Math.ceil(filtered.length / 30)}
          </span>
          <button disabled={(index + 1) * 30 >= filtered.length} onClick={() => setPage(index + 1)}>
            Próxima
          </button>
        </div>
      )}
    </section>
  );
}
