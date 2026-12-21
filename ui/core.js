export const $=(selector,root=document)=>root.querySelector(selector);
export const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const seg=encodeURIComponent;
export const state={viewer:null,admin:null,adminToken:"",unread:{},revision:0,dialogRevision:0};
export const actions=Object.create(null), forms=Object.create(null);
export const logo="/assets/knh-logo.png";

export async function api(path,{method="GET",data,signal}={}) {
  const headers=new Headers();
  const userToken=localStorage.getItem("knhUserToken");
  if (userToken) headers.set("x-user-token",userToken);
  if (state.adminToken) headers.set("x-admin-token",state.adminToken);
  let body;
  if (data instanceof FormData || data instanceof Blob) body=data;
  else if (data!==undefined) {headers.set("Content-Type","application/json");body=JSON.stringify(data);}
  const response=await fetch("/api/"+path,{method,headers,body,signal,cache:"no-store"});
  const result=await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(result.error||(response.status===413?"파일이나 글이 저장소 한도를 넘었어요.":"요청을 처리하지 못했어요. 다시 시도해 주세요."));
  return result;
}
export async function syncSession() {
  const session=await api("session");
  Object.assign(state,session);
  document.dispatchEvent(new Event("knh-session"));
}
let toastTimer;
export function toast(message) {
  $("#toast").textContent=message;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("#toast").textContent="",2800);
}
export function modal(title,content) {
  state.dialogRevision++;
  $("#dialogTitle").textContent=title;
  $("#dialogContent").innerHTML=content+'<p class="form-error" role="alert"></p>';
  if (!$("#modal").open) $("#modal").showModal();
  return state.dialogRevision;
}
export function closeModal() {state.dialogRevision++;if($("#modal").open)$("#modal").close();}
export function requireLogin() {if(state.viewer)return true;actions.login();return false;}
export function refresh() {return state.reload?.();}
export function go(path) {
  closeModal();
  if (path!==location.pathname+location.search) history.pushState({},"",path);
  window.scrollTo({top:0,behavior:"instant"});return refresh();
}
export function rich(text) {
  const source=String(text||"");
  const pattern=/https?:\/\/[^\s<>"']+|(?:[#@])[\p{L}\p{N}_]+/gu;
  let result="",last=0;
  for(const hit of source.matchAll(pattern)) {
    result+=esc(source.slice(last,hit.index));const token=hit[0];
    if (token.startsWith("http")) result+=`<a href="${esc(token)}" target="_blank" rel="nofollow noopener noreferrer">${esc(token)}</a>`;
    else {
      const path=token[0]==="#"?"/explore?q="+seg(token):"/profile/"+seg(token.slice(1));
      result+=`<a href="${path}" data-nav>${esc(token)}</a>`;
    }
    last=hit.index+token.length;
  }
  return result+esc(source.slice(last));
}
export function avatar(name,url,small=false) {
  const src=typeof url==="string"&&(url.startsWith("/api/avatars/")||/^data:image\/(?:jpeg|png|webp|gif);base64,/i.test(url))?url:logo;
  return `<img class="avatar ${small?"mini":""}" loading="lazy" src="${esc(src)}" alt="">`;
}
export function person(name,url,small=false) {
  return `<a class="person" href="/profile/${seg(name)}" data-nav>${avatar(name,url,small)}<span>${esc(name)}</span></a>`;
}
export function when(value) {
  const d=new Date(typeof value==="string"&&/^\d{4}-\d\d-\d\d /.test(value)?value.replace(" ","T")+"Z":value);
  if(!Number.isFinite(d.getTime()))return "";
  const mins=Math.max(0,Math.floor((Date.now()-d)/60000));
  if(mins<1)return "방금";if(mins<60)return mins+"분 전";if(mins<1440)return Math.floor(mins/60)+"시간 전";
  return new Intl.DateTimeFormat("ko-KR",{month:"short",day:"numeric",...(d.getFullYear()!==new Date().getFullYear()?{year:"numeric"}:{})}).format(d);
}
export function dateTime(value){const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString("ko-KR"):"";}
export function empty(message){return `<p class="empty">${esc(message)}</p>`;}
export function signInCard(message){return `<section class="card pad stack"><p>${esc(message)}</p><div><button class="accent" data-action="login">로그인</button></div></section>`;}
export const link=(href,label,css="pill")=>`<a href="${esc(href)}" class="${css}" data-nav>${esc(label)}</a>`;
export function profilePath(name){return "/profile/"+seg(name);}
export function installEvents() {
  document.addEventListener("pointerover",e=>{
    const control=e.target.closest("button,a[data-nav]");
    if(control&&!control.title)control.title=control.getAttribute("aria-label")||control.textContent.trim();
  });
  document.addEventListener("click",async event=>{
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
    const nav=event.target.closest("a[data-nav]");
    if(nav){event.preventDefault();await go(nav.pathname+nav.search);return;}
    const button=event.target.closest("[data-action]");
    if(!button||button.disabled||!actions[button.dataset.action])return;
    event.preventDefault();if(button.dataset.busy)return;
    button.dataset.busy="1";
    try{await actions[button.dataset.action](button,event);}catch(e){toast(e.message);}finally{delete button.dataset.busy;}
  });
  document.addEventListener("submit",async event=>{
    const form=event.target,handler=forms[form.dataset.form||form.id];
    if(!handler)return;event.preventDefault();if(form.dataset.busy)return;form.dataset.busy="1";
    const submit=$("button[type=submit]",form);if(submit)submit.disabled=true;
    const error=$(".form-error",form)||($("#modal").open?$(".form-error",$("#dialogContent")):null);
    if(error)error.textContent="";
    try{await handler(form,new FormData(form));}catch(e){if(error?.isConnected)error.textContent=e.message;else toast(e.message);}
    finally{delete form.dataset.busy;if(submit)submit.disabled=false;}
  });
  $("#modal").addEventListener("click",event=>{if(event.target===$("#modal")&&event.clientX){const b=$("#modal").getBoundingClientRect();if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)closeModal();}});
  $("#modal").addEventListener("close",()=>{if(!$("#modal").open){state.dialogRevision++;$("#dialogContent").replaceChildren();}});
  actions.close=closeModal;
  window.addEventListener("popstate",()=>{closeModal();refresh();});
}
