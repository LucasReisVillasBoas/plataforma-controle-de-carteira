import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const directory = dirname(fileURLToPath(import.meta.url));
const projectRef = 'ppnlkjsoxhjrhutzivng';
const baseUrl = `https://${projectRef}.supabase.co`;

function readKey() {
  try {
    const key = execFileSync(
      'C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(directory, 'read-key.ps1')],
      { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000, maxBuffer: 16384 },
    ).trim();
    const parts = key.split('.');
    if (parts.length !== 3) throw new Error('JWT inválido');
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (claims.role !== 'service_role' || (claims.ref && claims.ref !== projectRef)) throw new Error('role ou projeto inválido');
    return key;
  } catch {
    throw new Error('Credencial da TUA ausente ou ilegível. Execute set-key.ps1 no terminal deste usuário do Windows.');
  }
}

async function get(path, accept = 'application/json') {
  const key = readKey();
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'GET',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: accept },
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
  });
  return response;
}

function result(data, isError = false) {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], isError };
}

const server = new McpServer({ name: 'supabase_tua_plataforma', version: '1.0.0' });

server.registerTool('tua_supabase_validate_connection', {
  title: 'Validar conexão Supabase TUA',
  description: 'Faz uma chamada administrativa somente de leitura ao projeto TUA fixo. Retorna apenas o estado da autenticação; não expõe a chave nem dados de usuários.',
  inputSchema: {},
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
}, async () => {
  try {
    const response = await get('/auth/v1/admin/users?page=1&per_page=1');
    return result({ project_ref: projectRef, authenticated_as_service_role: response.status === 200, http_status: response.status }, response.status !== 200);
  } catch (error) {
    return result({ project_ref: projectRef, authenticated_as_service_role: false, error: error instanceof Error ? error.message : 'Falha na conexão.' }, true);
  }
});

server.registerTool('tua_supabase_list_rest_resources', {
  title: 'Listar recursos REST Supabase TUA',
  description: 'Lista apenas nomes de recursos expostos pela API REST do projeto TUA. Não lê linhas e não altera dados.',
  inputSchema: {},
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
}, async () => {
  try {
    const response = await get('/rest/v1/', 'application/openapi+json');
    if (!response.ok) return result({ project_ref: projectRef, http_status: response.status, error: 'API REST indisponível.' }, true);
    const contentLength = Number(response.headers.get('content-length') ?? 0);
    if (contentLength > 2_000_000) return result({ project_ref: projectRef, error: 'Esquema REST maior que o limite de leitura.' }, true);
    const body = await response.text();
    if (body.length > 2_000_000) return result({ project_ref: projectRef, error: 'Esquema REST maior que o limite de leitura.' }, true);
    const schema = JSON.parse(body);
    const resources = Object.keys(schema.paths ?? {}).filter((path) => /^\/[A-Za-z0-9_]+$/.test(path)).sort();
    return result({ project_ref: projectRef, resources });
  } catch (error) {
    return result({ project_ref: projectRef, error: error instanceof Error ? error.message : 'Falha na conexão.' }, true);
  }
});

await server.connect(new StdioServerTransport());
