'use strict';
const {randomUUID}=require('node:crypto');

const requestHeader='X-Tua-Request-Id';
const errorHeader='X-Tua-Error-Code';
const requestId=value=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)?value:randomUUID();

function operation(route){
  if(route==='sync'||route==='cron')return route;
  if(/^contract\/[DM]\d+\/verify$/.test(route))return 'verify';
  return null;
}

function traceFor(component,id,route,emit=line=>console.info(line)){
  const started=Date.now();
  return (event,fields={})=>emit(JSON.stringify({
    service:'tua-pr03',component,request_id:id,operation:route,event,duration_ms:Date.now()-started,...fields
  }));
}

module.exports={requestHeader,errorHeader,requestId,operation,traceFor};
