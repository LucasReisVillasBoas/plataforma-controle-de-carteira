'use strict';
const limit=6000;

function sessionId(cookie='',name='pr03'){
  const prefix=name+'=';
  for(const field of cookie.split(/;\s*/)){
    if(field.startsWith(prefix)){
      const value=field.slice(prefix.length);
      if(/^[a-f0-9]{64}$/.test(value))return value;
    }
  }
}

async function readBody(req){
  if(req.body!==undefined){
    const body=typeof req.body==='string'?req.body:JSON.stringify(req.body);
    if(Buffer.byteLength(body)>limit)throw tooLarge();
    return body;
  }
  const chunks=[];
  let size=0;
  for await(const chunk of req){
    size+=Buffer.byteLength(chunk);
    if(size>limit)throw tooLarge();
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString();
}

function tooLarge(){
  return Object.assign(new Error('Conteúdo excedido.'),{status:413});
}

module.exports={readBody,sessionId};
