import { useState } from 'react';
import { documentStates, type InvoiceDocument } from './model';
export function InvoiceDocuments({
  value,
  change,
}: {
  value: InvoiceDocument[];
  change: (rows: InvoiceDocument[]) => void;
}) {
  const [ids, setIds] = useState(() => value.map(() => crypto.randomUUID()));
  function update(index: number, fields: Partial<InvoiceDocument>) {
    change(value.map((row, i) => (i === index ? { ...row, ...fields } : row)));
  }
  return (
    <fieldset className="adm-choices carteira-fields">
      <legend>Documentos da competência</legend>
      {value.map((row, i) => (
        <div className="adm-toolbar" key={ids[i]}>
          <label>
            Documento {i + 1}
            <input
              required
              maxLength={120}
              value={row.name}
              onChange={(e) => update(i, { name: e.target.value })}
            />
          </label>
          <label>
            Situação do documento {i + 1}
            <select
              value={row.status}
              onChange={(e) => update(i, { status: e.target.value as InvoiceDocument['status'] })}
            >
              {Object.entries(documentStates).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Referência interna {i + 1}
            <input
              maxLength={250}
              value={row.reference || ''}
              onChange={(e) => update(i, { reference: e.target.value })}
            />
          </label>
          <button
            type="button"
            aria-label={'Remover documento ' + (i + 1)}
            onClick={() => {
              change(value.filter((_, ix) => ix !== i));
              setIds(ids.filter((_, ix) => ix !== i));
            }}
          >
            Remover
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={value.length >= 30}
        onClick={() => {
          change([...value, { name: '', status: 'required' }]);
          setIds([...ids, crypto.randomUUID()]);
        }}
      >
        Adicionar documento
      </button>
    </fieldset>
  );
}
