import { ImportarDemonstrativos } from "./ImportarDemonstrativos";
import { useRef, useState } from "react";
export function Conferencia({
  submit,
  busy,
  demo,
}: {
  demo: boolean;
  submit: (e: Record<string, string>) => void;
  busy: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  function totals(key: string, total: number, ref: string) {
    const fields = form.current?.elements;
    if (!fields) return;
    (fields.namedItem("centavos" + key) as HTMLInputElement).value =
      String(total);
    (fields.namedItem(key.toLowerCase()) as HTMLInputElement).value = ref;
  }
  const [error, setError] = useState("");
  return (
    <form
      ref={form}
      className="fat-form"
      onSubmit={(ev) => {
        ev.preventDefault();
        const values = Object.fromEntries(
          new FormData(ev.currentTarget),
        ) as Record<string, string>;
        if (values.mesAnterior >= values.mesAtual) {
          setError("Escolha duas competências em ordem cronológica.");
          return;
        }
        setError("");
        submit(values);
      }}
    >
      <ImportarDemonstrativos demo={demo} onTotals={totals} />
      {(["Anterior", "Atual"] as const).map((key) => (
        <fieldset key={key}>
          <legend>Competência {key.toLowerCase()}</legend>
          <label>
            Mês
            <input type="month" name={"mes" + key} required />
          </label>
          <label>
            Total em centavos
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]{1,12}"
              name={"centavos" + key}
              required
            />
          </label>
          <label>
            Documento e página ou linha
            <input
              name={key.toLowerCase()}
              maxLength={200}
              required
              placeholder="Referência interna do demonstrativo"
            />
          </label>
        </fieldset>
      ))}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>Solicitar conferência</button>
    </form>
  );
}
