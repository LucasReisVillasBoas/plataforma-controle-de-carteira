import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { join } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = dirname(fileURLToPath(import.meta.url));
const transport = new StdioClientTransport({ command: process.execPath, args: [join(directory, 'server.mjs')] });
const client = new Client({ name: 'supabase-tua-smoke', version: '1.0.0' });

try {
  await client.connect(transport);
  const listed = await client.listTools();
  const names = listed.tools.map((tool) => tool.name).sort();
  if (names.join(',') !== 'tua_supabase_list_rest_resources,tua_supabase_validate_connection') {
    throw new Error('Ferramentas MCP inesperadas.');
  }
  const check = await client.callTool({ name: 'tua_supabase_validate_connection', arguments: {} });
  const status = JSON.parse(check.content[0].text);
  if (check.isError || !status.authenticated_as_service_role) {
    throw new Error(`Validação Supabase falhou (HTTP ${status.http_status ?? 'sem resposta'}).`);
  }
  const resourcesResult = await client.callTool({ name: 'tua_supabase_list_rest_resources', arguments: {} });
  const resources = JSON.parse(resourcesResult.content[0].text);
  if (resourcesResult.isError) throw new Error(`Listagem REST falhou (HTTP ${resources.http_status ?? 'sem resposta'}).`);
  process.stdout.write(JSON.stringify({ mcp_tools: names, project_ref: status.project_ref, authenticated_as_service_role: true, rest_resources_count: resources.resources.length }) + '\n');
} finally {
  await client.close();
}
