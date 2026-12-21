import {$,actions,api,avatar,closeModal,empty,esc,forms,go,installEvents,link,modal,person,profilePath,refresh,requireLogin,rich,seg,signInCard,state,syncSession,toast,when} from "./core.js";
import {cardCache,highlightStrip,loadStories,postCard,storyPage,storyStrip,tile} from "./publishing.js";
import {activityPage,afterInboxMount,inboxPage,pollConversation} from "./inbox.js";
import {loadAppearance,loungePage,managePage,pollLounge,wikiPage} from "./community.js";
import {hubPage} from "./hybrid.js";
import {downloadPage} from "./transfers.js";
import {infoPage} from "./pages.js";
import {gamesPage,ratingsPage} from './beta.js';
import './calls.js';
import {aiPage} from './ai.js';
import {sanctionsPage} from './sanctions.js';
import {rightsPage} from './rights.js';
import {roomsPage,pollRoom,notificationSettings} from './rooms.js';

const menu=[["/","⌂","피드"],["/boards","▤","게시판"],["/videos","▷","영상관"],["/blogs","✎","블로그"],["/files","⇩","파일 자료실"],["/explore","⌕","둘러보기"],["/reels","▶","릴스"],["/messages","✉","메시지","direct"],["/activity","♡","활동 알림","activity"],["/saved","▢","저장됨"],["/profile","◎","내 프로필"],["/lounge","◌","라운지"],["/wiki","▤","위키"]];
let activeList=null,overview=null,overviewAt=0;
menu.push(['/games','◇','미니게임 BETA'],['/ratings','↗','코딩 레이팅']);
menu.splice(1,0,['/ai','✧','MAGI AI']);
menu.splice(1,0,['/sanctions','⚑','운영 통지','sanctions']);
menu.splice(1,0,['/rights','⚖','권리·문의 센터']);
menu.splice(1,0,['/rooms','#','채팅방'],['/notifications','♧','알림 설정']);
let reelObserver=null;
function watchReels(){
  if(location.pathname!=="/reels"||!("IntersectionObserver" in window)||matchMedia("(prefers-reduced-motion: reduce)").matches||navigator.connection?.saveData)return;
  reelObserver??=new IntersectionObserver(entries=>{
    for(const e of entries){
      if(e.intersectionRatio>=.6&&!document.hidden)e.target.play().catch(()=>{});else e.target.pause();
    }
  },{threshold:[0,.6]});
  for(const video of document.querySelectorAll(".reel-item video:not([data-observed])")){
    video.dataset.observed="1";video.muted=true;video.loop=true;reelObserver.observe(video);
  }
}
function pathParts(){return location.pathname.split("/").filter(Boolean).map(v=>decodeURIComponent(v));}
function navItem([href,icon,label,badge]){
  const here=location.pathname===href || (href!=="/"&&location.pathname.startsWith(href+"/"));
  const count=state.unread?.[badge]||0;
  return `<a href="${href}" data-nav ${here?'aria-current="page"':""}><span class="nav-icon" aria-hidden="true">${icon}</span><span>${label}</span>${badge?`<i data-count="${badge}">${count||""}</i>`:""}</a>`;
}
function updateNav(){
  $("#desktopNav").innerHTML=menu.filter(x=>["/","/explore","/messages","/rooms","/ai","/profile","/activity"].includes(x[0])).map(navItem).join("")+'<details><summary>더 보기</summary><nav>'+menu.filter(x=>!["/","/explore","/messages","/rooms","/ai","/profile","/activity"].includes(x[0])).map(navItem).join("")+"</nav></details>";
  $("#mobileNav").innerHTML=menu.filter(v=>["/","/explore","/reels","/messages","/profile"].includes(v[0])).map(navItem).join("");
  $("#account").textContent=state.viewer?.username||"로그인";
  document.querySelectorAll("[data-count]").forEach(n=>n.textContent=state.unread?.[n.dataset.count]||"");
}
actions.more=()=>modal("전체 메뉴",`<nav class="tools">${[...menu,["/manage","⚙","관리자"]].map(([href,icon,label])=>link(href,icon+" "+label)).join("")}</nav><div class="row"><button data-action="theme">화면 설정</button><button data-action="account">${state.viewer?"내 계정":"로그인"}</button></div>`);
forms.globalSearch=(f,v)=>go("/explore?q="+seg(v.get("q").trim()));
actions.reload=refresh;
function sortChoices(sort){return `<label class="subtle"><select aria-label="게시물 정렬" id="sortBy">${[["latest","최신순"],["popular","좋아요순"],["comments","댓글순"]].map(([k,l])=>`<option value="${k}" ${k===sort?"selected":""}>${l}</option>`).join("")}</select></label>`;}
document.addEventListener("change",e=>{if(e.target.id==="sortBy"){const url=new URL(location.href);url.searchParams.set("sort",e.target.value);go(url.pathname+url.search);}});
function moreButton(next){return next!=null?'<button class="more-btn" data-action="more-posts">게시물 더 보기</button>':"";}
function listMarkup(result,mode){
  return `<div id="postList" class="${mode==="grid"?"grid":"stack"}">${result.posts.map(p=>mode==="grid"?tile(p):postCard(p)).join("")}</div>${moreButton(result.next)}`;
}
function rememberList(params,mode,result,ticket){if(ticket===state.revision)activeList={params,mode,next:result.next,ticket};}
actions["more-posts"]=async b=>{
  const list=activeList;if(!list||list.next==null)return;
  const params=new URLSearchParams(list.params);params.set("offset",list.next);
  const result=await api("stream?"+params);
  if(list!==activeList||!b.isConnected)return;
  $("#postList").insertAdjacentHTML("beforeend",result.posts.map(p=>list.mode==="grid"?tile(p):postCard(p)).join(""));
  list.next=result.next;if(result.next==null)b.remove();watchReels();
};
async function feedPage(ticket){
  const url=new URL(location.href),following=url.searchParams.get("view")==="following",sort=url.searchParams.get("sort")||"latest";
  if(following&&!state.viewer)return "<h1>팔로잉 피드</h1>"+signInCard("팔로우한 친구들의 게시물을 모아 볼 수 있어요.");
  const params=new URLSearchParams({view:following?"following":"home",sort,preview:"1"});
  const [result,stories]=await Promise.all([api("stream?"+params),loadStories()]);
  if(ticket!==state.revision)return "";rememberList(params,"feed",result,ticket);
  const topics=[...new Set(result.posts.flatMap(p=>[...(p.body+" "+p.title).matchAll(/#[\p{L}\p{N}_]+/gu)].map(m=>m[0])))].slice(0,6);
  return `<section class="social-feed"><div class="page-head social-heading"><div><small class="social-eyebrow">YOUR PEOPLE. YOUR MOMENTS.</small><h1>우리의 지금</h1></div>${sortChoices(sort)}</div>${storyStrip(stories)}<section class="card social-compose"><div class="row">${avatar(state.viewer?.username||"KNH",state.viewer?.avatar)}<button class="compose-prompt" data-action="compose">${state.viewer?esc(state.viewer.username)+"님, 오늘 어떤 일이 있었나요?":"지금 떠오른 이야기를 나눠보세요"}</button></div><div class="tools"><button data-action="compose">▧ 사진·일상</button><button data-action="compose-kind" data-kind="reel">▷ 릴스</button>${link("/rooms","# 채팅방")}</div></section><nav class="social-tabs" aria-label="피드 선택">${link("/","최신",!following&&sort!=="popular"?"active":"")}${link("/?view=following","팔로잉",following?"active":"")}${link("/?sort=popular","인기",!following&&sort==="popular"?"active":"")}</nav>${topics.length?`<nav class="social-topics" aria-label="피드 해시태그">${topics.map(t=>link("/explore?q="+seg(t),t)).join("")}</nav>`:""}<div class="stack social-posts">${result.posts.length?listMarkup(result,"feed"):empty(following?"팔로우한 친구의 첫 게시물을 기다리고 있어요.":"첫 게시물을 올려보세요.")}</div><nav class="hub-shortcuts" aria-label="콘텐츠 종류">${[["boards","게시판"],["videos","영상관"],["blogs","블로그"],["files","파일 자료실"]].map(([k,n])=>link("/"+k,n)).join("")}</nav></section>`;
}
async function discovery(ticket,view){
  const url=new URL(location.href),q=url.searchParams.get("q")||"",sort=url.searchParams.get("sort")||(view==="explore"?"popular":"latest");
  const title={explore:"둘러보기",saved:"저장한 게시물",reels:"릴스"}[view];
  if(view==="saved"&&!state.viewer)return "<h1>"+title+"</h1>"+signInCard("로그인하면 저장해 둔 게시물을 볼 수 있어요.");
  const params=new URLSearchParams({view,q,sort,preview:"1"});
  const collection=view==="saved"?url.searchParams.get("collection")||"":"";
  if(collection)params.set("collection",collection);
  const [result,people,{collections}]=await Promise.all([
    api("stream?"+params),view==="explore"&&q?api("people?q="+seg(q.replace(/^@/,""))):{people:[]},
    view==="saved"?api("collections"):{collections:[]}
  ]);
  const folders=view==="saved"&&collections.length?`<nav class="tabs" aria-label="저장 컬렉션">${link("/saved?sort="+seg(sort),"전체",collection?"pill":"pill active")}${collections.map(c=>link("/saved?sort="+seg(sort)+"&collection="+seg(c.collection),c.collection+" ("+c.total+")",collection===c.collection?"pill active":"pill")).join("")}</nav>`:"";
  const mode=view==="explore"?"grid":"feed";rememberList(params,mode,result,ticket);
  let topics="";
  if(view==="explore"&&!q){const tags=new Set();for(const p of result.posts)for(const m of (p.body+" "+p.title).matchAll(/#[\p{L}\p{N}_]+/gu))tags.add(m[0]);
    topics=Array.from(tags).slice(0,8).map(tag=>link("/explore?q="+seg(tag),tag)).join("");}
  return `<div class="page-head"><h1>${title}</h1>${view==="reels"?'<button data-action="compose-kind" data-kind="reel" class="accent">릴스 만들기</button>':sortChoices(sort)}</div>
    ${q?`<p class="subtle">‘${esc(q)}’ 검색 결과</p>`:""}${people.people.length?`<h2 class="section-heading">사람</h2><div class="tools">${people.people.map(p=>person(p.username,p.avatar,true)).join("")}</div><h2 class="section-heading">게시물</h2>`:""}
    ${folders}${topics?`<nav class="tabs">${topics}</nav>`:""}<div class="stack">${result.posts.length?listMarkup(result,mode):empty(view==="reels"?"아직 릴스가 없어요. 첫 영상을 올려보세요.":view==="saved"?"게시물의 저장 버튼을 누르면 여기에 모여요.":"이 검색어에 맞는 게시물이 없어요.")}</div>`;
}
function commentRow(c){
  const canPin=!c.parent_id&&(state.admin||(state.viewer&&cardCache.get(c.post_id)?.author===state.viewer.username));
  return `<div class="comment">${person(c.author,c.avatar,true)} <time>${when(c.created_at)}</time>${c.pinned?'<small class="pin-label">고정된 댓글</small>':""}<div class="rich">${rich(c.body)}</div>
    <div class="comment-actions"><button class="quiet" data-action="comment-like" data-id="${c.id}" aria-label="댓글 좋아요" aria-pressed="${!!c.liked}">${c.liked?"♥":"♡"} ${c.likes}</button>
    <button class="quiet" data-action="reply" data-id="${c.id}" data-name="${esc(c.author)}">답글</button>${c.replies?`<button class="quiet" data-action="comment-thread" data-id="${c.id}">답글 ${c.replies}개 보기</button>`:""}
    ${canPin?`<button class="quiet" data-action="pin-comment" data-id="${c.id}" data-pinned="${c.pinned}">${c.pinned?"고정 해제":"고정"}</button>`:""}
    ${state.admin||state.viewer?.username===c.author?`<button class="quiet danger" data-action="confirm-content" data-path="comments/${c.id}">삭제</button>`:""}</div></div>`;
}
async function postPage(id){
  const [{post},{comments,next}]=await Promise.all([api("stream/"+id),api("posts/"+id+"/comments")]);
  return `<div class="page-head"><h1>게시물</h1>${link("/","피드로")}</div><div class="stack">${postCard(post,true)}<section class="card pad"><h2>댓글 ${post.comment_count}</h2>
    <div id="replyTarget" hidden><span></span> <button class="quiet" data-action="cancel-reply">취소</button></div>
    <form data-form="comment" data-id="${post.id}" class="inline-form"><textarea name="body" rows="2" placeholder="댓글을 남겨보세요" aria-label="댓글" required></textarea><button type="submit">게시</button></form>
    <div id="comments">${comments.map(commentRow).join("")}</div>${next!=null?`<button data-action="older-comments" data-id="${post.id}" data-next="${next}">이전 댓글</button>`:""}</section></div>`;
}
forms.comment=async(f,v)=>{
  if(!requireLogin())return;
  const parent=f.dataset.parent?Number(f.dataset.parent):null;
  await api("posts/"+f.dataset.id+"/comments",{method:"POST",data:{body:v.get("body"),parent_id:parent}});await refresh();
  if(parent)await showThread(parent);
};
actions.reply=b=>{
  if(!requireLogin())return;
  const f=$('[data-form="comment"]'),target=$("#replyTarget");
  if(!f||!target)return;
  closeModal();f.dataset.parent=b.dataset.id;target.hidden=false;$("span",target).textContent="@"+b.dataset.name+"에게 답글 작성";f.elements.body.focus();
};
actions["cancel-reply"]=()=>{const f=$('[data-form="comment"]');delete f.dataset.parent;$("#replyTarget").hidden=true;f.elements.body.focus();};
actions["comment-like"]=async b=>{
  if(!requireLogin())return;
  const id=b.dataset.id,on=b.getAttribute("aria-pressed")!=="true";
  const result=await api("comments/"+id+"/like",{method:on?"PUT":"DELETE"});
  for(const button of document.querySelectorAll('[data-action="comment-like"][data-id="'+id+'"]')){
    button.setAttribute("aria-pressed",String(result.liked));button.textContent=(result.liked?"♥":"♡")+" "+result.likes;
  }
};
actions["pin-comment"]=async b=>{await api("comments/"+b.dataset.id+"/pin",{method:b.dataset.pinned==="1"?"DELETE":"PUT"});closeModal();await refresh();};
async function showThread(id){
  const revision=modal("답글","불러오는 중…");
  let data;try{data=await api("comments/"+id+"/replies");}catch(e){if(revision===state.dialogRevision)modal("답글",empty(e.message));return;}
  if(revision!==state.dialogRevision||!$("#modal").open)return;
  const {parent,comments,next}=data;
  modal("답글",`<section class="thread-parent">${commentRow({...parent,replies:0})}</section><div id="threadReplies">${comments.map(commentRow).join("")||empty("아직 답글이 없어요.")}</div>${next!=null?`<button data-action="more-replies" data-id="${id}" data-next="${next}">다음 답글</button>`:""}`);
}
actions["comment-thread"]=b=>showThread(b.dataset.id);
actions["more-replies"]=async b=>{const {comments,next}=await api("comments/"+b.dataset.id+"/replies?offset="+b.dataset.next);if(!b.isConnected)return;$("#threadReplies").insertAdjacentHTML("beforeend",comments.map(commentRow).join(""));if(next!=null)b.dataset.next=next;else b.remove();};
actions["older-comments"]=async b=>{const {comments,next}=await api("posts/"+b.dataset.id+"/comments?offset="+b.dataset.next);if(!b.isConnected)return;$("#comments").insertAdjacentHTML("beforeend",comments.map(commentRow).join(""));if(next!=null)b.dataset.next=next;else b.remove();};
async function profilePage(name,ticket){
  if(!name&&!state.viewer)return "<h1>내 프로필</h1>"+signInCard("내 프로필과 게시물을 관리하려면 로그인해 주세요.");
  name=name||state.viewer.username;const params=new URLSearchParams({view:"profile",user:name,preview:"1"});
  const [{profile:p},result,{highlights}]=await Promise.all([api("people/"+seg(name)),api("stream?"+params),api("highlights/"+seg(name))]);
  if(ticket!==state.revision)return "";
  const own=name===state.viewer?.username,feed=new URLSearchParams(location.search).get("layout")==="list",mode=feed?"feed":"grid";
  rememberList(params,mode,result,ticket);
  return `<section class="card pad"><div class="profile-head">${avatar(p.username,p.avatar)}<div><h1>${esc(p.username)}</h1><div class="metrics"><span>게시물 <b>${p.posts}</b></span><button data-action="follow-list" data-name="${esc(name)}" data-kind="followers">팔로워 <b>${p.followers}</b></button><button data-action="follow-list" data-name="${esc(name)}" data-kind="following">팔로잉 <b>${p.following}</b></button></div></div></div>
    <div class="rich profile-bio">${rich(p.bio)}</div><div class="tools">${own?'<button class="accent" data-action="edit-profile">프로필 편집</button><button data-action="account">내 계정</button>':`<button class="accent" data-action="follow" data-name="${esc(name)}" data-on="${p.subscribed?1:0}">${p.subscribed?"팔로잉 취소":"팔로우"}</button>${p.registered?link("/messages/"+seg(name),"메시지"):""}`}</div></section>
    ${highlightStrip(highlights)}<h2 class="section-heading">게시물</h2><div class="tabs">${link(profilePath(name),"격자",feed?"pill":"pill active")}${link(profilePath(name)+"?layout=list","목록",feed?"pill active":"pill")}</div><div class="stack">${result.posts.length?listMarkup(result,mode):empty("아직 게시물이 없어요.")}</div>`;
}
actions.follow=async b=>{if(!requireLogin())return;await api("subscriptions/"+seg(b.dataset.name),{method:b.dataset.on==="1"?"DELETE":"POST"});await refresh();};
actions["follow-list"]=async b=>{const {name,kind}=b.dataset;const {people,next}=await api("people/"+seg(name)+"/"+kind);modal(kind==="followers"?"팔로워":"팔로잉",`<div id="followRows">${people.map(p=>'<div class="list-row">'+person(p.username,p.avatar)+'</div>').join("")||empty("아직 회원이 없어요.")}</div>${next!=null?`<button data-action="more-people" data-name="${esc(name)}" data-kind="${kind}" data-next="${next}">더 보기</button>`:""}`);};
actions["more-people"]=async b=>{const {name,kind,next}=b.dataset,r=await api("people/"+seg(name)+"/"+kind+"?offset="+next);if(!b.isConnected)return;$("#followRows").insertAdjacentHTML("beforeend",r.people.map(p=>'<div class="list-row">'+person(p.username,p.avatar)+'</div>').join(""));if(r.next!=null)b.dataset.next=r.next;else b.remove();};
async function sidebar(ticket){
  if(!overview||Date.now()-overviewAt>60000){const x=await api("overview");overview=x;overviewAt=Date.now();}
  if(ticket!==state.revision)return;
  const {members,settings,stats}=overview;
  const announcement=settings.announcement?`<section class="side-box"><h2>공지</h2><p class="rich">${rich(settings.announcement)}</p></section>`:"";
  $("#aside").innerHTML=announcement+`<section class="side-box"><h2>KNH 커뮤니티</h2><small>회원 ${stats.members} · 게시물 ${stats.posts}</small>${settings.pinned_post_id?`<div>${link("/post/"+Number(settings.pinned_post_id),"고정 게시물 보기","open-post")}</div>`:""}</section><section class="side-box"><h2>최근 가입한 친구</h2>${members.map(p=>'<div class="list-row">'+person(p.username,p.avatar,true)+'</div>').join("")}</section>${settings.rules?`<section class="side-box"><h2>이곳의 약속</h2><ol>${settings.rules.split("|").filter(Boolean).map(r=>"<li>"+esc(r)+"</li>").join("")}</ol></section>`:""}`;
  const mobile=$("#communityNotice");if(mobile)mobile.textContent=settings.announcement||"";
}
actions["community-info"]=async()=>{const {settings,stats}=await api("overview");modal("커뮤니티 안내",`<div class="stack"><p>회원 ${stats.members} · 게시물 ${stats.posts}</p><p class="rich">${rich(settings.announcement||"")}</p>${settings.pinned_post_id?link("/post/"+Number(settings.pinned_post_id),"고정 게시물 보기"):""}<h3>이곳의 약속</h3><ol>${(settings.rules||"").split("|").filter(Boolean).map(r=>"<li>"+esc(r)+"</li>").join("")}</ol></div>`);};
const contentTitles={explore:"둘러보기",reels:"릴스",saved:"저장한 게시물",messages:"메시지",activity:"알림",profile:"프로필",post:"게시물",story:"스토리",lounge:"라운지",wiki:"위키",manage:"관리자 센터"};
async function renderPage(){
  reelObserver?.disconnect();reelObserver=null;
  const ticket=++state.revision,main=$("#main");activeList=null;cardCache.clear();updateNav();
  try {
    const [path="",name]=pathParts();
    document.title=(contentTitles[path]||"피드")+" · KNH COMMUNITY";
    $("#globalSearch").elements.q.value=path==="explore"?new URLSearchParams(location.search).get("q")||"":"";
    main.setAttribute("aria-busy","true");
    if(main.dataset.path!==location.pathname){main.innerHTML='<p class="subtle">불러오는 중…</p>';main.dataset.path=location.pathname;}
    const renders={"":()=>feedPage(ticket),explore:()=>discovery(ticket,"explore"),saved:()=>discovery(ticket,"saved"),reels:()=>discovery(ticket,"reels"),post:()=>postPage(name),story:()=>storyPage(name),profile:()=>profilePage(name,ticket),messages:()=>inboxPage(name,ticket),activity:activityPage,lounge:loungePage,wiki:()=>wikiPage(name),manage:managePage};
    for(const hub of ["boards","blogs","videos","files"])renders[hub]=()=>hubPage(hub,ticket);
    renders.sanctions=()=>sanctionsPage();renders.rights=()=>rightsPage();
    for(const page of ["privacy","terms","updates","developer"])renders[page]=()=>infoPage(page);
    renders.download=()=>downloadPage(name);
    renders.games=gamesPage;renders.ratings=ratingsPage;renders.ai=aiPage;if(path==='ai')document.title='MAGI AI · KNH COMMUNITY';
    renders.rooms=()=>roomsPage(name);renders.notifications=notificationSettings;
    if(path==='rooms'||path==='notifications')document.title=(path==='rooms'?'채팅방':'알림 설정')+' · KNH COMMUNITY';
    const extraTitles={games:"미니게임 BETA",ratings:"코딩 레이팅",boards:"게시판",blogs:"블로그",videos:"영상관",files:"파일 자료실",privacy:"개인정보처리방침",terms:"이용약관",updates:"업데이트 내역",developer:"개발자",download:"파일 다운로드"};
    if(extraTitles[path])document.title=extraTitles[path]+" · KNH COMMUNITY";
    const html=await (renders[path]||(()=>empty("페이지를 찾을 수 없어요.")))();
    if(ticket!==state.revision)return;main.innerHTML=html;main.removeAttribute("aria-busy");
    if(path==="messages")afterInboxMount();if(path==="lounge"&&$("#loungeLog"))$("#loungeLog").scrollTop=$("#loungeLog").scrollHeight;
    if(path===""){main.insertAdjacentHTML("beforeend",'<div class="row"><button class="quiet" data-action="community-info">커뮤니티 안내 · 이곳의 약속</button></div>');}
    if(path==="reels")watchReels();
    if(path==='rooms')pollRoom(true).catch(()=>{});
    sidebar(ticket).catch(()=>{});
  }catch(e){if(ticket===state.revision){main.removeAttribute("aria-busy");main.innerHTML=`<div class="error">${esc(e.message)} <button data-action="reload">다시 불러오기</button></div>`;}}
}
state.reload=renderPage;
installEvents();loadAppearance();document.addEventListener("knh-session",updateNav);
window.addEventListener("keydown",e=>{if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey||$("#modal").open||/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))return;if(e.key==="/"){e.preventDefault();$("#globalSearch input").focus();}if(e.key.toLowerCase()==="n")actions.compose();});
setInterval(()=>{if(document.hidden)return;pollConversation().catch(()=>{});pollLounge().catch(()=>{});pollRoom().catch(()=>{});},8000);
setInterval(()=>{if(state.viewer&&!document.hidden)syncSession().catch(()=>{});},60000);
window.addEventListener("focus",()=>{pollConversation().catch(()=>{});});
await syncSession().catch(e=>toast(e.message));await renderPage();

setInterval(async()=>{if(state.admin!=='admin'||document.hidden)return;try{const d=await api('admin/lab/alerts'),since=Number(localStorage.getItem('knhAdminAlertSeen')||0),n=d.alerts.filter(x=>Math.max(x.created_at,x.revoked_at||0)>since).length;const a=document.querySelector('a[href="/manage"]');if(a)a.textContent=n?'⚙ 관리자 · 운영 알림 '+n:'⚙ 관리자 센터';}catch{}},30000);
