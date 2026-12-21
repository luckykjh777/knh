import {$,actions,api,empty,esc,forms,go,link,person,rich,seg,state,when} from "./core.js";
import {tile} from "./publishing.js";
import {attachmentList} from "./transfers.js";
export const boards=[["free","자유"],["humor","유머"],["game","게임"],["music","음악"],["study","공부"],["question","질문"]];
const titles={boards:"게시판",blogs:"블로그",videos:"영상관",files:"파일 자료실"};
let current=null;
export function blogMarkup(body){
  let heading=0;
  return body.split("\n").map(line=>{
    const h=/^(#{1,3})\s+(.+)$/.exec(line);
    if(h)return `<h${h[1].length+1} id="section-${++heading}">${rich(h[2])}</h${h[1].length+1}>`;
    if(line.startsWith("> "))return "<blockquote>"+rich(line.slice(2))+"</blockquote>";
    if(line.startsWith("- "))return '<p class="bullet">'+rich(line.slice(2))+"</p>";
    return line?"<p>"+rich(line).replace(/\*\*([^*]+)\*\*/g,"<strong>$1</strong>")+"</p>":"<br>";
  }).join("");
}
function row(p,view){
  if(view==="videos")return tile(p);
  if(view==="boards")return `<article class="board-row"><span class="board-category">${esc(boards.find(b=>b[0]===p.board)?.[1]||"자유")}</span><div>${link("/post/"+p.id,p.title||p.body||"첨부 게시물","board-title")}<small>${person(p.author,p.avatar,true)} · ${when(p.created_at)}</small></div><span class="board-counts">♡ ${p.likes}　◌ ${p.comment_count}</span></article>`;
  return `<article class="card pad stack"><div>${person(p.author,p.avatar,true)} <small>${when(p.created_at)}</small></div><h2>${link("/post/"+p.id,p.title||"첨부 게시물","story-title")}</h2>${view==="blogs"?`<p class="rich clip">${rich(p.body)}</p><div>${link("/post/"+p.id,"계속 읽기 →","open-post")}</div>`:attachmentList(p.attachments)}</article>`;
}
export async function hubPage(view,ticket){
  const url=new URL(location.href),q=url.searchParams.get("q")||"",sort=url.searchParams.get("sort")||"latest",board=url.searchParams.get("board")||"";
  const params=new URLSearchParams({view,q,sort,preview:"1"});if(board)params.set("board",board);
  const result=await api("stream?"+params);if(ticket!==state.revision)return "";
  current={view,params,next:result.next,revision:ticket};
  const kind={boards:"board",blogs:"blog",videos:"video",files:"file"}[view];
  return `<div class="page-head"><h1>${titles[view]}</h1><button class="accent" data-action="compose-kind" data-kind="${kind}">${{boards:"글쓰기",blogs:"글 쓰기",videos:"영상 올리기",files:"파일 공유"}[view]}</button></div>
    ${view==="boards"?`<nav class="tabs">${link("/boards","전체",board?"pill":"pill active")}${boards.map(([k,n])=>link("/boards?board="+k,n,board===k?"pill active":"pill")).join("")}</nav>`:""}
    <form class="hub-search" data-form="hub-search"><input type="search" name="q" aria-label="${titles[view]} 검색" placeholder="${titles[view]} 검색" value="${esc(q)}"><select name="sort" aria-label="정렬">${[["latest","최신순"],["popular","추천순"],["comments","댓글순"]].map(([k,n])=>`<option value="${k}" ${sort===k?"selected":""}>${n}</option>`).join("")}</select><button type="submit">검색</button></form>
    <div id="hubItems" class="${view==="videos"?"grid video-grid":view==="boards"?"card board-list":"stack"}">${result.posts.map(p=>row(p,view)).join("")||empty(q?"검색 결과가 없어요.":"첫 번째 이야기를 올려보세요.")}</div>
    ${result.next!=null?'<button class="more-btn" data-action="hub-more">더 보기</button>':""}`;
}
forms["hub-search"]=(f,v)=>{const url=new URL(location.href);url.searchParams.set("q",v.get("q"));url.searchParams.set("sort",v.get("sort"));return go(url.pathname+url.search);};
actions["hub-more"]=async b=>{
  const c=current;if(!c||c.revision!==state.revision)return;
  const params=new URLSearchParams(c.params);params.set("offset",c.next);const result=await api("stream?"+params);
  if(current!==c||!b.isConnected)return;
  $("#hubItems").insertAdjacentHTML("beforeend",result.posts.map(p=>row(p,c.view)).join(""));c.next=result.next;if(c.next==null)b.remove();
};
