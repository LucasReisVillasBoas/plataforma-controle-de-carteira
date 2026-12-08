const statuses = [
  "localizado",
  "cadastro_incompleto",
  "fonte_indisponivel",
  "ambiguo",
];
const profiles = ["empresa", "corretora", "todos", "nao_informado"];
const availability = ["disponivel", "ausente", "nao_verificado"];
function validateResult(args) {
  const accepted = [
    "pedido",
    "situacao",
    "perfil",
    "url_login",
    "usuario_cadastrado",
    "senha_cadastrada",
    "origem",
  ];
  if (
    !args ||
    Object.keys(args).some((k) => !accepted.includes(k)) ||
    !statuses.includes(args.situacao) ||
    !profiles.includes(args.perfil) ||
    !availability.includes(args.usuario_cadastrado) ||
    !availability.includes(args.senha_cadastrada) ||
    !["conexao_moltrio", "confirmacao_operador", "sem_evidencia"].includes(
      args.origem,
    )
  )
    throw Error("Resposta fora do formato permitido.");
  let url = "";
  if (typeof args.url_login !== "string")
    throw Error("Informe a URL como texto.");
  if (args.url_login) {
    let candidate;
    try {
      candidate = new URL(args.url_login);
    } catch {
      throw Error("URL de login inválida.");
    }
    if (
      candidate.protocol !== "https:" ||
      candidate.username ||
      candidate.password ||
      candidate.search ||
      candidate.hash ||
      args.url_login.length > 360
    )
      throw Error(
        "Informe uma URL HTTPS de login sem credencial, consulta ou fragmento.",
      );
    url = candidate.href;
  }
  if (
    ["fonte_indisponivel", "ambiguo"].includes(args.situacao) &&
    (url ||
      args.perfil !== "nao_informado" ||
      [args.senha_cadastrada, args.usuario_cadastrado].some(
        (s) => s !== "nao_verificado",
      ))
  )
    throw Error("Uma fonte indisponível ou ambígua não confirma dados.");
  if (
    args.situacao === "localizado" &&
    (!url ||
      args.senha_cadastrada !== "disponivel" ||
      args.usuario_cadastrado !== "disponivel")
  )
    throw Error("Use cadastro_incompleto para campos pendentes.");
  if (
    ["localizado", "cadastro_incompleto"].includes(args.situacao) &&
    args.origem === "sem_evidencia"
  )
    throw Error("Informe a origem da confirmação do cadastro.");
  return {
    situacao: args.situacao,
    perfil: args.perfil,
    url_login: url,
    usuario_cadastrado: args.usuario_cadastrado,
    senha_cadastrada: args.senha_cadastrada,
    origem: args.origem,
  };
}
module.exports = { validateResult, statuses, profiles, availability };
