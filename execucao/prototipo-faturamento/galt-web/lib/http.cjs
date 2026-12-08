'use strict';
const {createHash,timingSafeEqual}=require('node:crypto');
const {repository,failure}=require('./pedidos.cjs');
const {statuses,profiles,availability}=require('./resultado.cjs');
const contractId=/^M\d{1,18}$/;
const uuid=/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
const bodyFields=['empresa','subestipulante','operadora','contrato','produto'];
const digest=value=>createHash('sha256').update(value).digest();
function authenticate(req,env,agent) {
  const {TUA_GALT_TOKEN:galt,TUA_CENTRAL_TOKEN:central}=env;
  if(!galt||!central||Math.min(galt.length,central.length)<32||central===galt)throw Error('Configure as credenciais.');
  const token=agent?galt:central;
  if(!timingSafeEqual(digest(req.headers.authorization||''),digest('Bearer '+token)))throw failure(401,'Credencial inválida.');
}
async function body(req) {
  if(!(req.headers['content-type']||'').toLowerCase().startsWith('application/json'))throw failure(415,'Use application/json.');
  let input=req.body;
  if(input===undefined){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>6000)throw failure(413,'Conteúdo excedido.');chunks.push(chunk);}input=Buffer.concat(chunks).toString();}
  if(Buffer.byteLength(typeof input==='string'?input:JSON.stringify(input))>6000)throw failure(413,'Conteúdo excedido.');
  try {const obj=typeof input==='string'?JSON.parse(input):input;if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error();return obj;}catch{throw failure(400,'JSON inválido.');}
}
function task(row){
  if(!row)return {pedido:null};
  return {pedido:row.id,contexto:row.contexto,resultado:row.resultado,
    instrucao:'Confira nas fontes autorizadas da Tua a correspondência entre empresa, contrato, operadora e produto deste pedido. Devolva o endereço público de login confirmado, perfil e disponibilidade dos campos. Quando faltar evidência, registre fonte_indisponivel e sem_evidencia. Preserve os valores de acesso na origem.',
    retorno:{metodo:'POST',rota:'/api/galt?pedido='+row.id,campos:{situacao:statuses,perfil:profiles,url_login:'HTTPS pública confirmada ou texto vazio',usuario_cadastrado:availability,senha_cadastrada:availability,origem:['conexao_moltrio','confirmacao_operador','sem_evidencia']}}};
}
function handler(agent,open=repository,env=process.env) {
  return async (req,res)=>{
    function send(status,data){res.statusCode=status;res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(data));}
    try {
      authenticate(req,env,agent);
      const query=new URL(req.url,'https://central.invalid').searchParams;
      if(req.method!=='GET'&&req.method!=='POST')throw failure(405,'Método indisponível.');
      const repo=open(env);
      if(agent){
        const id=query.get('pedido');
        if(req.method==='GET'&&query.get('teste')==='1'){await repo.next();return send(200,{ok:true,servico:'Faturamento Tua'});}
        if(req.method==='GET'&&id===null)return send(200,task(await repo.next()));
        if(!uuid.test(id))throw failure(400,'Identificador de pedido inválido.');
        if(req.method==='POST'){
          const input=await body(req);
          if('pedido' in input)throw failure(422,'Informe o pedido somente na rota.');
          return send(200,await repo.complete(id,input));
        }
        const row=await repo.read(id);
        if(!row)throw failure(404,'Pedido não encontrado.');
        return send(200,task(row));
      }
      const id=query.get('contrato');
      if(!contractId.test(id))throw failure(400,'Contrato inválido.');
      if(req.method==='GET')return send(200,{pedido:await repo.latest(id)});
      const context=await body(req);
      if(Object.keys(context).length!==bodyFields.length||bodyFields.some(k=>typeof context[k]!=='string'||context[k].length>512)||!context.contrato.trim())throw failure(422,'Contexto de contrato inválido.');
      return send(200,{pedido:await repo.submit(id,context)});
    }catch(err){send(err.status||503,{error:err.status?err.message:'Serviço de pedidos indisponível.'});}
  };
}
module.exports={handler};
