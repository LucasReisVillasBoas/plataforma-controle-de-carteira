import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import handler from '../../api/galt.js';

test('Galt valida credencial, escopo e forma do resultado antes de encaminhar',async t=>{
 const token=randomBytes(32).toString('hex'),scope=randomUUID(),id=randomUUID(),lease=randomUUID();
 for(const [key,value] of Object.entries({GALT_CADASTRO_TOKEN:token,GALT_CADASTRO_SCOPE:scope,TUA_SUPABASE_URL:'https://example.invalid',TUA_SUPABASE_KEY:'somente-teste'})){
   const original=process.env[key];process.env[key]=value;t.after(()=>{if(original===undefined)delete process.env[key];else process.env[key]=original;});
 }
 const sent=[];
 t.mock.method(globalThis,'fetch',async(_url,options)=>{sent.push(JSON.parse(options.body));return Response.json({pedido:id});});
 async function call(method,url,credential,body){
   const res={setHeader(){},status(code){this.code=code;return this;},json(data){this.data=data;return this;}};
   await handler({method,url,headers:{authorization:'Bearer '+credential},body},res);return res;
 }
 assert.equal((await call('GET','/?teste=1','errado')).code,401);
 const reply=await call('POST','/?acao=reservar',token,{});
 assert.equal(reply.code,200);assert.equal(sent[0].team,scope);assert.equal(sent[0].specialist,'cadastro');
 assert.ok(reply.data.campos.origem.includes('sem_evidencia'));
 const resultado={situacao:'fonte_indisponivel',perfil:'nao_informado',url_login:'',usuario_cadastrado:'nao_verificado',senha_cadastrada:'nao_verificado',origem:'sem_evidencia'};
 assert.equal((await call('POST','/?pedido='+id,token,{reserva:lease,resultado:{...resultado,senha:'exemplo'}})).code,422);
 assert.equal(sent.length,1);
 assert.equal((await call('POST','/?pedido='+id,token,{reserva:lease,resultado})).code,200);assert.equal(sent[1].reservation,lease);
});
