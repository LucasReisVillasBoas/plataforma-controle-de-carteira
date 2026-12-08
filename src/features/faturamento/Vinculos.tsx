import { useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
type Option = { id: string | number; nome: string; equipe?: string };
export function Vinculos() {
  const [items, setItems] = useState<{
      contratos: Option[];
      unidades: Option[];
    } | null>(null),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  async function run(external?: string, unit?: string) {
    if (busy) return;
    setBusy(true);
    setStatus("");
    try {
      const fn = getSupabaseClient().functions;
      if (external && unit) {
        const reply = await fn.invoke("tua-faturamento", {
          body: { op: "vincular", args: { contrato: external, unidade: unit } },
        });
        if (reply.error)
          throw Error("Vínculo recusado. Atualize os cadastros.");
        setStatus(
          "Vínculo registrado. O contrato já pode aparecer na fila da equipe.",
        );
      }
      const { data, error } = await fn.invoke("tua-faturamento", {
        body: { op: "vinculos" },
      });
      if (error) throw Error("Não foi possível conferir os vínculos.");
      setItems(data.data);
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="fat-card">
      <h2>Vincular contratos à carteira</h2>
      <p>
        Confira número, empresa, filial e operadora antes de liberar um contrato
        Moltrio para a equipe.
      </p>
      <button disabled={busy} onClick={() => run()}>
        Consultar cadastros sem vínculo
      </button>
      {items && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const v = new FormData(form);
            void run(String(v.get("externo")), String(v.get("unidade")));
          }}
        >
          {[
            ["externo", "Contrato Moltrio", items.contratos],
            ["unidade", "Unidade da carteira", items.unidades],
          ].map(([name, label, options]) => (
            <label key={String(name)}>
              {String(label)}
              <select required name={String(name)} defaultValue="">
                <option value="">Selecionar</option>
                {(options as Option[]).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nome}
                    {o.equipe ? " · equipe " + o.equipe : ""}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button
            disabled={busy || !items.contratos.length || !items.unidades.length}
          >
            Confirmar vínculo
          </button>
        </form>
      )}
      {status && <p role="status">{status}</p>}
    </section>
  );
}
