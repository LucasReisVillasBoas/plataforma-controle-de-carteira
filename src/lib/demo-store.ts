import { query } from './db';
import { seed, type Demo } from './faturamento';

type RecordRow = { revision: number; snapshot: string };
const unpack = (row: RecordRow) => ({ revision: row.revision, data: JSON.parse(row.snapshot) as Demo });
export async function loadDemo() {
  await query('INSERT OR IGNORE INTO tua_demo_state (id, revision, snapshot) VALUES (1, 1, ?)', [JSON.stringify(seed)]);
  const [row] = await query<RecordRow>('SELECT revision, snapshot FROM tua_demo_state WHERE id = 1');
  return unpack(row);
}
export async function saveDemo(revision: number, data: Demo) {
  const [row] = await query<RecordRow>('UPDATE tua_demo_state SET revision = revision + 1, snapshot = ? WHERE id = 1 AND revision = ? RETURNING revision, snapshot', [JSON.stringify(data), revision]);
  return row ? unpack(row) : null;
}
