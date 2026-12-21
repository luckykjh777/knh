import {$,actions,api,esc,forms,go,link,modal,refresh,requireLogin,rich,signInCard,state,toast,when} from './core.js';
let active=null,polling=false;
function messages(items){return items.map(m=>`<article class="room-message" data-message="${m.id}"><header><strong>${esc(m.author)}</strong> <small>${when(m.created_at)}</small>${active?.manager||m.author===state.viewer?.username?`<button class="quiet" data-action="room-remove-message" data-id="${m.id}">삭제</button>`:''}</header><p class="rich">${rich(m.body)}</p></article>`).join('');}
export async function roomsPage(id){
 active=null;if(!state.viewer)return '<h1>채팅방</h1>'+signInCard('로그인하고 친구들과 방을 만들어 이야기해 보세요.');
 const {rooms}=await api('rooms');
 if(!id)return `<div class="page-head"><h1>채팅방</h1><button class="accent" data-action="room-create">＋ 방 만들기</button></div><p class="subtle">공개방에서 만나거나 초대 코드로 우리끼리 이야기하세요. 새 메시지는 자동으로 확인합니다.</p><div class="tools room-tools"><button data-action="room-invite-join">초대 코드로 참여</button>${link('/notifications','알림 설정')}</div><label>방 찾기<input id="roomSearch" type="search" placeholder="방 이름 검색"></label><div class="room-directory">${rooms.map(r=>`<section class="card pad room-entry" data-name="${esc(r.name.toLowerCase())}"><h2># ${esc(r.name)}</h2><p>${esc(r.description)}</p><p class="subtle">${r.private?'초대 전용':'공개'} · ${r.members}명${r.joined&&r.unread?` · 새 메시지 ${r.unread}개`:''}</p>${r.joined?link('/rooms/'+r.id,'방 입장'): `<button data-action="room-join" data-id="${r.id}">참여하기</button>`}</section>`).join('')||'<p class="empty">첫 번째 방을 만들어 보세요.</p>'}</div>`;
 const [detail,timeline]=await Promise.all([api('rooms/'+id),api('rooms/'+id+'/messages')]);active={id,...detail,next:timeline.next};
 return `<div class="page-head"><h1># ${esc(detail.room.name)}</h1>${link('/rooms','모든 방')}</div><p>${esc(detail.room.description)}</p><div class="tools room-tools"><button data-action="room-members">멤버 ${detail.members.length}명</button>${detail.manager?'<button data-action="room-invite">초대 코드</button><button class="danger" data-action="room-delete">방 삭제</button>':'<button data-action="room-leave">방 나가기</button>'}</div><section class="card room-conversation"><button data-action="room-older" ${timeline.next?'':'hidden'}>이전 메시지</button><div id="roomLog" role="log" aria-label="채팅 메시지">${messages(timeline.messages)}</div><p id="roomConnection" role="status" class="subtle">8초마다 새 메시지 확인</p><form class="inline-form" data-form="room-send" data-room="${id}"><textarea name="body" aria-label="메시지" placeholder="이 방에 메시지 보내기" required ${detail.muted?'disabled':''}></textarea><button type="submit" class="accent" ${detail.muted?'disabled':''}>전송</button><p class="form-error" role="alert"></p></form></section>`;
}
document.addEventListener('input',e=>{if(e.target.id==='roomSearch')document.querySelectorAll('.room-entry').forEach(n=>n.hidden=!n.dataset.name.includes(e.target.value.toLowerCase()));});
actions['room-create']=()=>{if(requireLogin())modal('새 채팅방',`<form class="fields" data-form="room-create"><label>방 이름<input name="name" maxlength="60" required></label><label>방 소개<textarea name="description" maxlength="500"></textarea></label><label><span><input type="checkbox" name="private"> 초대 코드로만 참여</span></label><button type="submit" class="accent">방 만들기</button></form>`);};
forms['room-create']=async(f,v)=>{const r=await api('rooms',{method:'POST',data:{name:v.get('name'),description:v.get('description'),private:v.has('private')}});await go('/rooms/'+r.id);};
actions['room-join']=async b=>{const r=await api('rooms/join',{method:'POST',data:{id:b.dataset.id}});await go('/rooms/'+r.id);};
actions['room-invite-join']=()=>modal('초대 코드로 참여',`<form class="fields" data-form="room-join"><label>초대 코드<input name="invite" autocomplete="off" required></label><button type="submit" class="accent">참여하기</button></form>`);
forms['room-join']=async(f,v)=>{const r=await api('rooms/join',{method:'POST',data:{invite:v.get('invite').trim()}});await go('/rooms/'+r.id);};
forms['room-send']=async(f,v)=>{await api('rooms/'+f.dataset.room+'/messages',{method:'POST',data:{body:v.get('body')}});f.reset();await pollRoom(true);};
export async function pollRoom(force=false){
 const a=active,log=$('#roomLog');if(!a||!log||location.pathname!=='/rooms/'+a.id||polling||document.hidden)return;polling=true;
 try{const t=await api('rooms/'+a.id+'/messages');if(a!==active||!log.isConnected)return;
 const atBottom=log.scrollHeight-log.scrollTop-log.clientHeight<80;let old=Array.from(log.querySelectorAll('[data-message]'));const first=t.messages[0]?.id;
 if(!t.messages.length){log.replaceChildren();a.next=null;const more=document.querySelector('[data-action="room-older"]');if(more)more.hidden=true;}
 else if(old.length&&!t.messages.some(m=>old.some(n=>Number(n.dataset.message)===m.id))){log.replaceChildren();old=[];a.next=t.next;const more=document.querySelector('[data-action="room-older"]');if(more)more.hidden=!t.next;}
 for(const n of old)if(Number(n.dataset.message)>=first&&!t.messages.some(m=>m.id===Number(n.dataset.message)))n.remove();
 const seen=new Set(Array.from(log.querySelectorAll('[data-message]'),n=>Number(n.dataset.message)));log.insertAdjacentHTML('beforeend',messages(t.messages.filter(m=>!seen.has(m.id))));
 if(force||atBottom)log.scrollTop=log.scrollHeight;
 if(t.messages.length&&(force||atBottom))await api('rooms/'+a.id+'/read',{method:'PUT',data:{id:t.messages.at(-1).id}});
 $('#roomConnection').textContent='연결됨 · 8초마다 새 메시지 확인';
 }catch(e){if(a===active&&$('#roomConnection'))$('#roomConnection').textContent=e.message;}finally{polling=false;}
}
actions['room-older']=async b=>{const a=active;if(!a?.next)return;const t=await api('rooms/'+a.id+'/messages?before='+a.next);if(a!==active)return;$('#roomLog').insertAdjacentHTML('afterbegin',messages(t.messages));a.next=t.next;b.hidden=!t.next;};
actions['room-remove-message']=b=>{const a=active;modal('메시지 삭제',`<p>이 메시지를 삭제할까요?</p><button class="danger" data-action="room-confirm-message" data-room="${a.id}" data-id="${b.dataset.id}">삭제 확인</button>`);};
actions['room-confirm-message']=async b=>{await api('rooms/'+b.dataset.room+'/messages/'+b.dataset.id,{method:'DELETE'});await refresh();$('#modal').close();};
actions['room-leave']=()=>modal('방 나가기','<p>다시 참여하려면 공개방 목록 또는 초대 코드가 필요해요.</p><button data-action="room-confirm-leave">나가기 확인</button>');
actions['room-confirm-leave']=async()=>{await api('rooms/'+active.id+'/leave',{method:'POST'});await go('/rooms');};
actions['room-delete']=()=>modal('방 삭제','<p>이 방과 모든 메시지가 삭제됩니다. 되돌릴 수 없어요.</p><button class="danger" data-action="room-confirm-delete">방과 메시지 삭제 확인</button>');
actions['room-confirm-delete']=async()=>{await api('rooms/'+active.id,{method:'DELETE'});await go('/rooms');};
actions['room-invite']=async()=>{const r=await api('rooms/'+active.id+'/invite');modal('방 초대',`<label>친구에게 전달할 코드<input readonly value="${esc(r.invite)}" aria-label="초대 코드"></label><p>초대 전용방 코드는 초대할 친구에게만 전달하세요.</p><button data-action="room-rotate">기존 초대 코드 폐기·재발급</button>`);};
actions['room-rotate']=async()=>{await api('rooms/'+active.id+'/invite',{method:'POST'});await actions['room-invite']();};
actions['room-members']=async()=>{const d=await api('rooms/'+active.id);modal('방 멤버',d.members.map(m=>`<div class="list-row"><strong>${esc(m.username)}</strong>${m.username===d.room.owner?' · 방장':d.manager?`<button data-action="room-mute" data-user="${esc(m.username)}" data-muted="${m.muted?0:1}">${m.muted?'음소거 해제':'음소거'}</button><button data-action="room-ban" data-user="${esc(m.username)}">내보내기</button>`:''}</div>`).join(''));};
actions['room-mute']=async b=>{await api('rooms/'+active.id+'/member',{method:'PUT',data:{username:b.dataset.user,muted:b.dataset.muted==='1'}});await actions['room-members']();};
actions['room-ban']=b=>modal('멤버 내보내기',`<p>${esc(b.dataset.user)}님의 재참여도 차단합니다.</p><button data-action="room-confirm-ban" data-user="${esc(b.dataset.user)}">내보내기 확인</button>`);
actions['room-confirm-ban']=async b=>{await api('rooms/'+active.id+'/member',{method:'PUT',data:{username:b.dataset.user,banned:true}});await actions['room-members']();};
export async function notificationSettings(){
 const status=await api('delivery-status');const prefs=state.viewer?await api('delivery-preferences'):{settings:{}};
 return `<div class="page-head"><h1>알림 · 로그인</h1></div><section class="card pad stack"><h2>Gmail 알림</h2><p>${esc(status.email_status)}. 현재 메일은 발송되지 않습니다.</p><p>채팅방 새 메시지는 방 목록의 읽지 않은 메시지 수로 확인할 수 있어요.</p>${state.viewer?`<form class="fields" data-form="delivery-preferences"><label><span><input type="checkbox" name="email_requested" ${prefs.settings.email_requested?'checked':''}> 서비스 연결 후 이메일 알림 설정 안내 받기 희망</span></label><p>희망 설정만 저장합니다. 실제 수신 주소 인증과 알림 동의는 서비스 연결 후 진행합니다.</p><button type="submit">희망 설정 저장</button></form>`:signInCard('로그인하면 알림 희망 설정을 저장할 수 있어요.')}</section><section class="card pad stack room-tools"><h2>휴대전화 가입·로그인</h2><p>${esc(status.sms_status)}. 문자로 번호 소유를 확인하는 기능을 연결한 뒤 사용할 수 있습니다.</p><button disabled>휴대전화 인증 — 준비 중</button><p>현재는 기존 아이디·Gmail 로그인으로 이용해 주세요.</p></section>`;
}
forms['delivery-preferences']=async(f,v)=>{await api('delivery-preferences',{method:'PUT',data:{email_requested:v.has('email_requested')}});toast('희망 설정을 저장했어요. 메일 발송은 아직 시작되지 않아요.');};
