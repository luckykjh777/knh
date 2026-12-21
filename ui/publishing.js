import {$,actions,api,avatar,closeModal,dateTime,empty,esc,forms,go,link,modal,person,refresh,requireLogin,rich,seg,state,toast,when} from "./core.js";
import {uploadFile,attachmentList,bytesLabel} from "./transfers.js";
import {blogMarkup,boards} from "./hybrid.js";

const tints=["#654063","#264e57","#533965","#473962","#395343","#623f45"];
export const cardCache=new Map();
let pendingFiles=[], previewUrls=[], draftKey="", stories=[],storyIndex=-1,storyItem=null;
let uploadController=null;
const preparedImages=new WeakMap();
function clearPreviews(){previewUrls.forEach(url=>URL.revokeObjectURL(url));previewUrls=[];}
function draftName(kind){return "knh:draft:"+state.viewer.username+":"+kind;}
function loadDraft(kind){try{return JSON.parse(localStorage.getItem(draftName(kind)))||{};}catch{return {};}}
function rememberDraft(form){try{localStorage.setItem(draftName(form.dataset.kind),JSON.stringify({title:form.elements.title?.value||"",body:form.elements.body.value}));}catch{}}
function editor(kind="post",post=null){
  if(!requireLogin())return;
  uploadController?.abort();
  clearPreviews();pendingFiles=[];draftKey=crypto.randomUUID();
  const editing=!!post, story=kind==="story", reel=kind==="reel",draft=post||loadDraft(kind);
  const kindMenu=editing?"":`<div class="tabs">${[["post","한마디"],["board","게시판"],["blog","블로그"],["video","동영상"],["file","파일"],["story","스토리"],["reel","릴스"]].map(([k,title])=>`<button type="button" class="pill ${kind===k?"active":""}" data-action="compose-kind" data-kind="${k}">${title}</button>`).join("")}</div>`;
  modal(editing?"게시물 수정":"새로 만들기",kindMenu+`<form class="fields" data-form="publish" data-kind="${kind}" data-id="${post?.id||""}">
    ${story?"":`<label>제목 <input name="title" value="${esc(draft.title||"")}" placeholder="제목을 붙여 보세요"></label>`}
    ${kind==="board"&&!editing?`<label>게시판<select name="board">${boards.map(([k,n])=>`<option value="${k}">${n}</option>`).join("")}</select></label>`:""}
    <label>${story?"스토리 문구":"내용"}<textarea name="body" rows="5" placeholder="친구들에게 들려줄 이야기">${esc(draft.body||"")}</textarea></label>
    ${kind==="blog"||post?.post_type==="blog"?'<p># 제목, ## 소제목, - 목록, &gt; 인용, **굵게** 문법을 사용할 수 있어요.</p>':""}
    ${editing?"":`<label>첨부 파일<input name="mediaFiles" type="file" ${story?'accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"':reel||kind==="video"?'accept="video/mp4,video/webm"':""} ${!story&&!reel?"multiple":""}></label>
      <div class="file-preview"></div><p>${story?"스토리는 24시간 공개돼요. 하이라이트는 프로필에 남길 수 있어요.":"파일 개수와 영상 크기를 앱에서 제한하지 않아요."} 큰 파일은 자동으로 나눠 전송하며 서버 저장공간이 허용하는 만큼 올릴 수 있어요.</p><progress class="upload-progress" max="1" value="0" aria-label="업로드 진행률" hidden></progress><p class="upload-status" role="status"></p>`}
    ${story?`<fieldset><legend>배경색</legend><div class="swatches">${tints.map((t,i)=>`<label><input type="radio" name="tint" value="${i}" ${i===0?"checked":""} aria-label="배경색 ${i+1}"><i style="background:${t}"></i></label>`).join("")}</div></fieldset>`:""}
    ${!editing&&!story?'<p class="notes">게시물 작성 시 접속 IP는 운영·신고 처리 목적으로 최고 관리자가 확인할 수 있습니다.</p>':""}
    <button class="accent" type="submit">${editing?"수정 저장":"공유하기"}</button></form>`);
}
actions.compose=()=>editor();
actions["compose-kind"]=b=>editor(b.dataset.kind);
actions["edit-post"]=async b=>{const revision=state.dialogRevision,{post}=await api("stream/"+b.dataset.id);if(state.dialogRevision===revision)editor("post",post);};
document.addEventListener("input",e=>{const f=e.target.closest("form[data-form=publish]");if(f&&!f.dataset.id&&["body","title"].includes(e.target.name))rememberDraft(f);});
function filePreviews(form){
  clearPreviews();
  $(".file-preview",form).innerHTML=pendingFiles.map((f,i)=>{
    const url=URL.createObjectURL(f);previewUrls.push(url);
    return `<figure>${f.type.startsWith("video/")?`<video src="${url}" muted preload="metadata"></video>`:f.type.startsWith("image/")?`<img src="${url}" alt="${i+1}번째 사진">`:`<div class="file-preview-name">${esc(f.name)}<small>${bytesLabel(f.size)}</small></div>`}<button data-action="remove-file" data-index="${i}" type="button" aria-label="${i+1}번째 첨부 제외">×</button></figure>`;
  }).join("");
}
document.addEventListener("change",e=>{
  if(e.target.name!=="mediaFiles")return;
  const form=e.target.form, selected=Array.from(e.target.files||[]);
  if(form.dataset.busy)return;
  const single=["story","reel"].includes(form.dataset.kind);
  pendingFiles=single?selected:[...pendingFiles,...selected];
  filePreviews(form);e.target.value="";
});
actions["remove-file"]=b=>{if(b.closest("form").dataset.busy)return;pendingFiles.splice(Number(b.dataset.index),1);filePreviews(b.closest("form"));};
$("#modal").addEventListener("close",()=>{if(!$("#modal").open){uploadController?.abort();clearPreviews();pendingFiles=[];}});
export async function fitImage(file,maxBytes=900*1024,dimension=1600){
  if(!/^image\/(jpeg|png|webp|gif)$/.test(file.type))throw Error("JPEG, PNG, WebP, GIF 사진을 선택해 주세요.");
  if(file.size<=maxBytes)return file;
  const url=URL.createObjectURL(file),img=new Image();
  try{
    img.src=url;await img.decode();
    const scale=Math.min(1,dimension/Math.max(img.width,img.height)),canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
    const ctx=canvas.getContext("2d");ctx.fillStyle="#101018";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    for(const quality of [.84,.65,.46,.3]){
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",quality));
      if(blob&&blob.size<=maxBytes)return new File([blob],"photo.jpg",{type:blob.type});
    }
    throw Error("사진을 리사이즈할 수 없어요. 작은 사진을 선택해 주세요.");
  }finally{URL.revokeObjectURL(url);}
}
forms.publish=async(form,values)=>{
  const kind=form.dataset.kind,id=form.dataset.id,body=values.get("body"),title=values.get("title")||"";
  if(id){await api("posts/"+id,{method:"PATCH",data:{body,title}});closeModal();await refresh();toast("수정했어요.");return;}
  if(!body.trim()&&!pendingFiles.length)throw Error("내용을 쓰거나 파일을 선택해 주세요.");
  if(kind==="reel"&&!pendingFiles.length)throw Error("릴스에 올릴 영상을 선택해 주세요.");
  const payload={body,title,nonce:draftKey,tint:values.get("tint")||"0",uploads:[],postType:kind==="post"?"social":kind,board:values.get("board")||"free"};
  uploadController=new AbortController();const signal=uploadController.signal,files=pendingFiles.slice(),bar=$(".upload-progress",form),status=$(".upload-status",form);
  if(bar)bar.hidden=!files.length;
  for(const [i,original] of files.entries()){
    let file=original;
    if(kind!=="file"&&/^image\/(jpeg|png|webp|gif)$/.test(original.type)){
      if(!preparedImages.has(original))preparedImages.set(original,await fitImage(original));
      file=preparedImages.get(original);
    }
    if(!form.isConnected)throw Error("업로드를 취소했어요.");
    status.textContent=original.name+" 전송 중";
    const uploaded=await uploadFile(file,fraction=>{bar.value=(i+fraction)/files.length;status.textContent=original.name+" · "+Math.round(fraction*100)+"%";},signal,kind==="file");
    payload.uploads.push(uploaded);
  }
  const result=await api(kind==="story"?"stories":kind==="reel"?"reels":"posts",{method:"POST",data:payload,signal});
  localStorage.removeItem(draftName(kind));await go(kind==="story"?"/":kind==="reel"?"/reels":"/post/"+result.id);toast("공유했어요.");
};

