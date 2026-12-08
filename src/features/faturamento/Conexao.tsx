import { Vinculos } from "./Vinculos";
import { useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
const prompts = {
  Cadastro:
    "Consulte GET /api/galt?teste=1. Para processar uma consulta faça POST /api/galt?acao=reservar com {}. Se pedido for nulo, encerre. Leia a instrução e o contexto. Confira somente o cadastro correspondente nas fontes da Tua. Na rota retorno, envie POST com reserva e resultado contendo situacao, perfil, url_login, usuario_cadastrado, senha_cadastrada e origem. Informe somente a disponibilidade dos campos de acesso.",
  Conferência:
    "Reserve um pedido com POST /api/galt?acao=reservar e {}. Confira as referências, as duas competências e a diferença em centavos. Envie na rota retorno um POST com reserva e resultado contendo situacao (conferido ou revisao), parecer e referencia. Se não houver evidência acessível, use revisao. A aprovação cabe à analista.",
};
export function Conexao({
  demo = false,
  master = false,
}: {
  demo?: boolean;
  master?: boolean;
}) {
  const [estado, setEstado] = useState<{ testado?: string; recibo?: string }>(
      {},
    ),
    [err, setErr] = useState(false);
  useEffect(() => {
    if (demo) return;
    const c = new AbortController();
    getSupabaseClient()
      .functions.invoke("tua-faturamento", {
        body: { op: "conexoes" },
        signal: c.signal,
      })
      .then(({ data, error }) => {
        if (!c.signal.aborted) {
          setErr(Boolean(error));
          setEstado(data?.data || {});
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setErr(true);
      });
    return () => c.abort();
  }, [demo]);
  return (
    <section className="fat-page">
      <header>
        <p className="fat-kicker">Conexão</p>
        <h1>Galts G4OS</h1>
      </header>
      <div className="fat-card">
        <h2>Validação da conexão</h2>
        <p>
          Último teste da equipe ·{" "}
          {estado.testado
            ? new Date(estado.testado).toLocaleString("pt-BR")
            : "Pendente"}
        </p>
        <p>
          Último retorno da carteira ·{" "}
          {estado.recibo
            ? new Date(estado.recibo).toLocaleString("pt-BR")
            : "Pendente"}
        </p>
        <p>Execução com a máquina desligada · requer ensaio no G4OS</p>
        {err && <p role="alert">Não foi possível verificar os recibos.</p>}
      </div>
      <div className="fat-card">
        <h2>Conectar a API da Tua</h2>
        <p>
          Em Ferramentas → Conexões, adicione uma API com autenticação Bearer.
          Use o campo seguro para a credencial da equipe e do especialista.
        </p>
        <p>
          <strong>Endereço da aplicação</strong>
          <br />
          <code>
            {demo
              ? "Use o domínio da prévia autorizada"
              : window.location.origin}
          </code>
        </p>
        <p>
          Teste a conexão enviando <code>GET /api/galt?teste=1</code>. Confira o
          retorno <code>ok: true</code>.
        </p>
      </div>
      {master && !demo && <Vinculos />}
      {Object.entries(prompts).map(([name, prompt]) => (
        <div className="fat-card" key={name}>
          <h2>Faturamento Tua · {name}</h2>
          <p>
            No workspace da Tua, abra Galts → Novo Galt. Habilite a API da
            Central para ler e registrar o retorno.{" "}
            {name === "Cadastro"
              ? "Selecione a conexão Moltrio da Tua em modo de leitura."
              : "Selecione a fonte privada de evidências autorizada para a equipe."}
          </p>
          <label>
            Instruções do especialista
            <textarea
              readOnly
              value={prompt}
              onFocus={(e) => e.target.select()}
            />
          </label>
        </div>
      ))}
      <p>
        Para validar a rotina em nuvem, solicite um pedido, desligue a máquina
        do operador e confira o recibo no detalhe da cobrança ao retornar.
      </p>
    </section>
  );
}
