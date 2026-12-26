import {copyFile, mkdir, readFile, writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
const root=fileURLToPath(new URL("../",import.meta.url)), dist=join(root,"dist");
const server=["index.js","social-api.js","api-util.js","media.js","uploads.js","rooms.js","ai.js","omni.js","omni-data.js","beta.js","sanctions.js","rights.js"];
const client=["index.html","community.css","social.css","beta.css","beta.js","calls.js","app.js","core.js","community.js","inbox.js","publishing.js","hybrid.js","transfers.js","pages.js","appearance.js","rooms.js","ai.js","math-bundle.js","terms-content.js","sanctions.js","rights.js"];
await mkdir(join(dist,"server"),{recursive:true});await mkdir(join(dist,".openai"),{recursive:true});
await Promise.all(server.map(name=>copyFile(join(root,"worker",name),join(dist,"server",name))));
await copyFile(join(root,".openai","hosting.json"),join(dist,".openai","hosting.json"));
await (await import("esbuild")).build({entryPoints:[join(root,"worker/engines.js")],outfile:join(dist,"server/engines.js"),bundle:true,format:"esm",platform:"browser",target:"es2022",external:["node:async_hooks","./omni.js","./api-util.js"],minify:true});
await (await import("esbuild")).build({entryPoints:[join(root,"ui/math-entry.js")],outfile:join(root,"ui/math-bundle.js"),bundle:true,format:"esm",platform:"browser",target:"es2022",minify:true});
const content=Object.fromEntries(await Promise.all(client.map(async name=>[name,await readFile(join(root,"ui",name),"utf8")])));
// The entry page and all imports use the same release prefix so cached clients cannot mix module versions.
const version=createHash("sha256").update(Object.values(content).join("\0")).digest("hex").slice(0,12);
let katexCss=await readFile(join(root,'node_modules/katex/dist/katex.min.css'),'utf8');
for(const match of [...katexCss.matchAll(/url\(fonts\/([^)]*)\)/g)]){const name=match[1],data=await readFile(join(root,'node_modules/katex/dist/fonts',name));const mime=name.endsWith('.woff2')?'font/woff2':name.endsWith('.woff')?'font/woff':'font/ttf';katexCss=katexCss.replaceAll('url(fonts/'+name+')','url(data:'+mime+';base64,'+data.toString('base64')+')');}
const files={};
files['/assets/knh-icon.svg']={body:await readFile(join(root,'ui/knh-icon.svg'),'utf8'),type:'image/svg+xml'};
for(const version of ['3.0.0','5.0.0','6.0.0','6.0.0-indev.2']){
 const name=version.endsWith('indev.2')?'KNH-Community-6.0.0-indev.2.apk':'KNH-Community-'+version+(version==='6.0.0'?'-indev.apk':'-beta.apk');
 const apk=await readFile(join(root,'ui/downloads/'+name));
 files['/downloads/'+name]={body:apk.toString('base64'),base64:true,type:'application/vnd.android.package-archive',download:name};
 files['/downloads/'+name+'.sha256']={body:createHash('sha256').update(apk).digest('hex')+'  '+name+'\n',type:'text/plain; charset=utf-8'};
}
const brush=await readFile(join(root,'ui/fonts/knh-brush.ttf'));
files['/assets/fonts/knh-brush.ttf']={body:brush.toString('base64'),base64:true,type:'font/ttf'};
for(const [name,source] of Object.entries(content)){
  const html=name.endsWith(".html"),css=name.endsWith(".css");
  const body=html?source.replaceAll('"/assets/community.css"',`"/assets/${version}/community.css"`).replaceAll('"/assets/app.js"',`"/assets/${version}/app.js"`):source;
  const key=html?"/":"/assets/"+version+"/"+name;
  files[key]={body:name==='community.css'?body+'\n'+content['social.css']+'\n'+content['beta.css']+'\n'+katexCss:body,type:(html?"text/html":css?"text/css":"text/javascript")+"; charset=utf-8"};
}
for(const name of ["battle.html","battle-easy.html"])files["/games/"+name]={body:await readFile(join(root,"games",name),"utf8"),type:"text/html; charset=utf-8"};
await writeFile(join(dist,"server","client-assets.js"),"export const clientFiles = "+JSON.stringify(files)+";\n");
console.log("Built KNH Community "+version);
