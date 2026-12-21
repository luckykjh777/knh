import {json, pageOffset, publicPerson, readObject, reject, requireUser, textValue} from "./api-util.js";
import {legacyImageResponse, mediaResponse, mediaStatements, publicationInput} from "./media.js";
import {uploadApi,validateUploads,attachUploads} from "./uploads.js";
import {roomApi} from './rooms.js';
import {aiApi} from './ai.js';

export function isCommunityPage(path) {
  if(path==='/games'||path==='/ratings'||path==='/ai'||path==='/sanctions'||path==='/rights')return true;
  if(/^\/(rooms(?:\/[a-f0-9-]+)?|notifications)\/?$/.test(path))return true;
  return /^\/(?:explore|boards|blogs|videos|files|privacy|terms|updates|developer|download\/[^/]+|lounge|reels|saved|activity|manage|messages(?:\/[^/]+)?|wiki(?:\/[^/]+)?|profile(?:\/[^/]+)?|story\/[^/]+|post\/\d+)?\/?$/.test(path);
}

const rows = async statement => (await statement.all()).results || [];
const visiblePeople = "COALESCE(u.role,'member')<>'banned'";
const postFields = (preview=false) => `p.id,p.author,${preview?"substr(p.title,1,180) AS title,substr(p.body,1,191) AS body,length(p.title)>180 AS more_title,length(p.body)>190 AS more_text":"p.title,p.body,0 AS more_title,0 AS more_text"},p.created_at,p.likes,coalesce(meta.kind,'post') AS kind,meta.edited_at,
  coalesce(pt.type,'social') AS post_type,coalesce(pt.board,'free') AS board,
  CASE WHEN length(u.avatar)>0 THEN 1 ELSE 0 END AS has_avatar,
  CASE WHEN length(p.image)>0 THEN 1 ELSE 0 END AS legacy_image,
  (SELECT count(*) FROM community_comments WHERE post_id=p.id) AS comment_count,
  (SELECT count(*) FROM community_reposts WHERE post_id=p.id) AS repost_count,
  EXISTS(SELECT 1 FROM community_post_likes WHERE post_id=p.id AND username=?1) AS liked,
  EXISTS(SELECT 1 FROM community_reposts WHERE post_id=p.id AND username=?1) AS reposted,
  EXISTS(SELECT 1 FROM community_bookmarks WHERE post_id=p.id AND username=?1) AS saved`;
const postFrom = " FROM posts p LEFT JOIN community_users u ON u.username=p.author LEFT JOIN knh_publications meta ON meta.post_id=p.id LEFT JOIN knh_post_types pt ON pt.post_id=p.id ";

