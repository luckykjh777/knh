import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";
import {createServer} from "node:http";
import worker from "../dist/server/index.js";
import {aiApi} from '../dist/server/ai.js';
import {blockedBy} from '../dist/server/sanctions.js';

// Exercise the actual Worker handlers using the schema of the existing community and a disposable database.
const sqlite=new DatabaseSync(":memory:");
sqlite.exec(`
 PRAGMA foreign_keys=ON;
 CREATE TABLE community_users(username TEXT PRIMARY KEY,password_hash TEXT NOT NULL,created_at INTEGER,email TEXT,role TEXT DEFAULT 'member',avatar TEXT,bio TEXT);
 CREATE TABLE community_sessions(token_hash TEXT PRIMARY KEY,username TEXT,expires_at INTEGER);
 CREATE TABLE admin_sessions(token_hash TEXT PRIMARY KEY,expires_at INTEGER,role TEXT DEFAULT 'admin');
 CREATE TABLE posts(id INTEGER PRIMARY KEY AUTOINCREMENT,author TEXT NOT NULL,title TEXT,body TEXT NOT NULL,image TEXT,likes INTEGER NOT NULL DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP,author_email TEXT,ip_address TEXT);
 CREATE TABLE community_comments(id INTEGER PRIMARY KEY AUTOINCREMENT,post_id INTEGER,author TEXT,body TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,author_email TEXT,ip_address TEXT);
 CREATE TABLE messages(id INTEGER PRIMARY KEY AUTOINCREMENT,author TEXT,body TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,author_email TEXT,ip_address TEXT);
 CREATE TABLE community_post_likes(post_id INTEGER,username TEXT,created_at INTEGER,PRIMARY KEY(post_id,username));
 CREATE TABLE community_reposts(post_id INTEGER,username TEXT,created_at INTEGER,PRIMARY KEY(post_id,username));
 CREATE TABLE community_bookmarks(username TEXT,post_id INTEGER,created_at INTEGER,PRIMARY KEY(username,post_id));
 CREATE TABLE community_subscriptions(subscriber TEXT,target TEXT,created_at INTEGER,PRIMARY KEY(subscriber,target));
 CREATE TABLE community_reports(id INTEGER PRIMARY KEY AUTOINCREMENT,reporter TEXT,target_type TEXT,target_id INTEGER,reason TEXT,ip_address TEXT,created_at INTEGER,status TEXT);
 CREATE TABLE community_wiki_pages(id INTEGER PRIMARY KEY AUTOINCREMENT,slug TEXT UNIQUE,title TEXT,content TEXT,created_by TEXT,updated_by TEXT,created_at INTEGER,updated_at INTEGER);
 CREATE TABLE community_wiki_revisions(id INTEGER PRIMARY KEY AUTOINCREMENT,page_id INTEGER,title TEXT,content TEXT,editor TEXT,editor_ip TEXT,created_at INTEGER);
 CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);
`);
const migration=await readFile(new URL("../migrations/20261118-social.sql",import.meta.url),"utf8");
sqlite.exec(migration);sqlite.exec(migration);
const hybrid=await readFile(new URL("../migrations/20261118-hybrid.sql",import.meta.url),"utf8");sqlite.exec(hybrid);sqlite.exec(hybrid);
const roomsSql=await readFile(new URL('../migrations/20261129-rooms.sql',import.meta.url),'utf8');sqlite.exec(roomsSql);sqlite.exec(roomsSql);
sqlite.exec(await readFile(new URL('../migrations/20261203-ai.sql',import.meta.url),'utf8'));
sqlite.exec(await readFile(new URL('../migrations/20261204-sanctions.sql',import.meta.url),'utf8'));
sqlite.exec(await readFile(new URL('../migrations/20261204-rights.sql',import.meta.url),'utf8'));
sqlite.exec(await readFile(new URL('../migrations/20261218-beta.sql',import.meta.url),'utf8'));
class Statement {
  constructor(sql,params=[]){this.sql=sql;this.params=params;}
  bind(...params){return new Statement(this.sql,params);}
  perform(method){
    let last=0;const bound=[];
    const sql=this.sql.replace(/\?(\d*)/g,(_,n)=>{const i=n?Number(n):last+1;last=Math.max(last,i);const v=this.params[i-1];bound.push(v instanceof ArrayBuffer?new Uint8Array(v):v);return "?";});
    try{
      const s=sqlite.prepare(sql);
      if(method==="first")return s.get(...bound)||null;
      if(method==="all")return {results:s.all(...bound)};
      if(method==="raw"){s.setReturnArrays(true);return s.all(...bound);}
      const r=s.run(...bound);return {meta:{changes:r.changes,last_row_id:Number(r.lastInsertRowid)}};
    }catch(e){console.error("SQL failure:",e.message);throw e;}
  }
  run(){return this.perform("run");}first(){return this.perform("first");}all(){return this.perform("all");}raw(){return this.perform("raw");}
}
const db={prepare:sql=>new Statement(sql),batch(statements){sqlite.exec("BEGIN");try{const a=statements.map(s=>s.run());sqlite.exec("COMMIT");return a;}catch(e){sqlite.exec("ROLLBACK");throw e;}}};
function call(path,token="",method="GET",data,headers={}){
  const h=new Headers(headers);if(token)h.set("x-user-token",token);let body=data;
  if(data!=null && !(data instanceof FormData)&&!(data instanceof Blob)){h.set("content-type","application/json");body=JSON.stringify(data);}
  return worker.fetch(new Request("http://localhost/api/"+path,{method,headers:h,body}),{DB:db});
}
async function ok(path,token="",method="GET",data) {const r=await call(path,token,method,data),x=await r.json();assert.ok(r.ok,`${method} ${path}: ${r.status} ${JSON.stringify(x)}`);return x;}
const members=["미리보기하늘","미리보기보라","미리보기초록"],tokens=[];
for(const [i,username] of members.entries())tokens.push((await ok("auth/register","","POST",{username,email:"knh.preview.fixture"+i+"@gmail.com",password:"local-preview-only"})).token);
const [a,b,c]=tokens;
for(const [scope,path] of [['posts','/api/reels'],['posts','/api/uploads/new'],['comments','/api/posts/1/comments'],['messages','/api/direct/friend'],['wiki','/api/wiki/test'],['ai','/api/ai/ask']])assert.equal(blockedBy({stage:4,scope,ends_at:Date.now()+60000},path,'POST'),true);
assert.equal(blockedBy({stage:4,scope:'posts',ends_at:Date.now()+60000},'/api/posts/1/comments','POST'),false);
// Sanctions must cover existing sessions, legacy routes, expiry and private notices.
const adminTestToken=crypto.randomUUID(),assistantTestToken=crypto.randomUUID();
const digest=async s=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))).toString('base64');
sqlite.prepare('INSERT INTO admin_sessions VALUES (?,?,?)').run(await digest(adminTestToken),Date.now()+60000,'admin');
sqlite.prepare('INSERT INTO admin_sessions VALUES (?,?,?)').run(await digest(assistantTestToken),Date.now()+60000,'assistant');
const sanctionCall=(path,method='GET',data,token=adminTestToken)=>call('admin/sanctions'+path,'',method,data,{'x-admin-token':token});
assert.equal((await sanctionCall('','POST',{},assistantTestToken)).status,403);
assert.equal((await call('sanctions')).status,401);
const createSanction=async data=>{const r=await sanctionCall('','POST',{username:members[0],reason:'테스트 통지',...data});assert.equal(r.status,201,await r.clone().text());return (await r.json()).id;};
const warning=await createSanction({stage:2,defer_notice:true});
const ticket=await ok('requests',a,'POST',{kind:'appeal',title:'재검토',body:'근거 내용'});
assert.equal((await call('requests/'+ticket.id,b)).status,404);
assert.equal((await call('admin/requests/'+ticket.id,b)).status,403);
assert.equal((await call('admin/requests/'+ticket.id,'','POST',{body:'검토합니다',status:'reviewing'},{'x-admin-token':adminTestToken})).status,200);
assert.equal((await ok('requests/'+ticket.id,a)).events.length,1);
assert.equal((await ok('sanctions',a)).items.length,0);
await sanctionCall('/'+warning+'/notify','POST',{});
assert.equal((await ok('sanctions',a)).items.length,1);assert.equal((await ok('sanctions',b)).items.length,0);
await ok('sanctions',b,'POST',{id:warning});assert.equal(sqlite.prepare('SELECT seen_at FROM knh_sanctions WHERE id=?').get(warning).seen_at,null);
await ok('sanctions',a,'POST',{id:warning});assert.ok(sqlite.prepare('SELECT seen_at FROM knh_sanctions WHERE id=?').get(warning).seen_at);
assert.equal((await sanctionCall('','POST',{username:members[0],stage:5,reason:'test'})).status,400);
const restriction=await createSanction({stage:4,scope:'comments',ends_at:Date.now()+60000});
assert.equal((await call('posts/999/comments',a,'POST',{body:'blocked'})).status,403);
assert.equal((await call('comments',a,'POST',{post_id:999,body:'blocked'})).status,403);
assert.equal((await call('stream',a)).status,200);
await sanctionCall('/'+restriction+'/revoke','POST',{reason:'검증 완료'});
assert.notEqual((await call('comments/999/like',a,'PUT',{})).status,403);
const suspension=await createSanction({stage:5,ends_at:Date.now()+60000});
assert.equal((await call('requests/'+ticket.id,a)).status,200);
assert.equal((await call('stream',a)).status,403);assert.equal((await call('session',a)).status,200);assert.equal((await call('sanctions',a)).status,200);
sqlite.prepare('UPDATE knh_sanctions SET ends_at=? WHERE id=?').run(Date.now()-1,suspension);assert.equal((await call('stream',a)).status,200);
const permanent=await createSanction({stage:6});assert.equal((await call('ai/ask',a,'POST',{question:'test'})).status,403);await sanctionCall('/'+permanent+'/revoke','POST',{reason:'검증 완료'});
const content=sqlite.prepare("INSERT INTO posts(author,body) VALUES (?,?)").run(members[0],'삭제 검증');
assert.equal((await sanctionCall('','POST',{username:members[1],stage:3,scope:'post',content_id:Number(content.lastInsertRowid),reason:'test',confirm_delete:true})).status,400);
await createSanction({stage:3,scope:'post',content_id:Number(content.lastInsertRowid),confirm_delete:true});assert.equal(sqlite.prepare('SELECT id FROM posts WHERE id=?').get(Number(content.lastInsertRowid)),undefined);
sqlite.prepare('DELETE FROM knh_sanctions').run();
console.log('Passed sanction authorization, notice isolation, delayed delivery, scope enforcement, expiry, revocation and content ownership checks.');
const savedFetch=globalThis.fetch,aiEnv={AI_KEY_ENCRYPTION_KEY:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')};
const testKey='test-gemini-key-not-a-real-secret';let outbound=0,lastAiRequest;
const aiCall=(path,method='GET',data,role='admin',user=members[0])=>aiApi({url:new URL('https://local/api/'+path),request:new Request('https://local/api/'+path,{method,body:data?JSON.stringify(data):undefined,headers:{'Content-Type':'application/json'}}),db,env:aiEnv,admin:async()=>role,viewer:async()=>user?{username:user}:null});
try{
 globalThis.fetch=async(url,opts)=>{outbound++;lastAiRequest=opts.body?JSON.parse(opts.body):null;assert.equal(opts.headers['x-goog-api-key'],testKey);if(String(url).includes('models?'))return Response.json({models:[{name:'models/gemini-test-flash',supportedGenerationMethods:['generateContent']}]});return Response.json({candidates:[{content:{parts:[{text:'검증된 모의 AI 응답'}]}}]});};
 await assert.rejects(()=>aiCall('admin/ai','PUT',{key:testKey},'assistant'),e=>e.status===403);
 await aiCall('admin/ai','PUT',{key:testKey,enabled:true});
 assert.equal(outbound,0,'Saving an AI key must not wait for Google');
 assert.ok(!sqlite.prepare('SELECT cipher FROM knh_ai_config').get().cipher.includes(testKey));
 assert.ok(!(await (await aiCall('admin/ai')).text()).includes(testKey));
 await assert.rejects(()=>aiCall('ai/ask','POST',{question:'안녕'},null,null),e=>e.status===401);
 assert.equal((await (await aiCall('ai/ask','POST',{question:'안녕'},null)).json()).answer,'검증된 모의 AI 응답');
 const longQuestion='가'.repeat(100000);
 for(const engine of ['neon','magi-lab']){
  assert.equal((await (await aiCall('ai/ask','POST',{question:longQuestion,engine},null)).json()).answer,'검증된 모의 AI 응답');
  assert.equal(lastAiRequest.contents.at(-1).parts[0].text,longQuestion,'Full 100,000-character prompt reaches generation');
 }
 const beforeOversize=outbound;
 assert.equal((await (await aiCall('ai/ask','POST',{question:longQuestion+'가'},null)).json()).answer,'검증된 모의 AI 응답');
 assert.equal(outbound,beforeOversize+1);
 await aiCall('admin/ai','PUT',{enabled:false,model:'gemini-test-flash'});
 const countBefore=outbound;await assert.rejects(()=>aiCall('ai/ask','POST',{question:'안녕'},null),e=>e.status===503);assert.equal(outbound,countBefore);
 await aiCall('admin/ai','PUT',{enabled:true,model:'gemini-test-flash'});
 sqlite.prepare('UPDATE knh_ai_usage SET count=20 WHERE scope=?').run('user:'+members[0]);
 await assert.rejects(()=>aiCall('ai/ask','POST',{question:'안녕'},null),e=>e.status===429);
 await aiCall('admin/ai','DELETE');assert.equal((await (await aiCall('ai/status')).json()).configured,false);
 console.log('Passed AI admin access, encrypted key storage, key non-disclosure, authenticated generation, disabled mode and usage limit checks (mock Gemini).');
}finally{globalThis.fetch=savedFetch;}
const publicRoom=(await ok('rooms',a,'POST',{name:'친구들의 아지트',description:'함께 이야기하는 공개방'})).id;
const privateRoom=(await ok('rooms',a,'POST',{name:'우리끼리',private:true})).id;
assert.equal((await call('rooms')).status,401);
assert.ok(!(await ok('rooms',b)).rooms.some(r=>r.id===privateRoom));
assert.equal((await call('rooms/'+privateRoom+'/messages',b)).status,404);
assert.equal((await call('rooms/join',b,'POST',{id:privateRoom})).status,404);
await ok('rooms/join',b,'POST',{id:publicRoom});
const invite=(await ok('rooms/'+privateRoom+'/invite',a)).invite;
await ok('rooms/join',b,'POST',{invite});
assert.equal((await call('rooms/'+privateRoom+'/invite',b)).status,403);
await ok('rooms/'+privateRoom+'/invite',a,'POST',{});
assert.equal((await call('rooms/join',c,'POST',{invite})).status,404);
const rm=(await ok('rooms/'+privateRoom+'/messages',b,'POST',{body:'안녕 <script>unsafe</script>'})).id;
assert.equal((await ok('rooms',a)).rooms.find(r=>r.id===privateRoom).unread,1);
await ok('rooms/'+privateRoom+'/read',a,'PUT',{id:rm});
assert.equal((await ok('rooms',a)).rooms.find(r=>r.id===privateRoom).unread,0);
assert.equal((await call('rooms/'+privateRoom+'/messages/'+rm,c,'DELETE')).status,404);
await ok('rooms/'+privateRoom+'/member',a,'PUT',{username:members[1],muted:true});
assert.equal((await call('rooms/'+privateRoom+'/messages',b,'POST',{body:'차단 중'})).status,403);
await ok('rooms/'+privateRoom+'/member',a,'PUT',{username:members[1],banned:true});
assert.equal((await call('rooms/'+privateRoom,b)).status,404);
await ok('rooms/'+privateRoom+'/messages/'+rm,a,'DELETE');
for(let i=0;i<53;i++)await ok('rooms/'+publicRoom+'/messages',a,'POST',{body:'메시지 '+i});
const page1=await ok('rooms/'+publicRoom+'/messages',b),page2=await ok('rooms/'+publicRoom+'/messages?before='+page1.next,b);
assert.equal(page1.messages.length,50);assert.equal(page2.messages.length,3);assert.ok(page2.messages.at(-1).id<page1.messages[0].id);
assert.equal((await call('rooms/'+publicRoom,b,'DELETE')).status,403);
assert.equal((await call('rooms/'+publicRoom+'/leave',a,'POST',{})).status,409);
await ok('rooms/'+publicRoom+'/leave',b,'POST',{});assert.equal((await call('rooms/'+publicRoom,b)).status,404);
await ok('rooms/'+privateRoom,a,'DELETE');assert.equal(sqlite.prepare('SELECT count(*) n FROM knh_room_members WHERE room_id=?').get(privateRoom).n,0);
assert.equal((await ok('delivery-status')).sms,false);
assert.equal((await call('delivery-preferences')).status,401);
await ok('delivery-preferences',a,'PUT',{email_requested:true});assert.equal((await ok('delivery-preferences',a)).settings.email_requested,1);
console.log('Passed room access, private invites, rotation, membership, unread, mute, ban, deletion, pagination and delivery preparation checks.');
const originalText="먼 길을 걸어 만난 풍경 🌆\n".repeat(1200)+"끝까지 저장한 마지막 문장";
const title="긴 제목 ".repeat(50)+"끝";
const {id}=await ok("posts",a,"POST",{title,body:originalText+" @"+members[1],nonce:"fixture-long-post"});
assert.equal((await ok("stream/"+id)).post.body,originalText+" @"+members[1]);assert.equal((await ok("stream/"+id)).post.title,title);
const preview=(await ok("stream?preview=1")).posts[0];assert.ok(preview.more_text&&preview.more_title);
assert.equal(preview.body,Array.from(originalText).slice(0,191).join(""));assert.equal((await ok("stream")).posts[0].title,title);
assert.equal((await ok("posts",a,"POST",{title,body:originalText,nonce:"fixture-long-post"})).id,id);
await ok("posts/"+id,a,"PATCH",{title,body:originalText});
assert.equal((await call("posts/"+id,b,"PATCH",{title,body:"수정"})).status,403);
await ok("posts/"+id+"/like",b,"PUT");await ok("posts/"+id+"/like",b,"PUT");assert.equal((await ok("stream/"+id)).post.likes,1);
await ok("posts/"+id+"/like",b,"DELETE");await ok("posts/"+id+"/like",b,"DELETE");assert.equal((await ok("stream/"+id)).post.likes,0);
await ok("posts/"+id+"/like",b,"PUT");
const comment=(await ok("posts/"+id+"/comments",b,"POST",{body:originalText})).id;
assert.equal((await ok("posts/"+id+"/comments")).comments[0].body,originalText);
assert.equal((await call("comments/"+comment,c,"DELETE")).status,403);
const reply=(await ok("posts/"+id+"/comments",c,"POST",{body:"다음에 같이 가요!",parent_id:comment})).id;
assert.equal((await ok("posts/"+id+"/comments")).comments[0].replies,1);
const thread=await ok("comments/"+comment+"/replies");
assert.equal(thread.parent.id,comment);assert.equal(thread.comments[0].parent_id,comment);assert.equal(thread.comments[0].id,reply);
await ok("comments/"+comment+"/like",c,"PUT");assert.equal((await ok("comments/"+comment+"/like",c,"PUT")).likes,1);
assert.equal((await call("comments/"+comment+"/pin",c,"PUT")).status,403);
await ok("comments/"+comment+"/pin",a,"PUT");assert.equal((await ok("posts/"+id+"/comments")).comments[0].pinned,1);
assert.equal((await call("comments/"+reply+"/pin",a,"PUT")).status,400);
const replyNotices=(await ok("activity",b)).events;assert.ok(["reply","comment_like"].every(kind=>replyNotices.some(e=>e.kind===kind)));
await ok("posts/"+id+"/save",b,"POST");assert.equal((await ok("stream?view=saved",b)).posts[0].id,id);
const folder="다시 보고 싶은 글",folderPath="stream?view=saved&collection="+encodeURIComponent(folder);
await ok("posts/"+id+"/collection",b,"PUT",{name:folder});
assert.equal((await ok("collections",b)).collections[0].total,1);assert.equal((await ok(folderPath,b)).posts[0].id,id);
assert.equal((await ok(folderPath,c)).posts.length,0);assert.equal((await ok("collections",c)).collections.length,0);
await ok("posts/"+id+"/save",b,"DELETE");assert.equal((await ok("collections",b)).collections.length,0);
await ok("subscriptions/"+encodeURIComponent(members[0]),b,"POST");assert.equal((await ok("stream?view=following",b)).posts[0].id,id);
const alerts=(await ok("activity",a)).events;assert.ok(["comment","like","follow"].every(k=>alerts.some(e=>e.kind===k)));
assert.ok((await ok("activity",b)).events.some(e=>e.kind==="mention"));
await ok("activity",a,"POST",{through:alerts[0].id});assert.equal((await ok("session",a)).unread.activity,0);
assert.ok((await ok("stream?q="+encodeURIComponent("끝까지 저장한 마지막 문장"))).posts.some(p=>p.id===id));
await ok("messages",a,"POST",{body:originalText});assert.equal((await ok("lounge",b)).messages[0].body,originalText);
await ok("profile",a,"PUT",{bio:originalText});assert.equal((await ok("people/"+encodeURIComponent(members[0]))).profile.bio,originalText);
await ok("wiki/test-document",a,"PUT",{title,content:originalText});assert.equal((await ok("wiki/test-document")).page.content,originalText);
const peer=name=>"direct/"+encodeURIComponent(name);
await ok(peer(members[1]),a,"POST",{body:originalText,post_id:id,nonce:"test-message"});
await ok(peer(members[1]),a,"POST",{body:originalText,post_id:id,nonce:"test-message"});
assert.equal((await ok("direct",b)).threads[0].unread,1);
const msg=(await ok(peer(members[0]),b)).messages[0];assert.equal(msg.body,originalText);assert.equal(msg.post_id,id);
assert.equal((await ok(peer(members[0]),c)).messages.length,0);
await ok(peer(members[0])+"/read",c,"POST",{through:msg.id});assert.equal((await ok("session",b)).unread.direct,1);
await ok(peer(members[0])+"/read",b,"POST",{through:msg.id});assert.equal((await ok("session",b)).unread.direct,0);
assert.ok((await ok(peer(members[1]),a)).messages[0].seen_at);
assert.equal((await ok(peer(members[1])+"?after="+msg.id,a)).read_through,msg.id);
assert.equal((await ok(peer(members[1])+"?after=0",c)).messages.length,0);
const logo=await worker.fetch(new Request("http://localhost/assets/knh-logo.png"),{});const png=new Uint8Array(await logo.arrayBuffer());
function upload(data,files){const f=new FormData();Object.entries(data).forEach(([k,v])=>f.set(k,v));for(const [filename,mime,bytes] of files)f.append("media",new Blob([bytes],{type:mime}),filename);return f;}
const gallery=(await ok("posts",b,"POST",upload({title:"우리의 사진첩",body:"사진 두 장을 모았어요. #사진",nonce:"photo-upload"},[["cover.png","image/png",png],["second.png","image/png",png]]))).id;
const media=(await ok("stream/"+gallery)).post.media;assert.equal(media.length,2);assert.deepEqual(new Uint8Array(await (await call(media[0].url.slice(5))).arrayBuffer()),png);
assert.equal((await call("posts/"+gallery+"/comments",a,"POST",{body:"다른 게시물",parent_id:comment})).status,400);
const root=(await ok("posts/"+gallery+"/comments",c,"POST",{body:"부모 댓글"})).id;
const remains=(await ok("posts/"+gallery+"/comments",b,"POST",{body:"남는 답글",parent_id:root})).id;
await ok("comments/"+root,c,"DELETE");assert.equal((await ok("posts/"+gallery+"/comments")).comments[0].id,remains);
const video=new Uint8Array(860000);video.set([0,0,0,24,102,116,121,112,105,115,111,109]);video.fill(125,20);
const reel=(await ok("reels",b,"POST",upload({title:"릴스 테스트"},[["clip.mp4","video/mp4",video]]))).id;
const reels=await ok("stream?view=reels");assert.equal(reels.posts[0].id,reel);
const videoPath=reels.posts[0].media[0].url.slice(5);
const range=await call(videoPath,"","GET",undefined,{Range:"bytes=393200-393240"});assert.equal(range.status,206);assert.deepEqual(new Uint8Array(await range.arrayBuffer()),video.slice(393200,393241));
assert.equal((await call(videoPath,"","HEAD",undefined,{Range:"bytes=9999999-"})).status,416);
const story=(await ok("stories",a,"POST",upload({body:originalText},[["story.png","image/png",png]]))).id, storyPath="stories/"+encodeURIComponent(story);
assert.ok((await ok("stories")).stories.some(s=>s.id===story));const seenStory=(await ok(storyPath)).story;assert.equal(seenStory.body,originalText);
await ok(storyPath+"/seen",b,"POST");await ok(storyPath+"/seen",b,"POST");assert.equal((await ok(storyPath+"/viewers",a)).viewers.length,1);assert.equal((await call(storyPath+"/viewers",c)).status,403);
assert.equal((await call(storyPath+"/highlight",b,"PUT",{label:"사진첩"})).status,403);
await ok(storyPath+"/highlight",a,"PUT",{label:"사진첩"});
sqlite.prepare("UPDATE knh_stories SET expires_at=? WHERE id=?").run(Date.now()-1,story);
assert.ok(!(await ok("stories")).stories.some(s=>s.id===story));
assert.equal((await ok("highlights/"+encodeURIComponent(members[0]))).highlights[0].id,story);
assert.equal((await ok(storyPath)).story.highlight,"사진첩");assert.equal((await call("media/"+seenStory.media_id)).status,200);
await ok(storyPath+"/highlight",a,"DELETE");assert.equal((await call(storyPath)).status,404);assert.equal((await call("media/"+seenStory.media_id)).status,404);
assert.equal((await call("admin/ip-list",a)).status,403);
for(const path of ["direct","activity","collections","stream?view=saved"]){assert.equal((await call(path)).status,401);}
assert.equal((await call("posts/"+gallery,a,"DELETE")).status,403);
await ok("posts/"+gallery,b,"DELETE");assert.equal((await call(media[0].url.slice(5))).status,404);
const largeVideo=new Uint8Array(13*1024*1024+19);largeVideo.fill(133);largeVideo.set([0,0,0,24,102,116,121,112,105,115,111,109]);
async function staged(bytes,mime,filename,token){
  const upload=await ok("uploads",token,"POST",{filename,mime,bytes:bytes.length});
  assert.equal((await call("uploads/"+upload.id)).status,404);
  assert.equal((await call("uploads/"+upload.id+"/complete",token,"POST",{})).status,409);
  for(let offset=0;offset<bytes.length;offset+=upload.chunk_size){
    const part="uploads/"+upload.id+"/parts/"+offset/upload.chunk_size,blob=new Blob([bytes.slice(offset,offset+upload.chunk_size)]);
    await ok(part,token,"PUT",blob);
    if(!offset){await ok(part,token,"PUT",blob);assert.equal((await ok("uploads/"+upload.id,token)).received,blob.size);assert.equal((await call(part,token===a?b:a,"PUT",blob)).status,404);}
  }
  await ok("uploads/"+upload.id+"/complete",token,"POST",{});return upload.id;
}
const largeId=await staged(largeVideo,"video/mp4","긴 영상.mp4",a);
const videoPost=(await ok("posts",a,"POST",{title:"긴 영상",body:"",postType:"video",uploads:[largeId],nonce:"large-video-test"})).id;
assert.equal((await ok("stream?view=videos")).posts[0].id,videoPost);
const dataPath="uploads/"+largeId+"/data";
let received=0;
while(received<largeVideo.length){
  const response=await call(dataPath,"","GET",undefined,{Range:"bytes="+received+"-"});
  assert.equal(response.status,206);const bytes=new Uint8Array(await response.arrayBuffer());assert.ok(bytes.length&&bytes.length<=384*1024*8);
  assert.deepEqual(bytes,largeVideo.slice(received,received+bytes.length));received+=bytes.length;
}
assert.equal((await call(dataPath,"","HEAD")).headers.get("content-length"),String(largeVideo.length));
assert.equal((await call("posts",a,"POST",{body:"다른 글",uploads:[largeId]})).status,409);
const documentBytes=new TextEncoder().encode("<script>alert('file')</script>");
const documentId=await staged(documentBytes,"text/html","공유 자료.html",b);
const documentPost=(await ok("posts",b,"POST",{title:"자료",body:"",postType:"file",uploads:[documentId]})).id;
const download=await call("uploads/"+documentId+"/data");assert.equal(download.headers.get("content-type"),"application/octet-stream");assert.ok(download.headers.get("content-disposition").startsWith("attachment"));
assert.equal((await ok("stream?view=files")).posts[0].id,documentPost);
const manyIds=[];
for(let index=0;index<12;index++) manyIds.push(await staged(new Uint8Array([index]),"application/octet-stream",`철제-${index+1}.bin`,a));
const manyPost=(await ok("posts",a,"POST",{title:"12개 파일 묶음",body:"개수 제한 회귀 테스트",postType:"file",uploads:manyIds})).id;
const manyAttachments=(await ok("stream/"+manyPost)).post.attachments;
assert.equal(manyAttachments.length,12);assert.deepEqual(manyAttachments.map(item=>item.filename),manyIds.map((_,index)=>`철제-${index+1}.bin`));
await ok("posts/"+manyPost,a,"DELETE");assert.equal((await call("uploads/"+manyIds[0]+"/data")).status,404);
const boardPost=(await ok("posts",a,"POST",{title:"게임",body:"같이 할 사람",postType:"board",board:"game"})).id;
assert.equal((await ok("stream?view=boards&board=game")).posts[0].id,boardPost);
assert.equal((await ok("stream?view=boards&board=music")).posts.length,0);
const blogPost=(await ok("posts",b,"POST",{title:"여름 여행",body:"# 출발\n**함께** 여행",postType:"blog"})).id;
assert.equal((await ok("stream?view=blogs")).posts[0].id,blogPost);
await ok("preferences",a,"PUT",{bg:"#eeeeee",fg:"#111111",accent:"#ff2200",scale:18,radius:8,compact:true});
assert.equal((await ok("preferences",a)).settings.scale,18);assert.equal((await ok("preferences",b)).settings,null);assert.equal((await call("preferences")).status,401);
await ok("posts/"+videoPost,a,"DELETE");assert.equal((await call(dataPath)).status,404);
const storyUpload=await staged(png,"image/png","story.png",b);
const hybridStory=(await ok("stories",b,"POST",{body:"파일 스토리",uploads:[storyUpload]})).id;
assert.ok((await ok("stories/"+encodeURIComponent(hybridStory))).story.media_url);
sqlite.prepare("UPDATE knh_stories SET expires_at=0 WHERE id=?").run(hybridStory);
assert.equal((await call("uploads/"+storyUpload+"/data")).status,404);
console.log("Passed 13MB+ chunked video round-trip, 12-file post, upload retries/ownership, private staging, download headers, board/blog/file filters, themes, story expiry, deletion cascades and all social regression checks.");

// Beta authorization and call lifecycle: a third account must never read SDP/IP data.
assert.equal((await call('admin/lab',a)).status,403);
assert.equal((await call('admin/lab/access',a)).status,403);
assert.equal((await call('calls')).status,401);
await ok('direct/'+encodeURIComponent(members[1]),a,'POST',{body:'통화 준비',nonce:crypto.randomUUID()});
const betaCall=(await ok('calls',a,'POST',{peer:members[1]})).id;
assert.equal((await call('calls/'+betaCall,c)).status,404);
assert.equal((await call('calls/'+betaCall+'/accept',a,'POST',{})).status,403);
assert.equal((await call('calls/'+betaCall+'/signal',a,'POST',{type:'offer',sdp:'test'})).status,409);
await ok('calls/'+betaCall+'/accept',b,'POST',{});
await ok('calls/'+betaCall+'/signal',a,'POST',{type:'offer',sdp:'test'});
assert.equal((await ok('calls/'+betaCall,b)).signals.length,1);
assert.equal((await ok('calls/'+betaCall,a)).signals.length,0);
assert.equal((await call('calls',b,'POST',{peer:members[0]})).status,409);
await ok('calls/'+betaCall+'/end',b,'POST',{});
assert.equal((await ok('calls/'+betaCall,a)).call.state,'ended');
assert.equal(sqlite.prepare('SELECT count(*) AS n FROM knh_call_signals WHERE call_id=?').get(betaCall).n,0);
assert.equal((await call('calls/'+betaCall+'/signal',a,'POST',{type:'offer'})).status,410);
const deadCall=(await ok('calls',a,'POST',{peer:members[1]})).id;
sqlite.prepare('UPDATE knh_calls SET expires_at=0 WHERE id=?').run(deadCall);
assert.equal((await call('calls/'+deadCall+'/accept',b,'POST',{})).status,410);
const oldAdmin=await call('admin/login','','POST',{password:'retired-password-fixture'});assert.equal(oldAdmin.status,401);
await ok('auth/login','','POST',{identifier:members[0],password:'local-preview-only'});
assert.equal(sqlite.prepare('SELECT count(*) AS n FROM knh_access WHERE username=?').get(members[0]).n,1);
console.log('Beta calls: participant isolation, invitation/acceptance, busy/expiry, signal cleanup; admin isolation and retired key rejection passed.');

if(process.argv.includes("--serve")){
  // All browser-preview data lives only in this process.
  sqlite.prepare("UPDATE posts SET title=?,body=? WHERE id=?").run("금요일 저녁의 산책","친구들과 걸었던 길. 다음에는 함께 와요. #산책",id);
  sqlite.prepare("UPDATE community_users SET bio=''").run();sqlite.prepare("UPDATE community_comments SET body='다음에는 나도 갈래!'").run();
  sqlite.prepare("UPDATE messages SET body='다들 반가워요!'").run();
  await ok("stories",b,"POST",{body:"저녁 산책 같이 갈 사람? 🌆",tint:1});
  const server=createServer(async(req,res)=>{try{const incoming=req.method==="GET"||req.method==="HEAD"?undefined:Buffer.concat(await Array.fromAsync(req));const request=new Request("http://127.0.0.1:8789"+req.url,{method:req.method,headers:req.headers,body:incoming});const response=await worker.fetch(request,{DB:db});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}catch{res.writeHead(500);res.end();}});
  server.listen(8789,"127.0.0.1",()=>console.log("Local preview http://127.0.0.1:8789/"));
}else sqlite.close();
