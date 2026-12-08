'use strict';
const {copyFileSync,mkdirSync}=require('node:fs');
const {resolve}=require('node:path');
const {buildSync}=require('esbuild');

const root=resolve(__dirname,'..');
const output=resolve(root,'dist/supabase/supabase');
mkdirSync(output,{recursive:true});
copyFileSync(resolve(root,'supabase/config.toml'),resolve(output,'config.toml'));
buildSync({
  entryPoints:[resolve(root,'supabase/functions/pr03-central/index.ts')],
  outfile:resolve(output,'functions/pr03-central/index.ts'),
  bundle:true,
  platform:'node',
  format:'esm',
  external:['node:*'],
  banner:{js:"import * as crypto from 'node:crypto';\nimport * as util from 'node:util';\nimport {Buffer} from 'node:buffer';\nconst require = name => ({'node:crypto':crypto,'node:util':util})[name];"},
  logLevel:'warning'
});
