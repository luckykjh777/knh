import { reject, textValue, readObject } from "./api-util.js";

const PART_BYTES = 384 * 1024;
const PHOTO_BYTES = 900 * 1024;
const photoTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const videoTypes = new Set(["video/mp4", "video/webm"]);

export function encodePart(bytes) {
  let binary="";
  for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
}

export function recognizes(bytes, mime) {
  const start = String.fromCharCode(...bytes.subarray(0, 12));
  switch (mime) {
    case "image/png": return bytes[0]===137 && start.slice(1,4)==="PNG";
    case "image/jpeg": return bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
    case "image/gif": return start.startsWith("GIF87a") || start.startsWith("GIF89a");
    case "image/webp": return start.startsWith("RIFF") && start.slice(8,12)==="WEBP";
    case "video/mp4": return start.slice(4,8)==="ftyp";
    case "video/webm": return [0x1a,0x45,0xdf,0xa3].every((v,i)=>bytes[i]===v);
    default: return false;
  }
}

function legacyData(value) {
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([a-z0-9+/=\s]+)$/i.exec(value || "");
  if (!match) return null;
  try {
    const mime = match[1].toLowerCase();
    const bytes = Uint8Array.from(atob(match[2]), c=>c.charCodeAt(0));
    return recognizes(bytes,mime) ? {mime, bytes} : null;
  } catch { return null; }
}

export async function publicationInput(request, type) {
  let body, title, key, tint, uploads=[],postType="social",board="free",files = [];
  if ((request.headers.get("content-type")||"").startsWith("multipart/form-data")) {
    if (Number(request.headers.get("content-length")) > 18*1024*1024) reject(413,"첨부 파일 용량이 너무 커요.");
    let form;
    try { form = await request.formData(); } catch { reject(400,"첨부 파일을 읽을 수 없어요."); }
    body=textValue(form.get("body")).replace(/\r\n/g,"\n"); title=textValue(form.get("title")).replace(/\r\n/g,"\n"); key=form.get("nonce"); tint=Number(form.get("tint"));
    const uploads = form.getAll("media");
    if (type!=="post"&&uploads.length>1) reject(400,"스토리와 릴스에는 파일 하나를 선택해 주세요.");
    for (const file of uploads) {
      if (!file || typeof file.arrayBuffer!=="function" || !file.size) reject(400,"빈 첨부 파일이에요.");
      const mime = file.type.toLowerCase();
      const video = videoTypes.has(mime);
      if (type==="reel" ? !video : type==="post" ? !photoTypes.has(mime) : !(video || photoTypes.has(mime))) reject(415,"지원하는 사진 또는 영상 파일을 선택해 주세요.");
      if (!video&&file.size>PHOTO_BYTES) reject(413,"큰 사진은 새 작성 화면에서 나눠 올려주세요.");
      const bytes=new Uint8Array(await file.arrayBuffer());
      if (!recognizes(bytes,mime)) reject(415,"파일 형식과 실제 내용이 일치하지 않아요.");
      files.push({mime, bytes});
    }
  } else {
    const data = await readObject(request);
    body=textValue(data.body); title=textValue(data.title); key=data.nonce; tint=Number(data.tint);
    uploads=data.uploads||[];postType=["social","board","blog","video","file"].includes(data.postType)?data.postType:"social";
    board=["free","humor","game","music","study","question"].includes(data.board)?data.board:"free";
    if (data.image) {
      const image=legacyData(data.image);
      if (!image || image.bytes.length>PHOTO_BYTES) reject(415,"지원하는 사진 파일을 선택해 주세요.");
      files.push(image);
    }
  }
  if (type==="reel" && !uploads.length && !(files.length===1 && videoTypes.has(files[0].mime))) reject(400,"릴스에 올릴 영상을 선택해 주세요.");
  if (!body.trim() && !files.length && !uploads.length) reject(400,"내용을 쓰거나 파일을 선택해 주세요.");
  if (key != null && !/^[a-zA-Z0-9-]{8,80}$/.test(key)) reject(400,"작성 요청을 다시 시도해 주세요.");
  return {body,title,key:key||crypto.randomUUID(),tint:Number.isInteger(tint)&&tint>=0&&tint<6?tint:0,files,uploads,postType,board};
}

