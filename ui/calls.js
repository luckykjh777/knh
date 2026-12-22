import {actions,api,esc,state,toast} from './core.js';
let active=null,busy=false;
const post=(id,action,data={})=>api('calls/'+id+'/'+action,{method:'POST',data});
function panel(html){let el=document.querySelector('#callBar');if(!el){el=document.createElement('aside');el.id='callBar';el.className='call-bar';el.setAttribute('aria-live','polite');document.body.append(el);}el.innerHTML=html;}
function status(text){const el=document.querySelector('#callStatus');if(el)el.textContent=text;}
function render(){panel(`<strong>음성 통화 · BETA</strong><p>${esc(active.peer)}</p><p id="callStatus">${active.status||'연결 대기 중…'}</p><div class="tools"><button data-action="call-mute">마이크 켜기/끄기</button><button data-action="call-end">통화 종료</button></div><small>네트워크에 따라 연결이 어려울 수 있어요. 최대 60분.</small>`);}
function cleanup(){if(active){active.pc?.close();active.stream?.getTracks().forEach(t=>t.stop());active.audio?.remove();}active=null;document.querySelector('#callBar')?.remove();}
async function media(){if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)throw Error('이 브라우저는 음성 통화를 지원하지 않습니다.');try{return await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});}catch(e){throw Error(e.name==='NotAllowedError'?'마이크 권한이 차단됐습니다. 앱 설정에서 마이크를 허용해 주세요.':e.name==='NotFoundError'?'사용할 수 있는 마이크가 없습니다.':'마이크를 시작하지 못했습니다. 다른 통화 앱을 닫고 다시 시도해 주세요.');}}
async function setup(){const call=active;if(call.pc)return;const pc=call.pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});call.candidates=[];
 for(const track of call.stream.getTracks())pc.addTrack(track,call.stream);
 pc.onicecandidate=e=>{if(e.candidate)post(call.id,'signal',{type:'ice',candidate:e.candidate.toJSON()}).catch(()=>status('연결 신호 전송 실패. 다시 연결해 주세요.'));};
 pc.onconnectionstatechange=()=>{if(active!==call)return;status({connected:'통화 중',failed:'연결 실패: 다른 네트워크에서 다시 시도해 주세요.',disconnected:'연결이 불안정합니다.',connecting:'상대방과 연결 중…'}[pc.connectionState]||'연결 준비 중…');};
 pc.ontrack=e=>{if(active!==call)return;const audio=call.audio||=document.createElement('audio');audio.autoplay=true;audio.srcObject=e.streams[0]||new MediaStream([e.track]);audio.style.display='none';document.body.append(audio);audio.play().catch(()=>{status('소리를 재생하려면 아래 버튼을 누르세요.');const b=document.createElement('button');b.textContent='통화 소리 재생';b.onclick=()=>audio.play();document.querySelector('#callBar')?.append(b);});};
 if(call.caller){await pc.setLocalDescription(await pc.createOffer());await post(call.id,'signal',{type:'offer',sdp:pc.localDescription.sdp});}
}
actions['call-start']=async b=>{if(active){toast('이미 통화 중입니다.');return;}let stream;try{stream=await media();const r=await api('calls',{method:'POST',data:{peer:b.dataset.peer}});active={id:r.id,peer:b.dataset.peer,caller:true,stream,after:0,owner:state.viewer.username};render();poll();}catch(e){stream?.getTracks().forEach(t=>t.stop());throw e;}};
actions['call-accept']=async b=>{let stream;try{stream=await media();await post(b.dataset.id,'accept');active={id:b.dataset.id,peer:b.dataset.peer,caller:false,stream,after:0,owner:state.viewer.username};render();await setup();}catch(e){stream?.getTracks().forEach(t=>t.stop());const id=active?.id;cleanup();if(id)post(id,'end').catch(()=>{});throw e;}};
actions['call-reject']=async b=>{await post(b.dataset.id,'end');document.querySelector('#callBar')?.remove();};
actions['call-end']=async()=>{const id=active?.id;cleanup();if(id)await post(id,'end');};
actions['call-mute']=()=>{const track=active?.stream?.getAudioTracks()[0];if(track){track.enabled=!track.enabled;status(track.enabled?'마이크 켜짐':'마이크 꺼짐');}};
async function poll(){if(busy)return;if(!state.viewer){cleanup();return;}if(active&&active.owner!==state.viewer.username){cleanup();return;}busy=true;try{
 if(!active){if(document.hidden)return;const r=await api('calls');const invite=r.calls.find(c=>c.callee===state.viewer.username&&c.state==='ringing');if(invite)panel(`<strong>${esc(invite.caller)}님의 전화</strong><p>수락하면 마이크로 음성 통화를 연결합니다.</p><button data-action="call-accept" data-id="${invite.id}" data-peer="${esc(invite.caller)}">수락</button><button data-action="call-reject" data-id="${invite.id}">거절</button>`);else document.querySelector('#callBar')?.remove();return;}
 const call=active,r=await api('calls/'+call.id+'?after='+call.after);if(call!==active)return;if(r.call.state==='ended'){cleanup();toast('통화가 종료되었습니다.');return;}if(r.call.state!=='active')return;await setup();
 for(const signal of r.signals){if(active!==call)return;const s=JSON.parse(signal.payload),pc=call.pc;
  if(s.type==='offer'){await pc.setRemoteDescription({type:'offer',sdp:s.sdp});await pc.setLocalDescription(await pc.createAnswer());await post(call.id,'signal',{type:'answer',sdp:pc.localDescription.sdp});}
  else if(s.type==='answer')await pc.setRemoteDescription({type:'answer',sdp:s.sdp});
  else if(s.type==='ice'){if(pc.remoteDescription)await pc.addIceCandidate(s.candidate);else call.candidates.push(s.candidate);}
  if(pc.remoteDescription){for(const candidate of call.candidates)await pc.addIceCandidate(candidate);call.candidates=[];}call.after=signal.id;
 }
 }catch(e){if(active)status('통화 연결 오류: '+e.message);}finally{busy=false;}}
setInterval(poll,3000);window.addEventListener('pagehide',cleanup);
