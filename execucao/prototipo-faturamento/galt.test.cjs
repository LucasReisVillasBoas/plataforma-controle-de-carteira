'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { abrirNavegador } = require('./navegador.cjs');

const {createServer}=require('node:http');
const {randomUUID,randomBytes}=require('node:crypto');
const {handler}=require('./galt-web/lib/http.cjs');
const {repository}=require('./galt-web/lib/pedidos.cjs');

test('Central e Galt trocam instrução e retorno por HTTP e preservam a sessão após recarga', async t => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'tua-galt-'));
  const day = Number(new Intl.DateTimeFormat('pt-BR', {timeZone:'America/Sao_Paulo', day:'numeric'}).format(new Date()));
  fs.writeFileSync(path.join(data,'primeira-leitura.json'), JSON.stringify({total:1, items:[
    {id:1, stipulator_name:'Empresa de ensaio', number:'EXEMPLO-1', insurer_name:'Operadora de ensaio', due_day:day}
  ]}));
  const listener = net.createServer().listen(0,'127.0.0.1');
  await once(listener,'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const secrets={TUA_GALT_TOKEN:randomBytes(32).toString('hex'),TUA_CENTRAL_TOKEN:randomBytes(32).toString('hex'),
    TUA_SUPABASE_URL:'https://banco.example', TUA_SUPABASE_KEY:'somente-teste'};
  let row;
  const db=repository(secrets,async (url,options)=>{
    let rows=[];
    if(options.method==='POST'){
      if(row&&!row.resultado)return new Response(null,{status:409});
      row={id:randomUUID(),...JSON.parse(options.body),resultado:null};rows=[row];
    }else if(options.method==='PATCH'){
      if(row&&!row.resultado&&url.searchParams.get('id')==='eq.'+row.id){
        Object.assign(row,JSON.parse(options.body));rows=[row];
      }
    }else if(row&&(!url.searchParams.has('id')||url.searchParams.get('id')==='eq.'+row.id)&&(!url.searchParams.has('resultado')||!row.resultado))rows=[row];
    return Response.json(rows);
  });
  const requests=createServer((req,res)=>handler(req.url.startsWith('/api/galt'),()=>db,secrets)(req,res)).listen(0,'127.0.0.1');
  await once(requests,'listening');
  t.after(()=>new Promise(resolve=>requests.close(resolve)));
  const remote='http://127.0.0.1:'+requests.address().port;
  const preload=path.join(data,'redirect-test.cjs');
  fs.writeFileSync(preload,"const native=fetch; global.fetch=(url,init)=>native(String(url).replace('https://central.example',process.env.TEST_DEST),init);");
  const env = {...process.env, PR03_PORT:String(port), PR03_DATA:data,TUA_GALT_BASE_URL:'https://central.example',TUA_CENTRAL_TOKEN:secrets.TUA_CENTRAL_TOKEN,TEST_DEST:remote};
  const server = spawn(process.execPath, ['--require',preload,path.join(__dirname,'servidor.cjs')], {env, stdio:'pipe', windowsHide:true});
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const done = once(server,'exit');
      server.kill();
      await done;
    }
    fs.rmSync(data, {recursive:true, force:true});
  });
  const origin = 'http://127.0.0.1:'+port;
  await once(server.stdout,'data');
  assert.equal((await fetch(origin+'/api/galts/config')).status,401);
  const browser = await abrirNavegador();
  try {
    const page = await browser.newPage();
    await page.goto(origin+'/#conexao/galts');
    await page.locator('#code').fill('123456');
    await page.getByRole('button',{name:'Entrar'}).click();
    await page.getByRole('heading',{name:'Galts G4OS'}).waitFor();
    await page.reload();
    const config = page.locator('#cfg-galt');
    await config.filter({hasText:'https://central.example/'}).waitFor();
    await page.getByRole('button',{name:'Fila D−10'}).click();
    await page.getByRole('button',{name:'Abrir Empresa de ensaio'}).click();
    await page.getByRole('button',{name:'Preparar pedido para o Galt'}).click();
    const prompt = await page.locator('#pedido-texto').inputValue();
    const id = prompt.match(/[0-9a-f-]{36}/)[0];
    await page.reload();
    assert.equal(await page.locator('#pedido-texto').inputValue(),prompt);
    const duplicate = await page.evaluate(async () => (await (await fetch('/api/contract/M1/galt',{method:'POST'})).json()).pedido.id);
    assert.equal(duplicate,id);
    const headers={Authorization:'Bearer '+secrets.TUA_GALT_TOKEN,'Content-Type':'application/json'};
    const url=remote+'/api/galt?pedido='+id;
    assert.equal((await fetch(url)).status,401);
    assert.equal((await fetch(remote+'/api/pedidos?contrato=M1',{headers})).status,401);
    assert.equal((await (await fetch(remote+'/api/galt?teste=1',{headers})).json()).ok,true);
    const pending=await (await fetch(remote+'/api/galt',{headers})).json();
    assert.equal(pending.contexto.contrato,'EXEMPLO-1');
    assert.equal(pending.retorno.rota,'/api/galt?pedido='+id);
    const result={situacao:'localizado',perfil:'empresa',url_login:'https://example.org/login',
      usuario_cadastrado:'disponivel',senha_cadastrada:'disponivel',origem:'confirmacao_operador'};
    const post=payload=>fetch(url,{method:'POST',headers,body:JSON.stringify(payload)});
    assert.equal((await post({...result,senha:'teste'})).status,422);
    const receipt=await (await post(result)).json();
    assert.equal(receipt.pedido,id);
    assert.deepEqual(await (await post(result)).json(),receipt);
    assert.equal((await post({...result,perfil:'corretora'})).status,409);
    assert.equal((await (await fetch(remote+'/api/galt',{headers})).json()).pedido,null);
    await page.getByText('Cadastro localizado',{exact:true}).waitFor();
    await page.getByText('Confirmação do operador',{exact:true}).waitFor();
    await page.reload();
    await page.getByText('https://example.org/login',{exact:true}).waitFor();
  } finally {
    await browser.close();
  }
});
