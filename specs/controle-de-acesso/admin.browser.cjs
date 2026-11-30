// Browser -> actual Edge handlers -> isolated PostgreSQL/RLS. Auth and mail are fixtures.
const {chromium} = require('playwright');
const {PGlite} = require('@electric-sql/pglite');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {readdirSync,readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {carteiraHandler} = require('../../supabase/functions/tua-carteiras/handler.ts');
const {adminHandler} = require('../../supabase/functions/tua-admin/handler.ts');
const {accessContext} = require('../../supabase/functions/tua-access/handler.ts');
const ref = 'ppnlkjsoxhjrhutzivng';
const url = 'https://' + ref + '.supabase.co';
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5173';
assert.equal(new URL(base).hostname, '127.0.0.1');
const config = {url,anonKey:'fixture-public',serviceKey:'fixture-backend',redirectUrl:base+'/primeiro-acesso'};
const owner = '4f1c6493-5086-400e-a96c-bac275901451';
const people = [identity(owner,'owner@example.invalid'),identity(randomUUID(),'analista@example.invalid')];
const mails = [];
function identity(id,email) {
  const user = {id,email,email_confirmed_at:new Date().toISOString(),role:'authenticated',aud:'authenticated',app_metadata:{provider:'email'},user_metadata:{},created_at:new Date().toISOString()};
  const timestamp = Math.floor(Date.now()/1000);
  const claims = {sub:id,role:'authenticated',aud:'authenticated',exp:timestamp+3600,iat:timestamp,amr:[{method:'password',timestamp}]};
  const encode = x => Buffer.from(JSON.stringify(x)).toString('base64url');
  const token = [encode({alg:'HS256',typ:'JWT'}),encode(claims),'fixture'].join('.');
  return {user,claims,session:{user,access_token:token,refresh_token:'fixture-'+id,expires_in:3600,expires_at:timestamp+3600,token_type:'bearer'}};
}

async function run() {
  const db = await PGlite.create();
  const browser = await chromium.launch({headless:true,channel:process.env.TEST_BROWSER_CHANNEL});
  const migrations = resolve(__dirname,'../../supabase/migrations');
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; grant usage on schema auth to authenticated,service_role;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,raw_user_meta_data jsonb default '{}');`);
    for (const file of readdirSync(migrations).filter(f=>f.endsWith('.sql')).sort()) await db.exec(readFileSync(resolve(migrations,file),'utf8'));
    for (const p of people) await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[p.user.id,p.user.email]);
    await db.query("insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',$1,'owner','active')",[owner]);

    async function upstream(path,opts) {
      const endpoint = new URL(path);
      assert.equal(endpoint.origin,url);
      const authorization = opts.headers.authorization;
      const person = people.find(p=>authorization==='Bearer '+p.session.access_token);
      if (endpoint.pathname === '/auth/v1/user') return Response.json(person?.user ?? {},{status:person?200:401});
      if (['/auth/v1/invite','/auth/v1/otp'].includes(endpoint.pathname)) {
        mails.push({type:endpoint.pathname,recipient:JSON.parse(opts.body).email});
        return Response.json({});
      }
      const service = opts.headers.apikey===config.serviceKey;
      if (!service && !person) return Response.json({}, {status:401});
      try {
        const result = await db.transaction(async tx=>{
          await tx.exec(service?'set local role service_role':'set local role authenticated');
          if (person) await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[person.user.id,JSON.stringify(person.claims)]);
          if (endpoint.pathname==='/rest/v1/tua_memberships') {
            return (await tx.query("select management_role from public.tua_memberships where user_id=$1 and organization='tua' and status='active'",[person.user.id])).rows;
          }
          const name = endpoint.pathname.split('/').pop();
          assert(['tua_admin','tua_invites','tua_invite_delivery','tua_carteiras'].includes(name));
          assert.equal(service,name==='tua_invite_delivery');
          const body = JSON.parse(opts.body);
          const params = name==='tua_invite_delivery'?['p_action','p_id','p_generation','p_request_id','p_outcome']:['p_op','p_args'];
          const sql = 'select public.'+name+'('+params.map((key,i)=>key+' => $'+(i+1)).join(',')+') as data';
          const args = params.map(k=>k==='p_args'?JSON.stringify(body[k]):body[k]);
          return (await tx.query(sql,args)).rows[0].data;
        });
        return Response.json(result);
      } catch (error) {
        if (!/^PT\d{3}$/.test(error.code??'')) console.error('Fixture DB',endpoint.pathname,error.code,error.message);
        return Response.json({code:error.code,message:error.message},{status:400});
      }
    }
    const inviteSent = Promise.withResolvers();
    const deliverResponse = Promise.withResolvers();
    async function open(person, initialPath = '/') {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.route('https://**/*', async route=>{
        const request = route.request();
        const path = new URL(request.url());
        if (path.origin!==url) return route.abort();
        const headers = request.headers();
        const json = (body,status=200) => route.fulfill({status,json:body});
        if (path.pathname==='/auth/v1/token') return json(person.session);
        if (path.pathname==='/auth/v1/user') return json(person.user);
        if (path.pathname==='/functions/v1/tua-health') return json({},503);
        const req = new Request(request.url(),{method:request.method(),headers,body:request.postData()??undefined});
        let response;
        if (path.pathname.endsWith('/tua-access')) response = await accessContext(req,url,config.anonKey,upstream);
        else if (path.pathname.endsWith('/tua-admin')) response = await adminHandler(req,config,upstream);
        else if (path.pathname.endsWith('/tua-carteiras')) response = await carteiraHandler(req,config,upstream);
        else return route.abort();
        if (path.pathname.endsWith('/tua-admin') && request.postDataJSON()?.op === 'invite.create') {
          inviteSent.resolve();
          await deliverResponse.promise;
        }
        await route.fulfill({status:response.status,body:await response.text(),contentType:'application/json'});
      });
      await page.goto(base+initialPath);
      await page.getByLabel('E-mail',{exact:true}).fill(person.user.email);
      await page.getByLabel('Senha',{exact:true}).fill('synthetic-browser-password');
      await page.getByRole('button',{name:'Entrar',exact:true}).click();
      await page.waitForURL(url => url.pathname === '/plataforma');
      return page;
    }
    const master = await open(people[0], '/plataforma?secao=perfis');
    await master.getByRole('tab',{name:'Perfis',selected:true}).waitFor();
    const member = await open(people[1]);
    await member.getByRole('heading',{name:'Acesso não liberado'}).waitFor();
    await master.getByRole('navigation',{name:'Seções da plataforma'}).getByRole('link',{name:'Configurações',exact:true}).click();
    await master.getByRole('link',{name:'Equipes e observações'}).click();
    for (const [index,label] of ['Carteira A','Carteira B','Carteira C'].entries()) {
      await master.getByRole('button',{name:'Criar carteira'}).click();
      await master.getByLabel('Nome da carteira').fill(label);
      await master.getByRole('button',{name:'Salvar carteira'}).click();
      await master.getByText('Carteiras cadastradas ('+(index+1)+')',{exact:true}).waitFor();
    }
    await db.exec("update public.tua_portfolios set notes='conteúdo restrito de teste' where id=(select id from tua_private.scopes where name='Carteira B')");
    const scope = (await db.query("select id from tua_private.scopes where name='Carteira A'")).rows[0].id;
    await db.query("insert into tua_private.direct_grants select $1,$2,code from tua_private.actions", [owner,scope]);
    await master.getByRole('link',{name:'Carteiras',exact:true}).click();
    await master.getByRole('tab',{name:'Importação',exact:true}).click();
    await master.getByLabel('Equipe da carteira').selectOption(scope);
    await master.getByLabel('Arquivo de unidades').setInputFiles({
      name:'piloto.csv',mimeType:'text/csv',
      buffer:Buffer.from('cnpj;company;insurer;branch;number;subsidiary;ownerId;contractStatus\n00000000000001;Empresa de teste;Seguradora teste;Saúde;DEMO01;Matriz;'+owner+';active')
    });
    await master.getByRole('button',{name:'Conferir importação'}).click();
    await master.getByRole('button',{name:'Confirmar importação'}).click();
    await master.getByText('Unidades importadas.',{exact:true}).waitFor();
    await master.getByRole('tab',{name:'Carteiras da equipe',exact:true}).click();
    await master.getByText('Empresa de teste',{exact:false}).first().waitFor();
    await master.getByRole('tab',{name:'Solicitações',exact:true}).click();
    const unitId=(await db.query("select id from tua_private.carteira_units where number='DEMO01'")).rows[0].id;
    await master.getByLabel('Contrato ou fatura').selectOption(unitId);
    await master.getByLabel('Motivo e destino sugerido').fill('Avaliar cobertura');
    await master.getByRole('button',{name:'Enviar solicitação',exact:true}).click();
    await master.getByText('Avaliar cobertura',{exact:true}).waitFor();
    await require('../../src/features/carteiras/carteiras.browser.cjs').checkCarteirasBrowser({master,db,scope,owner});
    await master.setViewportSize({width:375,height:800});
    assert(await master.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    await master.setViewportSize({width:1280,height:800});
    const sidebar = master.getByRole('navigation',{name:'Seções da plataforma'});
    assert.deepEqual(await sidebar.getByRole('link').allTextContents(),['Carteiras','Configurações']);
    await sidebar.getByRole('link',{name:'Configurações'}).click();
    await master.getByRole('link',{name:'Acessos',exact:true}).click();
    const tabs = master.getByRole('tablist',{name:'Acessos'});
    assert.deepEqual(await tabs.getByRole('tab').allTextContents(),['Usuários','Convites','Perfis','Histórico','Meu acesso']);
    await tabs.getByRole('tab',{name:'Usuários'}).focus();
    await master.keyboard.press('ArrowRight');
    await master.getByRole('tab',{name:'Convites',selected:true}).waitFor();
    await master.goBack();
    await master.getByRole('tab',{name:'Usuários',selected:true}).waitFor();
    await master.goto(base+'/plataforma?secao=perfis');
    await master.getByRole('tab',{name:'Perfis',selected:true}).waitFor();
    assert.equal(new URL(master.url()).searchParams.get('grupo'),'acessos');
    await master.setViewportSize({width:375,height:760});
    assert(await master.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    await master.setViewportSize({width:1280,height:800});
    await master.getByRole('button',{name:'Criar perfil'}).click();
    await master.getByLabel('Nome do perfil').fill('Consulta');
    await master.getByLabel('Visualizar',{exact:true}).check();
    await master.getByRole('button',{name:'Revisar impacto'}).click();
    await master.getByRole('button',{name:'Salvar perfil'}).click();
    await master.getByRole('button',{name:'Editar perfil Consulta'}).waitFor();
    await master.getByRole('tab',{name:'Usuários',exact:true}).click();
    await master.getByRole('button',{name:'Adicionar usuário',exact:true}).click();
    await master.waitForFunction(()=>document.activeElement?.getAttribute('type')==='email');
    await master.getByLabel('E-mail do convidado').fill(people[1].user.email);
    await master.getByRole('combobox',{name:/^Carteira/}).selectOption({label:'Carteira A'});
    await master.getByLabel('Perfil ou ação').selectOption({label:'Consulta'});
    await master.getByRole('button',{name:'Incluir permissão'}).click();
    await master.getByRole('combobox',{name:/^Carteira/}).selectOption({label:'Carteira B'});
    await master.getByLabel('Perfil ou ação').selectOption('edit');
    await master.getByRole('button',{name:'Incluir permissão'}).click();
    await master.getByRole('button',{name:'Revisar convite'}).click();
    await master.getByRole('button',{name:'Enviar convite'}).click();
    await inviteSent.promise;
    await sidebar.getByRole('link',{name:'Carteiras'}).click();
    const reply = master.waitForResponse(response => response.url().endsWith('/tua-admin') && response.request().postDataJSON()?.op==='invite.create');
    deliverResponse.resolve();
    await reply;
    await master.getByRole('heading',{name:'Carteiras',exact:true}).waitFor();
    await master.goto(base+'/plataforma?secao=convites');
    await master.locator('article .adm-tag').filter({hasText:/^Enviado$/}).waitFor();
    assert.deepEqual(mails,[{type:'/auth/v1/otp',recipient:people[1].user.email}]);
    await member.reload();
    await member.getByRole('button',{name:/Aceitar convite/i}).first().click();
    await member.getByRole('link',{name:'Configurações',exact:true}).waitFor();
    await member.goto(base+'/plataforma?secao=usuarios');
    await member.getByRole('tab',{name:'Meu acesso',selected:true}).waitFor();
    assert.equal(new URL(member.url()).searchParams.get('aba'),'meu-acesso');
    assert.equal(await member.getByRole('tab',{name:'Usuários',exact:true}).count(),0);
    await member.getByRole('link',{name:'Carteiras',exact:true}).click();
    await member.getByRole('tab',{name:'Minha carteira',exact:true}).waitFor();
    assert.equal(await member.getByRole('tab',{name:'Governança',exact:true}).count(),0);
    await member.getByRole('navigation',{name:'Seções da plataforma'}).getByRole('link',{name:'Configurações',exact:true}).click();
    await member.getByRole('link',{name:'Equipes e observações'}).click();
    await member.getByRole('heading',{name:'Carteira A',exact:true}).waitFor();
    assert.equal(await member.getByRole('heading',{name:'Carteira C',exact:true}).count(),0);
    assert.equal(await member.getByRole('button',{name:'Editar observações'}).count(),0);
    await member.getByRole('button',{name:'Substituir observações'}).click();
    assert.equal(await member.getByRole('textbox',{name:'Observações de Carteira B'}).inputValue(),'');
    assert(!await member.getByText('conteúdo restrito de teste').count());
    await member.getByRole('textbox',{name:'Observações de Carteira B'}).fill('Nova observação');
    await member.getByRole('checkbox',{name:/Confirmo a substituição/}).check();
    await member.getByRole('button',{name:'Confirmar substituição'}).click();
    await member.getByText('Observações substituídas.').waitFor();
    assert.equal((await db.query("select p.notes from public.tua_portfolios p join tua_private.scopes s using(id) where s.name='Carteira B'")).rows[0].notes,'Nova observação');
    await master.getByRole('tab',{name:'Usuários',exact:true}).click();
    await master.getByLabel('Buscar usuários').fill(people[1].user.email);
    await master.getByRole('button',{name:'Abrir ficha de '+people[1].user.email}).click();
    const snapshot = await db.query("select status from public.tua_memberships where user_id=$1",[people[1].user.id]);
    assert.equal(snapshot.rows[0].status,'active');
    await master.getByRole('button',{name:'Suspender acesso'}).click();
    await master.getByRole('button',{name:'Confirmar',exact:true}).click();
    await master.getByRole('button',{name:'Reativar acesso'}).waitFor();
    await member.evaluate(()=>window.dispatchEvent(new Event('online')));
    await member.getByRole('heading',{name:'Acesso não liberado'}).waitFor();
    assert.equal(await member.getByRole('tab',{name:'Meu acesso',exact:true}).count(),0);
    console.log('OK: duas sessões, bloqueio inicial, diretório, entrega simulada, aceite, vínculo persistido, menu restrito e suspensão de sessão aberta.');
  } finally {await browser.close();await db.close();}
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