async function withMedia(db,posts) {
  if (!posts.length) return [];
  const assets=await rows(db.prepare("SELECT id,post_id,mime FROM knh_media WHERE post_id IN (SELECT value FROM json_each(?)) ORDER BY post_id,position").bind(JSON.stringify(posts.map(p=>p.id))));
  const grouped=new Map();
  for (const a of assets) {
    if (!grouped.has(a.post_id)) grouped.set(a.post_id,[]);
    grouped.get(a.post_id).push({url:"/api/media/"+a.id,mime:a.mime});
  }
  const uploads=await rows(db.prepare("SELECT id,post_id,mime,filename,bytes FROM knh_uploads WHERE post_id IN (SELECT value FROM json_each(?)) AND complete=1 ORDER BY position").bind(JSON.stringify(posts.map(p=>p.id))));
  const attachments=new Map();
  for(const a of uploads){
    if(/^(image|video)\//.test(a.mime)){if(!grouped.has(a.post_id))grouped.set(a.post_id,[]);grouped.get(a.post_id).push({url:"/api/uploads/"+a.id+"/data",mime:a.mime});}
    if(!attachments.has(a.post_id))attachments.set(a.post_id,[]);
    attachments.get(a.post_id).push({id:a.id,filename:a.filename,bytes:a.bytes,mime:a.mime});
  }
  return posts.map(({legacy_image,has_avatar,...post})=>({...post,avatar:publicPerson({username:post.author,has_avatar}).avatar,
    attachments:attachments.get(post.id)||[],media:grouped.get(post.id)||(legacy_image?[{url:"/api/covers/"+post.id,mime:"image/jpeg"}]:[])}));
}

async function session(context) {
  const user=await context.viewer();
  const role=await context.admin();
  if (!user) return json({viewer:null,admin:role,unread:{activity:0,direct:0}});
  const unread=await context.db.prepare(`SELECT
    (SELECT count(*) FROM knh_sanctions WHERE username=?1 AND notified_at IS NOT NULL AND seen_at IS NULL) AS sanctions,
    (SELECT count(*) FROM knh_activity WHERE recipient=?1 AND seen=0) AS activity,
    (SELECT count(*) FROM knh_direct WHERE recipient=?1 AND seen_at IS NULL) AS direct`).bind(user.username).first();
  return json({viewer:{...publicPerson({username:user.username,has_avatar:!!user.avatar}),bio:user.bio||"",lounge:/@gmail\.com$/i.test(user.email||"")},admin:role,unread});
}

async function stream(context) {
  const {db,url}=context;
  const view=url.searchParams.get("view")||"home";
  const user=["following","saved"].includes(view)?await requireUser(context):await context.viewer();
  const params=[user?.username||""], where=[];
  if (view==="profile") {params.push(url.searchParams.get("user")||"");where.push("p.author=?"+params.length);}
  if (view==="following") where.push("EXISTS(SELECT 1 FROM community_subscriptions WHERE subscriber=?1 AND target=p.author)");
  if (view==="saved") where.push("EXISTS(SELECT 1 FROM community_bookmarks WHERE username=?1 AND post_id=p.id)");
  if(view==="saved"&&url.searchParams.get("collection")) {
    params.push(url.searchParams.get("collection"));
    where.push("EXISTS(SELECT 1 FROM knh_saved_collections WHERE username=?1 AND post_id=p.id AND collection=?"+params.length+")");
  }
  if (view==="reels") where.push("meta.kind='reel'");
  if(view==="blogs")where.push("pt.type='blog'");
  if(view==="boards"){where.push("pt.type='board'");if(url.searchParams.get("board")){params.push(url.searchParams.get("board"));where.push("pt.board=?"+params.length);}}
  if(view==="videos")where.push("(meta.kind='reel' OR pt.type='video' OR EXISTS(SELECT 1 FROM knh_uploads WHERE post_id=p.id AND mime LIKE 'video/%'))");
  if(view==="files")where.push("EXISTS(SELECT 1 FROM knh_uploads WHERE post_id=p.id)");
  const q=url.searchParams.get("q")?.trim();
  if (q) {params.push(q);const key="?"+params.length;where.push(`(instr(lower(p.title),lower(${key})) OR instr(lower(p.body),lower(${key})) OR instr(lower(p.author),lower(${key})) OR EXISTS(SELECT 1 FROM knh_uploads WHERE post_id=p.id AND instr(lower(filename),lower(${key}))))`);}
  const order=new Map([["popular","p.likes DESC,p.id DESC"],["comments","comment_count DESC,p.id DESC"]]).get(url.searchParams.get("sort"))||"p.id DESC";
  const offset=pageOffset(url), limit=10;
  params.push(limit+1,offset);
  const found=await rows(db.prepare(`SELECT ${postFields(url.searchParams.get("preview")==="1")} ${postFrom} ${where.length?"WHERE "+where.join(" AND "):""} ORDER BY ${order} LIMIT ? OFFSET ?`).bind(...params));
  return json({posts:await withMedia(db,found.slice(0,limit)),next:found.length>limit?offset+limit:null});
}

async function detail(context,id) {
  const {db}=context,user=await context.viewer();
  const post=await db.prepare("SELECT "+postFields()+postFrom+" WHERE p.id=?2").bind(user?.username||"",id).first();
  if (!post) reject(404,"게시물을 찾을 수 없어요.");
  return json({post:(await withMedia(db,[post]))[0]});
}

const commentFields=`c.id,c.post_id,c.author,c.body,c.created_at,r.parent_id,u.username AS registered_author,
  CASE WHEN length(u.avatar)>0 THEN 1 ELSE 0 END AS has_avatar,
  (SELECT count(*) FROM knh_comment_likes WHERE comment_id=c.id) AS likes,
  EXISTS(SELECT 1 FROM knh_comment_likes WHERE comment_id=c.id AND username=?1) AS liked,
  (SELECT count(*) FROM knh_comment_parents WHERE parent_id=c.id) AS replies,
  EXISTS(SELECT 1 FROM knh_pinned_comments WHERE comment_id=c.id) AS pinned`;
const commentFrom=" FROM community_comments c LEFT JOIN knh_comment_parents r ON r.comment_id=c.id LEFT JOIN community_users u ON u.username=c.author ";
function presentComment({has_avatar,registered_author,...c}){
  return {...c,avatar:publicPerson({username:registered_author||c.author,has_avatar}).avatar};
}
async function comments(context,id,thread=false) {
  const {db}=context, offset=pageOffset(context.url), limit=40,me=(await context.viewer())?.username||"";
  let root=null;
  if(thread){
    root=await db.prepare("SELECT "+commentFields+commentFrom+"WHERE c.id=?2").bind(me,id).first();
    if(!root)reject(404,"원래 댓글이 삭제됐어요.");
  }
  const clause=thread?"WHERE r.parent_id=?2 ORDER BY c.id":"WHERE c.post_id=?2 AND r.parent_id IS NULL ORDER BY pinned DESC,c.id DESC";
  const found=await rows(db.prepare("SELECT "+commentFields+commentFrom+clause+" LIMIT ?3 OFFSET ?4").bind(me,id,limit+1,offset));
  return json({...(root?{parent:presentComment(root)}:{}),comments:found.slice(0,limit).map(presentComment),next:found.length>limit?offset+limit:null});
}

async function commentAction(context,id,action){
  const {request,db}=context,user=await context.viewer();
  if(action==="like"&&!user)reject(401,"로그인 후 좋아요를 누를 수 있어요.");
  const comment=await db.prepare(`SELECT c.id,c.post_id,p.author AS owner,r.parent_id FROM community_comments c JOIN posts p ON p.id=c.post_id
    LEFT JOIN knh_comment_parents r ON r.comment_id=c.id WHERE c.id=?`).bind(id).first();
  if(!comment)reject(404,"댓글을 찾을 수 없어요.");
  const on=request.method==="PUT";
  if(action==="like"){
    if(on)await db.prepare("INSERT OR IGNORE INTO knh_comment_likes VALUES(?,?,?)").bind(id,user.username,Date.now()).run();
    else await db.prepare("DELETE FROM knh_comment_likes WHERE comment_id=? AND username=?").bind(id,user.username).run();
    const total=await db.prepare("SELECT count(*) AS likes FROM knh_comment_likes WHERE comment_id=?").bind(id).first();
    return json({...total,liked:on});
  }
  if(user?.username!==comment.owner&&!await context.admin())reject(403,"게시물 작성자와 관리자만 댓글을 고정할 수 있어요.");
  if(comment.parent_id!=null)reject(400,"게시물에 바로 달린 댓글을 선택해 주세요.");
  if(on)await db.prepare("INSERT INTO knh_pinned_comments VALUES(?,?) ON CONFLICT(post_id) DO UPDATE SET comment_id=excluded.comment_id").bind(comment.post_id,id).run();
  else await db.prepare("DELETE FROM knh_pinned_comments WHERE post_id=? AND comment_id=?").bind(comment.post_id,id).run();
  return json({ok:true});
}

function mentionStatement(db, source, author, body, postKey) {
  const names=[...new Set(Array.from(body.matchAll(/(?:^|[^\p{L}\p{N}_@])@([\p{L}\p{N}_]{1,20})(?![\p{L}\p{N}_])/gu), m=>m[1]))];
  if (!names.length) return [];
  const postId=source==="post"?"(SELECT post_id FROM knh_publications WHERE key=?1)":"?1";
  const eventId=source==="comment"?"(SELECT max(id) FROM community_comments WHERE post_id=?1 AND author=?2)":postId;
  return [db.prepare(`INSERT OR IGNORE INTO knh_activity(recipient,actor,kind,post_id,event_key,created_at)
    SELECT u.username,?2,'mention',${postId},'mention:${source}:'||${eventId}||':'||u.username,?3
    FROM community_users u WHERE username IN (SELECT value FROM json_each(?4)) AND username<>?2 AND ${visiblePeople}`)
    .bind(postKey,author,Date.now(),JSON.stringify(names))];
}

async function checkWriting(context,key) {
  const lock=await context.db.prepare("SELECT value FROM settings WHERE key=?").bind(key).first();
  if (lock?.value==="1" && await context.admin()!=="admin") reject(423,"관리자가 작성을 잠시 잠갔어요.");
}

async function createPost(context,kind) {
  const user=await requireUser(context),{db,request}=context;
  await checkWriting(context,"posts_locked");
  const input=await publicationInput(request,kind),key=user.username+":"+input.key;
  const existing=()=>db.prepare("SELECT post_id AS id FROM knh_publications WHERE key=?").bind(key).first();
  const prior=await existing();
  if (prior) return json(prior);
  const uploaded=await validateUploads(db,user,input,input.uploads.length?kind:"post");
  if(input.postType==="video"&&!uploaded.some(f=>f.mime.startsWith("video/")))reject(400,"영상 파일을 첨부해 주세요.");
  if(input.postType==="file"&&!uploaded.length)reject(400,"공유할 파일을 첨부해 주세요.");
  const batch=[
    db.prepare("INSERT INTO posts(author,title,body,image,author_email,ip_address) VALUES(?,?,?,'',?,?)").bind(user.username,input.title,input.body,user.email||"",context.ip),
    db.prepare("INSERT INTO knh_publications(key,post_id,kind) SELECT ?,max(id),? FROM posts").bind(key,kind),
    db.prepare("INSERT INTO knh_post_types(post_id,type,board) SELECT post_id,?,? FROM knh_publications WHERE key=?").bind(input.postType,input.board,key),
    ...attachUploads(db,uploaded,{post:key}),
    ...mediaStatements(db,input.files,{post:key}),
    ...(kind==="post"&&input.files.length?[db.prepare(`UPDATE posts SET image=(SELECT '/api/media/'||id FROM knh_media WHERE post_id=posts.id ORDER BY position LIMIT 1)
      WHERE id=(SELECT post_id FROM knh_publications WHERE key=?)`).bind(key)]:[]),
    ...mentionStatement(db,"post",user.username,input.title+"\n"+input.body,key)
  ];
  try {const result=await db.batch(batch);return json({ok:true,id:result[0].meta.last_row_id},201);}
  catch (error) {const concurrent=await existing();if (concurrent) return json(concurrent);throw error;}
}

async function editPost(context,id) {
  const user=await requireUser(context),{db}=context;
  await checkWriting(context,"posts_locked");
  const post=await db.prepare("SELECT author, image<>'' OR EXISTS(SELECT 1 FROM knh_media WHERE post_id=posts.id) OR EXISTS(SELECT 1 FROM knh_uploads WHERE post_id=posts.id) AS has_media FROM posts WHERE id=?").bind(id).first();
  if (!post) reject(404,"게시물을 찾을 수 없어요.");
  if (post.author!==user.username) reject(403,"작성자만 수정할 수 있어요.");
  const input=await readObject(context.request),title=textValue(input.title),body=textValue(input.body);
  if (!post.has_media && !body.trim()) reject(400,"내용을 입력해 주세요.");
  const key="legacy/"+id;
  await db.batch([
    db.prepare("UPDATE posts SET title=?,body=? WHERE id=? AND author=?").bind(title,body,id,user.username),
    db.prepare(`INSERT INTO knh_publications(key,post_id,kind,edited_at) VALUES(?,?,'post',?)
      ON CONFLICT(post_id) DO UPDATE SET edited_at=excluded.edited_at`).bind(key,id,Date.now()),
    ...mentionStatement(db,"edit",user.username,title+"\n"+body,id)
  ]);
  return json({ok:true});
}

async function addComment(context,id) {
  const user=await requireUser(context),{db}=context;
  await checkWriting(context,"comments_locked");
  if (!await db.prepare("SELECT id FROM posts WHERE id=?").bind(id).first()) reject(404,"게시물을 찾을 수 없어요.");
  const data=await readObject(context.request),body=textValue(data.body),parent=data.parent_id??null;
  if (!body.trim()) reject(400,"댓글을 입력해 주세요.");
  if(parent!==null&&(!Number.isSafeInteger(parent)||!await db.prepare("SELECT 1 FROM community_comments WHERE id=? AND post_id=?").bind(parent,id).first()))reject(400,"같은 게시물에 있는 댓글을 선택해 주세요.");
  const [written]=await db.batch([
    db.prepare("INSERT INTO community_comments(post_id,author,body,author_email,ip_address) VALUES(?,?,?,?,?)").bind(id,user.username,body,user.email||"",context.ip),
    ...(parent===null?[]:[db.prepare("INSERT INTO knh_comment_parents(comment_id,parent_id) SELECT max(id),? FROM community_comments WHERE post_id=? AND author=?").bind(parent,id,user.username)]),
    ...mentionStatement(db,"comment",user.username,body,id)
  ]);
  return json({ok:true,id:written.meta.last_row_id},201);
}

async function reaction(context,id,kind) {
  const user=await requireUser(context),{db,request}=context;
  if (!await db.prepare("SELECT id FROM posts WHERE id=?").bind(id).first()) reject(404,"게시물을 찾을 수 없어요.");
  const table=kind==="like"?"community_post_likes":"community_reposts";
  let on=request.method==="PUT";
  if (request.method==="POST") on=!await db.prepare("SELECT 1 FROM "+table+" WHERE post_id=? AND username=?").bind(id,user.username).first();
  const commands=[];
  if(kind==="like"){
    const exists=(on?"NOT ":"")+"EXISTS(SELECT 1 FROM community_post_likes WHERE post_id=?1 AND username=?2)";
    commands.push(db.prepare("UPDATE posts SET likes=MAX(0,likes+?3) WHERE id=?1 AND "+exists).bind(id,user.username,on?1:-1));
  }
  commands.push(on?db.prepare("INSERT OR IGNORE INTO "+table+"(post_id,username,created_at) VALUES(?,?,?)").bind(id,user.username,Date.now())
    :db.prepare("DELETE FROM "+table+" WHERE post_id=? AND username=?").bind(id,user.username));
  await db.batch(commands);
  const tally=kind==="like"?await db.prepare("SELECT likes FROM posts WHERE id=?").bind(id).first()
    :await db.prepare("SELECT count(*) AS repost_count FROM community_reposts WHERE post_id=?").bind(id).first();
  return json({ok:true,...tally,[kind==="like"?"liked":"reposted"]:on});
}

async function people(context,name,list) {
  const {db,url}=context;
  if (!name || list) {
    const q=url.searchParams.get("q")||"", offset=pageOffset(url),limit=24;
    const relationship=list==="followers"?"s.subscriber=u.username AND s.target=?": "s.target=u.username AND s.subscriber=?";
    const found=await rows(list?db.prepare(`SELECT u.username,length(u.avatar)>0 AS has_avatar FROM community_subscriptions s
      JOIN community_users u ON ${relationship} WHERE ${visiblePeople} ORDER BY s.created_at DESC,u.username LIMIT ? OFFSET ?`).bind(name,limit+1,offset)
      :db.prepare(`SELECT u.username,length(u.avatar)>0 AS has_avatar FROM community_users u
        WHERE ${visiblePeople} AND instr(lower(u.username),lower(?))>0 ORDER BY u.created_at DESC,u.username LIMIT ? OFFSET ?`).bind(q,limit+1,offset));
    return json({people:found.slice(0,limit).map(publicPerson),next:found.length>limit?offset+limit:null});
  }
  const me=await context.viewer();
  let person=await db.prepare("SELECT username,bio,length(avatar)>0 AS has_avatar FROM community_users WHERE username=?").bind(name).first();
  const registered=!!person;
  if (!person) person=await db.prepare("SELECT author AS username,'' AS bio,0 AS has_avatar FROM posts WHERE author=? LIMIT 1").bind(name).first();
  if (!person) reject(404,"프로필을 찾을 수 없어요.");
  const stats=await db.prepare(`SELECT (SELECT count(*) FROM posts WHERE author=?1) AS posts,
    (SELECT count(*) FROM community_subscriptions WHERE target=?1) AS followers,
    (SELECT count(*) FROM community_subscriptions WHERE subscriber=?1) AS following,
    EXISTS(SELECT 1 FROM community_subscriptions WHERE subscriber=?2 AND target=?1) AS subscribed`).bind(name,me?.username||"").first();
  return json({profile:{...publicPerson(person),bio:person.bio||"",registered,...stats}});
}

async function stories(context) {
  const {db,request}=context,me=await context.viewer(),now=Date.now();
  if (request.method==="GET") {
    const active=await rows(db.prepare(`SELECT s.id,s.author,s.tint,s.created_at,s.expires_at,length(u.avatar)>0 AS has_avatar,
       EXISTS(SELECT 1 FROM knh_story_views v WHERE v.story_id=s.id AND v.viewer=?) AS seen
       FROM knh_stories s LEFT JOIN community_users u ON u.username=s.author WHERE expires_at>? ORDER BY s.created_at DESC LIMIT 150`).bind(me?.username||"",now));
    return json({stories:active.map(({has_avatar,...s})=>({...s,avatar:publicPerson({username:s.author,has_avatar}).avatar}))});
  }
  if (!me) reject(401,"로그인 후 스토리를 올릴 수 있어요.");
  await checkWriting(context,"posts_locked");
  const input=await publicationInput(request,"story");
  const id=me.username+":"+input.key;
  const prior=()=>db.prepare("SELECT id FROM knh_stories WHERE id=? AND author=? AND expires_at>?").bind(id,me.username,now).first();
  if (await prior()) return json({id});
  const uploaded=await validateUploads(db,me,input,"story");
  try {await db.batch([
    db.prepare("DELETE FROM knh_stories WHERE id IN (SELECT id FROM knh_stories WHERE expires_at<=? AND NOT EXISTS(SELECT 1 FROM knh_highlights WHERE story_id=knh_stories.id) LIMIT 40)").bind(now),
    db.prepare("INSERT INTO knh_stories(id,author,body,tint,created_at,expires_at) VALUES(?,?,?,?,?,?)").bind(id,me.username,input.body,input.tint,now,now+86400000),
    ...attachUploads(db,uploaded,{story:id}),
    ...mediaStatements(db,input.files,{story:id})
  ]);} catch (error) {if(await prior())return json({id});throw error;}
  return json({id},201);
}

async function oneStory(context,id,action) {
  const {db,request}=context;
  const story=await db.prepare(`SELECT s.id,s.author,s.body,s.tint,s.created_at,s.expires_at,m.id AS media_id,m.mime,h.label AS highlight
    FROM knh_stories s LEFT JOIN knh_media m ON m.story_id=s.id LEFT JOIN knh_highlights h ON h.story_id=s.id
    WHERE s.id=? AND (s.expires_at>? OR h.story_id IS NOT NULL)`).bind(id,Date.now()).first();
  if (!story) reject(404,"만료되었거나 삭제된 스토리예요.");
  const attachment=await db.prepare("SELECT id,mime FROM knh_uploads WHERE story_id=? AND complete=1").bind(id).first();
  if(attachment){story.media_url="/api/uploads/"+attachment.id+"/data";story.mime=attachment.mime;}
  if (!action && request.method==="GET") return json({story});
  const user=await context.viewer();
  if (!action && request.method==="DELETE") {
    if (user?.username!==story.author && !await context.admin()) reject(403,"삭제 권한이 필요해요.");
    await db.prepare("DELETE FROM knh_stories WHERE id=?").bind(id).run();
    return json({ok:true});
  }
  if (!user) reject(401,"로그인 후 이용할 수 있어요.");
  if(action==="highlight" && ["PUT","DELETE"].includes(request.method)) {
    if(user.username!==story.author)reject(403,"작성자만 하이라이트를 관리할 수 있어요.");
    if(request.method==="DELETE")await db.prepare("DELETE FROM knh_highlights WHERE story_id=?").bind(id).run();
    else {
      const label=textValue((await readObject(request)).label).trim();
      if(!label)reject(400,"하이라이트 이름을 입력해 주세요.");
      await db.prepare("INSERT INTO knh_highlights(story_id,label,pinned_at) VALUES(?,?,?) ON CONFLICT(story_id) DO UPDATE SET label=excluded.label,pinned_at=excluded.pinned_at").bind(id,label,Date.now()).run();
    }
    return json({ok:true});
  }
  if (action==="seen" && request.method==="POST") {
    if (user.username!==story.author) await db.prepare("INSERT OR IGNORE INTO knh_story_views VALUES(?,?,?)").bind(id,user.username,Date.now()).run();
    return json({ok:true});
  }
  if (action==="viewers" && request.method==="GET") {
    if (user.username!==story.author) reject(403,"작성자만 조회자를 볼 수 있어요.");
    return json({viewers:await rows(db.prepare("SELECT viewer,first_seen FROM knh_story_views WHERE story_id=? ORDER BY first_seen DESC").bind(id))});
  }
  reject(405,"지원하지 않는 요청이에요.");
}

async function direct(context,peer,read) {
  const user=await requireUser(context),{db,request,url}=context,me=user.username;
  if (!peer && request.method==="GET") {
    const threads=await rows(db.prepare(`WITH mine AS (SELECT id,body,post_id,created_at,sender,recipient,seen_at,
      CASE WHEN sender=?1 THEN recipient ELSE sender END AS peer FROM knh_direct WHERE sender=?1 OR recipient=?1),
      ranked AS (SELECT *,row_number() OVER(PARTITION BY peer ORDER BY id DESC) AS rank,
        sum(CASE WHEN recipient=?1 AND seen_at IS NULL THEN 1 ELSE 0 END) OVER(PARTITION BY peer) AS unread FROM mine)
      SELECT r.peer,r.id,substr(r.body,1,90) AS preview,r.post_id,r.created_at,r.unread,length(u.avatar)>0 AS has_avatar
      FROM ranked r LEFT JOIN community_users u ON u.username=r.peer WHERE r.rank=1 ORDER BY r.id DESC`).bind(me));
    return json({threads:threads.map(({has_avatar,...t})=>({...t,avatar:publicPerson({username:t.peer,has_avatar}).avatar}))});
  }
  if (!peer || peer===me) reject(400,"대화할 친구를 선택해 주세요.");
  if (!read && request.method==="GET") {
    if(url.searchParams.has("after")){
      const after=Number(url.searchParams.get("after"));
      if(!Number.isSafeInteger(after)||after<0)reject(400,"메시지 번호를 확인해 주세요.");
      const [messages,receipt]=await Promise.all([
        rows(db.prepare(`SELECT id,sender,recipient,body,post_id,created_at,seen_at FROM knh_direct
          WHERE ((sender=?1 AND recipient=?2) OR (sender=?2 AND recipient=?1)) AND id>?3 ORDER BY id LIMIT 40`).bind(me,peer,after)),
        db.prepare("SELECT max(id) AS through FROM knh_direct WHERE sender=? AND recipient=? AND seen_at IS NOT NULL").bind(me,peer).first()
      ]);
      return json({messages,read_through:receipt.through||0});
    }
    const before=Number(url.searchParams.get("before")||Number.MAX_SAFE_INTEGER);
    if (!Number.isSafeInteger(before) || before<1) reject(400,"메시지 번호를 확인해 주세요.");
    const found=await rows(db.prepare(`SELECT id,sender,recipient,body,post_id,created_at,seen_at FROM knh_direct
      WHERE ((sender=?1 AND recipient=?2) OR (sender=?2 AND recipient=?1)) AND id<?3 ORDER BY id DESC LIMIT 41`).bind(me,peer,before));
    const messages=found.slice(0,40).reverse();
    return json({messages,before:found.length>40?messages[0].id:null});
  }
  if (request.method!=="POST") reject(405,"지원하지 않는 요청이에요.");
  const input=await readObject(request);
  if (read) {
    if (!Number.isSafeInteger(input.through)) reject(400,"메시지 번호를 확인해 주세요.");
    await db.prepare("UPDATE knh_direct SET seen_at=? WHERE sender=? AND recipient=? AND id<=? AND seen_at IS NULL").bind(Date.now(),peer,me,input.through).run();
    return json({ok:true});
  }
  if (!await db.prepare(`SELECT 1 FROM community_users u WHERE username=? AND ${visiblePeople}`).bind(peer).first()) reject(404,"메시지를 받을 회원을 찾을 수 없어요.");
  const body=textValue(input.body),post=input.post_id??null,nonce=input.nonce||crypto.randomUUID();
  if (!body.trim() && post===null) reject(400,"메시지를 입력해 주세요.");
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(nonce)) reject(400,"전송을 다시 시도해 주세요.");
  if (post!==null && (!Number.isSafeInteger(post)||!await db.prepare("SELECT 1 FROM posts WHERE id=?").bind(post).first())) reject(404,"공유할 게시물을 찾을 수 없어요.");
  await db.prepare("INSERT INTO knh_direct(sender,recipient,body,post_id,nonce,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(sender,nonce) DO NOTHING").bind(me,peer,body,post,nonce,Date.now()).run();
  return json({ok:true},201);
}

