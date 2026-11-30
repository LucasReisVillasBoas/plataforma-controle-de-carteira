import { useState } from 'react';
import { useOperation } from './api';
import { contractStatuses, localDay, type ContractStatus, type Unit, type PanelProps } from './model';

export function UnitUpdate({ unit, changed }: { unit: Unit; changed: PanelProps['changed'] }) {
  const [status, setStatus] = useState<ContractStatus>(unit.contractStatus || 'unconfirmed');
  const [lives, setLives] = useState(unit.lives == null ? '' : String(unit.lives));
  const [date, setDate] = useState(unit.livesDate || '');
  const [reason, setReason] = useState('');
  const op = useOperation();
  const same =
    status === (unit.contractStatus || 'unconfirmed') &&
    lives === (unit.lives == null ? '' : String(unit.lives)) &&
    date === (unit.livesDate || '');
  return (
    <details>
      <summary>Atualizar cadastro da unidade</summary>
      <form
        className="adm-section"
        onSubmit={(e) => {
          e.preventDefault();
          void op.run(
            'unit.update',
            {
              id: unit.id,
              version: unit.version,
              reason: reason.trim(),
              contractStatus: status,
              lives: lives === '' ? null : Number(lives),
              livesDate: date || null,
            },
            () => changed('Cadastro da unidade atualizado.'),
          );
        }}
      >
        <div className="adm-toolbar">
          <label>
            Situação do contrato
            <select value={status} onChange={(e) => setStatus(e.target.value as ContractStatus)}>
              {Object.entries(contractStatuses).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Vidas na fatura
            <input
              type="number"
              min="0"
              max="999999999"
              step="1"
              required={Boolean(date)}
              value={lives}
              onChange={(e) => setLives(e.target.value)}
            />
          </label>
          <label>
            Data de referência
            <input
              type="date"
              max={localDay()}
              required={lives !== ''}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
        </div>
        <label>
          Motivo da atualização
          <input required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        {op.error && (
          <p role="alert" className="adm-error">
            {op.error}
          </p>
        )}
        <button className="adm-primary" disabled={op.busy || !reason.trim() || same}>
          Salvar cadastro
        </button>
      </form>
    </details>
  );
}
