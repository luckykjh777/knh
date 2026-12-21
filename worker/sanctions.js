import {json,readObject,reject,textValue,pageOffset} from './api-util.js';
const active=(s,now)=>!s.revoked_at&&(!s.ends_at||s.ends_at>now);
export function blockedBy(s,path,method,now=Date.now()){
 if(!active(s,now)||s.stage<4)return false;
 if(s.stage>=5)return true;
 if(['GET','HEAD'].includes(method))return false;
 const scopes={posts:/^\/api\/(posts(?:$|\/\d+$|\/\d+\/repost$)|reels(?:\/|$)|stories(?:\/|$)|uploads(?:\/|$))/,comments:/^\/api\/(comments(?:\/|$)|posts\/\d+\/comments$)/,messages:/^\/api\/(messages|direct|rooms|lounge|calls)(\/|$)/,wiki:/^\/api\/wiki(\/|$)/,ai:/^\/api\/ai(\/|$)/};
 return !!scopes[s.scope]?.test(path);
}
export async function sanctions(c){
 const {url,request:r,db}=c,p=url.pathname,m=r.method;
 if(p.startsWith('/api/admin/sanctions')){
  if(await c.admin()!=='admin')reject(403,'최고 관리자만 제재를 관리할 수 있어요.');
  if(p==='/api/admin/sanctions'&&m==='GET'){const name=url.searchParams.get('username')||'';return json({items:(await db.prepare('SELECT * FROM knh_sanctions WHERE (?1=\'\' OR username=?1) ORDER BY created_at DESC LIMIT 51 OFFSET ?2').bind(name,pageOffset(url)).all()).results});}
  const action=p.match(/^\/api\/admin\/sanctions\/([^/]+)\/(notify|revoke)$/);
  if(action&&m==='POST'){
   const s=await db.prepare('SELECT * FROM knh_sanctions WHERE id=?').bind(action[1]).first();if(!s)reject(404,'제재 기록을 찾을 수 없어요.');
   if(action[2]==='notify')await db.prepare('UPDATE knh_sanctions SET notified_at=coalesce(notified_at,?) WHERE id=?').bind(Date.now(),s.id).run();
   else {const b=await readObject(r),reason=textValue(b.reason).trim();if(!reason||reason.length>1000)reject(400,'해제 사유를 1~1,000자로 입력해 주세요.');await db.prepare('UPDATE knh_sanctions SET revoked_at=?,revoke_reason=?,notified_at=coalesce(notified_at,?),seen_at=NULL WHERE id=? AND revoked_at IS NULL').bind(Date.now(),reason,Date.now(),s.id).run();}
   return json({ok:true});
  }
  if(p==='/api/admin/sanctions'&&m==='POST'){
   const b=await readObject(r),username=textValue(b.username).trim(),stage=Number(b.stage),reason=textValue(b.reason).trim(),scope=stage>=5?'account':stage<=2?'notice':textValue(b.scope),ends=b.ends_at==null?null:Number(b.ends_at),now=Date.now();
   if(!Number.isInteger(stage)||stage<1||stage>6||!reason||reason.length>2000)reject(400,'단계와 통지 사유(1~2,000자)를 확인해 주세요.');
   if(ends!==null&&(!Number.isSafeInteger(ends)||ends<=now))reject(400,'종료 시각은 미래로 설정해 주세요.');
   if((stage===4||stage===5)&&ends===null)reject(400,'일시 제한에는 종료 시각이 필요해요.');
   if(stage===3&&!['post','comment'].includes(scope)||stage===4&&!['posts','comments','messages','wiki','ai'].includes(scope))reject(400,'제한 범위를 선택해 주세요.');
   const member=await db.prepare('SELECT username,role FROM community_users WHERE username=?').bind(username).first();if(!member)reject(404,'회원을 찾을 수 없어요.');if(['admin','assistant'].includes(member.role))reject(400,'운영진 계정은 이 화면에서 제재할 수 없어요.');
   const id=crypto.randomUUID(),contentId=stage===3?Number(b.content_id):null,ops=[];
   if(stage===3){if(!Number.isSafeInteger(contentId)||contentId<=0||b.confirm_delete!==true)reject(400,'삭제할 콘텐츠 번호와 삭제 확인이 필요해요.');const table=scope==='post'?'posts':'community_comments';const content=await db.prepare(`SELECT author FROM ${table} WHERE id=?`).bind(contentId).first();if(!content||content.author!==username)reject(400,'해당 회원이 작성한 콘텐츠가 아니에요.');ops.push(db.prepare(`DELETE FROM ${table} WHERE id=? AND author=?`).bind(contentId,username));}
   ops.push(db.prepare('INSERT INTO knh_sanctions(id,username,stage,scope,reason,content_id,created_at,ends_at,notified_at,operator) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(id,username,stage,scope,reason,contentId,now,stage>=4?ends:null,b.defer_notice?null:now,'최고 관리자'));
   await db.batch(ops);return json({ok:true,id},201);
  }
  reject(405,'지원하지 않는 요청이에요.');
 }
 if(p==='/api/sanctions'){
  const u=await c.viewer();if(!u)reject(401,'로그인 후 확인해 주세요.');
  if(m==='GET')return json({items:(await db.prepare('SELECT id,stage,scope,reason,content_id,created_at,ends_at,notified_at,seen_at,revoked_at,revoke_reason FROM knh_sanctions WHERE username=? AND notified_at IS NOT NULL ORDER BY created_at DESC LIMIT 51 OFFSET ?').bind(u.username,pageOffset(url)).all()).results});
  if(m==='POST'){const b=await readObject(r);await db.prepare('UPDATE knh_sanctions SET seen_at=? WHERE id=? AND username=? AND notified_at IS NOT NULL').bind(Date.now(),textValue(b.id),u.username).run();return json({ok:true});}
 }
 // Keep authentication and notice access available during a suspension.
 if(p.startsWith('/api/admin/')||p.startsWith('/api/auth/')||['/api/session','/api/overview','/api/public/config'].includes(p))return null;
 const u=await c.viewer();if(!u)return null;
 const list=(await db.prepare('SELECT stage,scope,ends_at,revoked_at FROM knh_sanctions WHERE username=? AND stage>=4 AND revoked_at IS NULL AND (ends_at IS NULL OR ends_at>?)').bind(u.username,Date.now()).all()).results||[];
 if(list.some(s=>blockedBy(s,p,m)))reject(403,'운영 조치로 이용이 제한되어 있어요. 메뉴의 「운영 통지」에서 사유·범위·기간을 확인하거나 운영자에게 문의해 주세요.');
 return null;
}
