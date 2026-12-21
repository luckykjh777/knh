import {json,readObject,reject,requireUser,textValue} from "./api-util.js";
import {recognizes,encodePart,requestedRange} from "./media.js";

export const CHUNK=384*1024;
const RANGE_BYTES=CHUNK*8;
const playable=new Set(["image/png","image/jpeg","image/webp","image/gif","video/mp4","video/webm","audio/mpeg","audio/ogg","audio/wav"]);
export async function uploadApi(context){
  const {request,url,db}=context,path=url.pathname;
  if(path==="/api/uploads"&&request.method==="POST"){
    const user=await requireUser(context),v=await readObject(request);
    if(!Number.isSafeInteger(v.bytes)||v.bytes<1)reject(400,"파일 크기를 확인해 주세요.");
    const filename=textValue(v.filename).replace(/[\x00-\x1f/\\]/g,"_").slice(0,240)||"download";
    const mime=playable.has(v.mime)?v.mime:"application/octet-stream",id=crypto.randomUUID();
    await db.batch([
      db.prepare("DELETE FROM knh_uploads WHERE post_id IS NULL AND story_id IS NULL AND created_at<?").bind(Date.now()-86400000),
      db.prepare("INSERT INTO knh_uploads(id,owner,filename,mime,bytes,created_at) VALUES(?,?,?,?,?,?)").bind(id,user.username,filename,mime,v.bytes,Date.now())
    ]);
    return json({id,chunk_size:CHUNK},201);
  }
  const match=/^\/api\/uploads\/([a-f0-9-]+)(?:\/(parts\/(\d+)|complete|data))?$/.exec(path);
  if(!match)return null;
  const [,id,action,partIndex]=match,asset=await db.prepare("SELECT * FROM knh_uploads WHERE id=?").bind(id).first();
  if(!asset)reject(404,"첨부 파일을 찾을 수 없어요.");
  const published=asset.complete&&(asset.post_id!=null||(asset.story_id&&await db.prepare("SELECT 1 FROM knh_stories WHERE id=? AND (expires_at>? OR EXISTS(SELECT 1 FROM knh_highlights WHERE story_id=knh_stories.id))").bind(asset.story_id,Date.now()).first()));
  const user=await context.viewer();
  if(!published&&(!user||user.username!==asset.owner||asset.post_id!=null||asset.story_id!=null))reject(404,"첨부 파일을 찾을 수 없어요.");
  if(request.method==="GET"&&!action)return json({id,filename:asset.filename,mime:asset.mime,bytes:asset.bytes,received:asset.received,complete:!!asset.complete,chunk_size:CHUNK});
  if(action==="data"&&["GET","HEAD"].includes(request.method)){
    if(!asset.complete)reject(409,"업로드를 마친 뒤 열 수 있어요.");
    return serveFile(request,db,asset);
  }
  if(!user||user.username!==asset.owner)reject(403,"업로드한 계정만 변경할 수 있어요.");
  if(asset.post_id!=null||asset.story_id!=null)reject(409,"게시한 첨부 파일은 게시물에서 관리해 주세요.");
  if(request.method==="DELETE"&&!action){await db.prepare("DELETE FROM knh_uploads WHERE id=?").bind(id).run();return json({ok:true});}
  if(action==="complete"&&request.method==="POST"){
    if(asset.received!==asset.bytes)reject(409,"아직 전송되지 않은 부분이 있어요.");
    await db.prepare("UPDATE knh_uploads SET complete=1 WHERE id=?").bind(id).run();return json({ok:true});
  }
  if(partIndex!==undefined&&request.method==="PUT"){
    if(asset.complete)reject(409,"이미 업로드를 마친 파일이에요.");
    const part=Number(partIndex),size=Math.min(CHUNK,asset.bytes-part*CHUNK);
    if(!Number.isSafeInteger(part)||size<=0)reject(400,"잘못된 파일 조각이에요.");
    // Bound the request before buffering it, even for a client without Content-Length.
    const reader=request.body?.getReader(),pieces=[];let total=0;
    if(!reader)reject(400,"전송할 파일이 비어 있어요.");
    while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>size){await reader.cancel();reject(413,"파일 조각 크기가 달라요.");}pieces.push(value);}
    if(total!==size)reject(400,"전송된 파일 조각이 불완전해요.");
    const bytes=new Uint8Array(total);let offset=0;for(const piece of pieces){bytes.set(piece,offset);offset+=piece.length;}
    if(part===0&&/^(image|video)\//.test(asset.mime)&&!recognizes(bytes,asset.mime))reject(415,"사진·영상 형식과 실제 파일 내용이 달라요.");
    const result=await db.batch([
      db.prepare("INSERT OR IGNORE INTO knh_upload_parts(upload_id,part,bytes,payload) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM knh_uploads WHERE id=? AND complete=0 AND post_id IS NULL AND story_id IS NULL)").bind(id,part,total,encodePart(bytes),id),
      db.prepare("UPDATE knh_uploads SET received=(SELECT coalesce(sum(bytes),0) FROM knh_upload_parts WHERE upload_id=?) WHERE id=?").bind(id,id)
    ]);
    return json({ok:true,inserted:result[0].meta.changes>0});
  }
  reject(405,"지원하지 않는 파일 요청이에요.");
}

