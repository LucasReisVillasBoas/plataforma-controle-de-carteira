import { useState } from "react";
import { comparar, lerDemonstrativo, type Linha } from "./demonstrativos";
type Doc = { rows: Linha[]; nome: string; hash: string };
const money = (n: number) =>
  (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export function ImportarDemonstrativos({
  onTotals,
  demo,
}: {
  onTotals: (key: string, total: number, ref: string) => void;
  demo: boolean;
}) {
  const [docs, setDocs] = useState<Record<string, Doc>>({}),
    [error, setError] = useState("");
  const [page, setPage] = useState(0);
  async function read(key: string, file: File) {
    setPage(0);
    setError("");
    try {
      if (file.size > 1024 * 1024) throw Error("Selecione um CSV de até 1 MB.");
      const bytes = await file.arrayBuffer(),
        rows = lerDemonstrativo(new TextDecoder().decode(bytes));
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        (b) => b.toString(16).padStart(2, "0"),
      ).join("");
      const total = rows.reduce((sum, r) => sum + r.valor, 0);
      if (total > 999999999999)
        throw Error("Total fora do limite de conferência.");
      setDocs((prev) => ({ ...prev, [key]: { rows, nome: file.name, hash } }));
      onTotals(key, total, file.name.slice(0, 95) + " · SHA-256 " + hash);
    } catch (e) {
      setDocs((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      onTotals(key, 0, "");
      setError((e as Error).message);
    }
  }
  const changes =
    docs.Anterior && docs.Atual
      ? comparar(docs.Anterior.rows, docs.Atual.rows)
      : null;
  return (
    <div>
      <details open={demo}>
        <summary>Comparar dois demonstrativos CSV</summary>
        <p>
          Use identificadores internos e valores em centavos. Os arquivos são
          lidos no navegador. A consulta ao Galt inclui os totais e as
          referências documentais.
        </p>
        {["Anterior", "Atual"].map((key) => (
          <div key={key}>
            <label>
              Arquivo {key.toLowerCase()}
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void read(key, f);
                }}
              />
            </label>
            {demo && (
              <a
                download={"demonstrativo-" + key + "-ficticio.csv"}
                href={
                  "data:text/csv;charset=utf-8," +
                  encodeURIComponent(
                    "identificador;centavos\n" +
                      (key === "Anterior"
                        ? "EX001;10000\nEX002;20000"
                        : "EX001;12000\nEX003;20000"),
                  )
                }
              >
                Baixar exemplo {key.toLowerCase()}
              </a>
            )}
          </div>
        ))}
        {error && <p role="alert">{error}</p>}
        {changes && (
          <div className="fat-scroll">
            <p>
              {changes.length} diferenças. Linhas indicam a evidência no
              arquivo.
            </p>
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Alteração</th>
                  <th>Anterior</th>
                  <th>Atual</th>
                  <th>Linhas</th>
                </tr>
              </thead>
              <tbody>
                {changes.slice(page * 100, (page + 1) * 100).map((c) => (
                  <tr key={c.id}>
                    <td>{c.id}</td>
                    <td>{c.motivo}</td>
                    <td>{money(c.antes)}</td>
                    <td>{money(c.depois)}</td>
                    <td>
                      {c.linhaAnterior || "—"} / {c.linhaAtual || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {changes.length > 100 && (
              <nav aria-label="Páginas de diferenças" className="fat-line">
                <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
                <span>{page + 1} / {Math.ceil(changes.length / 100)}</span>
                <button type="button" disabled={(page + 1) * 100 >= changes.length} onClick={() => setPage(page + 1)}>Próxima</button>
              </nav>
            )}
          </div>
        )}
      </details>
    </div>
  );
}
