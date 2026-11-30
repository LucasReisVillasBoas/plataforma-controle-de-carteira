const {test} = require('node:test');
const assert = require('node:assert/strict');
const {adminHandler} = require('../../supabase/functions/tua-admin/handler.ts');
const url = 'https://ppnlkjsoxhjrhutzivng.supabase.co';
const config = {url,anonKey:'public-fixture',serviceKey:'service-fixture'};
const uid = 'aaaaaaaa-bbbb-4ccc-8ddd-000000000002';
function request(op='me',token='fixture-session') {
  return new Request('http://localhost/functions/v1/tua-admin',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({op,args:{}})});
}
test('Sessão verificada precede a RPC e o bearer do usuário chega ao PostgreSQL', async ()=>{
  const paths = [];
  const send = async(path,opts)=>{
    assert.equal(opts.headers.apikey,config.anonKey);
    assert.equal(opts.headers.authorization,'Bearer fixture-session');
    paths.push(new URL(path).pathname);
    if (paths.length===1) return Response.json({id:uid});
    assert.deepEqual(JSON.parse(opts.body),{p_op:'me',p_args:{}});
    return Response.json({id:uid});
  };
  const response = await adminHandler(request(),config,send);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{data:{id:uid}});
  assert.deepEqual(paths,['/auth/v1/user','/rest/v1/rpc/tua_admin']);
});
test('Entrada inválida, destino incorreto, chaves da aplicação e carga excessiva falham antes do transporte', async ()=>{
  const send = ()=>assert.fail('Não deve chamar a rede');
  for (const [input,conf,status] of [
    [request('wrong'),config,422],[request('me',config.serviceKey),config,401],
    [request('me',config.anonKey),config,401],[request(),{...config,url:'https://other.invalid'},503],
    [new Request('http://localhost',{method:'GET'}),config,405],
    [new Request('http://localhost',{method:'OPTIONS'}),config,204],
    [new Request('http://localhost',{method:'POST',headers:{authorization:'Bearer x','content-type':'application/json'},body:'a'.repeat(65537)}),config,413],
  ]) assert.equal((await adminHandler(input,conf,send)).status,status);
});
test('Identidade anônima ou inválida é recusada, falha de RPC preserva estado HTTP sem vazar dados do provedor', async()=>{
  for (const identity of [{id:uid,is_anonymous:true},{id:'malformed'}]) {
    assert.equal((await adminHandler(request(),config,()=>Response.json(identity))).status,401);
  }
  for (const status of [403,409,422,429]) {
    const result=await adminHandler(request(),config,async path=>path.endsWith('/user')?Response.json({id:uid}):Response.json({code:'PT'+status,message:'arbitrary confidential detail: x'},{status:400}));
    assert.equal(result.status,status);
    assert.deepEqual(await result.json(),{error:'operation_failed'});
  }
});