async function activity(context) {
  const user=await requireUser(context),{db,request}=context;
  if (request.method==="POST") {
    const input=await readObject(request);
    if (!Number.isSafeInteger(input.through)) reject(400,"알림 번호를 확인해 주세요.");
    await db.prepare("UPDATE knh_activity SET seen=1 WHERE recipient=? AND id<=?").bind(user.username,input.through).run();
    return json({ok:true});
  }
  const offset=pageOffset(context.url);
  const found=await rows(db.prepare("SELECT id,actor,kind,post_id,created_at,seen FROM knh_activity WHERE recipient=? ORDER BY id DESC LIMIT 31 OFFSET ?").bind(user.username,offset));
  return json({events:found.slice(0,30),next:found.length>30?offset+30:null});
}

export async function socialApi(context) {
  const ai=await aiApi(context);if(ai)return ai;
  const rooms=await roomApi(context);if(rooms)return rooms;
  const {request,url,db}=context,path=url.pathname,method=request.method;
  let m;
  const upload=await uploadApi(context);if(upload)return upload;
  if(path==="/api/preferences"){
    const user=await requireUser(context);
    if(method==="GET"){const row=await db.prepare("SELECT settings FROM knh_preferences WHERE username=?").bind(user.username).first();return json({settings:row?JSON.parse(row.settings):null});}
    if(method==="PUT"){
      const v=await readObject(request),settings={};
      for(const key of ["bg","panel","accent","fg","cool"])if(/^#[0-9a-f]{6}$/i.test(v[key]))settings[key]=v[key];
      settings.scale=Math.min(20,Math.max(12,Number(v.scale)||15));settings.radius=Math.min(28,Math.max(0,Number(v.radius)||0));settings.compact=!!v.compact;
      await db.prepare("INSERT INTO knh_preferences VALUES(?,?) ON CONFLICT(username) DO UPDATE SET settings=excluded.settings").bind(user.username,JSON.stringify(settings)).run();return json({ok:true,settings});
    }
  }
  if (path==="/api/session" && method==="GET") return session(context);
  if (path==="/api/overview" && method==="GET") {
    const [settings,members,stats]=await Promise.all([
      rows(db.prepare("SELECT key,value FROM settings WHERE key IN ('rules','announcement','pinned_post_id')")),
      rows(db.prepare("SELECT username,length(avatar)>0 AS has_avatar FROM community_users WHERE coalesce(role,'member')!='banned' ORDER BY created_at DESC LIMIT 5")),
      db.prepare("SELECT (SELECT count(*) FROM community_users WHERE coalesce(role,'member')!='banned') AS members,(SELECT count(*) FROM posts) AS posts").first()
    ]);
    return json({settings:Object.fromEntries(settings.map(s=>[s.key,s.value])),members:members.map(publicPerson),stats});
  }
  if (path==="/api/lounge" && method==="GET") {
    const user=await requireUser(context);
    if(!/@gmail\.com$/i.test(user.email||""))reject(403,"Gmail 계정으로 로그인해 주세요.");
    const messages=await rows(db.prepare("SELECT id,author,body,created_at FROM messages ORDER BY id DESC LIMIT 80"));
    return json({messages:messages.reverse()});
  }
  if (path==="/api/stream" && method==="GET") return stream(context);
  if ((m=/^\/api\/stream\/(\d+)$/.exec(path)) && method==="GET") return detail(context,m[1]);
  if (/^\/api\/(posts|reels)$/.test(path) && method==="POST") return createPost(context,path.endsWith("reels")?"reel":"post");
  if ((m=/^\/api\/posts\/(\d+)$/.exec(path)) && method==="PATCH") return editPost(context,m[1]);
  if ((m=/^\/api\/posts\/(\d+)\/comments$/.exec(path))) {
    if (method==="GET") return comments(context,m[1]);
    if (method==="POST") return addComment(context,m[1]);
  }
  if((m=/^\/api\/comments\/(\d+)\/replies$/.exec(path))&&method==="GET")return comments(context,m[1],true);
  if((m=/^\/api\/comments\/(\d+)\/(like|pin)$/.exec(path))&&["PUT","DELETE"].includes(method))return commentAction(context,m[1],m[2]);
  if ((m=/^\/api\/posts\/(\d+)\/(like|repost)$/.exec(path)) && ["PUT","DELETE","POST"].includes(method)) return reaction(context,m[1],m[2]);
  if ((m=/^\/api\/people(?:\/([^/]+)(?:\/(followers|following))?)?$/.exec(path)) && method==="GET") return people(context,m[1]&&decodeURIComponent(m[1]),m[2]);
  if (path==="/api/stories" && ["GET","POST"].includes(method)) return stories(context);
  if ((m=/^\/api\/stories\/([^/]+)(?:\/(seen|viewers|highlight))?$/.exec(path))) return oneStory(context,decodeURIComponent(m[1]),m[2]);
  if((m=/^\/api\/highlights\/([^/]+)$/.exec(path)) && method==="GET"){
    const highlights=await rows(db.prepare(`SELECT s.id,s.author,s.created_at,s.tint,h.label FROM knh_stories s
      JOIN knh_highlights h ON h.story_id=s.id WHERE s.author=? ORDER BY h.pinned_at DESC,s.created_at`).bind(decodeURIComponent(m[1])));
    return json({highlights});
  }
  if(path==="/api/collections" && method==="GET"){
    const user=await requireUser(context);
    return json({collections:await rows(db.prepare("SELECT collection,count(*) AS total FROM knh_saved_collections WHERE username=? GROUP BY collection ORDER BY collection").bind(user.username))});
  }
  if((m=/^\/api\/posts\/(\d+)\/collection$/.exec(path)) && method==="PUT"){
    const user=await requireUser(context),name=textValue((await readObject(request)).name).trim(),id=m[1];
    if(!await db.prepare("SELECT id FROM posts WHERE id=?").bind(id).first())reject(404,"게시물을 찾을 수 없어요.");
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO community_bookmarks(username,post_id,created_at) VALUES(?,?,?)").bind(user.username,id,Date.now()),
      name?db.prepare("INSERT INTO knh_saved_collections(username,post_id,collection) VALUES(?,?,?) ON CONFLICT(username,post_id) DO UPDATE SET collection=excluded.collection").bind(user.username,id,name)
        :db.prepare("DELETE FROM knh_saved_collections WHERE username=? AND post_id=?").bind(user.username,id)
    ]);
    return json({ok:true});
  }
  if ((m=/^\/api\/direct(?:\/([^/]+)(\/read)?)?$/.exec(path))) return direct(context,m[1]&&decodeURIComponent(m[1]),m[2]);
  if (path==="/api/activity" && ["GET","POST"].includes(method)) return activity(context);
  if ((m=/^\/api\/media\/([a-f0-9-]+)$/.exec(path)) && ["GET","HEAD"].includes(method)) return mediaResponse(request,db,m[1]);
  if ((m=/^\/api\/(covers|avatars)\/([^/]+)$/.exec(path)) && ["GET","HEAD"].includes(method)) return legacyImageResponse(request,db,m[1]==="avatars"?"avatar":"cover",decodeURIComponent(m[2]));
  return null;
}
