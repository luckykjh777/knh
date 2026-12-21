import {$,actions,api,esc,forms,modal,state,toast} from "./core.js";
const defaults={bg:"#080914",panel:"#121429",accent:"#d67bff",fg:"#f1efff",cool:"#63ffe5",scale:16,radius:12,compact:false};
let current={...defaults},account;
const storageKey=()=>"knhAppearance:"+(state.viewer?.username||"guest");
function apply(settings){
  current={...defaults,...settings};const s=document.documentElement.style;
  for(const key of ["bg","panel","accent","fg","cool"])s.setProperty("--"+key,/^#[0-9a-f]{6}$/i.test(current[key])?current[key]:defaults[key]);
  const rgb=current.accent.slice(1).match(/../g).map(v=>parseInt(v,16));
  s.setProperty("--accent-ink",rgb[0]*.299+rgb[1]*.587+rgb[2]*.114>150?"#16121c":"#ffffff");
  s.fontSize=Math.min(20,Math.max(12,Number(current.scale)||15))+"px";
  s.setProperty("--radius",Math.min(28,Math.max(0,Number(current.radius)||0))+"px");
  document.body.classList.toggle("compact",!!current.compact);
}
export async function loadCustomAppearance(){
  const name=state.viewer?.username||"guest";if(account===name)return;account=name;
  let stored;try{stored=JSON.parse(localStorage.getItem(storageKey()));}catch{}
  apply(stored||defaults);
  if(state.viewer){
    try{const {settings}=await api("preferences");if(account!==name)return;if(settings){apply(settings);localStorage.setItem(storageKey(),JSON.stringify(settings));}}catch{}
  }
}
document.addEventListener("knh-session",loadCustomAppearance);
async function save(settings){
  if(state.viewer)await api("preferences",{method:"PUT",data:settings});
  apply(settings);localStorage.setItem(storageKey(),JSON.stringify(current));
}
actions["custom-theme"]=()=>{
  modal("내 테마 만들기",`<form class="fields" data-form="custom-theme"><div class="theme-colors">${[["bg","배경"],["panel","카드 배경"],["fg","글자"],["accent","강조"],["cool","링크"]].map(([key,name])=>`<label>${name}<input type="color" name="${key}" value="${esc(current[key])}"></label>`).join("")}</div>
    <label>글자 크기<input type="range" name="scale" min="12" max="20" value="${current.scale}"></label><label>모서리 둥글기<input type="range" name="radius" min="0" max="28" value="${current.radius}"></label>
    <label><span><input type="checkbox" name="compact" ${current.compact?"checked":""}> 촘촘한 화면</span></label>
    <div class="theme-preview"><b>KNH COMMUNITY</b><p>이 색상으로 친구들의 이야기를 읽어요.</p><a>링크 미리보기</a></div>
    <p>${state.viewer?"이 계정의 테마로 저장합니다.":"이 브라우저에 테마를 저장합니다."}</p><div class="row"><button type="submit" class="accent">테마 저장</button><button type="button" data-action="reset-theme">기본값 복원</button></div></form>`);
  preview($('[data-form="custom-theme"]'));
};
function values(f){const v=new FormData(f);return {...Object.fromEntries(v),scale:Number(v.get("scale")),radius:Number(v.get("radius")),compact:v.has("compact")};}
function preview(f){const v=values(f),p=$(".theme-preview",f);p.style.background=v.bg;p.style.color=v.fg;p.style.borderColor=v.accent;p.style.borderRadius=v.radius+"px";p.style.fontSize=v.scale+"px";$("a",p).style.color=v.cool;}
document.addEventListener("input",e=>{const f=e.target.closest('[data-form="custom-theme"]');if(f)preview(f);});
forms["custom-theme"]=async f=>{await save(values(f));toast("내 테마를 저장했어요.");};
actions["reset-theme"]=async()=>{await save(defaults);localStorage.removeItem("knhTheme");actions["custom-theme"]();toast("기본 테마로 돌아왔어요.");};
export async function savePreset(hue){
  const color=h=>{const a=.88*Math.min(.73,1-.73);return "#"+[0,8,4].map(n=>{const k=(n+h/30)%12;return Math.round((.73-a*Math.max(-1,Math.min(k-3,9-k,1)))*255).toString(16).padStart(2,"0");}).join("");};
  await save({...current,accent:color(hue),cool:color((hue+150)%360)});
}
