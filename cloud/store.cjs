'use strict';
function store(env, request = fetch) {
  const key = env.TUA_SUPABASE_KEY;
  if (!key || !env.TUA_SUPABASE_URL) throw Error('Banco da Central pendente.');
  const base = new URL('/rest/v1/', env.TUA_SUPABASE_URL);
  if (base.protocol !== 'https:') throw Error('Banco inválido.');
  async function call(path, method, params, body, prefer) {
    const url = new URL(path, base);
    url.search = new URLSearchParams(params);
    const headers = {apikey:key, 'Content-Type':'application/json'};
    if (!key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + key;
    if (prefer) headers.Prefer = prefer;
    const response = await request(url, {method, headers, body:JSON.stringify(body), redirect:'error', signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw Error('Persistência indisponível.');
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }
  const table = 'tua_pr03_state';
  return {
    async get(id) {
      const rows = await call(table,'GET',{id:'eq.'+id, select:'value,expires_at'});
      const row = rows[0];
      return row && (!row.expires_at || Date.parse(row.expires_at)>Date.now()) ? row.value : null;
    },
    async group(prefix) {
      const entries = [];
      for(let offset=0;;offset+=500) {
        const page = await call(table,'GET',{id:'like.'+prefix+'*',select:'id,value',order:'id.asc',limit:500,offset});
        entries.push(...page.map(row=>[row.id.slice(prefix.length),row.value]));
        if(page.length<500) return Object.fromEntries(entries);
      }
    },
    set(id,value,expires_at=null) {
      return call(table,'POST',{on_conflict:'id'},{id,value,expires_at},'resolution=merge-duplicates,return=minimal');
    },
    insertOnce(id,value) {return call(table,'POST',{on_conflict:'id'},{id,value},'resolution=ignore-duplicates,return=minimal');},
    remove(id) {return call(table,'DELETE',{id:'eq.'+id});},
    rpc(name,args) {return call('rpc/tua_pr03_'+name,'POST',{},args);}
  };
}
module.exports={store};
