let ready;
async function load(){
 if(!ready)ready=new Promise((resolve,reject)=>{
 const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
 script.onload=()=>resolve(window.turnstile);script.onerror=()=>{ready=null;reject(Error('Cloudflare 연결 오류'))};document.head.append(script);
 });return ready;
}
async function setup(host,action,id){
 host.textContent='Cloudflare 사람 인증 준비 중…';
 try{
 const response=await fetch('/api/human-config',{cache:'no-store'}),cfg=await response.json();
 if(!cfg.enabled)throw Error('인증 설정을 확인해 주세요.');
 const api=await load();if(!host.isConnected)return;
 host.replaceChildren();const target=document.createElement('div'),status=document.createElement('small');host.append(target,status);
 const retry=()=>{status.textContent='인증이 만료되었습니다. 다시 확인하세요.';api.reset(host.widget)};
 host.widget=api.render(target,{sitekey:cfg.key,action,...(id?{cData:id}:{}),theme:'dark',size:'flexible',language:'ko',callback:async token=>{
 if(!id){status.textContent='사람 인증 완료';return;}
 try{const r=await fetch('/api/human-approve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,id,'cf-turnstile-response':token})});if(!r.ok)throw Error();status.textContent='인증 완료 · 앱으로 돌아가 3분 안에 계속하세요.';}catch{retry();}
 },'expired-callback':retry,'error-callback':()=>{status.textContent='인증에 실패했습니다. 다시 시도하세요.';}});
 }catch(e){host.textContent=e.message;const retry=document.createElement('button');retry.type='button';retry.textContent='재시도';retry.onclick=()=>setup(host,action,id);host.append(retry);}
}
export function monitor(){
 function mount(){for(const f of document.querySelectorAll('form[data-form="login"],form[data-form="register"],form[data-form="admin-login"]')){
 if(f.querySelector('.human'))continue;const div=document.createElement('div');div.className='human';const last=f.querySelector('button[type=submit],button:not([type])');if(last)(last.closest(".row")||last).before(div);else f.append(div);setup(div,f.dataset.form==='admin-login'?'admin':f.dataset.form);
 }}
 new MutationObserver(changes=>{for(const c of changes)for(const node of c.removedNodes){if(node.nodeType===1)for(const host of node.querySelectorAll('.human'))if(host.widget!=null)window.turnstile?.remove(host.widget);}mount();}).observe(document.body,{childList:true,subtree:true});mount();
}
export function resetCheck(form){const host=form.querySelector('.human');if(host?.widget!=null)window.turnstile?.reset(host.widget);}
if(location.pathname==='/verify-app'){
 const [action,id]=location.hash.slice(1).split('/');
 if(['login','register','admin'].includes(action)&&/^[a-f0-9]{64}$/.test(id))setup(document.querySelector('#check'),action,id);
}
