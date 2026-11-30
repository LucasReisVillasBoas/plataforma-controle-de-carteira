import { useState } from 'react';
import { matches, type Unit } from './model';
export function UnitPicker({
  units,
  selected,
  change,
}: {
  units: Unit[];
  selected: string[];
  change: (ids: string[]) => void;
}) {
  const [filter, setFilter] = useState('');
  const [company, setCompany] = useState('');
  const companies = [...new Map(units.map((u) => [u.cnpj, { cnpj: u.cnpj, name: u.company }])).values()].sort(
    (a, b) => a.name.localeCompare(b.name, 'pt-BR'),
  );
  const filtered = units.filter((u) => matches(u, filter) && (!company || u.cnpj === company));
  const selection = new Set(selected);
  const allFiltered = [...new Set([...selected, ...filtered.map((u) => u.id)])];
  return (
    <fieldset className="adm-choices carteira-picker">
      <legend>Unidades do contrato</legend>
      <label>
        Buscar unidade
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Empresa, CNPJ ou contrato"
        />
      </label>
      <label>
        Empresa
        <select value={company} onChange={(e) => setCompany(e.target.value)}>
          <option value="">Todas as empresas</option>
          {companies.map((c) => (
            <option key={c.cnpj} value={c.cnpj}>
              {c.name} · {c.cnpj}
            </option>
          ))}
        </select>
      </label>
      <div className="adm-toolbar">
        <button
          type="button"
          disabled={!filtered.length || allFiltered.length > 1000 || allFiltered.length === selected.length}
          onClick={() => change(allFiltered)}
        >
          Selecionar {filtered.length} unidade(s) do filtro
        </button>
        <button type="button" disabled={!selected.length} onClick={() => change([])}>
          Limpar seleção
        </button>
      </div>
      <div className="carteira-picklist">
        {filtered.map((u) => (
          <label className="adm-check" key={u.id}>
            <input
              type="checkbox"
              checked={selection.has(u.id)}
              disabled={selected.length >= 1000 && !selection.has(u.id)}
              onChange={(e) =>
                change(e.target.checked ? [...selected, u.id] : selected.filter((id) => id !== u.id))
              }
            />
            <span>
              {u.company} · {u.number}
              {u.subsidiary ? ' · ' + u.subsidiary : ''}
              <small>
                {u.insurer} · {u.branch}
              </small>
            </span>
          </label>
        ))}
        {!filtered.length && <p className="adm-empty">Nenhuma unidade encontrada.</p>}
      </div>
      <small>{selected.length} unidade(s) selecionada(s)</small>
    </fieldset>
  );
}