async function serveFile(request,db,asset){
  let range=requestedRange(request.headers.get("Range"),asset.bytes);
  const headers=new Headers({"Content-Type":asset.mime,"Cache-Control":"private, no-store","Accept-Ranges":"bytes","X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox"});
  if(!range){headers.set("Content-Range","bytes */"+asset.bytes);return new Response(null,{status:416,headers});}
  if(!range.partial&&asset.bytes>RANGE_BYTES&&request.method!=="HEAD")reject(400,"다운로드 페이지에서 나눠 받기를 이용해 주세요.");
  if(range.partial)range.end=Math.min(range.end,range.start+RANGE_BYTES-1);
  const {start,end,partial}=range;
  if(partial)headers.set("Content-Range",`bytes ${start}-${end}/${asset.bytes}`);
  headers.set("Content-Length",String(end-start+1));
  if(asset.mime==="application/octet-stream")headers.set("Content-Disposition","attachment; filename*=UTF-8''"+encodeURIComponent(asset.filename).replace(/['()*]/g,c=>"%"+c.charCodeAt(0).toString(16)));
  if(request.method==="HEAD")return new Response(null,{status:partial?206:200,headers});
  let part=Math.floor(start/CHUNK),last=Math.floor(end/CHUNK);
  const stream=new ReadableStream({async pull(controller){
    try{
      const row=await db.prepare("SELECT payload FROM knh_upload_parts WHERE upload_id=? AND part=?").bind(asset.id,part).first();
      if(!row)throw Error("파일 조각을 찾을 수 없어요.");
      const bytes=Uint8Array.from(atob(row.payload),c=>c.charCodeAt(0)),offset=part*CHUNK;
      controller.enqueue(bytes.subarray(Math.max(0,start-offset),Math.min(bytes.length,end+1-offset)));
      if(++part>last)controller.close();
    }catch(e){controller.error(e);}
  }});
  return new Response(stream,{status:partial?206:200,headers});
}

export async function validateUploads(db,user,input,type){
  const ids=input.uploads||[];
  if(!Array.isArray(ids)||ids.some(id=>typeof id!=="string"||!/^[a-f0-9-]{36}$/.test(id))||new Set(ids).size!==ids.length)reject(400,"첨부 파일 목록을 확인해 주세요.");
  const files=ids.length?(await db.prepare(`SELECT u.id,u.mime,CAST(requested.key AS INTEGER) AS position
    FROM json_each(?) requested JOIN knh_uploads u ON u.id=requested.value
    WHERE u.owner=? AND u.complete=1 AND u.post_id IS NULL AND u.story_id IS NULL
    ORDER BY CAST(requested.key AS INTEGER)`).bind(JSON.stringify(ids),user.username).all()).results||[]:[];
  if(files.length!==ids.length)reject(409,"전송을 마친 본인 파일만 첨부할 수 있어요.");
  if(type==="reel"&&!(files.length===1&&files[0].mime.startsWith("video/")))reject(400,"MP4 또는 WebM 영상을 선택해 주세요.");
  if(type==="story"&&(files.length>1||files.some(f=>! /^(image|video)\//.test(f.mime))))reject(400,"스토리에는 사진이나 영상 하나를 첨부해 주세요.");
  return files;
}
export function attachUploads(db,files,parent){
  if(!files.length)return [];
  const ids=JSON.stringify(files.map(file=>file.id));
  const claims=db.prepare("INSERT INTO knh_upload_claims(upload_id) SELECT value FROM json_each(?)").bind(ids);
  const attach=parent.story
    ?db.prepare(`UPDATE knh_uploads SET story_id=?1,position=CAST((SELECT key FROM json_each(?2) WHERE value=knh_uploads.id) AS INTEGER)
      WHERE id IN (SELECT value FROM json_each(?2)) AND post_id IS NULL AND story_id IS NULL`).bind(parent.story,ids)
    :db.prepare(`UPDATE knh_uploads SET post_id=(SELECT post_id FROM knh_publications WHERE key=?1),
      position=CAST((SELECT key FROM json_each(?2) WHERE value=knh_uploads.id) AS INTEGER)
      WHERE id IN (SELECT value FROM json_each(?2)) AND post_id IS NULL AND story_id IS NULL`).bind(parent.post,ids);
  return [claims,attach];
}
