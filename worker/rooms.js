import {json,readObject,reject,requireUser,textValue} from './api-util.js';
const rows=async s=>(await s.all()).results||[];
export async function roomApi(c){
 const {url,request:r,db}=c,p=url.pathname,method=r.method;
 if(p==='/api/delivery-status')return json({email:false,sms:false,email_status:'메일 발송 서비스 연결 준비 중',sms_status:'문자 인증 서비스 연결 준비 중'});
 if(p==='/api/delivery-preferences'){
  const u=await requireUser(c);
  if(method==='GET')return json({settings:await db.prepare('SELECT email_requested FROM knh_delivery_preferences WHERE username=?').bind(u.username).first()||{email_requested:0}});
  if(method==='PUT'){const b=await readObject(r);await db.prepare('INSERT INTO knh_delivery_preferences VALUES (?,?) ON CONFLICT(username) DO UPDATE SET email_requested=excluded.email_requested').bind(u.username,b.email_requested?1:0).run();return json({ok:true,active:false});}
 }
 if(!p.startsWith('/api/rooms'))return null;
 const u=await requireUser(c),name=u.username;
 if(p==='/api/rooms'){
  if(method==='GET')return json({rooms:await rows(db.prepare(`SELECT r.id,r.name,r.description,r.owner,r.private,m.username IS NOT NULL AND m.banned=0 AS joined,
   (SELECT count(*) FROM knh_room_members WHERE room_id=r.id AND banned=0) AS members,
   (SELECT count(*) FROM knh_room_messages WHERE room_id=r.id AND id>coalesce(m.last_read,0) AND author<>?) AS unread
   FROM knh_rooms r LEFT JOIN knh_room_members m ON m.room_id=r.id AND m.username=? WHERE (r.private=0 OR (m.username IS NOT NULL AND m.banned=0)) AND coalesce(m.banned,0)=0 ORDER BY r.created_at DESC`).bind(name,name))});
  if(method==='POST'){
   const b=await readObject(r),title=textValue(b.name).trim();if(!title||title.length>60)reject(400,'방 이름은 1~60자로 입력해 주세요.');
   const id=crypto.randomUUID();await db.batch([db.prepare('INSERT INTO knh_rooms VALUES (?,?,?,?,?,?,?)').bind(id,title,textValue(b.description).slice(0,500),name,b.private?1:0,crypto.randomUUID(),Date.now()),db.prepare('INSERT INTO knh_room_members(room_id,username) VALUES (?,?)').bind(id,name)]);return json({id},201);
  }
 }
 if(p==='/api/rooms/join'&&method==='POST'){
  const b=await readObject(r),room=await db.prepare('SELECT * FROM knh_rooms WHERE id=? OR invite=?').bind(textValue(b.id),textValue(b.invite)).first();
  if(!room||(room.private&&b.invite!==room.invite))reject(404,'방 또는 초대 코드를 찾을 수 없어요.');
  const member=await db.prepare('SELECT banned FROM knh_room_members WHERE room_id=? AND username=?').bind(room.id,name).first();if(member?.banned)reject(403,'이 방에 참여할 수 없어요.');
  await db.prepare('INSERT OR IGNORE INTO knh_room_members(room_id,username) VALUES (?,?)').bind(room.id,name).run();return json({id:room.id});
 }
 const match=p.match(/^\/api\/rooms\/([a-f0-9-]+)(?:\/(messages|read|leave|invite|member)(?:\/(\d+))?)?$/);if(!match)return null;
 const [,id,action,messageId]=match,room=await db.prepare('SELECT * FROM knh_rooms WHERE id=?').bind(id).first();
 const member=await db.prepare('SELECT * FROM knh_room_members WHERE room_id=? AND username=?').bind(id,name).first();
 if(!room||!member||member.banned)reject(404,'참여 중인 방을 찾을 수 없어요.');
 const owner=room.owner===name,manager=owner||!!await c.admin();
 if(!action&&method==='GET')return json({room:{id:room.id,name:room.name,description:room.description,owner:room.owner,private:room.private},manager,muted:!!member.muted,members:await rows(db.prepare('SELECT username,muted FROM knh_room_members WHERE room_id=? AND banned=0').bind(id))});
 if(action==='messages'&&method==='GET'){
  const before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);if(!Number.isSafeInteger(before)||before<1)reject(400,'잘못된 페이지예요.');
  const messages=await rows(db.prepare('SELECT id,author,body,created_at FROM knh_room_messages WHERE room_id=? AND id<? ORDER BY id DESC LIMIT 50').bind(id,before));return json({messages:messages.reverse(),next:messages.length===50?messages[0].id:null});
 }
 if(action==='messages'&&method==='POST'){
  if(member.muted)reject(403,'방장이 메시지 작성을 제한했어요.');const b=await readObject(r),body=textValue(b.body).trim();if(!body)reject(400,'메시지를 입력해 주세요.');
  const result=await db.prepare('INSERT INTO knh_room_messages(room_id,author,body,created_at) VALUES (?,?,?,?)').bind(id,name,body,Date.now()).run();return json({id:result.meta.last_row_id},201);
 }
 if(action==='messages'&&messageId&&method==='DELETE'){
  const msg=await db.prepare('SELECT author FROM knh_room_messages WHERE id=? AND room_id=?').bind(Number(messageId),id).first();if(!msg)reject(404,'메시지가 없어요.');if(!manager&&msg.author!==name)reject(403,'삭제 권한이 없어요.');await db.prepare('DELETE FROM knh_room_messages WHERE id=? AND room_id=?').bind(Number(messageId),id).run();return json({ok:true});
 }
 if(action==='read'&&method==='PUT'){const b=await readObject(r),last=Number(b.id);if(!Number.isSafeInteger(last)||last<0)reject(400,'잘못된 메시지 번호예요.');await db.prepare('UPDATE knh_room_members SET last_read=max(last_read,min(?,coalesce((SELECT max(id) FROM knh_room_messages WHERE room_id=?),0))) WHERE room_id=? AND username=?').bind(last,id,id,name).run();return json({ok:true});}
 if(action==='leave'&&method==='POST'){if(owner)reject(409,'방장은 방을 삭제하여 종료할 수 있어요.');await db.prepare('DELETE FROM knh_room_members WHERE room_id=? AND username=?').bind(id,name).run();return json({ok:true});}
 if(!manager)reject(403,'방 관리 권한이 필요해요.');
 if(action==='invite'&&method==='GET')return json({invite:room.invite});
 if(action==='invite'&&method==='POST'){const invite=crypto.randomUUID();await db.prepare('UPDATE knh_rooms SET invite=? WHERE id=?').bind(invite,id).run();return json({invite});}
 if(action==='member'&&method==='PUT'){
  const b=await readObject(r),target=textValue(b.username);if(target===room.owner)reject(403,'방장 권한은 변경할 수 없어요.');
  await db.prepare('UPDATE knh_room_members SET muted=?,banned=? WHERE room_id=? AND username=?').bind(b.muted?1:0,b.banned?1:0,id,target).run();return json({ok:true});
 }
 if(!action&&method==='DELETE'){await db.batch([db.prepare('DELETE FROM knh_room_messages WHERE room_id=?').bind(id),db.prepare('DELETE FROM knh_room_members WHERE room_id=?').bind(id),db.prepare('DELETE FROM knh_rooms WHERE id=?').bind(id)]);return json({ok:true});}
 return null;
}
