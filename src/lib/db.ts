type SQLValue = null | number | string;
type Row = Record<string, unknown>;

export type Statement = {
  sql: string;
  params?: SQLValue[] | Record<string, SQLValue>;
};

export async function transaction<T extends Row = Row>(
  statements: Statement[],
): Promise<T[][]> {
  const response = await fetch("/api/db", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ statements }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body.results;
}

export async function query<T extends Row = Row>(
  sql: string,
  params?: Statement["params"],
): Promise<T[]> {
  const [rows] = await transaction<T>([{ sql, params }]);
  return rows;
}
