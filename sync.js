/* Daily Roadmap: syncs ticks through a private GitHub Gist owned by the user. */
(function(){
const TK='roadmap-gh-token',GK='roadmap-gist-id',PL='roadmap-ticks-v1',DK='roadmap-doc-v1',TM='roadmap-times-v1',FILE='roadmap-ticks.json',API='https://api.github.com';
const ls={
  get(k,d){try{const v=localStorage.getItem(k);return v==null?d:(JSON.parse(v)||d)}catch(e){return d}},
  set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}},
  raw(k){try{return localStorage.getItem(k)}catch(e){return null}},
  put(k,v){try{localStorage.setItem(k,v)}catch(e){}},
  del(k){try{localStorage.removeItem(k)}catch(e){}}
};
const listeners=[];let timer=null,busy=false,again=false,last={state:'off'};
const emit=s=>{last=s;listeners.forEach(f=>{try{f(s)}catch(e){}})};
const token=()=>ls.raw(TK);
const clean=o=>{const d={};if(o&&typeof o==='object')Object.keys(o).forEach(k=>{if(o[k]===true&&/^[a-z0-9]{1,12}$/i.test(k))d[k]=true});return d};
const times=()=>{const t=ls.get(TM,{});t.planner=t.planner||{};t.docs=t.docs||{};return t};

function schedule(){if(!token())return;clearTimeout(timer);timer=setTimeout(sync,1500)}
function touch(kind,keys){const t=times(),now=Date.now();[].concat(keys).forEach(k=>{t[kind][k]=now});ls.set(TM,t);schedule()}
function snapshot(){
  const p=ls.get(PL,{}),d=ls.get(DK,{}),t=times(),out={app:'daily-roadmap',v:2,planner:{},docs:{}};
  Object.keys(p).forEach(k=>{out.planner[k]={done:clean(p[k]),t:t.planner[k]||0}});
  Object.keys(d).forEach(k=>{out.docs[k]={done:clean(d[k]),t:t.docs[k]||0}});
  return out;
}
async function gh(path,opt){
  opt=opt||{};
  const h={'Accept':'application/vnd.github+json','Authorization':'Bearer '+token()};
  if(opt.body)h['Content-Type']='application/json';
  const r=await fetch(API+path,{method:opt.method||'GET',headers:h,body:opt.body,cache:'no-store'});
  if(!r.ok){const e=new Error('HTTP '+r.status);e.status=r.status;throw e}
  return r.json();
}
async function findGist(){
  const id=ls.raw(GK);if(id)return id;
  for(let page=1;page<=5;page++){
    const list=await gh('/gists?per_page=100&page='+page);
    const g=list.find(x=>x.files&&x.files[FILE]);
    if(g){ls.put(GK,g.id);return g.id}
    if(list.length<100)break;
  }
  return null;
}
async function readRemote(id){
  const g=await gh('/gists/'+id);
  const f=g.files&&g.files[FILE];if(!f)return null;
  let text=f.content;
  if(f.truncated&&/^https:\/\/gist\.githubusercontent\.com\//.test(f.raw_url||'')){const r=await fetch(f.raw_url,{cache:'no-store'});text=await r.text()}
  try{return JSON.parse(text)}catch(e){return null}
}
async function sync(){
  if(!token())return;
  if(busy){again=true;return}
  busy=true;emit({state:'syncing'});
  try{
    let id=await findGist();
    const local=snapshot();let won=[],needPush=!id;
    if(id){
      let remote;
      try{remote=await readRemote(id)}catch(e){if(e.status===404){ls.del(GK);id=null;needPush=true}else throw e}
      remote=remote||{};
      ['planner','docs'].forEach(kind=>{
        const R=remote[kind]&&typeof remote[kind]==='object'?remote[kind]:{},L=local[kind];
        Object.keys(R).forEach(k=>{const r=R[k];if(!r||typeof r!=='object')return;const rt=Number(r.t)||0;if(!L[k]||rt>L[k].t){L[k]={done:clean(r.done),t:rt};won.push([kind,k])}});
        Object.keys(L).forEach(k=>{const r=R[k];if(!r||L[k].t>(Number(r.t)||0))needPush=true});
      });
    }
    if(won.length){
      const p=ls.get(PL,{}),d=ls.get(DK,{}),t=times();
      won.forEach(([kind,k])=>{const v=local[kind][k];(kind==='planner'?p:d)[k]=v.done;t[kind][k]=v.t});
      ls.set(PL,p);ls.set(DK,d);ls.set(TM,t);
      emit({state:'changed'});
    }
    if(needPush){
      const content=JSON.stringify(local);
      if(id)await gh('/gists/'+id,{method:'PATCH',body:JSON.stringify({files:{[FILE]:{content}}})});
      else{const g=await gh('/gists',{method:'POST',body:JSON.stringify({description:'Daily Roadmap ticks',public:false,files:{[FILE]:{content}}})});ls.put(GK,g.id)}
    }
    emit({state:'ok',at:new Date()});
  }catch(e){emit({state:'error',code:e.status||0});if(e.status!==401&&e.status!==403){clearTimeout(timer);timer=setTimeout(sync,60000)}}
  busy=false;
  if(again){again=false;sync()}
}
window.RSync={
  on(f){listeners.push(f);f(token()?last:{state:'off'})},
  touch,sync,
  enabled:()=>!!token(),
  setToken(t){ls.put(TK,t.trim());ls.del(GK);sync()},
  off(){ls.del(TK);ls.del(GK);clearTimeout(timer);emit({state:'off'})}
};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')sync()});
if(token())setTimeout(sync,300);
})();
