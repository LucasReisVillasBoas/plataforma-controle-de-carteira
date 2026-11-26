export class G4osUnavailableError extends Error {}

// Calls a tool of a source, such as `mcp__planilha__list_rows`, and returns its text answer.
export async function callSourceTool(
  name: string,
  args: Record<string, unknown> = {},
): Promise<string> {
  const response = await fetch("/api/g4/tool", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, arguments: args }),
  }).catch(() => null);
  const body = await response?.json().catch(() => null);
  if (!response || response.status === 503 || !body)
    throw new G4osUnavailableError(
      body?.error ?? "Abra o G4 OS para carregar estes dados.",
    );
  if (!response.ok || body.isError) throw new Error(body.error ?? body.content);
  return body.content;
}
