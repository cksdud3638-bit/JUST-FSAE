/* Loaded only by the local /test.html route. Never connects to Firebase. */
(() => {
  const key='just-inspection-test-v2';
  let root=JSON.parse(localStorage.getItem(key) || 'null') || {
    inspection:{br13:'pass',ae03:'pass',vc01:'pass'},inspectionMeta:{br13:{assignee:'검증 담당',failReason:'기존 메모 보존'}},
    budget:{totalBudget:1000000,limits:{'기존 파트':500000,'흡기':200000},expenses:[{part:'기존 파트',item:'배송비',amount:3000,date:'2026-09-11',person:'테스트'}]},
    parts:[{id:101,name:'기존 서스펜션 암',cat:'기존 파트',qty:2,cost:50000,weight:450,axlePos:250},{id:102,name:'이름이 긴 기존 부품 — 규격 및 상세 메모 확인용',qty:1,cost:0,weight:1250,note:'기존 데이터 보존 확인'}]
  };
  const listeners=[];
  let authCallback=null;
  const testUser=()=>sessionStorage.getItem('just-test-auth')==='yes'?{uid:'local-team',getIdTokenResult:async()=>({signInProvider:sessionStorage.getItem('just-test-provider')||'password'})}:null;
  const mockAuth={
    setPersistence:async()=>{},
    onAuthStateChanged:fn=>{authCallback=fn;queueMicrotask(()=>fn(testUser()));},
    signInWithEmailAndPassword:async(email,password)=>{if(password!=='local-test-only')throw{code:'auth/invalid-credential'};sessionStorage.setItem('just-test-auth','yes');authCallback?.(testUser());},
    signOut:async()=>{sessionStorage.removeItem('just-test-auth');authCallback?.(null);}
  };
  const auth=()=>mockAuth;auth.Auth={Persistence:{SESSION:'session'}};
  const get=path=>path==='members/local-team'?sessionStorage.getItem('just-test-member')!=='denied':path.split('/').slice(1).reduce((a,k)=>a?.[k],root) ?? null;
  const snap=value=>({val:()=>JSON.parse(JSON.stringify(value))});
  const notify=()=>listeners.forEach(([path,fn])=>fn(snap(get(path))));
  const persist=()=>{localStorage.setItem(key,JSON.stringify(root));notify();};
  const set=(path,value)=>{const keys=path.split('/').slice(1);if(!keys.length)root=value;else{let node=root;keys.slice(0,-1).forEach(k=>node=node[k]??={});node[keys.at(-1)]=value;}persist();};
  window.firebase={initializeApp(){},auth,database:()=>({goOffline(){},goOnline(){},ref:path=>({
    on:(event,fn)=>{listeners.push([path,fn]);queueMicrotask(()=>fn(snap(get(path))));},
    off:(event,fn)=>{const i=listeners.findIndex(x=>x[0]===path&&x[1]===fn);if(i>=0)listeners.splice(i,1);},
    once:async()=>snap(get(path)),
    set:async value=>set(path,value), update:async updates=>{
      for(const [relative,value] of Object.entries(updates)){
        const keys=(path+'/'+relative).split('/').slice(1);let node=root;
        keys.slice(0,-1).forEach(k=>node=node[k]??={});
        if(value===null)delete node[keys.at(-1)];else node[keys.at(-1)]=value;
      }
      persist();
    },
    transaction:async fn=>{const next=fn(get(path));if(next===undefined)return{committed:false,snapshot:snap(get(path))};set(path,next);return{committed:true,snapshot:snap(next)};}
  })})};
  window.addEventListener('storage',e=>{if(e.key===key){root=JSON.parse(e.newValue);notify();}});
  document.addEventListener('DOMContentLoaded',()=>{const p=document.createElement('p');p.textContent='로컬 테스트 전용 · 실제 서버와 연결되지 않습니다';p.style.cssText='padding:8px;background:#24394d;color:white;font-size:12px';document.body.prepend(p);});
})();
