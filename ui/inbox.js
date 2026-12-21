import {$,actions,api,avatar,empty,esc,forms,go,link,modal,person,profilePath,refresh,requireLogin,rich,seg,signInCard,state,syncSession,when} from "./core.js";

const peerPath=name=>"/messages/"+seg(name);
const eventTitle={like:"게시물을 좋아합니다.",comment:"게시물에 댓글을 남겼습니다.",comment_like:"회원님의 댓글을 좋아합니다.",reply:"회원님의 댓글에 답글을 남겼습니다.",follow:"회원님을 팔로우합니다.",mention:"회원님을 언급했습니다."};
let conversation=null;
function directLink(name,share){return peerPath(name)+(share?"?share="+encodeURIComponent(share):"");}
function peopleLinks(people,share) {
  return people.map(p=>`<a class="list-row" data-nav href="${directLink(p.username,share)}">${avatar(p.username,p.avatar,true)}<strong>${esc(p.username)}</strong></a>`).join("")||empty("검색 결과가 없어요.");
}
actions["choose-dm"]=async b=>{
  if(!requireLogin())return;
  const share=b?.dataset.id||"";
  const gen=modal(share?"게시물 보낼 친구":"새 대화",`<form data-form="find-peer" data-share="${esc(share)}" class="inline-form"><input name="q" placeholder="아이디로 친구 찾기" aria-label="친구 아이디"><button type="submit">검색</button></form><div id="peerResults">불러오는 중…</div>`);
  const {people}=await api("people");
  if(gen===state.dialogRevision)$("#peerResults").innerHTML=peopleLinks(people.filter(p=>p.username!==state.viewer.username),share);
};
forms["find-peer"]=async(f,v)=>{const {people}=await api("people?q="+seg(v.get("q")));if(f.isConnected)$("#peerResults").innerHTML=peopleLinks(people.filter(p=>p.username!==state.viewer.username),f.dataset.share);};
function bubble(m,me){
  return `<div class="bubble ${m.sender===me?"mine":""}" data-message="${m.id}"><div class="rich">${rich(m.body)}</div>${m.post_id?link("/post/"+m.post_id,"공유한 게시물 ↗","tag"):!m.body?"<small>삭제된 게시물</small>":""}<small>${when(m.created_at)}${m.sender===me&&m.seen_at?" · 읽음":""}</small></div>`;
}
async function markRead(peer,messages) {
  const through=messages.filter(m=>m.recipient===state.viewer?.username&&!m.seen_at).at(-1)?.id;
  if(!through||!document.hasFocus()||document.hidden)return;
  await api("direct/"+seg(peer)+"/read",{method:"POST",data:{through}});
  for(const m of messages)if(m.recipient===state.viewer?.username&&m.id<=through&&!m.seen_at)m.seen_at=Date.now();
  await syncSession();
}
export async function inboxPage(peer,ticket) {
  if(!state.viewer)return signInCard("로그인하면 친구와 1:1 메시지를 주고받을 수 있어요.");
  if(!peer){
    conversation=null;
    const {threads}=await api("direct");
    return `<div class="page-head"><h1>메시지</h1><button data-action="choose-dm" class="accent">새 대화</button></div><section class="card pad">${threads.map(t=>`<a class="list-row" href="${peerPath(t.peer)}" data-nav>${avatar(t.peer,t.avatar)}<span><strong>${esc(t.peer)}</strong><span class="snippet">${esc(t.preview||(t.post_id?"공유한 게시물":"메시지"))}</span></span><small class="end">${when(t.created_at)}</small>${t.unread?`<i class="count">${t.unread}</i>`:""}</a>`).join("")||empty("아직 대화가 없어요. 새 대화에서 친구를 찾아보세요.")}</section>`;
  }
  const [{messages,before},{profile}]=await Promise.all([api("direct/"+seg(peer)),api("people/"+seg(peer))]);
  if(ticket!==state.revision)return "";
  conversation={peer,before,messages,revision:ticket,loading:false};
  const share=new URLSearchParams(location.search).get("share");const post=share&&/^[1-9]\d*$/.test(share)?share:"";
  return `<div class="page-head"><h1>메시지</h1>${link("/messages","대화 목록")}</div><section class="card pad stack">
    ${person(peer,profile.avatar)}<button data-action="call-start" data-peer="${esc(peer)}">☎ 음성 통화 BETA</button><div id="olderDirect">${before?'<button data-action="older-direct">이전 메시지</button>':""}</div>
    <div class="chatlog" id="directLog" aria-label="대화 내용">${messages.map(m=>bubble(m,state.viewer.username)).join("")||empty("첫 메시지를 보내보세요.")}</div>
    ${post?`<div class="lock">보낼 게시물 · ${link("/post/"+post,"#"+post)} ${link(peerPath(peer),"첨부 해제")}</div>`:""}
    <form class="inline-form" data-form="send-direct" data-name="${esc(peer)}" data-post="${post}"><textarea name="body" rows="2" placeholder="메시지 보내기" aria-label="메시지" ${post?"":"required"}></textarea><button class="accent" type="submit">보내기</button></form></section>`;
}
export function afterInboxMount(){
  const chat=$("#directLog");if(chat&&conversation){chat.scrollTop=chat.scrollHeight;markRead(conversation.peer,conversation.messages).catch(()=>{});}
}
export async function pollConversation() {
  const current=conversation,chat=$("#directLog");
  if(!chat||!current||current.revision!==state.revision||current.loading||document.hidden)return;
  current.loading=true;
  try{
    const {messages,read_through}=await api("direct/"+seg(current.peer)+"?after="+(current.messages.at(-1)?.id||0));
    if(current!==conversation||!chat.isConnected)return;
    const stick=chat.scrollHeight-chat.scrollTop-chat.clientHeight<65;
    for(const m of current.messages){if(m.sender===state.viewer.username&&!m.seen_at&&m.id<=read_through){m.seen_at=true;const label=chat.querySelector('[data-message="'+m.id+'"] small:last-child');if(label)label.textContent=when(m.created_at)+" · 읽음";}}
    if(messages.length&&!current.messages.length)chat.replaceChildren();
    for(const m of messages){chat.insertAdjacentHTML("beforeend",bubble(m,state.viewer.username));current.messages.push(m);}
    if(stick)chat.scrollTop=chat.scrollHeight;
    await markRead(current.peer,current.messages);
  }finally{current.loading=false;}
}
actions["older-direct"]=async b=>{
  const c=conversation;if(!c?.before)return;
  const {messages,before}=await api("direct/"+seg(c.peer)+"?before="+c.before);
  if(c!==conversation||c.revision!==state.revision)return;
  const log=$("#directLog"),height=log.scrollHeight;
  log.insertAdjacentHTML("afterbegin",messages.map(m=>bubble(m,state.viewer.username)).join(""));log.scrollTop+=log.scrollHeight-height;
  c.messages.unshift(...messages);c.before=before;if(!before)b.remove();
};
forms["send-direct"]=async(f,v)=>{
  const peer=f.dataset.name,post=f.dataset.post,body=v.get("body");
  const nonce=f.dataset.nonce||=crypto.randomUUID();
  await api("direct/"+seg(peer),{method:"POST",data:{body,post_id:post?Number(post):null,nonce}});
  if(!f.isConnected)return;
  delete f.dataset.nonce;f.reset();if(post){await go(peerPath(peer));return;}
  await pollConversation();const log=$("#directLog");if(log)log.scrollTop=log.scrollHeight;
};
function eventRows(events){return events.map(e=>`<a class="list-row" data-nav href="${e.post_id?"/post/"+e.post_id:profilePath(e.actor)}">${avatar(e.actor,"",true)}<span><strong>${esc(e.actor)}</strong>님이 ${esc(eventTitle[e.kind]||"활동했습니다.")}<small> · ${when(e.created_at)}</small></span>${e.seen?"":'<i class="unseen end" aria-label="새 알림"></i>'}</a>`).join("");}
export async function activityPage() {
  if(!state.viewer)return signInCard("로그인하면 좋아요, 댓글, 멘션, 새 팔로워 알림을 확인할 수 있어요.");
  const {events,next}=await api("activity");
  return `<div class="page-head"><h1>활동 알림</h1>${events.length?`<button data-action="read-activity" data-id="${events[0].id}">모두 읽음</button>`:""}</div><section id="events" class="card pad">${eventRows(events)||empty("새 활동이 여기에 표시됩니다.")}</section>${next?`<button data-action="more-events" data-next="${next}">이전 알림</button>`:""}`;
}
actions["read-activity"]=async b=>{await api("activity",{method:"POST",data:{through:Number(b.dataset.id)}});await syncSession();await refresh();};
actions["more-events"]=async b=>{const {events,next}=await api("activity?offset="+b.dataset.next);if(!b.isConnected)return;$("#events").insertAdjacentHTML("beforeend",eventRows(events));if(next)b.dataset.next=next;else b.remove();};
