'use strict';
const app=document.getElementById('app'), overlay=document.getElementById('overlay');
const icons={grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',layers:'m12 3 9 5-9 5-9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',lock:'M6 10h12v11H6z M8 10V7a4 4 0 0 1 8 0v3',arrow:'M4 12h15m-6-6 6 6-6 6',next:'m9 5 7 7-7 7',back:'m15 5-7 7 7 7',calendar:'M4 6h16v15H4z M8 3v6m8-6v6M4 11h16',refresh:'M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5',search:'M15.5 15.5l5 5 M18 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2',alert:'m12 3 10 17H2z M12 9v4m0 3v1',link:'m10 13 4-4 M7 9l-2 2a4 4 0 0 0 6 6l2-2m-2-8 2-2a4 4 0 0 1 6 6l-2 2',logout:'M9 4H4v16h5 M9 12h12m-5-5 5 5-5 5',close:'m6 6 12 12M18 6 6 18',file:'M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8m-8 4h6',check:'m4 12 5 5L20 6',brief:'M3 8h18v12H3z M8 8V5h8v3 M3 12l9 3 9-3'};
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[k]||icons.grid}"/></svg>`;
const e=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const fmt=d=>d?String(d).slice(0,10).split('-').reverse().join('/'):'—';
const short=d=>d?fmt(d).slice(0,5):'—';
const money=n=>(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const stamp=s=>s?new Date(s).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}):'Sem leitura';
const brand='<span class="brand">tua<i>.</i><small>seguros</small></span>';
const pill=(t,cl='')=>`<span class="pill ${cl}">${e(t)}</span>`;
let source=localStorage.getItem('tua-fonte')==='demo'?'demo':'real', data=null, view='fila', page=0, term='', insurer='', filter='', selected=null, busy=false;
const docNames={boleto:'Boleto ilustrativo',anterior:'Demonstrativo · nov/2026',atual:'Demonstrativo · dez/2026'};
let poll=null, msgTimer=null;
let galtTimer=null;
const papelGalt='Use a conexão Central de Faturamento Tua. Ao receber um identificador, faça GET /api/galt?pedido=<identificador>. Quando eu pedir o próximo pendente, faça GET /api/galt. Se pedido for null, a fila está vazia. Se já houver resultado, informe que foi concluído. Senão, leia a instrução e o contexto do pedido, consulte a conexão autorizada da Moltrio e registre o JSON no método e na rota de retorno indicados. Guarde os valores de usuário e senha na origem.';
const falaTeste='Na conexão Central de Faturamento Tua, faça GET /api/galt?teste=1. Confirme que recebeu ok e o nome Faturamento Tua.';
function copiar(texto){return navigator.clipboard.writeText(texto);}
function mostrarPedido(row,pedido){
 clearTimeout(galtTimer);
 const box=document.getElementById('galt-pedido');
 if(!box||selected!==row.id)return;
 const labels={localizado:'Cadastro localizado',cadastro_incompleto:'Cadastro incompleto',ambiguo:'Mais de um cadastro possível',fonte_indisponivel:'Dados indisponíveis na fonte',disponivel:'Disponível',ausente:'Ausente',nao_verificado:'A conferir',nao_informado:'A conferir',empresa:'Empresa',corretora:'Corretora',todos:'Todos',conexao_moltrio:'Conexão Moltrio',confirmacao_operador:'Confirmação do operador',sem_evidencia:'Sem evidência'};
 const r=pedido?.resultado, endpoint='/api/contract/'+row.id+'/galt';
 const pedidoTexto=pedido?'Consulte o pedido '+pedido.id+' pela API Central de Faturamento Tua e execute a instrução devolvida.':'';
 box.innerHTML='<h3>Consulta ao Galt da Tua</h3><p>'+e(r?labels[r.situacao]:pedido?'Pedido na fila · aguardando retorno do Galt.':'Prepare a consulta deste contrato no G4OS.')+'</p>'+
 (r?'<dl><dt>Portal de login</dt><dd>'+e(r.url_login||'A conferir')+'</dd><dt>Perfil</dt><dd>'+e(labels[r.perfil])+'</dd><dt>Usuário cadastrado</dt><dd>'+e(labels[r.usuario_cadastrado])+'</dd><dt>Senha cadastrada</dt><dd>'+e(labels[r.senha_cadastrada])+'</dd><dt>Origem da informação</dt><dd>'+e(labels[r.origem])+'</dd><dt>Retorno</dt><dd>'+e(stamp(pedido.concluido))+'</dd></dl>':'')+
 (pedido&&!r?'<label class="label" for="pedido-texto">Mensagem para a conversa do Galt</label><textarea id="pedido-texto" readonly>'+e(pedidoTexto)+'</textarea>':'')+
 '<div class="galt-actions"></div>';
 const actions=box.querySelector('.galt-actions');
 function button(text,fn){const btn=document.createElement('button');btn.className='btn';btn.textContent=text;actions.append(btn);btn.onclick=async()=>{btn.disabled=true;try{await fn();}catch(err){toast(err.message);}finally{btn.disabled=false;}};}
 if(!pedido||r)button(r?'Solicitar nova consulta':'Preparar pedido para o Galt',async()=>{const answer=await post(endpoint);mostrarPedido(row,answer.pedido);});
 if(pedido&&!r){
   button('Copiar pedido',async()=>{await copiar(pedidoTexto);toast('Pedido copiado.');});
   const check=async()=>{if(selected!==row.id)return;try{const answer=await api(endpoint);if(selected!==row.id)return;if(answer.pedido?.resultado){mostrarPedido(row,answer.pedido);return;}}catch{}if(selected===row.id)galtTimer=setTimeout(check,3000);};
   galtTimer=setTimeout(check,3000);
 }
 button('Como configurar o Galt',()=>{closeDetail();irConexao();});
}
function toast(message){const t=document.getElementById('toast');t.textContent=message;clearTimeout(msgTimer);msgTimer=setTimeout(()=>{t.textContent='';},5000);}
async function api(path,opts={}){
 const res=await fetch(path,opts);const json=await res.json();
 if(!res.ok){
  if(res.status===401&&path!=='/api/login')login();
  const reference=res.headers.get('x-tua-request-id');
  const message=json.error||'Falha ao consultar a operação.';
  throw Error(reference?message+' Referência: '+reference:message);
 }
 return json;
}
function post(path,body={}){return api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});}
function login(){
 clearTimeout(poll);selected=null;overlay.innerHTML='';
 app.innerHTML=`<div class="login"><section class="login-story">${brand}<div class="login-title"><h1>Central de<br>faturamento.</h1><p>Acompanhe os vencimentos da carteira e confira as cobranças de cada empresa.</p></div><div class="preview"><div class="preview-head"><b>Fila de vencimentos</b><small>Exemplo</small></div><div class="preview-list"><div><b>Aurora Design</b><span>Amil · 10 dez</span></div><div><b>Casa Maré</b><span>SulAmérica · 17 dez</span></div></div></div></section><section class="login-panel"><form class="login-card" id="login"><div class="symbol">${icon('lock')}</div><h2>Acessar a central</h2><p>Informe o código de acesso do protótipo.</p><label for="code">Código de acesso</label><input id="code" type="password" inputmode="numeric" minlength="6" maxlength="6" required autocomplete="off" placeholder="••••••"><button class="btn primary" type="submit">Entrar ${icon('arrow')}</button><div class="error" role="alert" id="error"></div></form></section></div>`;
 document.getElementById('login').onsubmit=async ev=>{ev.preventDefault();const btn=ev.target.querySelector('button');btn.disabled=true;try{await post('/api/login',{code:document.getElementById('code').value});await openApp();}catch(err){const box=document.getElementById('error');if(box)box.textContent=err.message;}finally{btn.disabled=false;}};
}
async function openApp(){
 data=await api('/api/queue?source='+source);view=location.hash==='#conexao/galts'?'integracoes':'fila';render();
 const m=location.hash.match(/^#contrato\/([DM]\d+)(?:\?(.*))?$/);
 if(m){const params=new URLSearchParams(m[2]||'');await openDetail(m[1],params.get('dia'),params.get('competencia'));}
}
const statePill=r=>pill(r.state,{'A coletar':'','A conferir':'','Para conferência':'blue','Revisado':'ok','Coleta parcial':'warn'}[r.state]);
function render(){
 const demo=source==='demo';
 app.innerHTML=`<div class="shell"><aside class="side">${brand}<nav><button data-view="fila" class="${view==='fila'?'active':''}">${icon('layers')} Fila D−10</button><button data-view="integracoes" class="${view==='integracoes'?'active':''}">${icon('link')} Conexão</button></nav><div class="side-foot"><button id="logout">${icon('logout')}<span>Sair da central</span></button></div></aside><section class="main"><header class="topbar"><span class="crumb">Operação <span class="dotsep">/</span> <b>Faturamento</b></span><div class="rowflex"><span class="date">${icon('calendar')} ${fmt(data.base)}</span><span class="avatar" title="Operação local">OP</span></div></header><div class="workspace"><div class="headgrid"><div><div class="eyebrow">Faturamento de benefícios</div><h1 class="page-title">${view==='fila'?'Fila de vencimentos' :'Conexão'}</h1><p class="subtitle">${view==='fila'?'Cobranças com vencimento entre '+fmt(data.base)+' e '+fmt(data.last)+'.':'Configure o especialista de faturamento e teste a conexão com a Central.'}</p></div>${view==='fila'?`<div class="switcher" aria-label="Fonte da carteira"><button data-source="real" class="${demo?'':'on'}">Moltrio</button><button data-source="demo" class="${demo?'on':''}">Demonstração</button></div>`:''}</div><div id="content"></div></div></section></div>`;
 document.getElementById('logout').onclick=async()=>{await post('/api/logout');history.replaceState(null,'',location.pathname);login();};
 app.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{view=b.dataset.view;history.replaceState(null,'',view==='integracoes'?'#conexao/galts':location.pathname);render();});
 app.querySelectorAll('[data-source]').forEach(b=>b.onclick=()=>setSource(b.dataset.source));
 view==='fila'?queue():integrations();
 if(data.syncing&&!poll){poll=setTimeout(checkSync,1800);}
}
async function checkSync(){poll=null;try{const state=await api('/api/queue?source='+source);data=state;if(!selected)render();else if(data.syncing)poll=setTimeout(checkSync,1800);if(!data.syncing)toast(data.attempt?.status==='ok'?'Carteira atualizada.':'A atualização falhou. A última leitura foi preservada.');}catch(err){toast(err.message);}}
async function setSource(s){source=s;localStorage.setItem('tua-fonte',s);term='';insurer='';filter='';page=0;try{data=await api('/api/queue?source='+s);view='fila';render();}catch(err){toast(err.message);}}
async function sync(){try{await post('/api/sync');data.syncing=true;render();}catch(err){toast(err.message);}}
function metric(title,value,unit,ic,featured=false){return `<div class="metric ${featured?'feature':''}"><div class="metric-top">${title}${icon(ic)}</div><strong>${value.toLocaleString('pt-BR')}</strong><small>${unit}</small></div>`;}
function queue(){
 const demo=source==='demo', scheduled=data.rows.filter(r=>r.due), dueToday=scheduled.filter(r=>r.deadline===data.base);
 document.getElementById('content').innerHTML=`<div class="metrics">${metric('Na janela D−10',scheduled.length,'cobranças candidatas','calendar',true)}${metric('Prazo de envio hoje',dueToday.length,'antes de conferir a entrega','clock')}${metric('Sem dia cadastrado',data.missing,'contratos para revisar','alert')}</div><div class="card"><div class="cardhead"><h2>Carteira de cobrança</h2>${demo?pill('Dados fictícios','blue'):`<button id="sync" class="btn" ${data.syncing?'disabled':''}>${icon('refresh')} ${data.syncing?'Atualizando…':'Atualizar'}</button>`}</div><div class="filters"><label class="inputwrap">${icon('search')}<input aria-label="Buscar empresa ou contrato" id="search" placeholder="Buscar empresa ou contrato" value="${e(term)}"></label><select id="insurer" aria-label="Operadora"><option value="">Todas as operadoras</option>${[...new Set(data.rows.map(r=>r.insurer))].sort().map(x=>`<option ${x===insurer?'selected':''}>${e(x)}</option>`).join('')}</select><select id="filter" aria-label="Filtro de vencimento">${[['','Na janela'],['missing','Sem vencimento'],['confirmed','Data confirmada'],['today','Envio previsto hoje'],['all','Todos na fila']].map(([v,t])=>`<option value="${v}" ${filter===v?'selected':''}>${t}</option>`).join('')}</select></div><div id="table"></div></div><p class="syncmeta">${demo?'Cenário de 07/12/2026 · Portal local de demonstração. Abra Aurora Design para experimentar a coleta e o de-para.':`Moltrio · ${data.total.toLocaleString('pt-BR')} contratos na última carga · ${stamp(data.at)}. Datas recorrentes são previsões. Entrega ao RH a conferir.`}</p>${!demo&&data.attempt?.status==='error'?'<div class="notice">A última atualização falhou. Os dados exibidos são da última carga completa.</div>':''}`;
 const s=document.getElementById('sync');if(s)s.onclick=sync;
 document.getElementById('search').oninput=ev=>{term=ev.target.value;page=0;table();};
 document.getElementById('insurer').onchange=ev=>{insurer=ev.target.value;page=0;table();};
 document.getElementById('filter').onchange=ev=>{filter=ev.target.value;page=0;table();};table();
}
const fold=x=>String(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function table(){
 const list=data.rows.filter(r=>(!term||fold([r.company,r.sub,r.contract].join(' ')).includes(fold(term)))&&(!insurer||r.insurer===insurer)&&(filter==='all'||(filter==='missing'?!r.due:filter==='confirmed'?r.due&&r.exact:filter==='today'?r.deadline===data.base:!!r.due)));
 const pages=Math.max(1,Math.ceil(list.length/12));page=Math.min(page,pages-1);const slice=list.slice(page*12,page*12+12);
 document.getElementById('table').innerHTML=`<div class="scroll"><table class="queue"><thead><tr>${['Empresa / contrato','Operadora','Vencimento','Envio ao RH','Situação',''].map(k=>`<th>${k}</th>`).join('')}</tr></thead><tbody>${slice.map((r,i)=>`<tr data-id="${e(r.id)}"><td><div class="entity"><span class="monogram tone${i%4}">${e(r.company.split(/\s+/).filter(Boolean).slice(0,2).map(s=>s[0]).join('').toUpperCase())}</span><div><b>${e(r.company)}</b><span class="sub">${e(r.contract)}${r.sub?' · '+e(r.sub):''}</span></div></div></td><td>${e(r.insurer)}</td><td><b>${short(r.due)}</b><span class="sub">${r.due?r.exact?'Confirmado':'Previsto':'A conferir'}</span></td><td>${short(r.deadline)}${r.deadline===data.base?' · hoje':''}</td><td>${statePill(r)}</td><td><button class="iconbtn" aria-label="Abrir ${e(r.company)}">${icon('next')}</button></td></tr>`).join('')}</tbody></table></div>${!slice.length?'<div class="empty">Nenhum contrato para esse filtro.</div>':''}<div class="foot"><span>${list.length?`${12*page+1}–${Math.min(list.length,12*(page+1))} de ${list.length}`:'0 resultados'}</span><div class="rowflex"><button id="prev" class="iconbtn" aria-label="Página anterior" ${page===0?'disabled':''}>${icon('back')}</button><span>${page+1} / ${pages}</span><button id="next" class="iconbtn" aria-label="Próxima página" ${page+1===pages?'disabled':''}>${icon('next')}</button></div></div>`;
 document.getElementById('prev').onclick=()=>{page--;table();};document.getElementById('next').onclick=()=>{page++;table();};
 document.querySelectorAll('tr[data-id]').forEach((tr,i)=>tr.onclick=()=>openDetail(tr.dataset.id,slice[i].due,slice[i].period));
}
function irConexao(){view='integracoes';history.replaceState(null,'','#conexao/galts');render();}
async function carregarPedido(row,configured){
 const box=document.getElementById('galt-pedido');
 if(!box)return;
 if(!configured){
   box.innerHTML='<h3>Consulta ao Galt da Tua</h3><p>A integração aguarda a URL da API e a credencial da Central no backend.</p><button class="btn">Ver configuração</button>';
   box.querySelector('button').onclick=()=>{closeDetail();irConexao();};return;
 }
 box.textContent='Consultando o pedido…';
 try{const reply=await api('/api/contract/'+row.id+'/galt');if(box.isConnected)mostrarPedido(row,reply.pedido);}
 catch(err){if(box.isConnected){box.textContent=err.message+' ';const retry=document.createElement('button');retry.className='btn';retry.textContent='Tentar novamente';retry.onclick=()=>carregarPedido(row,configured);box.append(retry);}}
}
async function integrations(){
 const content=document.getElementById('content');
 content.innerHTML=`<section class="card galt-guide"><h2>Galts G4OS</h2><p>O Galt consulta a instrução de cada pedido pela API HTTPS da Central e devolve o resultado ao mesmo endereço.</p>
 <ol><li><h3>Conecte a API da Tua</h3><p>Em <b>Ferramentas → Conexões → Adicionar conexão → API</b>, use o nome <b>Central de Faturamento Tua</b> e a URL base abaixo. Selecione autenticação <b>Bearer</b> e informe a credencial do Galt no campo seguro da conexão.</p><pre id="cfg-galt">Consultando o backend…</pre></li>
 <li><h3>Crie o Galt</h3><p>No workspace da Tua, abra <b>Galts → Novo Galt</b> e use o nome <b>Faturamento Tua</b>. Escolha onde o Galt trabalha conforme as opções da conta. Habilite a conexão remota da Moltrio para leitura e a API da Central para leitura e envio do resultado. Cole estas instruções no Galt.</p><textarea readonly id="papel-galt" aria-label="Instruções do Galt"></textarea><button id="copy-papel" class="btn">Copiar instruções</button></li>
 <li><h3>Teste a conexão</h3><textarea readonly id="teste-galt" aria-label="Mensagem de teste"></textarea><button id="copy-teste" class="btn">Copiar mensagem de teste</button><p>O teste confirma autenticação e acesso à fila.</p></li>
 <li><h3>Consulte uma cobrança</h3><p>Na Fila D−10, abra o contrato e clique em <b>Preparar pedido para o Galt</b>. Envie a mensagem copiada na conversa ou peça ao Galt para buscar o próximo pedido pendente. A Central mostra o resultado após o registro. Criar um pedido o disponibiliza na fila. A execução começa quando o Galt consulta a API.</p></li></ol>
 <h3>Quando a Moltrio não expuser os campos</h3><p>Registre a situação <b>fonte_indisponivel</b>. Um operador autorizado pode conferir a correspondência entre empresa, operadora e produto em Principal → Configurações → Parâmetros de automação e confirmar o endereço público e a disponibilidade do acesso em uma nova consulta.</p></section>`;
 for(const [id,button,value] of [['papel-galt','copy-papel',papelGalt],['teste-galt','copy-teste',falaTeste]]){
   content.querySelector('#'+id).value=value;
   content.querySelector('#'+button).onclick=()=>copiar(value).then(()=>toast('Copiado.')).catch(()=>toast('Selecione o texto e copie manualmente.'));
 }
 const cfg=content.querySelector('#cfg-galt');
 try{const config=await api('/api/galts/config');cfg.textContent=config.base?config.base+'/':'Publicação pendente. A URL aparecerá após a configuração do domínio no backend.';}
 catch(err){cfg.textContent=err.message;}
}
async function openDetail(id,day,period){
 try{const d=await api('/api/contract/'+id);selected=id;const q=new URLSearchParams();if(day)q.set('dia',day);if(period)q.set('competencia',period);history.replaceState(null,'','#contrato/'+id+(q.size?'?'+q:''));drawDetail(d);}catch(err){toast(err.message);}
}
function closeDetail(){selected=null;overlay.innerHTML='';document.body.style.overflow='';history.replaceState(null,'',location.pathname);if(data)render();}
function drawDetail(d){
 const r=d.row,demo=r.source==='demo';const check=d.policyCheck, comparison=d.comparison;
 const q=new URLSearchParams(location.hash.split('?')[1]||'');
 const choices=data.rows.filter(x=>x.id===r.id);
 const shown=choices.find(x=>x.due===q.get('dia')&&String(x.period||'')===String(q.get('competencia')||''))||choices.find(x=>x.due===q.get('dia'))||choices[0];
 const fileList=Object.entries(docNames).map(([kind,label])=>{const f=d.files.find(x=>x.kind===kind);
 let text='A coletar';if(!f&&r.profile==='corretora'&&kind!=='boleto')text='Requer perfil da empresa';if(!f&&r.profile==='pago'&&kind==='boleto')text='Indisponível após pagamento';
 return `<div class="file"><div class="rowflex"><span class="badgeicon">${icon('file')}</span><div><b>${label}</b><span class="sub">${f?'Disponível · '+stamp(f.at):text}</span></div></div>${f?`<a class="btn" href="/api/contract/${r.id}/file/${kind}" download>Baixar</a>`:''}</div>`;}).join('');
 const compareBlock=comparison?`<div class="moneyline"><div><small>Novembro</small><b>${money(comparison.before)}</b></div><div><small>Dezembro</small><b>${money(comparison.after)}</b></div><div><small>Diferença</small><b>${money(comparison.after-comparison.before)}</b></div></div><div class="scroll"><table class="queue"><thead><tr><th>Vida</th><th>Antes / atual</th><th>Variação</th><th>Evidência</th></tr></thead><tbody>${comparison.rows.map(x=>`<tr><td>${e(x.life)}</td><td>${money(x.before)}<br>${money(x.after)}</td><td>${money(x.delta)}</td><td>${e(x.evidence)}<span class="sub">Linha anterior ${x.lines[0]??'—'} · atual ${x.lines[1]??'—'}</span></td></tr>`).join('')}</tbody></table></div>${d.review?`<div class="notice"><b>Revisão registrada</b><br>${e(d.review.note)}<span class="sub">${stamp(d.review.at)}</span></div>`:`<label class="label" for="note">Conclusão da analista</label><textarea id="note" maxlength="600" placeholder="Registre a análise ou a pendência"></textarea><button class="btn primary" data-action="review">${icon('check')} Registrar revisão</button>`}`:'<p>A comparação fica disponível quando os dois demonstrativos forem coletados.</p>';
 overlay.innerHTML=`<div class="backdrop"><article class="detail" role="dialog" aria-modal="true" aria-labelledby="detail-title"><div class="spread"><span class="eyebrow">Detalhe da cobrança</span><button id="close" class="iconbtn" aria-label="Fechar detalhe">${icon('close')}</button></div><h1 id="detail-title">${e(r.company)}</h1><div class="rowflex">${pill(demo?'Demonstração':'Moltrio','blue')}<span class="hint">${e(r.contract)}</span></div>
 <section><h3>Contrato e prazo</h3><dl><dt>Operadora</dt><dd>${e(r.insurer)}</dd><dt>Produto</dt><dd>${e(r.product)}</dd><dt>Vencimento na fila</dt><dd>${fmt(shown?.due)} · ${shown?.due?(shown.exact?'confirmado':'previsto'):'a conferir'}</dd><dt>Entrega prevista ao RH</dt><dd>${fmt(shown?.deadline)}</dd><dt>Competência</dt><dd>${e(shown?.period||'A confirmar')}</dd></dl>${!demo?`<button class="btn" data-action="verify" ${r.policy?'':'disabled'}>${icon('refresh')} Consultar apólice</button>${check?`<p>${check.pending.length} pendência(s) com data na apólice · ${stamp(check.at)}.</p>`:''}`:''}</section>
 ${demo?`<section><h3>Acesso ao portal</h3><p>Portal local com documentos fictícios.</p><dl><dt>Perfil</dt><dd>${e(({empresa:'Empresa',pago:'Empresa',corretora:'Corretora',incompleto:'Cadastro incompleto'})[r.profile])}</dd></dl></section>`:''}
 <section><div class="spread"><h3>Documentos</h3>${pill(demo?d.files.length+' de 3':'Coleta pendente')}</div>${demo?`<p></p>${fileList}<button id="collect" class="btn primary" data-action="collect" ${r.profile==='incompleto'?'disabled':''}>${icon('refresh')} ${d.files.length?'Verificar documentos':'Coletar documentos'}</button>`:'<p>A coleta de originais exige um portal autorizado. Para experimentar a coleta e a conferência, abra um contrato na carteira de demonstração.</p>'}</section>
 ${demo?`<section><h3>De-para das competências</h3>${compareBlock}</section>`:''}</article></div>`;
 if(!demo){
   const section=document.createElement('section');section.id='galt-pedido';
   overlay.querySelector('article section').after(section);void carregarPedido(r,d.galtConfigurada);
 }
 document.body.style.overflow='hidden';document.getElementById('close').onclick=closeDetail;document.getElementById('close').focus();
 overlay.querySelector('.backdrop').onclick=ev=>{if(ev.target===ev.currentTarget&&!busy)closeDetail();};
 overlay.querySelectorAll('[data-action]').forEach(b=>b.onclick=async()=>{if(busy)return;const action=b.dataset.action;const note=document.getElementById('note')?.value.trim();
 if(action==='review'&&!note){toast('Escreva a conclusão da revisão.');return;}
 busy=true;b.disabled=true;b.textContent=action==='collect'?(d.collectionMode==='fixture'?'Coletando documentos…':'Coletando com Playwright…'):'Processando…';
 try{const updated=await post('/api/contract/'+r.id+'/'+action,action==='review'?{note}:{});data=await api('/api/queue?source='+source);if(selected===r.id)drawDetail(updated);else render();toast(action==='review'?'Revisão salva.':action==='verify'?'Apólice consultada.':'Coleta demonstrativa concluída.');}
 catch(err){if(selected===r.id)drawDetail(d);toast(err.message);}finally{busy=false;}
 });
}
document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&selected&&!busy)closeDetail();if(ev.key==='Tab'&&selected){const nodes=[...overlay.querySelectorAll('button:not([disabled]),a[href],textarea')];const first=nodes[0],last=nodes.at(-1);if((ev.shiftKey&&document.activeElement===first)||(!ev.shiftKey&&document.activeElement===last)){ev.preventDefault();(ev.shiftKey?last:first).focus();}}});
openApp().catch(err=>{if(!document.getElementById('login'))app.textContent=err.message;});
