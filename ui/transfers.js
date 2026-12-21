import {$,actions,api,empty,esc,link,seg,toast} from "./core.js";
const pending=new WeakMap();
export function bytesLabel(bytes){const units=["B","KB","MB","GB","TB"];let n=bytes,i=0;while(n>=1024&&i<4){n/=1024;i++;}return n.toFixed(i?1:0)+" "+units[i];}
export async function uploadFile(file,progress,signal,binary=false){
  let id=pending.get(file);
  if(!id){const created=await api("uploads",{method:"POST",data:{filename:file.name,mime:binary?"application/octet-stream":file.type,bytes:file.size},signal});id=created.id;pending.set(file,id);}
  let info;
  try{info=await api("uploads/"+id,{signal});}catch(e){pending.delete(file);throw e;}
  if(info.complete)return id;
  let offset=info.received;
  while(offset<file.size){
    const chunk=file.slice(offset,offset+info.chunk_size);
    await api("uploads/"+id+"/parts/"+Math.floor(offset/info.chunk_size),{method:"PUT",data:chunk,signal});
    offset+=chunk.size;progress(offset/file.size);
  }
  await api("uploads/"+id+"/complete",{method:"POST",signal});return id;
}
export function attachmentList(files){
  if(!files?.length)return "";
  return `<section class="attachments" aria-label="첨부 파일">${files.map(f=>link("/download/"+f.id,"↓ "+f.filename+" · "+bytesLabel(f.bytes),"attachment")).join("")}</section>`;
}
export async function downloadPage(id){
  const file=await api("uploads/"+seg(id));
  return `<article class="card pad stack"><h1>파일 다운로드</h1><h2>${esc(file.filename)}</h2><p>${bytesLabel(file.bytes)}</p><p>작성자가 공개한 첨부 파일입니다. 저장 후 원하는 앱에서 열 수 있어요.</p><button class="accent" data-action="download-file" data-id="${esc(id)}" data-name="${esc(file.filename)}" data-size="${file.bytes}">파일 저장</button><progress id="downloadProgress" max="1" value="0" aria-label="다운로드 진행률"></progress><p id="downloadStatus" role="status"></p></article>`;
}
actions["download-file"]=async b=>{
  if(navigator.userAgent.includes('KNHAndroid/3.0')){location.href='knh-native://download?id='+encodeURIComponent(b.dataset.id)+'&name='+encodeURIComponent(b.dataset.name);return;}

  const status=$("#downloadStatus"),progress=$("#downloadProgress"),parts=[];let writable;
  try{
    if(window.showSaveFilePicker){const handle=await window.showSaveFilePicker({suggestedName:b.dataset.name});writable=await handle.createWritable();}
    const size=Number(b.dataset.size),headers={};let offset=0;
    const token=localStorage.getItem("knhUserToken");if(token)headers["x-user-token"]=token;
    while(offset<size){
      const response=await fetch("/api/uploads/"+b.dataset.id+"/data",{headers:{...headers,Range:"bytes="+offset+"-"+Math.min(size-1,offset+3*1024*1024-1)},cache:"no-store"});
      if(!response.ok)throw Error("다운로드를 마치지 못했어요. 다시 시도해 주세요.");
      const piece=await response.blob();if(!piece.size||piece.size>size-offset)throw Error("파일 응답이 올바르지 않아요.");
      if(writable)await writable.write(piece);else parts.push(piece);
      offset+=piece.size;if(progress.isConnected)progress.value=offset/size;if(status.isConnected)status.textContent=bytesLabel(offset)+" / "+bytesLabel(size);
    }
    if(writable)await writable.close();
    else{const url=URL.createObjectURL(new Blob(parts)),a=document.createElement("a");a.href=url;a.download=b.dataset.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
    if(status.isConnected)status.textContent="다운로드를 마쳤어요.";
  }catch(e){if(writable)await writable.abort().catch(()=>{});if(e.name!=="AbortError")throw e;}
};