function gallery(post) {
  if(!post.media.length)return "";
  const slides=post.media.map((m,i)=>`<figure>${m.mime.startsWith("video/")?`<video playsinline preload="metadata" controls src="${esc(m.url)}"></video>`:`<img loading="lazy" src="${esc(m.url)}" alt="${esc(post.author)}의 사진 ${i+1}">`}</figure>`).join("");
  return `<div class="gallery" data-id="${post.id}"><div class="slides" tabindex="0" aria-label="첨부 파일">${slides}</div>${post.media.length>1?`<span class="counter">1 / ${post.media.length}</span><button class="step prev" data-action="slide" data-step="-1" aria-label="이전 사진">‹</button><button class="step next" data-action="slide" data-step="1" aria-label="다음 사진">›</button>`:""}</div>`;
}
actions.slide=b=>{const el=$(".slides",b.parentElement);el.scrollTo({left:(Math.round(el.scrollLeft/el.clientWidth)+Number(b.dataset.step))*el.clientWidth,behavior:"smooth"});};
document.addEventListener("scroll",e=>{const el=e.target;if(!el.classList?.contains("slides"))return;const n=$(".counter",el.parentElement);if(n)n.textContent=(1+Math.round(el.scrollLeft/el.clientWidth))+" / "+el.children.length;},true);
function reactButton(p,kind,label,sym,value="",on=false){return `<button data-action="${kind}" data-id="${p.id}" class="${on?"on":""}" title="${label}" aria-label="${label}" ${["like","save","repost"].includes(kind)?`aria-pressed="${!!on}"`:""}><span class="sym" aria-hidden="true">${sym}</span>${value}</button>`;}
function postActions(p){
  return `<div class="bar">${reactButton(p,"like","좋아요",p.liked?"♥":"♡",p.likes||0,p.liked)}
    <a href="/post/${p.id}" data-nav aria-label="댓글 ${p.comment_count}개">◌ <small>${p.comment_count}</small></a>
    ${reactButton(p,"repost","리포스트","↻",p.repost_count||0,p.reposted)}
    ${reactButton(p,"share-post","공유","↗")}<span class="end"></span>${reactButton(p,"save","저장",p.saved?"▣":"▢","",p.saved)}</div>`;
}
export function postCard(p,full=false){
  cardCache.set(p.id,p);
  const long=!full&&(p.more_text||p.more_title||(p.body||"").length>190||(p.body||"").split("\n",6).length>5);
  // This is only a collapsed feed preview. The detail view always renders the complete stored body.
  const caption=long?Array.from((p.body||"").slice(0,380)).slice(0,190).join(""):p.body;
  return `<article class="card post ${p.kind==="reel"?"reel-item":""}" data-post="${p.id}">
    <header class="byline"><div>${person(p.author,p.avatar)} <small>· ${when(p.created_at)}${p.edited_at?" · 수정됨":""}</small></div><button class="quiet" aria-label="게시물 메뉴" data-action="post-menu" data-id="${p.id}">•••</button></header>
    ${gallery(p)}
    <div class="post-body">${p.post_type==="board"?link("/boards?board="+seg(p.board),boards.find(b=>b[0]===p.board)?.[1]||"게시판","tag"):p.post_type==="blog"?link("/blogs","블로그","tag"):""}<h2><a href="/post/${p.id}" data-nav>${esc(p.title)}${p.more_title?"…":""}</a></h2><div class="${full&&p.post_type==="blog"?"blog-prose":"rich"} post-text ${long?"clip":""}">${full&&p.post_type==="blog"?blogMarkup(caption):rich(caption)}</div>
    ${attachmentList(p.attachments)}
    <div class="ai-post-link">${link('/ai?post='+p.id,'✧ MAGI에게 물어보기')}</div>
    ${long?link("/post/"+p.id,"더 읽기","open-post"):""}</div>${postActions(p)}${!full?`<footer class="social-reply">${link('/post/'+p.id,p.comment_count?'댓글 '+p.comment_count+'개 모두 보기':'첫 댓글을 남겨보세요')}<span>대화에 참여하기</span></footer>`:''}</article>`;
}
export function tile(p){
  const m=p.media[0];return `<a class="tile ${m?"has-media":""}" href="/post/${p.id}" data-nav>${m?(m.mime.startsWith("video/")?`<video src="${esc(m.url)}" muted playsinline preload="metadata"></video>`:`<img loading="lazy" src="${esc(m.url)}" alt="">`):""}<strong>${esc((p.title||p.body||p.author).slice(0,100))}</strong>${p.media.length>1?`<small>▣ ${p.media.length}</small>`:p.kind==="reel"?"<small>▶ 릴스</small>":""}</a>`;
}
function redrawPost(p){
  for(const bar of document.querySelectorAll('[data-post="'+p.id+'"]>.bar'))bar.outerHTML=postActions(p);
}
for(const [kind,prop,counter] of [["like","liked","likes"],["repost","reposted","repost_count"],["save","saved",null]]){
  actions[kind]=async b=>{if(!requireLogin())return;const p=cardCache.get(Number(b.dataset.id));if(!p)return;
    const on=!p[prop],result=await api("posts/"+p.id+"/"+kind,{method:on?(kind==="save"?"POST":"PUT"):"DELETE"});
    if(counter)p[counter]=result[counter]??Math.max(0,(p[counter]||0)+(on?1:-1));p[prop]=result[prop]??on;redrawPost(p);
    if(kind==="save"&&location.pathname==="/saved"&&!on)await refresh();
  };
}
document.addEventListener("dblclick",e=>{const g=e.target.closest(".gallery");if(!g||e.target.tagName!=="IMG"||!state.viewer)return;const p=cardCache.get(Number(g.dataset.id));if(p&&!p.liked)$('[data-action="like"]',g.closest("article"))?.click();});
actions["post-menu"]=b=>{const p=cardCache.get(Number(b.dataset.id));if(!p)return;
  modal("게시물 메뉴",`<div class="stack">${link("/post/"+p.id,"게시물 열기")}<button data-action="collection" data-id="${p.id}">컬렉션에 저장</button><button data-action="copy-post" data-id="${p.id}">링크 복사</button><button data-action="quote" data-id="${p.id}">인용 게시물</button><button data-action="report" data-id="${p.id}">신고</button>${state.viewer?.username===p.author?`<button data-action="edit-post" data-id="${p.id}">내용 수정</button>`:""}${state.admin||state.viewer?.username===p.author?`<button class="danger" data-action="delete-post" data-id="${p.id}">게시물 삭제</button>`:""}</div>`);
};
actions.collection=async b=>{
  if(!requireLogin())return;
  const id=b.dataset.id,revision=state.dialogRevision,{collections}=await api("collections");
  if(revision!==state.dialogRevision)return;
  modal("컬렉션에 저장",`<form class="fields" data-form="save-collection" data-id="${id}"><label>컬렉션 이름<input name="name" list="collectionNames" placeholder="기존 이름을 선택하거나 새로 입력"></label><datalist id="collectionNames">${collections.map(c=>`<option value="${esc(c.collection)}"></option>`).join("")}</datalist><p>비워 두면 전체 저장 목록에만 보관해요.</p><button class="accent" type="submit">저장</button></form>`);
};
forms["save-collection"]=async(f,v)=>{
  const name=v.get("name").trim();await api("posts/"+f.dataset.id+"/collection",{method:"PUT",data:{name}});
  closeModal();await refresh();toast(name?"컬렉션에 저장했어요.":"게시물을 저장했어요.");
};
actions.quote=b=>{const p=cardCache.get(+b.dataset.id);if(!p||!requireLogin())return;editor();const form=$('[data-form="publish"]');form.elements.body.value+="\n"+location.origin+"/post/"+p.id;rememberDraft(form);};
actions["delete-post"]=b=>modal("게시물을 삭제할까요?",`<p>삭제하면 사진과 댓글도 함께 삭제됩니다.</p><div class="row"><button data-action="close">취소</button><button class="danger" data-action="confirm-delete-post" data-id="${b.dataset.id}">삭제</button></div>`);
actions["confirm-delete-post"]=async b=>{await api("posts/"+b.dataset.id,{method:"DELETE"});await go("/");toast("삭제했어요.");};
actions.report=b=>{if(requireLogin())modal("게시물 신고",`<form class="fields" data-form="report" data-id="${b.dataset.id}"><label>신고 사유<textarea name="reason" required></textarea></label><button type="submit">관리자에게 보내기</button></form>`);};
forms.report=async(form,v)=>{await api("reports",{method:"POST",data:{target_type:"post",target_id:+form.dataset.id,reason:v.get("reason")}});closeModal();toast("신고를 접수했어요.");};
actions["copy-post"]=async b=>{const url=location.origin+"/post/"+b.dataset.id;try{await navigator.clipboard.writeText(url);closeModal();toast("링크를 복사했어요.");}catch{modal("게시물 링크",`<input readonly value="${esc(url)}" aria-label="링크">`);}};
actions["share-post"]=b=>modal("게시물 공유",`<div class="stack"><button data-action="copy-post" data-id="${b.dataset.id}">링크 복사</button><button data-action="choose-dm" data-id="${b.dataset.id}">친구에게 메시지로 보내기</button></div>`);

