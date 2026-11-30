const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { carteiraHandler } = require('../../supabase/functions/tua-carteiras/handler.ts');

const config = {url:'https://ppnlkjsoxhjrhutzivng.supabase.co', anonKey:'fixture-public'};
function request(op='workspace', args={}, token='session') {
  return new Request('http://localhost/functions/v1/tua-carteiras',{
    method:'POST', headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:JSON.stringify({op,args}),
  });
}
test('Edge de carteiras valida identidade e chama a RPC exclusivamente com a sessão do usuário', async () => {
  const visited = [];
  const response = await carteiraHandler(request(),config,async (uri,init) => {
    const path = new URL(uri).pathname;
    visited.push(path);
    assert.equal(init.headers.authorization,'Bearer session');
    assert.equal(init.headers.apikey,config.anonKey);
    if (path==='/auth/v1/user') return Response.json({id:randomUUID()});
    assert.deepEqual(JSON.parse(init.body),{p_op:'workspace',p_args:{}});
    return Response.json({units:[],invoices:[]});
  });
  assert.equal(response.status,200);
  assert.deepEqual(visited,['/auth/v1/user','/rest/v1/rpc/tua_carteiras']);
  assert.deepEqual(await response.json(),{data:{units:[],invoices:[]}});
});
test('A Edge recusa carga excessiva, identidade anônima e operação fora do módulo', async () => {
  const offline = () => assert.fail('Consulta externa inesperada');
  const invalid = [
    [request('user.grants'),config,422], [request('workspace',[]),config,422],
    [request('workspace',{x:'x'.repeat(1024*1024)}),config,413],
    [request('workspace',{},config.anonKey),config,401],
    [request(),{...config,url:'https://another.invalid'},503],
  ];
  for(const [input,cfg,status] of invalid) assert.equal((await carteiraHandler(input,cfg,offline)).status,status);
  assert.equal((await carteiraHandler(request(),config,async uri=>{
    assert.equal(new URL(uri).pathname,'/auth/v1/user');
    return Response.json({id:randomUUID(),is_anonymous:true});
  })).status,401);
  for(const status of [403,409,422]) {
    const result=await carteiraHandler(request(),config,async uri=>uri.endsWith('/user')?
      Response.json({id:randomUUID()}):Response.json({code:'PT'+status,message:'fixture-internal'},{status:400}));
    assert.equal(result.status,status);
    assert.deepEqual(await result.json(),{error:'operation_failed'});
  }
});
