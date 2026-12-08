export type Linha = { id: string; valor: number; linha: number };
export function lerDemonstrativo(csv: string): Linha[] {
  const linhas = csv
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);
  if (
    linhas.shift()?.trim() !== "identificador;centavos" ||
    linhas.length === 0 ||
    linhas.length > 10000
  )
    throw Error(
      "Use até 10.000 linhas com o cabeçalho identificador;centavos.",
    );
  const ids = new Set<string>();
  return linhas.map((linha, i) => {
    const campos = linha.split(";").map((v) => v.trim());
    if (
      campos.length !== 2 ||
      !/^[\w.-]{1,64}$/.test(campos[0]) ||
      !/^\d{1,10}$/.test(campos[1]) ||
      ids.has(campos[0])
    )
      throw Error(
        "Identificador repetido ou valor inválido na linha " + (i + 2) + ".",
      );
    ids.add(campos[0]);
    return { id: campos[0], valor: Number(campos[1]), linha: i + 2 };
  });
}
export function comparar(anterior: Linha[], atual: Linha[]) {
  const antes = new Map(anterior.map((row) => [row.id, row])),
    depois = new Map(atual.map((row) => [row.id, row]));
  return Array.from(new Set([...antes.keys(), ...depois.keys()])).flatMap(
    (id) => {
      const a = antes.get(id),
        b = depois.get(id);
      if (a && b && a.valor === b.valor) return [];
      return [
        {
          id,
          antes: a?.valor || 0,
          depois: b?.valor || 0,
          linhaAnterior: a?.linha || 0,
          linhaAtual: b?.linha || 0,
          motivo: a && b ? "Alteração de valor" : a ? "Exclusão" : "Inclusão",
        },
      ];
    },
  );
}