export function mediaStatements(db, files, parent) {
  const statements=[];
  files.forEach(({mime,bytes}, position)=>{
    const id=crypto.randomUUID();
    const statement=parent.story
      ? db.prepare("INSERT INTO knh_media(id,story_id,position,mime,bytes) VALUES (?,?,?,?,?)").bind(id,parent.story,position,mime,bytes.length)
      : db.prepare("INSERT INTO knh_media(id,post_id,position,mime,bytes) VALUES (?,(SELECT post_id FROM knh_publications WHERE key=?),?,?,?)").bind(id,parent.post,position,mime,bytes.length);
    statements.push(statement);
    for (let offset=0;offset<bytes.length;offset+=PART_BYTES) {
      statements.push(db.prepare("INSERT INTO knh_media_parts(asset_id,part,payload) VALUES(?,?,?)").bind(id,offset/PART_BYTES,encodePart(bytes.subarray(offset,offset+PART_BYTES))));
    }
  });
  return statements;
}

export function requestedRange(header,size) {
  if (!header) return {start:0,end:size-1,partial:false};
  const m=/^bytes=(\d*)-(\d*)$/.exec(header);
  if (!m || (!m[1]&&!m[2])) return null;
  const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
  const end=m[1]&&m[2]?Math.min(Number(m[2]),size-1):size-1;
  return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start<=end&&start<size?{start,end,partial:true}:null;
}

export async function mediaResponse(request,db,id) {
  const asset=await db.prepare(`SELECT m.mime,m.bytes FROM knh_media m LEFT JOIN knh_stories s ON m.story_id=s.id
    WHERE m.id=? AND (EXISTS(SELECT 1 FROM posts WHERE id=m.post_id) OR s.expires_at>? OR EXISTS(SELECT 1 FROM knh_highlights WHERE story_id=s.id))`).bind(id,Date.now()).first();
  if (!asset) reject(404,"파일을 찾을 수 없어요.");
  const range=requestedRange(request.headers.get("Range"),asset.bytes);
  const headers=new Headers({"Content-Type":asset.mime,"X-Content-Type-Options":"nosniff","Accept-Ranges":"bytes","Cache-Control":"private, no-store"});
  if (!range) {headers.set("Content-Range","bytes */"+asset.bytes);return new Response(null,{status:416,headers});}
  const {start,end,partial}=range;
  headers.set("Content-Length",String(end-start+1));
  if (partial) headers.set("Content-Range",`bytes ${start}-${end}/${asset.bytes}`);
  let payload=null;
  if (request.method!=="HEAD") {
    // Read only the requested range and keep at most one decoded chunk in the isolate.
    let part=Math.floor(start/PART_BYTES);
    const last=Math.floor(end/PART_BYTES);
    payload=new ReadableStream({async pull(controller){
      const row=await db.prepare("SELECT payload FROM knh_media_parts WHERE asset_id=? AND part=?").bind(id,part).first();
      if(!row){controller.error(new Error("첨부 파일을 읽을 수 없어요."));return;}
      const bytes=Uint8Array.from(atob(row.payload),c=>c.charCodeAt(0));
      const offset=part*PART_BYTES;
      controller.enqueue(bytes.subarray(Math.max(0,start-offset),Math.min(bytes.length,end+1-offset)));
      if(++part>last)controller.close();
    }});
  }
  return new Response(payload,{status:partial?206:200,headers});
}

export async function legacyImageResponse(request,db,table,id) {
  const row=table==="avatar" ? await db.prepare("SELECT avatar AS image FROM community_users WHERE username=?").bind(id).first()
    : await db.prepare("SELECT image FROM posts WHERE id=?").bind(id).first();
  const image=legacyData(row?.image);
  if (!image) reject(404,"사진을 찾을 수 없어요.");
  return new Response(request.method==="HEAD"?null:image.bytes,{headers:{"Content-Type":image.mime,"Cache-Control":"private, no-cache","X-Content-Type-Options":"nosniff"}});
}
