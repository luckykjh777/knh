import {readFile, readdir} from "node:fs/promises";
import {clientFiles} from "../dist/server/client-assets.js";

const workerName="knh-community";
const account="d64f068999c8ffc738c701990fa1f8e8";
const base="https://api.cloudflare.com/client/v4/accounts/"+account;
const script="/workers/scripts/"+workerName;
const root=new URL("../",import.meta.url);
const token=process.env.CLOUDFLARE_API_TOKEN;
if(!token)throw new Error("Set CLOUDFLARE_API_TOKEN for this process.");

async function cloud(path,options={}){
  const headers=new Headers(options.headers);
  headers.set("Authorization","Bearer "+token);
  const response=await fetch(base+path,{...options,headers,redirect:"error"});
  const result=await response.json();
  if(!response.ok||!result.success){
    const details=result.errors?.map(e=>e.code+" "+e.message).join(", ")||response.statusText;
    throw Error(`Cloudflare ${response.status} ${details}`);
  }
  return result.result;
}
const metadata=JSON.parse(await readFile(new URL("worker/metadata.json",root),"utf8"));
const settings=await cloud(script+"/settings");
if(!settings.bindings.some(b=>b.name==='AI_KEY_ENCRYPTION_KEY')){
 const secret=Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
 await cloud(script+'/secrets',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'AI_KEY_ENCRYPTION_KEY',type:'secret_text',text:secret})});
 settings.bindings.push({name:'AI_KEY_ENCRYPTION_KEY',type:'secret_text'});
}
for(const name of ['PRIMARY_ADMIN_HASH','ASSISTANT_ADMIN_HASH']){
 if(settings.bindings.some(b=>b.name===name))continue;
 const local=JSON.parse(await readFile(new URL('.tools/admin-auth.json',root),'utf8').catch(()=>'{}'));
 const value=process.env[name]||local[name];
 if(!value)throw Error('Configure Cloudflare secret '+name+' before deploying.');
 await cloud(script+'/secrets',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,type:'secret_text',text:value})});
 settings.bindings.push({name,type:'secret_text'});
}
const database=metadata.bindings.find(b=>b.name==="DB").id;
const binding=settings.bindings.find(b=>b.name==="DB"&&b.type==="d1");
if((binding?.id||binding?.database_id)!==database)throw new Error("The deployed DB binding differs from worker/metadata.json.");
metadata.bindings=settings.bindings.map(b=>b.name==="DB"?binding:{name:b.name,type:"inherit"});
for(const k of ["compatibility_date","compatibility_flags","limits","observability","placement","logpush","tags","tail_consumers"]){
  if(settings[k]!=null)metadata[k]=settings[k];
}
metadata.compatibility_flags=[...new Set([...(metadata.compatibility_flags||[]),'nodejs_compat'])];
metadata.placement={region:'aws:ap-northeast-2'};
const server=new URL("dist/server/",root);
const form=new FormData();
form.set("metadata",JSON.stringify(metadata));
for(const name of (await readdir(server)).filter(n=>n.endsWith(".js"))){
  form.set(name,new Blob([await readFile(new URL(name,server))],{type:"application/javascript+module"}),name);
}
const sql=(await Promise.all(["20261118-social.sql","20261118-hybrid.sql","20261129-rooms.sql","20261203-ai.sql","20261204-sanctions.sql","20261204-rights.sql","20261218-beta.sql"].map(n=>readFile(new URL("migrations/"+n,root),"utf8")))).join("\n\n");
const statements=sql.trim().split(/\r?\n\s*\r?\n/);
if(!statements.every(s=>/^CREATE (TABLE|INDEX|TRIGGER) IF NOT EXISTS knh_/.test(s)))throw Error("Expected the additive social migration.");
for(const [index,statement] of statements.entries()){
  try{
    const [result]=await cloud("/d1/database/"+database+"/query",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({sql:statement})});
    if(!result.success)throw Error(result.error||"D1 query failed.");
  }catch(error){throw Error("Migration statement "+(index+1)+": "+error.message);}
}
console.log("D1 schema ready ("+statements.length+" statements).");
const release=await cloud(script+"?bindings_inherit=strict",{method:"PUT",body:form});
if(process.env.ROTATE_MAIN_ADMIN==='1'){await cloud('/d1/database/'+database+'/query',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sql:"DELETE FROM admin_sessions WHERE COALESCE(role,'admin')='admin'"})});console.log('Previous primary administrator sessions revoked.');}
console.log("Published "+workerName+" version "+(release.deployment_id||release.etag||release.modified_on));
const version=Object.keys(clientFiles).find(n=>n.endsWith("/app.js"));
console.log("Client entry "+version);