export async function loadStories(){return (await api("stories")).stories;}
export function storyStrip(all){
  stories=all;const groups=new Map();
  for(const story of all){if(!groups.has(story.author))groups.set(story.author,[]);groups.get(story.author).push(story);}
  const rings=Array.from(groups.values()).sort((a,b)=>Number(a.every(s=>s.seen))-Number(b.every(s=>s.seen))).map(group=>{
    const s=group[0];return `<button class="story-chip" data-action="open-story" data-name="${esc(s.author)}"><span class="ring ${group.every(v=>v.seen)?"seen":""}">${avatar(s.author,s.avatar)}</span><span>${esc(s.author)}</span></button>`;});
  return `<section class="story-strip" aria-label="스토리"><button class="story-chip" data-action="compose-kind" data-kind="story"><span class="ring add">＋</span><span>내 스토리</span></button>${rings.join("")||'<span class="no-story">첫 스토리를 올려보세요.</span>'}</section>`;
}
let watching=[],highlightGroups=new Map();
export function highlightStrip(rows){
  highlightGroups=new Map();
  for(const item of rows){
    if(!highlightGroups.has(item.label))highlightGroups.set(item.label,[]);
    highlightGroups.get(item.label).push(item);
  }
  if(!rows.length)return "";
  const chips=Array.from(highlightGroups,([label,items])=>`<button class="story-chip" data-action="open-highlight" data-label="${esc(label)}"><span class="ring highlight-cover" style="--story:${tints[items[0].tint]||tints[0]}">✦</span><span>${esc(label)}</span></button>`);
  return `<h2 class="section-heading">하이라이트</h2><section class="story-strip" aria-label="스토리 하이라이트">${chips.join("")}</section>`;
}
actions["open-highlight"]=b=>{watching=(highlightGroups.get(b.dataset.label)||[]).slice().sort((a,b)=>a.created_at-b.created_at);return showStory(0);};
function storyCanvas(s){
  const media=s.media_url||(s.media_id?"/api/media/"+s.media_id:"");
  return `<section class="story-canvas" style="--story:${tints[s.tint]||tints[0]}">${media?(s.mime.startsWith("video/")?`<video src="${media}" controls playsinline></video>`:`<img src="${media}" alt="${esc(s.author)}의 스토리">`):""}<div class="rich">${rich(s.body)}</div></section>`;
}
function storyReplyButton(s){return s.author===state.viewer?.username?"":`<button data-action="story-answer" data-name="${esc(s.author)}" data-id="${esc(s.id)}">메시지로 답장</button>`;}
export async function storyPage(id){
  const {story:s}=await api("stories/"+seg(id));
  if(state.viewer&&s.author!==state.viewer.username)await api("stories/"+seg(id)+"/seen",{method:"POST"});
  return `<div class="page-head"><h1>스토리</h1>${link("/","피드로")}</div><article class="card pad stack"><div class="between row">${person(s.author,"")}<small>${when(s.created_at)}</small></div>${storyCanvas(s)}<div>${storyReplyButton(s)}</div></article>`;
}
actions["story-answer"]=b=>{
  if(!requireLogin())return;
  modal("스토리에 답장",`<form class="fields" data-form="story-answer" data-peer="${esc(b.dataset.name)}" data-id="${esc(b.dataset.id)}"><label>${esc(b.dataset.name)}님에게 보낼 메시지<textarea name="body" rows="3" required></textarea></label><button class="accent" type="submit">답장 보내기</button></form>`);
};
forms["story-answer"]=async(f,v)=>{
  const text=v.get("body");if(!text.trim())throw Error("답장을 입력해 주세요.");
  const body="스토리 답장\n"+location.origin+"/story/"+seg(f.dataset.id)+"\n\n"+text;
  const nonce=f.dataset.nonce||=crypto.randomUUID();
  await api("direct/"+seg(f.dataset.peer),{method:"POST",data:{body,nonce}});
  closeModal();toast("1:1 메시지로 답장했어요.");
};
async function showStory(index) {
  if(index<0||index>=watching.length){closeModal();return;}
  storyIndex=index;const target=watching[index],serial=modal("스토리","불러오는 중…");
  let result;try{result=await api("stories/"+seg(target.id));}catch(e){if(state.dialogRevision===serial)modal("스토리",empty(e.message));return;}
  if(state.dialogRevision!==serial||!$("#modal").open)return;
  const s=storyItem=result.story, own=s.author===state.viewer?.username;
  modal("스토리",`<div class="between row">${person(s.author,target.avatar,true)}<small>${when(s.created_at)} · ${index+1}/${watching.length}</small></div>
    <div class="story-progress"><i style="width:${100*(index+1)/watching.length}%"></i></div>${storyCanvas(s)}${storyReplyButton(s)}
    <div class="between row"><button data-action="story-prev" ${index===0?"disabled":""}>이전</button>${own?`<button data-action="story-viewers">조회자</button><button data-action="edit-highlight">${s.highlight?"하이라이트 관리":"하이라이트에 추가"}</button>`:""}${own||state.admin?'<button data-action="story-delete" class="danger">삭제</button>':""}<button data-action="story-next">${index===watching.length-1?"닫기":"다음"}</button></div>`);
  if(state.viewer&&!own){await api("stories/"+seg(s.id)+"/seen",{method:"POST"});target.seen=1;const ring=Array.from(document.querySelectorAll('[data-action="open-story"]')).find(b=>b.dataset.name===s.author);if(ring&&stories.filter(v=>v.author===s.author).every(v=>v.seen))$(".ring",ring).classList.add("seen");}
}
actions["open-story"]=b=>{const groups=stories.filter(s=>s.author===b.dataset.name).reverse();watching=groups;return showStory(Math.max(0,groups.findIndex(s=>!s.seen)));};
actions["story-prev"]=()=>showStory(storyIndex-1);actions["story-next"]=()=>showStory(storyIndex+1);
actions["edit-highlight"]=()=>{
  const s=storyItem;modal("하이라이트 관리",`<form class="fields" data-form="set-highlight" data-id="${esc(s.id)}"><label>하이라이트 이름<input name="label" value="${esc(s.highlight||"")}" placeholder="예: 우리들의 여름" required></label><p>이름이 같은 스토리는 프로필에 함께 모여요.</p><button type="submit" class="accent">저장</button>${s.highlight?`<button type="button" data-action="remove-highlight" data-id="${esc(s.id)}">하이라이트에서 빼기</button>`:""}</form>`);
};
forms["set-highlight"]=async(f,v)=>{await api("stories/"+seg(f.dataset.id)+"/highlight",{method:"PUT",data:{label:v.get("label")}});closeModal();await refresh();toast("프로필에 하이라이트를 저장했어요.");};
actions["remove-highlight"]=async b=>{await api("stories/"+seg(b.dataset.id)+"/highlight",{method:"DELETE"});closeModal();await refresh();toast("하이라이트에서 뺐어요.");};
actions["story-viewers"]=async()=>{const serial=state.dialogRevision;const {viewers}=await api("stories/"+seg(storyItem.id)+"/viewers");if(state.dialogRevision!==serial)return;modal("스토리 조회자",viewers.map(v=>`<div class="list-row">${link("/profile/"+seg(v.viewer),v.viewer)}<small>${when(v.first_seen)}</small></div>`).join("")||empty("아직 로그인한 조회자가 없어요."));};
actions["story-delete"]=()=>modal("스토리를 삭제할까요?",'<div class="row"><button data-action="close">취소</button><button class="danger" data-action="story-delete-yes">삭제</button></div>');
actions["story-delete-yes"]=async()=>{await api("stories/"+seg(storyItem.id),{method:"DELETE"});closeModal();await refresh();};
