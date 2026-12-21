import {json,readObject,reject,requireUser,textValue} from './api-util.js';
const rows=async s=>(await s.all()).results||[];
export async function betaApi(c){
 const {url,request:r,db}=c,p=url.pathname,m=r.method;
 if(p.startsWith('/api/admin/lab')){
  if(await c.admin()!=='admin')reject(403,'최고 관리자 전용입니다.');
  if(p==='/api/admin/lab/alerts'&&m==='GET')return json({alerts:await rows(db.prepare('SELECT created_at,revoked_at FROM knh_sanctions ORDER BY created_at DESC LIMIT 30'))});
  if(p==='/api/admin/lab'&&m==='GET')return json({questions:await rows(db.prepare('SELECT * FROM knh_questions ORDER BY updated_at DESC LIMIT 150')),ratings:await rows(db.prepare('SELECT * FROM knh_solved ORDER BY rating DESC')),alerts:await rows(db.prepare('SELECT id,username,stage,scope,created_at,ends_at,revoked_at FROM knh_sanctions ORDER BY created_at DESC LIMIT 30'))});
  if(p==='/api/admin/lab/questions'&&m==='POST'){
   const b=await readObject(r),question=textValue(b.question).trim(),answer=textValue(b.answer).trim();if(!question||question.length>300||!answer||answer.length>8000)reject(400,'질문은 300자, 답변은 8,000자 이내로 입력해 주세요.');
   await db.prepare('INSERT INTO knh_questions VALUES (?,?,?,?)').bind(crypto.randomUUID(),question,answer,Date.now()).run();return json({ok:true});
  }
  if(p==='/api/admin/lab/questions'&&m==='DELETE'){const b=await readObject(r);await db.prepare('DELETE FROM knh_questions WHERE id=?').bind(textValue(b.id)).run();return json({ok:true});}
  if(p==='/api/admin/lab/solved'&&m==='POST'){
   const b=await readObject(r),username=textValue(b.username),handle=textValue(b.handle);if(!/^[A-Za-z0-9_]{1,50}$/.test(handle)||!await db.prepare('SELECT username FROM community_users WHERE username=?').bind(username).first())reject(400,'회원 아이디와 solved.ac 핸들을 확인해 주세요.');
   let data;try{const res=await fetch('https://solved.ac/api/v3/user/show?handle='+encodeURIComponent(handle),{headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000)});if(!res.ok)throw Error();data=await res.json();if(!Number.isFinite(data.rating)||!Number.isInteger(data.tier))throw Error();}catch{reject(502,'solved.ac 조회 실패: 핸들 또는 서비스 상태를 확인해 주세요.');}
   await db.prepare('INSERT INTO knh_solved VALUES (?,?,?,?,?,?) ON CONFLICT(username) DO UPDATE SET handle=excluded.handle,rating=excluded.rating,tier=excluded.tier,solved=excluded.solved,checked_at=excluded.checked_at').bind(username,data.handle,data.rating,data.tier,data.solvedCount||0,Date.now()).run();return json({ok:true});
  }
  if(p==='/api/admin/lab/access'&&m==='GET'){
   await db.prepare('CREATE TABLE IF NOT EXISTS community_admin_audit (id INTEGER PRIMARY KEY AUTOINCREMENT,action TEXT NOT NULL,target TEXT NOT NULL,detail TEXT,created_at INTEGER NOT NULL)').run();
   const q=(url.searchParams.get('q')||'').slice(0,80);
   const items=await rows(db.prepare('SELECT username,ip,country,created_at FROM knh_access WHERE (?1=\'\' OR username=?1 OR ip=?1) ORDER BY id DESC LIMIT 100').bind(q));
   await db.prepare("INSERT INTO community_admin_audit(action,target,detail,created_at) VALUES ('access_lookup',?,'접속 기록 조회',?)").bind(q,Date.now()).run();return json({items});
  }
  reject(405,'지원하지 않는 요청입니다.');
 }
 if(p==='/api/ratings'&&m==='GET')return json({items:await rows(db.prepare('SELECT * FROM knh_solved ORDER BY rating DESC LIMIT 100'))});
 if(!p.startsWith('/api/calls'))return null;
 const u=await requireUser(c),now=Date.now();
 if(p==='/api/calls'){
  if(m==='GET')return json({calls:await rows(db.prepare("SELECT * FROM knh_calls WHERE (caller=?1 OR callee=?1) AND state IN ('ringing','active') AND expires_at>?2 ORDER BY created_at DESC LIMIT 5").bind(u.username,now))});
  if(m==='POST'){
   const b=await readObject(r),peer=textValue(b.peer);if(peer===u.username||!await db.prepare("SELECT username FROM community_users WHERE username=? AND coalesce(role,'member')!='banned'").bind(peer).first())reject(400,'통화 상대를 확인해 주세요.');
   if(!await db.prepare('SELECT 1 AS ok FROM knh_direct WHERE sender=?1 AND recipient=?2 UNION ALL SELECT 1 FROM knh_direct WHERE sender=?2 AND recipient=?1 LIMIT 1').bind(u.username,peer).first())reject(403,'DM을 주고받은 친구에게 전화할 수 있습니다.');
   // Insert only when neither party has another active invitation or call.
   const id=crypto.randomUUID();const result=await db.prepare("INSERT INTO knh_calls SELECT ?,?,?, 'ringing',?,? WHERE NOT EXISTS (SELECT 1 FROM knh_calls WHERE (caller IN (?2,?3) OR callee IN (?2,?3)) AND state IN ('ringing','active') AND expires_at>?4)").bind(id,u.username,peer,now,now+60000).run();if(!result.meta.changes)reject(409,'이미 통화 또는 연결 대기 중입니다.');
   await db.prepare('DELETE FROM knh_calls WHERE expires_at<?').bind(now-86400000).run();return json({id},201);
  }
 }
 const match=p.match(/^\/api\/calls\/([a-f0-9-]+)(?:\/(accept|end|signal))?$/);if(!match)reject(404,'통화를 찾을 수 없습니다.');
 const [,id,action]=match,call=await db.prepare('SELECT * FROM knh_calls WHERE id=? AND (caller=? OR callee=?)').bind(id,u.username,u.username).first();if(!call)reject(404,'통화를 찾을 수 없습니다.');
 if(action==='end'&&m==='POST'){await db.prepare("UPDATE knh_calls SET state='ended',expires_at=? WHERE id=?").bind(now,id).run();await db.prepare('DELETE FROM knh_call_signals WHERE call_id=?').bind(id).run();return json({ok:true});}
 if(!action&&m==='GET'){const after=Math.max(0,Number(url.searchParams.get('after'))||0);return json({call:{...call,state:call.expires_at<=now?'ended':call.state},signals:call.state==='active'&&call.expires_at>now?await rows(db.prepare('SELECT id,payload FROM knh_call_signals WHERE call_id=? AND sender<>? AND id>? ORDER BY id LIMIT 100').bind(id,u.username,after)):[]});}
 if(call.expires_at<=now||call.state==='ended')reject(410,'종료된 통화입니다.');
 if(action==='accept'&&m==='POST'){if(call.callee!==u.username||call.state!=='ringing')reject(403,'수신자만 수락할 수 있습니다.');await db.prepare("UPDATE knh_calls SET state='active',expires_at=? WHERE id=? AND state='ringing'").bind(now+3600000,id).run();return json({ok:true});}
 if(action==='signal'&&m==='POST'){
  if(call.state!=='active')reject(409,'상대방 수락 후 연결할 수 있습니다.');const b=await readObject(r);
  if(!['offer','answer','ice'].includes(b.type)||JSON.stringify(b).length>24000)reject(400,'통화 신호가 올바르지 않습니다.');
  if(b.type==='offer'&&u.username!==call.caller||b.type==='answer'&&u.username!==call.callee)reject(403,'올바르지 않은 통화 역할입니다.');
  const n=await db.prepare('SELECT count(*) AS n FROM knh_call_signals WHERE call_id=?').bind(id).first();if(n.n>=250)reject(429,'통화 신호 한도입니다. 다시 연결해 주세요.');
  await db.prepare('INSERT INTO knh_call_signals(call_id,sender,payload) VALUES (?,?,?)').bind(id,u.username,JSON.stringify(b)).run();return json({ok:true});
 }
 reject(405,'지원하지 않는 요청입니다.');
}
