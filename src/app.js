(function(){
'use strict';
const E = BCEngine();
const APP_ID = 1089;
/* Indices left out on purpose: 200, 100 and 99 have no Multiplier contract; 150 and 50 were dropped at the owner's request. */
const EXCLUDED = /^(BOOM|CRASH)(200|150|100|99|50)N?$/i;
const FALLBACK = ['BOOM1000','BOOM900','BOOM600','BOOM500','BOOM300N','CRASH1000','CRASH900','CRASH600','CRASH500','CRASH300N'];
const SCAN_DEPTH = 10000, DEMO_DEPTH = 40000;
const HUNT_KS = E.HUNT_KS;
const SANDBOXED = (()=>{ try{ return window.self!==window.top; }catch(e){ return true; } })();
const $ = id => document.getElementById(id);

/* ---------------- helpers ---------------- */
const isBoom = s => /^BOOM/i.test(s);
const dirOf = s => isBoom(s) ? 1 : -1;
const nominal = s => { const m=String(s).match(/(\d+)/); return m?+m[1]:1000; };
const prettySym = s => (isBoom(s)?'Boom ':'Crash ') + String(s).replace(/^(BOOM|CRASH)/i,'');
const fin = Number.isFinite;
const fmt = (v,d=1) => fin(v) ? v.toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:d}) : '—';
const fmtInt = v => fin(v) ? Math.round(v).toLocaleString('en-US') : '—';
const pct = (v,d=1) => fin(v) ? (v*100).toFixed(d)+'%' : '—';
const signed = (v,d=2) => fin(v) ? (v>=0?'+':'')+v.toFixed(d) : '—';
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function rgba(hex,a){ hex=(hex||'#888').replace('#',''); if(hex.length===3) hex=hex.split('').map(c=>c+c).join(''); const n=parseInt(hex,16); return `rgba(${n>>16&255},${n>>8&255},${n&255},${a})`; }
const hhmmss = ep => new Date(ep*1000).toLocaleTimeString('en-GB',{hour12:false});
function ago(ep){ const s=Math.max(0,Math.round(Date.now()/1000-ep)); if(s<60) return `قبل ${s} ث`; if(s<3600) return `قبل ${Math.floor(s/60)} د`; return `قبل ${Math.floor(s/3600)} س ${Math.floor(s%3600/60)} د`; }
function shortNum(v,d){ if(!fin(v)) return ''; const a=Math.abs(v); if(a>=10000) return (v/1000).toFixed(0)+'k'; if(a>=1000) return (v/1000).toFixed(1)+'k'; return v.toFixed(a>=100?0:d); }
function pctRankSorted(sorted,v){ if(!sorted||!sorted.length||!fin(v)) return NaN; let lo=0,hi=sorted.length; while(lo<hi){ const m=(lo+hi)>>1; if(sorted[m]<=v) lo=m+1; else hi=m; } return lo/sorted.length; }
const FEAT_META = {
  tss:{name:()=> 'تكات منذ آخر انفجار', d:0},
  rsi:{name:()=> 'RSI (14 تك)', d:1},
  z:{name:()=> 'الابتعاد عن EMA50 (σ)', d:1},
  drift:{name:()=> 'زخم آخر 20 تك (σ)', d:1},
  streak:{name:s=> isBoom(s)?'تكات هابطة متتالية':'تكات صاعدة متتالية', d:0},
  vol:{name:()=> 'التذبذب، 50 تك (σ)', d:2}
};
const X_NAMES = ['مدة الانتظار','مدة الانتظار ÷ N','RSI','الابتعاد عن EMA50','الزخم','طول السلسلة','التذبذب'];

/* ---------------- state ---------------- */
const DEPTHS=[30000,86400,200000,400000];
const S = { symbol:'BOOM1000', depth:(window.innerWidth<700?86400:200000), H:20, sens:8, view:'board', chartMode:'tick', range:900, customUrl:'', theme:'',
  kIdx:HUNT_KS.indexOf(100), pwP:.95, pwStake:10, entP:'mid', layer:'hunter', hkMode:'ride', rideR:3, rideTries:3, hkP:.95, hkSeen:false, cost:0, realCost:true, deepAuto:false, kind:'all', flags:{long:false,edge:false,hot:false}, sort:{key:'tss',dir:-1}, evMetric:'z',
  br:null, symbols:FALLBACK.slice(), mode:'connecting', armedAt:Infinity,
  alerts:{br:true,hot:false,spike:true,hunt:true,ride:true,tss:false,tssPct:90,onlyCur:true,sound:false,notif:false} };
const stores = new Map();
function newStore(sym){ return {sym,P:[],T:[],sp:[],hot:[],ev:[],dec:2,A:null,version:0,analyzing:false,pendingAnalyze:false,since:0,live:null,loaded:false,buffer:null,prevState:'none',tssAlerted:false,targetDepth:SCAN_DEPTH,extending:false}; }
function ensureStores(){ S.symbols.forEach(s=>{ if(!stores.has(s)) stores.set(s,newStore(s)); }); }
const cur = () => stores.get(S.symbol);

const SAVE_KEYS=['symbol','depth','H','sens','chartMode','customUrl','theme','kIdx','pwP','pwStake','entP','layer','hkMode','rideR','rideTries','hkP','hkSeen','cost','realCost','deepAuto','kind','flags','sort','br','rl'];
function save(){ try{ const o={alerts:S.alerts}; SAVE_KEYS.forEach(k=>o[k]=S[k]); localStorage.setItem('bc-radar-v3',JSON.stringify(o)); }catch(e){} }
function restore(){ try{ const o=JSON.parse(localStorage.getItem('bc-radar-v3')||localStorage.getItem('bc-radar-v2')||'null'); if(o){ SAVE_KEYS.forEach(k=>{ if(o[k]!=null) S[k]=o[k]; }); if(o.alerts) Object.assign(S.alerts,o.alerts); S.alerts.sound=false; if(!(S.kIdx>=0&&S.kIdx<HUNT_KS.length)) S.kIdx=HUNT_KS.indexOf(100); if(EXCLUDED.test(S.symbol)) S.symbol=FALLBACK[0]; if(!DEPTHS.includes(+S.depth)) S.depth=DEPTHS.reduce((a,b)=>Math.abs(b-S.depth)<Math.abs(a-S.depth)?b:a); } }catch(e){} }

/* ---------------- analysis runner (worker with main-thread fallback) ---------------- */
const Runner = (()=>{
  let worker=null, seq=0; const cbs=new Map(), localCache={};
  function local(type,payload){
    if(type==='analyze'){ const r=E.analyze(payload.P,payload.T,payload.opts); if(r._cache){ localCache[payload.key]=r._cache; delete r._cache; } return r; }
    const C=localCache[payload.key]; if(!C) throw new Error('no-cache'); return type==='hunt'?E.huntDetail(C,payload.opts):E.backtest(C,payload.opts);
  }
  try{
    const src=BCEngine.toString()+'\n('+BCWorkerMain.toString()+')();';
    worker=new Worker(URL.createObjectURL(new Blob([src],{type:'text/javascript'})));
    worker.onmessage=e=>{ const c=cbs.get(e.data.id); if(!c) return; cbs.delete(e.data.id); e.data.ok?c.res(e.data.result):c.rej(new Error(e.data.error)); };
    worker.onerror=ev=>{ ev.preventDefault&&ev.preventDefault(); const pend=[...cbs.values()]; cbs.clear(); worker=null;
      pend.forEach(c=>{ try{ c.res(local(c.type,c.payload)); }catch(err){ c.rej(err); } }); };
  }catch(e){ worker=null; }
  function run(type,payload){
    if(worker) return new Promise((res,rej)=>{ const id=++seq; cbs.set(id,{res,rej,type,payload:type==='analyze'?{key:payload.key,P:payload.P.slice(),T:payload.T.slice(),opts:payload.opts}:payload});
      worker.postMessage({id,type,payload}, type==='analyze'?[payload.P.buffer,payload.T.buffer]:[]); });
    return new Promise((res,rej)=>setTimeout(()=>{ try{ res(local(type,payload)); }catch(err){ rej(err); } },0));
  }
  return {run, get threaded(){ return !!worker; }};
})();

const queue=[]; let busy=false;
function requestAnalysis(sym,priority){
  const st=stores.get(sym); if(!st||!st.loaded||st.P.length<500) return;
  if(st.analyzing){ st.pendingAnalyze=true; return; }
  const k=queue.indexOf(sym); if(k>=0) queue.splice(k,1);
  priority?queue.unshift(sym):queue.push(sym); pump();
}
function stitched(P,T){ const out=Float64Array.from(P); let off=0; for(let i=1;i<P.length;i++){ if(T[i]-T[i-1]>GAP_S) off+=P[i-1]-P[i]; out[i]=P[i]+off; } return out; }
async function pump(){
  if(busy||!queue.length) return; busy=true;
  const sym=queue.shift(), st=stores.get(sym); st.analyzing=true; st.since=0;
  const ver=st.version, n0=st.P.length, opts={s:dirOf(sym),N:nominal(sym),H:S.H,sens:S.sens,split:.7,dec:st.dec};
  try{ const r=await Runner.run('analyze',{key:sym,P:stitched(st.P,st.T),T:Float64Array.from(st.T),opts}); applyAnalysis(st,r,ver,n0); }
  catch(e){ console.warn('analysis failed',e); }
  st.analyzing=false; busy=false;
  if(st.pendingAnalyze){ st.pendingAnalyze=false; requestAnalysis(sym); }
  pump();
}
function applyAnalysis(st,r,ver,n0){
  if(st.version!==ver){ requestAnalysis(st.sym); return; }
  st.A=r;
  if(r.sp){ st.sp=Array.from(r.sp).concat(st.sp.slice(n0)); st.ev=Array.from(r.ev).concat(st.ev.filter(i=>i>=n0)); }
  st.hot=(r.hot?Array.from(r.hot):new Array(n0).fill(0)).concat(st.hot.slice(n0));
  computeLive(st);
  st.prevState=st.live?st.live.state:'none';
  st.aId=(st.aId||0)+1;
  if(r.logs) r.logs.forEach(l=>addTape({sym:st.sym,t:l.t,size:l.size,gap:l.gap},false));
  markScan(st.sym); dirty.pat=true; dirty.cmp=true;
  if(st.sym===S.symbol){ dirty.heavy=true; dirty.chart=true; dirty.kpi=true; dirty.hunt=true; }
  schedule();
}

/* ---------------- live per-tick state ---------------- */
function computeLive(st){
  const n=st.P.length, A=st.A; if(!n){ st.live=null; return; }
  let last=-1; for(let i=n-1;i>=0;i--) if(st.sp[i]){ last=i; break; }
  const L={tss:last>=0?n-1-last:NaN,lastIdx:last,state:'none',prob:NaN};
  if(last>=0){ let b=last; while(b>0 && st.sp[b-1]) b--; let e=last; L.lastSpike={t:st.T[b],size:st.P[e]-(b>0?st.P[b-1]:st.P[b])}; }
  if(A && !A.insufficient){
    const mean=A.interval.mean, q=1/mean;
    L.tssPct=pctRankSorted(A.interval.sorted,L.tss);
    L.theoH=1-Math.pow(1-q,S.H);
    L.remTheo=Math.log(0.5)/Math.log(1-q);
    const rem=[]; for(const v of A.interval.sorted) if(v>L.tss) rem.push(v-L.tss);
    L.remEmp=rem.length>=3?rem[Math.floor(rem.length/2)]:NaN; L.remN=rem.length;
    if(A.model){
      const W=Math.min(n,400), start=n-W; let l2=-1; for(let i=start-1;i>=0;i--) if(st.sp[i]){ l2=i; break; }
      const ts=E.tailState(st.P.slice(start),Uint8Array.from(st.sp.slice(start)),dirOf(st.sym),A.sig,l2>=0?start-l2:NaN,A.model);
      L.prob=ts.prob; L.cur=ts.cur; L.contrib=ts.contrib;
      L.state=!fin(ts.prob)?'none':ts.prob>=A.model.p90?'hot':ts.prob>=A.model.p70?'watch':'normal';
      L.probPct=pctRankSorted(A.model.dist,ts.prob);
    }
  }
  st.live=L;
}

/* ---------------- ticks ---------------- */
function onTick(st,epoch,quote){
  epoch=+epoch; quote=+quote; const n=st.T.length;
  if(n && epoch<=st.T[n-1]) return;
  st.P.push(quote); st.T.push(epoch);
  const A=st.A, m=st.P.length; let spike=0, start=false;
  if(A && A.thr && m>1 && epoch-st.T[m-2]<=GAP_S){ spike = dirOf(st.sym)*(quote-st.P[m-2])>A.thr ? 1:0; start = spike && !st.sp[m-2]; }
  st.sp.push(spike); st.hot.push(0);
  if(start){ st.ev.push(m-1); if(st.A) { addTape({sym:st.sym,t:epoch,size:quote-st.P[m-2],gap:prevGap(st)},true); st.flash=true; } }
  tickCount++;
  if(Rides.list.length&&S.mode==='live') rideTick(st,epoch,quote,start);
  brOnTick(st,epoch,quote);
  computeLive(st);
  if(st.live && st.live.state==='hot') st.hot[m-1]=1;
  // trim
  const cap=Math.max(S.depth,SCAN_DEPTH)+5000;
  if(st.P.length>cap+2000){ const k=st.P.length-cap; st.P.splice(0,k); st.T.splice(0,k); st.sp.splice(0,k); st.hot.splice(0,k); st.ev=st.ev.map(i=>i-k).filter(i=>i>=0); st.version++; }
  // alerts
  if(st.flash){ st.flash=false; const R=rowEls(st.sym); if(R && S.view==='board'){ R.tr.classList.remove('flash'); void R.tr.offsetWidth; R.tr.classList.add('flash'); } }
  if(st.live && Date.now()>S.armedAt && st.A){
    if(start) fireAlert(st,'spike',`انفجار ${signed(st.live.lastSpike?st.live.lastSpike.size:NaN,2)} بعد ${fmtInt(prevGap(st))} تك`);
    if(!spike&&m>1&&st.sp[m-2]&&S.hkMode==='single'&&S.alerts.hunt&&(!S.alerts.onlyCur||st.sym===S.symbol)){ const J=turnJ(st); if(fin(J)) fireAlert(st,'hunt',`إشارة الصياد: ${dirOf(st.sym)>0?'شراء':'بيع'} عند ${fmt(quote,st.dec)} · وقف ${fmt(quote-dirOf(st.sym)*hkDepth(S.hkP)*J,st.dec)}`); }
    const s=st.live.state;
    const nowMs=Date.now();
    if(s==='hot' && st.prevState!=='hot' && nowMs-(st.lastHotAlert||0)>120000){ st.lastHotAlert=nowMs; fireAlert(st,'hot',`دخل المنطقة الساخنة · احتمال ${pct(st.live.prob)} للانفجار خلال ${S.H} تك حسب النموذج`); }
    if(fin(st.live.tssPct)){ if(st.live.tssPct*100>=S.alerts.tssPct && !st.tssAlerted){ st.tssAlerted=true; fireAlert(st,'tss',`انتظار ${fmtInt(st.live.tss)} تك، أطول من ${pct(st.live.tssPct,0)} من الفواصل`); } if(start) st.tssAlerted=false; }
  }
  if(st.live) st.prevState=st.live.state;
  // analysis cadence
  st.since++;
  if(start || st.since>=(st.sym===S.symbol?60:300)) requestAnalysis(st.sym, st.sym===S.symbol);
  markScan(st.sym);
  if(st.sym===S.symbol){ chartTick(st,start); dirty.kpi=true; }
  schedule();
}
function prevGap(st){ const e=st.ev; return e.length>1?e[e.length-1]-e[e.length-2]:NaN; }

/* ---------------- render scheduling ---------------- */
const dirty={scan:new Set(),kpi:false,heavy:false,chart:false,sort:true,tape:false,pat:false,cmp:false,hunt:false};
let rafPending=false, lastSort=0, lastStrip=0, lastPat=0, tickCount=0;
function markScan(sym){ dirty.scan.add(sym); }
function schedule(){ if(rafPending) return; rafPending=true; (document.hidden?setTimeout:requestAnimationFrame)(flush,document.hidden?500:undefined); }
function flush(){
  rafPending=false; const now=Date.now();
  if(dirty.pat && now-lastPat>1500){ computePatterns(); dirty.pat=false; lastPat=now; S.symbols.forEach(markScan); if(S.view==='patterns') renderPatterns(); }
  else if(dirty.pat) setTimeout(schedule,1600);
  if(S.view==='board'){ dirty.scan.forEach(renderRow); dirty.scan.clear(); if(dirty.sort || now-lastSort>5000){ sortBoard(); dirty.sort=false; lastSort=now; }
    if(dirty.tape){ renderTape(); dirty.tape=false; } if(now-lastStrip>1000){ renderStrip(); lastStrip=now; } }
  else dirty.scan.clear();
  if(S.view==='analysis'){ if(dirty.chart){ renderChart(true); dirty.chart=false; } if(dirty.kpi){ renderKpis(); dirty.kpi=false; } if(dirty.heavy){ renderHeavy(); dirty.heavy=false; } }
  if(S.view==='hunt' && (dirty.hunt||dirty.cmp)){ renderPatient(); renderHuntGrid(); dirty.hunt=false; dirty.cmp=false; renderHuntStatus(); }
  if(S.view==='bands') brFlush();
  if(S.view==='lab' && dirty.heavy){ renderLabStatus(); dirty.heavy=false; }
}

/* ---------------- Deriv websocket ---------------- */
const ENDPOINTS = [
  {name:'ws.derivws.com (v3)', url:'wss://ws.derivws.com/websockets/v3?app_id='+APP_ID+'&l=AR'},
  {name:'api.derivws.com (public)', url:'wss://api.derivws.com/trading/v1/options/ws/public'},
  {name:'api.derivws.com (public + app_id)', url:'wss://api.derivws.com/trading/v1/options/ws/public?app_id='+APP_ID},
  {name:'ws.binaryws.com (v3)', url:'wss://ws.binaryws.com/websockets/v3?app_id='+APP_ID+'&l=AR'},
  {name:'green.derivws.com (v3)', url:'wss://green.derivws.com/websockets/v3?app_id='+APP_ID+'&l=AR'}
];
const Live = { ws:null, gen:0, pending:new Map(), reqId:0, pingT:null, closing:false, endpoint:'', diag:[] };
function setConn(mode,text){ S.mode=mode; $('conn').dataset.mode=mode; $('connText').textContent=text; }
function wsSend(obj,ws){ ws=ws||Live.ws; return new Promise((res,rej)=>{ if(!ws||ws.readyState!==1) return rej(new Error('closed')); const id=++Live.reqId; Live.pending.set(id,{res,rej}); ws.send(JSON.stringify(Object.assign({},obj,{req_id:id}))); setTimeout(()=>{ if(Live.pending.has(id)){ Live.pending.delete(id); rej(new Error('timeout')); } },20000); }); }
function endpointList(){ const l=ENDPOINTS.slice(); const cu=(S.customUrl||'').trim(); if(/^wss?:\/\//i.test(cu)) l.unshift({name:'عنوان مخصص',url:cu}); return l; }
function connect(){
  Demo.stop(); Live.closing=true; try{ Live.ws&&Live.ws.close(); }catch(e){}
  Live.diag=[]; const gen=++Live.gen; tryEndpoint(endpointList(),0,gen);
}
function tryEndpoint(list,i,gen){
  if(gen!==Live.gen) return;
  if(i>=list.length) return Demo.start(failMessage());
  const ep=list[i]; let ws, decided=false;
  setConn('connecting',`جارٍ الاتصال بـ Deriv… (${i+1}/${list.length})`);
  const fail=why=>{ if(decided) return; decided=true; clearTimeout(to); Live.diag.push(`${ep.name}: ${why}`); ws.onclose=null; try{ ws.close(); }catch(e){} tryEndpoint(list,i+1,gen); };
  try{ ws=new WebSocket(ep.url); }catch(e){ Live.diag.push(`${ep.name}: محجوب من المتصفح (${e.name||'error'})`); return tryEndpoint(list,i+1,gen); }
  const to=setTimeout(()=>fail('انتهت المهلة دون رد'),9000);
  ws.onmessage=onWsMessage;
  ws.onclose=ev=>{ if(!decided) fail(`أُغلق الاتصال (رمز ${ev.code})`); };
  ws.onopen=async()=>{
    let r;
    try{ r=await wsSend({active_symbols:'brief'},ws); }
    catch(err){ const code=(err&&(err.code||err.message))||''; if(/closed|timeout|AppId|App ID|Auth|Unauthor|Invalid/i.test(code)) return fail(`رفض الخادم الطلب (${code})`); }
    if(decided||gen!==Live.gen){ try{ ws.close(); }catch(e){} return; }
    decided=true; clearTimeout(to); Live.ws=ws; Live.closing=false; Live.endpoint=ep.name;
    $('banner').hidden=true;
    const list2=((r&&r.active_symbols)||[]).map(x=>({sym:x.symbol||x.underlying_symbol,name:x.display_name||x.underlying_symbol_name||''}))
      .filter(x=>x.sym && !EXCLUDED.test(x.sym) && (/^(BOOM|CRASH)/i.test(x.sym) || /boom|crash/i.test(x.name)));
    clearInterval(Live.pingT); Live.pingT=setInterval(()=>{ if(ws.readyState===1) ws.send('{"ping":1}'); },25000);
    ws.onclose=()=>{ clearInterval(Live.pingT); Live.pending.forEach(p=>p.rej(new Error('closed'))); Live.pending.clear();
      if(!Live.closing && Live.ws===ws){ setConn('connecting','انقطع الاتصال، جارٍ إعادة المحاولة…'); setTimeout(()=>{ if(!Live.closing) reconnect(); },3000); } };
    liveBoot(list2.length?sortSyms(list2.map(x=>x.sym)):null);
  };
}
function onWsMessage(ev){
  let d; try{ d=JSON.parse(ev.data); }catch(e){ return; }
  if(d.msg_type==='tick' && d.tick){ const st=stores.get(d.tick.symbol); if(st){ if(st.buffer) st.buffer.push(d.tick); else if(st.loaded) onTick(st,d.tick.epoch,d.tick.quote); } }
  if(d.req_id && Live.pending.has(d.req_id)){ const p=Live.pending.get(d.req_id); Live.pending.delete(d.req_id); d.error?p.rej(d.error):p.res(d); }
}
function failMessage(){
  return SANDBOXED
    ? 'هذه المعاينة داخل Claude تمنع أي اتصال بخوادم خارجية، لذلك تعرض الصفحة بيانات محاكاة لكل المؤشرات. للبيانات الحية نزّل ملف index.html وافتحه في Chrome أو Edge أو Firefox على جهازك.'
    : 'تعذّر الاتصال بكل خوادم Deriv من متصفحك، لذلك تُعرض بيانات محاكاة. تحقق من الإنترنت، أو جرّب VPN إن كان Deriv محجوباً في شبكتك، أو أدخل عنوان خادم في الإعدادات (زر الجرس).';
}
function sortSyms(l){ return l.slice().sort((a,b)=> (isBoom(a)===isBoom(b)? nominal(b)-nominal(a) : (isBoom(a)?-1:1))); }
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
/* Deriv serves only the last ~24 h of ticks; requests older than that silently return the newest ticks instead. */
const API_SPAN=86000, GAP_S=120;
const nowS=()=>Math.floor(Date.now()/1000);
function lowerBound(a,v){ let lo=0,hi=a.length; while(lo<hi){ const m=(lo+hi)>>1; if(a[m]<v) lo=m+1; else hi=m; } return lo; }
async function fetchHistory(sym,count,end,onProg){
  let P=[],T=[],pip=null,remaining=count; const floor=nowS()-API_SPAN;
  while(remaining>0){
    if(end!=='latest' && end<floor) break;
    const cnt=Math.min(5000,remaining); let r, tries=0;
    for(;;){ try{ r=await wsSend({ticks_history:sym,end,count:cnt,style:'ticks'}); break; }
      catch(e){ if(tries++<4 && !(e&&/InvalidSymbol|MarketIsClosed/i.test(e.code||''))){ await sleep(1500*tries); if(!Live.ws||Live.ws.readyState!==1) throw e; continue; } throw e; } }
    const h=r.history||{}, pr=h.prices||[], tm=h.times||[]; if(r.pip_size!=null) pip=r.pip_size;
    if(!pr.length) break;
    if(end!=='latest' && +tm[tm.length-1]>end) break; // the server ignored `end`: stop rather than splice in wrong ticks
    // the public API caps each reply (2,000 ticks today), so keep paging backwards until we have enough
    const take=Math.min(pr.length,remaining), a=pr.length-take;
    P=pr.slice(a).concat(P); T=tm.slice(a).concat(T); remaining-=take;
    onProg&&onProg(P.length);
    const next=+tm[0]-1; if(end!=='latest' && next>=end) break; end=next;
  }
  return {P:P.map(Number),T:T.map(Number),pip};
}
function inferDec(P,pip){ if(pip!=null && fin(+pip)) return Math.max(0,Math.min(6,Math.round(+pip))); const s=P.slice(-60).map(v=>String(v)); return Math.min(5,Math.max(2,...s.map(v=>(v.split('.')[1]||'').length))); }

/* ---------------- local tick store (IndexedDB, hourly buckets of raw ticks) ---------------- */
const BUCKET=3600;
const DB=(()=>{
  let dbp=null;
  function open(){ if(dbp) return dbp; dbp=new Promise(res=>{ let r; try{ r=indexedDB.open('bc-radar',1); }catch(e){ return res(null); }
    r.onupgradeneeded=()=>{ try{ r.result.createObjectStore('chunks',{keyPath:'id'}); }catch(e){} };
    r.onsuccess=()=>res(r.result); r.onerror=()=>res(null); r.onblocked=()=>res(null); setTimeout(()=>res(null),5000); }); return dbp; }
  const key=(sym,b)=>sym+':'+String(b).padStart(9,'0');
  async function load(sym){ const db=await open(); if(!db) return null; return new Promise(res=>{ try{ const out=[]; const rq=db.transaction('chunks','readonly').objectStore('chunks').openCursor(IDBKeyRange.bound(sym+':',sym+':~'));
    rq.onsuccess=()=>{ const c=rq.result; if(c){ out.push(c.value); c.continue(); } else res(out); }; rq.onerror=()=>res(null); }catch(e){ res(null); } }); }
  async function get(id){ const db=await open(); if(!db) return null; return new Promise(res=>{ try{ const rq=db.transaction('chunks','readonly').objectStore('chunks').get(id); rq.onsuccess=()=>res(rq.result||null); rq.onerror=()=>res(null); }catch(e){ res(null); } }); }
  async function put(recs,dels){ const db=await open(); if(!db) return false; return new Promise(res=>{ try{ const tx=db.transaction('chunks','readwrite'), os=tx.objectStore('chunks'); recs.forEach(r=>os.put(r)); (dels||[]).forEach(k=>os.delete(k)); tx.oncomplete=()=>res(true); tx.onerror=tx.onabort=()=>res(false); }catch(e){ res(false); } }); }
  async function clear(){ const db=await open(); if(!db) return false; return new Promise(res=>{ try{ const tx=db.transaction('chunks','readwrite'); tx.objectStore('chunks').clear(); tx.oncomplete=()=>res(true); tx.onerror=()=>res(false); }catch(e){ res(false); } }); }
  return {open,key,load,get,put,clear};
})();
async function loadStored(sym){
  const recs=await DB.load(sym); if(!recs||!recs.length) return null;
  let P=[],T=[]; const bs=[];
  for(const r of recs){ bs.push(r.b); for(let i=0;i<r.T.length;i++){ if(T.length && r.T[i]<=T[T.length-1]) continue; T.push(r.T[i]); P.push(r.P[i]); } }
  if(T.length>S.depth){ const k=T.length-S.depth; P=P.slice(k); T=T.slice(k); }
  return {P,T,buckets:bs};
}
let persistAsked=false;
async function persistSym(st){
  if(S.mode!=='live'||!st.loaded||!st.P.length||st.persistBusy||st.hole) return;
  const n=st.T.length, upTo=st.savedUpTo||0; if(st.T[n-1]<=upTo && !st.unsavedTo) return;
  st.persistBusy=true;
  try{
    if(!persistAsked){ persistAsked=true; try{ navigator.storage&&navigator.storage.persist&&navigator.storage.persist(); }catch(e){} }
    const i0=lowerBound(st.T,upTo+1), b1=Math.floor(st.T[n-1]/BUCKET), recs=[], bs=new Set();
    for(let b=Math.floor(st.T[i0]/BUCKET);b<=b1;b++) bs.add(b);
    if(st.unsavedTo){ for(let b=Math.floor(Math.max(st.T[0],st.unsavedFrom||0)/BUCKET);b<=Math.floor(st.unsavedTo/BUCKET);b++) bs.add(b); }
    const unsaved0=st.unsavedTo;
    for(const b of [...bs].sort((x,y)=>x-y)){
      const lo=lowerBound(st.T,b*BUCKET), hi=lowerBound(st.T,(b+1)*BUCKET); if(hi<=lo) continue;
      let T=st.T.slice(lo,hi), P=st.P.slice(lo,hi);
      const old=await DB.get(DB.key(st.sym,b));
      if(old && old.T.length){ const m=new Map(); for(let k=0;k<old.T.length;k++) m.set(old.T[k],old.P[k]); for(let k=0;k<T.length;k++) m.set(T[k],P[k]); const ks=[...m.keys()].sort((x,y)=>x-y); T=ks; P=ks.map(k=>m.get(k)); }
      recs.push({id:DB.key(st.sym,b),sym:st.sym,b,P:Float64Array.from(P),T:Uint32Array.from(T)});
    }
    const set=new Set(st.dbB||[]); recs.forEach(r=>set.add(r.b)); const all=[...set].sort((x,y)=>x-y);
    const rate=(st.A&&st.A.tickRate)||1, maxB=Math.ceil(S.depth/(BUCKET*rate))+1, dels=[];
    while(all.length>maxB){ dels.push(DB.key(st.sym,all.shift())); }
    if(await DB.put(recs,dels)){ st.dbB=all; st.savedUpTo=st.T[n-1]; if(st.unsavedTo===unsaved0){ st.unsavedTo=0; st.unsavedFrom=Infinity; } Storage.ok=true; } else Storage.ok=false;
  }catch(e){ Storage.ok=false; }
  st.persistBusy=false;
}
const Storage={ok:null};
async function persistAll(){ for(const st of stores.values()) await persistSym(st); renderStorageInfo(); }
setInterval(()=>{ if(S.mode==='live') persistAll(); },30000);
document.addEventListener('visibilitychange',()=>{ if(document.hidden && S.mode==='live') persistAll(); });
function renderStorageInfo(){
  const el=$('storeInfo'); if(!el) return;
  let tk=0, old=Infinity, fromDisk=0; for(const st of stores.values()){ if(!st.loaded) continue; tk+=st.P.length; if(st.T.length) old=Math.min(old,st.T[0]); fromDisk+=st.fromDisk||0; }
  el.textContent = Storage.ok===false ? 'التخزين المحلي غير متاح في هذا المتصفح أو هذه الصفحة؛ يعمل الموقع على آخر 24 ساعة فقط.'
    : `في الذاكرة ${shortNum(tk,0)} تك${fin(old)?` · أقدمها ${ago(old)}`:''}${fromDisk?` · ${shortNum(fromDisk,0)} منها من التخزين المحلي`:''}. يُحفظ كل 30 ثانية.`;
}
/* merge sorted raw arrays by epoch; newer values win on duplicates */
function mergeSeries(aP,aT,bP,bT){
  if(!aT.length) return {P:bP.slice(),T:bT.slice()}; if(!bT.length) return {P:aP.slice(),T:aT.slice()};
  const P=[],T=[]; let i=0,j=0;
  while(i<aT.length||j<bT.length){
    if(j>=bT.length || (i<aT.length && aT[i]<bT[j])){ T.push(aT[i]); P.push(aP[i]); i++; }
    else { if(i<aT.length && aT[i]===bT[j]) i++; T.push(bT[j]); P.push(bP[j]); j++; }
  }
  return {P,T};
}
function setSeries(st,P,T){
  if(P.length>S.depth){ const k=P.length-S.depth; P=P.slice(k); T=T.slice(k); }
  st.P=P; st.T=T; st.sp=new Array(P.length).fill(0); st.hot=new Array(P.length).fill(0); st.ev=[]; st.version++;
}
function countGaps(T){ let g=0; for(let i=1;i<T.length;i++) if(T[i]-T[i-1]>GAP_S) g++; return g; }

async function liveBoot(list){
  setConn('connecting','جارٍ تحميل التكات…');
  if(list){ S.symbols=list; if(!S.symbols.includes(S.symbol)) S.symbol=S.symbols[0]; }
  ensureStores(); buildBoard(); buildSelects();
  const order=[S.symbol].concat(S.symbols.filter(s=>s!==S.symbol));
  let ok=0;
  for(const sym of order){
    if(!Live.ws||Live.closing) return;
    try{ await liveLoad(sym); ok++; }catch(e){ console.warn('load',sym,e); const st=stores.get(sym); st.error=(e&&e.message)||'error'; markScan(sym); schedule(); }
    if(ok===1){ setConn('live',`مباشر من Deriv`); S.armedAt=Date.now()+10000; }
  }
  if(!ok){ Live.diag.push(`${Live.endpoint}: ticks_history فشل لكل المؤشرات`); Demo.start('اتصلت الصفحة بـ Deriv لكن تعذّر تحميل تاريخ المؤشرات. تُعرض بيانات محاكاة.'); return; }
  // second pass: fill the hole back to the stored history, then deepen up to the 24 h the API allows
  for(const sym of order){ if(!Live.ws||Live.closing||S.mode!=='live') return; await ensureDepth(sym); }
  persistAll();
}
setInterval(()=>{ if(S.mode==='live') Costs.load(); },15000);
async function liveLoad(sym){
  const st=stores.get(sym); st.buffer=[]; st.loaded=false; st.ready=false;
  const stored=await loadStored(sym);
  Live.ws.send(JSON.stringify({ticks:sym,subscribe:1}));
  if(sym===S.symbol) setLoading(`جارٍ تحميل ${prettySym(sym)}…`);
  const lastS=stored&&stored.T.length?stored.T[stored.T.length-1]:0, gap=nowS()-lastS;
  // only fetch what is missing when the stored history is recent; otherwise a quick first slice, the rest in pass two
  const depth=stored && gap<API_SPAN ? Math.max(200,Math.min(SCAN_DEPTH,gap+120)) : SCAN_DEPTH;
  const h=await fetchHistory(sym,depth,'latest',k=>{ if(sym===S.symbol) setLoading(`جارٍ تحميل ${prettySym(sym)}… ${fmtInt(k)} / ${fmtInt(depth)}`); });
  if(!h.P.length && !stored) throw new Error('لا توجد تكات');
  st.dec=inferDec(h.P.length?h.P:stored.P,h.pip);
  st.hole=null; st.fromDisk=0;
  if(stored && (!h.T.length || h.T[0]<=lastS+1)){ const m=mergeSeries(stored.P,stored.T,h.P,h.T); setSeries(st,m.P,m.T); st.fromDisk=stored.T.length; st.savedUpTo=lastS; st.dbB=stored.buckets; }
  else { setSeries(st,h.P,h.T); if(stored){ st.hole=stored; st.dbB=stored.buckets; st.savedUpTo=lastS; } }
  st.targetDepth=S.depth; st.loaded=true; st.ready=!st.hole && st.P.length>=Math.min(S.depth,API_SPAN-600);
  const buf=st.buffer; st.buffer=null; buf.forEach(t=>onTick(st,t.epoch,t.quote));
  computeLive(st); markScan(sym); if(sym===S.symbol){ dirty.chart=true; dirty.kpi=true; } schedule();
  requestAnalysis(sym, sym===S.symbol);
}
async function reconnect(){
  // keep stores; connect then backfill the gap for each loaded symbol
  const gen=++Live.gen; Live.diag=[];
  const list=endpointList(); let idx=0;
  const attempt=()=>{ if(gen!==Live.gen) return; if(idx>=list.length){ setConn('connecting','لا اتصال، إعادة المحاولة بعد 15 ث…'); setTimeout(()=>{ if(gen===Live.gen){ idx=0; attempt(); } },15000); return; }
    const ep=list[idx++]; let ws; try{ ws=new WebSocket(ep.url); }catch(e){ return attempt(); }
    const to=setTimeout(()=>{ ws.onclose=null; try{ws.close();}catch(e){} attempt(); },9000);
    ws.onmessage=onWsMessage; ws.onclose=()=>{ clearTimeout(to); attempt(); };
    ws.onopen=async()=>{ clearTimeout(to); Live.ws=ws; Live.closing=false;
      ws.onclose=()=>{ clearInterval(Live.pingT); Live.pending.forEach(p=>p.rej(new Error('closed'))); Live.pending.clear(); if(!Live.closing && Live.ws===ws){ setConn('connecting','انقطع الاتصال، جارٍ إعادة المحاولة…'); setTimeout(()=>{ if(!Live.closing) reconnect(); },3000); } };
      clearInterval(Live.pingT); Live.pingT=setInterval(()=>{ if(ws.readyState===1) ws.send('{"ping":1}'); },25000);
      for(const st of stores.values()){
        if(!st.loaded){ try{ await liveLoad(st.sym); }catch(e){} continue; }
        st.buffer=[]; ws.send(JSON.stringify({ticks:st.sym,subscribe:1}));
        try{ const last=st.T[st.T.length-1], need=Math.min(API_SPAN,nowS()-last+120);
          const h=await fetchHistory(st.sym,need,'latest'); for(let k=0;k<h.T.length;k++) if(h.T[k]>last) onTick(st,h.T[k],h.P[k]); }catch(e){}
        const b=st.buffer; st.buffer=null; b.forEach(t=>onTick(st,t.epoch,t.quote));
      }
      setConn('live','مباشر من Deriv');
    };
  };
  attempt();
}
/* Fill the hole between the stored history and the fresh slice, then deepen to S.depth (at most the 24 h the API keeps). */
async function ensureDepth(sym){
  const st=stores.get(sym); if(!st||!st.loaded||st.extending) return;
  st.targetDepth=S.depth;
  st.extending=true;
  try{
    if(S.mode==='demo'){
      const want=Math.min(S.depth,DEMO_DEPTH), need=want-st.P.length;
      if(need>200){ const {P,T}=Demo.history(sym,need,st.T[0]-1,st.P[0]); prepend(st,P,T); }
    } else {
      const floor=nowS()-API_SPAN, target=st.hole?Math.max(st.hole.T[st.hole.T.length-1]+1,floor):floor;
      let need=Math.min(S.depth-st.P.length, st.T[0]-target);
      if(need>200){
        if(sym===S.symbol) setLoading(`جارٍ تحميل تاريخ أعمق لـ ${prettySym(sym)}…`);
        const h=await fetchHistory(sym,need,st.T[0]-1,k=>{ if(sym===S.symbol) setLoading(`جارٍ تحميل تاريخ أعمق… ${fmtInt(st.P.length+k)} / ${fmtInt(Math.min(S.depth,st.P.length+need))}`); });
        const keep=st.hole?h.T.findIndex(t=>t>st.hole.T[st.hole.T.length-1]):0;
        if(keep>=0) prepend(st,h.P.slice(keep),h.T.slice(keep));
      }
    }
  }catch(e){ console.warn('extend',e); if(!st.retryT) st.retryT=setTimeout(()=>{ st.retryT=null; if(S.mode==='live') ensureDepth(sym); },60000); }
  if(st.hole){ const H=st.hole, k=lowerBound(H.T,st.T[0]); const room=Math.max(0,S.depth-st.P.length); const a=Math.max(0,k-room);
    if(k-a>0){ prepend(st,H.P.slice(a,k),H.T.slice(a,k),true); st.fromDisk=k-a; } st.hole=null; }
  st.extending=false; st.ready=true; if(sym===S.symbol){ dirty.chart=true; schedule(); }
  requestAnalysis(sym,sym===S.symbol);
}
function prepend(st,P,T,fromDisk){ const k=P.length; if(!k) return; if(S.mode==='live' && !fromDisk){ st.unsavedTo=Math.max(st.unsavedTo||0,T[k-1]); st.unsavedFrom=Math.min(st.unsavedFrom||Infinity,T[0]); } st.P=P.concat(st.P); st.T=T.concat(st.T); st.sp=new Array(k).fill(0).concat(st.sp); st.hot=new Array(k).fill(0).concat(st.hot); st.ev=st.ev.map(i=>i+k); st.version++; }

/* ---------------- demo feed (simulated) ---------------- */
const Demo = {
  timer:null,
  step(prev,sym){ const N=nominal(sym), s=dirOf(sym), jump=N/100+4; if(Math.random()<1/N) return prev+s*jump*(0.5+Math.random()); return prev - s*jump/N + 0.03*(Math.random()+Math.random()+Math.random()-1.5)*1.6; },
  gen(sym,n,endEpoch,startPrice){ const P=new Array(n),T=new Array(n); let p=startPrice; for(let i=0;i<n;i++){ p=this.step(p,sym); P[i]=+p.toFixed(4); T[i]=endEpoch-n+1+i; } return {P,T}; },
  history(sym,n,endEpoch,joinPrice){ const g=this.gen(sym,n,endEpoch,0); const off=joinPrice-g.P[n-1]+(dirOf(sym)*nominal(sym)/100)/nominal(sym); g.P=g.P.map(v=>+(v+off).toFixed(4)); return g; },
  start(msg){
    Live.closing=true; try{ Live.ws&&Live.ws.close(); }catch(e){} this.stop();
    setConn('demo','بيانات محاكاة');
    if(msg!=='keep') showBanner(msg||failMessage());
    S.symbols=FALLBACK.slice(); if(!S.symbols.includes(S.symbol)) S.symbol=S.symbols[0];
    stores.clear(); chartSym=null; tape.length=0; tapeKeys.clear(); ensureStores(); buildBoard(); buildSelects();
    const now=Math.floor(Date.now()/1000);
    for(const sym of S.symbols){
      const st=stores.get(sym), depth=Math.min(S.depth,DEMO_DEPTH);
      const g=this.gen(sym,depth,now,isBoom(sym)?8000+Math.random()*4000:5000+Math.random()*4000);
      Object.assign(st,{P:g.P,T:g.T,sp:new Array(depth).fill(0),hot:new Array(depth).fill(0),ev:[],dec:4,loaded:true,ready:true,hole:null,targetDepth:depth}); st.version++;
      computeLive(st); markScan(sym); requestAnalysis(sym,sym===S.symbol);
    }
    dirty.chart=true; dirty.kpi=true; schedule();
    S.armedAt=Date.now()+15000;
    this.timer=setInterval(()=>{ for(const st of stores.values()){ const n=st.P.length; onTick(st,st.T[n-1]+1,+this.step(st.P[n-1],st.sym).toFixed(4)); } },1000);
  },
  stop(){ clearInterval(this.timer); this.timer=null; }
};
function showBanner(t){ $('bannerText').textContent=t; $('diagList').innerHTML=(Live.diag||[]).map(x=>`<li class="num">${esc(x)}</li>`).join(''); $('diag').hidden=!(Live.diag&&Live.diag.length); $('banner').hidden=false; }

/* ---------------- board (dense screener of every index) ---------------- */
const rowCache=new Map();
function rowEls(sym){
  let R=rowCache.get(sym); if(R && R.tr.isConnected) return R;
  const tr=document.querySelector(`#boardBody tr[data-sym="${CSS.escape(sym)}"]`); if(!tr) return null;
  const f={}; tr.querySelectorAll('[data-f]').forEach(n=>f[n.dataset.f]=n); R={tr,f,statsKey:''}; rowCache.set(sym,R); return R;
}
function buildBoard(){
  $('boardBody').innerHTML=S.symbols.map(sym=>`<tr data-sym="${esc(sym)}" tabindex="0">
    <td><div class="symc"><i class="kind" style="background:var(${isBoom(sym)?'--up':'--down'})"></i><div>${esc(prettySym(sym))}<small>${isBoom(sym)?'انفجار صاعد':'انهيار هابط'} · كل ${fmtInt(nominal(sym))} تك</small></div></div></td>
    <td class="n" data-f="price">—</td><td><canvas data-f="spark" aria-hidden="true"></canvas></td>
    <td class="n" data-f="tss">—</td><td class="n" data-f="pk">—</td><td class="n" data-f="rate">—</td><td class="n" data-f="avg">—</td>
    <td class="n" data-f="size">—</td><td class="n" data-f="bleed">—</td><td class="n" data-f="bal">—</td><td class="n" data-f="ev">—</td>
    <td data-f="mem"><span class="tagp">جارٍ التحميل</span></td><td data-f="zone">—</td><td class="n" data-f="n">—</td><td class="n" data-f="last">—</td></tr>`).join('');
  rowCache.clear(); S.symbols.forEach(markScan); dirty.sort=true; updateHeaders(); updateChips(); applyFilters(); schedule();
}
const kNow=()=>HUNT_KS[S.kIdx];
function huntAt(A,K,cost,dir){
  const h=A&&A.hunt; if(!h) return null; const k=h.Ks.indexOf(K); if(k<0) return null; cost=cost||0;
  const o = dir==='drift' ? {ev:-h.ev[k]-cost,lo:-h.hi[k]-cost,hi:-h.lo[k]-cost,pc:h.pCatch[k],pt:h.pTheo[k],win:-h.lossAvg[k],loss:-h.winAvg[k]}
    : {ev:h.ev[k]-cost,lo:h.lo[k]-cost,hi:h.hi[k]-cost,pc:h.pCatch[k],pt:h.pTheo[k],win:h.winAvg[k],loss:h.lossAvg[k]};
  o.z=o.ev/h.se[k]; o.conf=fin(o.z)&&Math.abs(o.z)>=Z_CONF; return o;
}
// "confirmed" must survive picking the best of 10 indices: two-sided Bonferroni at 5% / 10 -> |z| >= 2.81
const Z_CONF=2.81;
const edgeCls=x=>!x||!x.conf?'':x.z>0?'pos':'neg';
const edgeTag=x=>!x?'':x.conf&&x.z>0?'<span class="tagp pos">رابحة مؤكدة</span>':x.conf?'<span class="tagp neg">خاسرة مؤكدة</span>':x.lo>0||x.hi<0?'<span class="tagp watch">لا تصمد مع 10 مؤشرات</span>':'<span class="tagp">لا تختلف عن الصفر</span>';
function memState(sym){
  const t=PAT.map.get('hazard|'+sym); if(!t) return null;
  return {q:t.q,p:t.p,ratio:t.s.ratio,z:t.s.z,cls:t.q<0.05?'hot':t.p<0.05?'watch':'',txt:t.q<0.05?`ذاكرة ×${fmt(t.s.ratio,2)}`:t.p<0.05?'ضعيفة، لا تصمد':'بلا ذاكرة'};
}
function renderRow(sym){
  const st=stores.get(sym), R=rowEls(sym); if(!st||!R) return; const f=R.f, L=st.live, A=st.A, n=st.P.length;
  if(st.error && !st.loaded){ f.price.textContent='تعذّر التحميل'; return; }
  if(!n) return;
  const p=st.P[n-1], prev=n>1?st.P[n-2]:p;
  f.price.textContent=p.toFixed(st.dec); f.price.className='n '+(p>prev?'tick-up':p<prev?'tick-dn':'');
  if(L){
    const v=L.tssPct;
    f.tss.innerHTML=`<div class="cell2"><span>${fmtInt(L.tss)} <span class="muted">· ${pct(v,0)}</span></span><span class="mbar"><i class="${v>=0.9?'z':''}" style="width:${fin(v)?v*100:0}%"></i></span></div>`;
    f.last.innerHTML=L.lastSpike?`<span class="${isBoom(sym)?'pos':'neg'}">${signed(L.lastSpike.size,2)}</span> <span class="muted">${ago(L.lastSpike.t)}</span>`:'—';
    const s=A&&!A.insufficient?L.state:'none';
    f.zone.innerHTML=s==='hot'?`<span class="tagp hot" title="أعلى 10% من احتمال النموذج">ساخنة ${pct(L.probPct,0)}</span>`:s==='watch'?`<span class="tagp watch">مراقبة ${pct(L.probPct,0)}</span>`:s==='normal'?`<span class="tagp">عادية ${pct(L.probPct,0)}</span>`:'—';
  }
  const key=`${st.aId||0}|${S.kIdx}|${costOf(sym).toFixed(3)}|${Costs.none(sym)}|${patVer}`;
  if(R.statsKey!==key){ R.statsKey=key; renderRowStats(st,R); }
  drawSpark(f.spark,st);
}
function renderRowStats(st,R){
  const f=R.f, A=st.A, sym=st.sym;
  if(!A){ f.mem.innerHTML='<span class="tagp">جارٍ التحليل</span>'; return; }
  if(A.insufficient){ f.mem.innerHTML='<span class="tagp">انفجارات قليلة</span>'; f.n.textContent=`${A.ev?A.ev.length:0} · ${shortNum(A.n,0)}`; return; }
  const K=kNow(), mean=A.interval.mean, q=1/mean, pk=1-Math.pow(1-q,K);
  f.pk.innerHTML=`<div class="cell2"><span>${pct(pk,pk<0.1?1:0)}</span><span class="mbar"><i style="width:${pk*100}%"></i></span></div>`;
  f.pk.title=`نسبة الانفجار لكل تك ${pct(q,2)} (مقاسة من ${A.ev.length} انفجار). لا تتغير مع طول الانتظار في مؤشر بلا ذاكرة.`;
  f.rate.textContent=fmt(A.spikesPerHour,1);
  f.avg.innerHTML=`${fmtInt(mean)} <span class="muted">· ${fmtInt(nominal(sym))}</span>`;
  { const rc=Costs.pts(sym); f.size.innerHTML=`${fmt(A.econ.spikeMed,2)}<span class="ci">${fin(rc)?fmt(rc,2):Costs.none(sym)?'بلا عقد':'—'}</span>`; f.size.title=fin(rc)?`عمولة عقد Multipliers الحقيقية ${fmt(rc,3)} نقطة للصفقة، أي ${pct(rc/A.econ.spikeMed,0)} من وسيط الانفجار`:Costs.none(sym)?'لا تتيح Deriv عقد Multipliers على هذا المؤشر، فتُستخدم التكلفة اليدوية':'العمولة لم تُجلب بعد'; }
  f.bleed.textContent=fmt(Math.abs(A.mu)*100,2);
  const h=A.hunt;
  if(h){ const b=h.bal, cls=b.ci[0]>1?'pos':b.ci[1]<1?'neg':'';
    f.bal.innerHTML=`<span class="${cls}">×${fmt(b.v,2)}</span><span class="ci">${fmt(b.ci[0],2)}–${fmt(b.ci[1],2)}</span>`;
    f.bal.title='مجموع الانفجارات ÷ مجموع النزف بين الانفجارات. ×1 = متعادل على المدى الطويل.';
  } else f.bal.textContent='—';
  const cst=costOf(sym), x=huntAt(A,K,cst);
  if(x){ f.ev.innerHTML=`<span class="${edgeCls(x)}">${signed(x.ev,2)}</span><span class="ci">${signed(x.lo,2)} … ${signed(x.hi,2)}</span>`;
    f.ev.title=`احتمال اصطياد الانفجار خلال ${fmtInt(K)} تك: ${pct(x.pc,1)} (النظري ${pct(x.pt,1)}). ربح الاصطياد ${signed(x.win,2)} · خسارة الانتظار دونه ${signed(x.loss,2)}. التكلفة المحسوبة ${fmt(cst,2)}.`; }
  else { f.ev.innerHTML='<span class="muted">—</span>'; f.ev.title='الأفق أطول من 3 أضعاف متوسط الفاصل لهذا المؤشر'; }
  const m=memState(sym);
  f.mem.innerHTML=m?`<span class="tagp ${m.cls}" title="خطر الانتظار الطويل ÷ القصير ×${fmt(m.ratio,2)} · p=${fmtP(m.p)} · بعد التصحيح q=${fmtP(m.q)}">${m.txt}</span>`:'<span class="tagp">—</span>';
  f.n.innerHTML=`${fmtInt(A.ev.length)} <span class="muted">· ${shortNum(A.n,0)}</span>`;
}
const cntIdx=n=>n===1?'مؤشر واحد':n===2?'مؤشران':n>=3&&n<=10?`${n} مؤشرات`:`${n} مؤشراً`;
function fmtP(p){ return !fin(p)?'—':p<0.001?'<0.001':p.toFixed(3); }
function drawSpark(cv,st){
  const dpr=window.devicePixelRatio||1, w=cv.clientWidth||110, h=cv.clientHeight||26;
  if(cv.width!==Math.round(w*dpr)){ cv.width=Math.round(w*dpr); cv.height=Math.round(h*dpr); }
  const ctx=cv.getContext('2d'); ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,w,h);
  const n=st.P.length, K=Math.min(n,300), a=n-K; if(K<2) return;
  let mn=Infinity,mx=-Infinity; for(let i=a;i<n;i++){ mn=Math.min(mn,st.P[i]); mx=Math.max(mx,st.P[i]); }
  const pad=3, sx=i=>(i-a)/(K-1)*(w-2), sy=v=>h-pad-(v-mn)/((mx-mn)||1)*(h-2*pad);
  ctx.fillStyle=rgba(css('--zone'),.1);
  for(let i=a;i<n;i++) if(st.hot[i]) ctx.fillRect(sx(i),0,Math.max(1,(w-2)/K),h);
  ctx.strokeStyle=css('--ink-2'); ctx.lineWidth=1.3; ctx.beginPath();
  for(let i=a;i<n;i++){ const x=sx(i)+1,y=sy(st.P[i]); i===a?ctx.moveTo(x,y):ctx.lineTo(x,y); } ctx.stroke();
  ctx.fillStyle=css(isBoom(st.sym)?'--up':'--down');
  for(const e of st.ev) if(e>=a){ ctx.beginPath(); ctx.arc(sx(e)+1,sy(st.P[e]),2.5,0,7); ctx.fill(); }
}
const SORTS={
  name:st=>S.symbols.indexOf(st.sym), price:st=>st.P[st.P.length-1], tss:st=>st.live&&st.live.tssPct,
  pk:st=>st.A&&st.A.interval&&1/st.A.interval.mean, rate:st=>st.A&&st.A.spikesPerHour, avg:st=>st.A&&st.A.interval&&st.A.interval.mean/nominal(st.sym),
  size:st=>st.A&&st.A.econ&&st.A.econ.spikeMed, bleed:st=>st.A&&Math.abs(st.A.mu), bal:st=>st.A&&st.A.hunt&&st.A.hunt.bal.v,
  ev:st=>{ const x=huntAt(st.A,kNow(),costOf(st.sym)); return x&&x.ev; }, mem:st=>{ const m=memState(st.sym); return m&&-Math.log10(m.p); },
  zone:st=>st.live&&st.live.probPct, n:st=>st.A&&st.A.ev&&st.A.ev.length, last:st=>st.live&&st.live.tss
};
function sortBoard(){
  const body=$('boardBody'), rows=[...body.children], fn=SORTS[S.sort.key]||SORTS.tss, d=S.sort.dir;
  const val=tr=>{ const st=stores.get(tr.dataset.sym); const v=st?fn(st):NaN; return fin(v)?v:NaN; };
  const sorted=rows.map(tr=>({tr,v:val(tr)})).sort((a,b)=>{ const an=!fin(a.v), bn=!fin(b.v); if(an||bn) return an-bn; return d*(a.v-b.v); }).map(o=>o.tr);
  if(sorted.some((r,i)=>r!==rows[i])) sorted.forEach(r=>body.appendChild(r));
}
function updateHeaders(){ document.querySelectorAll('#boardTable th[data-sort]').forEach(th=>{ if(th.dataset.sort===S.sort.key) th.setAttribute('aria-sort',S.sort.dir>0?'ascending':'descending'); else th.removeAttribute('aria-sort'); }); }
function updateChips(){
  document.querySelectorAll('#kindChips button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.k===S.kind));
  document.querySelectorAll('#flagChips button').forEach(b=>b.setAttribute('aria-pressed',!!S.flags[b.dataset.f]));
  $('cAll').textContent=S.symbols.length; $('cBoom').textContent=S.symbols.filter(isBoom).length; $('cCrash').textContent=S.symbols.filter(s=>!isBoom(s)).length;
}
function rowVisible(sym){
  const st=stores.get(sym); if(S.kind==='boom'&&!isBoom(sym)) return false; if(S.kind==='crash'&&isBoom(sym)) return false;
  const L=st&&st.live, A=st&&st.A;
  if(S.flags.long && !(L&&L.tssPct>=0.9)) return false;
  if(S.flags.edge){ const x=huntAt(A,kNow(),costOf(sym)); if(!(x&&x.conf&&x.z>0)) return false; }
  if(S.flags.hot && !(L&&L.state==='hot')) return false;
  return true;
}
function applyFilters(){ let shown=0; document.querySelectorAll('#boardBody tr[data-sym]').forEach(tr=>{ const v=rowVisible(tr.dataset.sym); tr.hidden=!v; if(v) shown++; });
  let empty=$('boardEmpty'); if(!shown){ if(!empty){ empty=document.createElement('tr'); empty.id='boardEmpty'; empty.innerHTML='<td colspan="15" class="muted" style="text-align:center;height:60px">لا مؤشر يطابق المرشحات الآن.</td>'; $('boardBody').appendChild(empty); } } else if(empty) empty.remove(); }
function updateK(){ const K=kNow(); $('kOut').textContent=fmtInt(K)+' تك'; $('thPk').firstChild.textContent=`احتمال خلال ${fmtInt(K)} تك`; $('thEv').firstChild.textContent=`قيمة الصيد عند ${fmtInt(K)} تك`; $('sBestLab').textContent=`أعلى قيمة صيد عند ${fmtInt(K)} تك`; refreshStats(); }
function refreshStats(){ S.symbols.forEach(markScan); dirty.sort=true; lastStrip=0; applyFilters(); schedule(); }
setInterval(()=>{ if(S.view==='board' && (S.flags.long||S.flags.hot||S.flags.edge)) applyFilters(); },2000);

/* strip */
let stripLast={t:Date.now(),c:0};
function renderStrip(){
  const all=[...stores.values()], loaded=all.filter(s=>s.loaded), an=all.filter(s=>s.A&&!s.A.insufficient);
  const now=Date.now(), rate=(tickCount-stripLast.c)/Math.max(0.5,(now-stripLast.t)/1000); stripLast={t:now,c:tickCount};
  $('sLive').textContent=`${loaded.length} / ${all.length}`;
  $('sLiveSub').textContent=S.mode==='live'?`مباشر · ${fmt(rate,1)} تك/ث`:S.mode==='demo'?'بيانات محاكاة':'جارٍ الاتصال';
  const cut=now/1000-3600; let hr=0, expH=0;
  for(const st of an){ for(let k=st.ev.length-1;k>=0;k--){ if(st.T[st.ev[k]]<cut) break; hr++; } expH+=st.A.spikesPerHour; }
  $('sHour').textContent=fmtInt(hr); $('sHourSub').textContent=an.length?`المتوقع من المعدلات ${fmtInt(expH)}`:' ';
  let w=null; for(const st of an){ const L=st.live; if(L&&fin(L.tssPct)&&(!w||L.tssPct>w.live.tssPct)) w=st; }
  if(w){ $('sWait').textContent=`${prettySym(w.sym)} · ${pct(w.live.tssPct,0)}`; $('sWaitSub').textContent=`${fmtInt(w.live.tss)} تك · احتمال التك التالي ما زال ${pct(1/w.A.interval.mean,2)}`; }
  let b=null, bx=null; const tradable=S.realCost&&Costs.known()>0; for(const st of an){ if(tradable&&!fin(Costs.pts(st.sym))) continue; const x=huntAt(st.A,kNow(),costOf(st.sym)); if(x&&(!bx||x.ev>bx.ev)){ b=st; bx=x; } }
  if(b){ $('sBest').innerHTML=`${esc(prettySym(b.sym))} · <span class="${edgeCls(bx)}">${signed(bx.ev,2)}</span>`; $('sBestSub').textContent=bx.conf&&bx.z>0?`مؤكدة بعد تصحيح 10 مؤشرات · z ${fmt(bx.z,1)}`:`غير مؤكدة · z ${fmt(bx.z,1)} أقل من ${Z_CONF} المطلوبة لأفضل 10`; }
  const mems=an.map(st=>memState(st.sym)).filter(Boolean);
  $('sMem').textContent=`${mems.filter(m=>m.q<0.05).length} / ${mems.length}`; $('sMemSub').textContent=`ضعيفة قبل التصحيح: ${mems.filter(m=>m.p<0.05&&m.q>=0.05).length}`;
  const tk=loaded.reduce((a,s)=>a+s.P.length,0), sp=an.reduce((a,s)=>a+s.A.ev.length,0), old=Math.min(...loaded.map(s=>s.T[0]||Infinity));
  $('sData').textContent=`${shortNum(tk,0)} تك`; $('sDataSub').textContent=`${fmtInt(sp)} انفجار${fin(old)?` · يبدأ ${ago(old)}`:''}`;
}

/* live spike tape across all indices */
const tape=[], tapeKeys=new Set();
function addTape(o,isNew){ const k=o.sym+'|'+o.t; if(tapeKeys.has(k)) return; tapeKeys.add(k); o.isNew=isNew; tape.push(o); tape.sort((a,b)=>b.t-a.t); while(tape.length>80){ const x=tape.pop(); tapeKeys.delete(x.sym+'|'+x.t); } dirty.tape=true; }
function renderTape(){
  $('tapeCount').textContent=tape.length?`${tape.length}`:'';
  if(!tape.length) return;
  $('tape').innerHTML=tape.map(o=>`<li data-sym="${esc(o.sym)}" class="${o.isNew&&Date.now()/1000-o.t<4?'new':''}" title="${esc(`${hhmmss(o.t)}${fin(o.gap)?` · بعد ${fmtInt(o.gap)} تك من سابقه`:''}`)}"><b>${esc(prettySym(o.sym))}</b><span class="sz ${isBoom(o.sym)?'pos':'neg'}">${signed(o.size,2)}</span><time>${esc(ago(o.t).replace('قبل ',''))}</time></li>`).join('');
}
/* ---------------- selects ---------------- */
function buildSelects(){
  const opts=`<optgroup label="Boom">${S.symbols.filter(isBoom).map(s=>`<option value="${esc(s)}">${esc(prettySym(s))}</option>`).join('')}</optgroup><optgroup label="Crash">${S.symbols.filter(s=>!isBoom(s)).map(s=>`<option value="${esc(s)}">${esc(prettySym(s))}</option>`).join('')}</optgroup>`;
  ['symSel','labSym','huntSym','jSym','brSym'].forEach(id=>{ $(id).innerHTML=opts; $(id).value=S.symbol; });
}
function setSymbol(sym){
  if(!stores.has(sym)) return; S.symbol=sym; save(); ['symSel','labSym','huntSym','brSym'].forEach(id=>$(id).value=sym); fillCosts();
  $('huntOut').querySelectorAll('[data-hunt]').forEach(n=>n.remove()); $('huntEmpty').hidden=false; dirty.hunt=true;
  $('labOut').querySelectorAll('[data-lab]').forEach(n=>n.remove()); $('labEmpty').hidden=false;
  if(S.view!=='board') ensureDepth(sym);
  dirty.chart=true; dirty.kpi=true; dirty.heavy=true; dirty.br=true; dirty.brMap=true; if(S.view==='bands') brAll(); schedule(); applyChartTheme();
}

/* ---------------- price chart ---------------- */
let chart, lineS, candS, preS, hotS, chartSym=null;
function setLoading(t){ const l=$('loading'); if(t){ l.textContent=t; l.hidden=false; } else l.hidden=true; }
function initChart(){
  if(!window.LightweightCharts){ setLoading('تعذّر تحميل مكتبة الرسم البياني. تحقق من اتصال الإنترنت ثم أعد فتح الصفحة.'); return false; }
  chart=LightweightCharts.createChart($('chart'),{autoSize:true,crosshair:{mode:0},timeScale:{timeVisible:true,secondsVisible:true,rightOffset:6},localization:{timeFormatter:t=>hhmmss(t)}});
  preS=chart.addHistogramSeries({priceScaleId:'zones',priceFormat:{type:'volume'},lastValueVisible:false,priceLineVisible:false});
  hotS=chart.addHistogramSeries({priceScaleId:'zones',priceFormat:{type:'volume'},lastValueVisible:false,priceLineVisible:false});
  chart.priceScale('zones').applyOptions({scaleMargins:{top:0,bottom:0},visible:false});
  lineS=chart.addLineSeries({lineWidth:2,priceLineVisible:true,lastValueVisible:true,crosshairMarkerRadius:4,autoscaleInfoProvider:withTurn});
  candS=chart.addCandlestickSeries({visible:false,priceLineVisible:true,autoscaleInfoProvider:withTurn});
  applyChartTheme(); return true;
}
function applyChartTheme(){
  brTheme();
  if(chart){
    const muted=css('--muted'), line=css('--line'), surf=css('--surface');
    chart.applyOptions({layout:{background:{type:'solid',color:surf},textColor:muted,fontFamily:'IBM Plex Mono, monospace'},grid:{vertLines:{color:rgba(line,.5)},horzLines:{color:rgba(line,.7)}},rightPriceScale:{borderColor:line},timeScale:{borderColor:line}});
    lineS.applyOptions({color:css('--ink-2')});
    candS.applyOptions({upColor:css('--up'),downColor:css('--down'),borderUpColor:css('--up'),borderDownColor:css('--down'),wickUpColor:css('--up'),wickDownColor:css('--down')});
    $('lgSpike').style.background=css(isBoom(S.symbol)?'--up':'--down');
  }
  dirty.chart=true; S.symbols.forEach(markScan); schedule();
}
let chartDrawn='';
function bucketOf(t){ const b=+S.chartMode; return Math.floor(t/b)*b; }
function preFlags(st){ const n=st.P.length, f=new Uint8Array(n); for(const e of st.ev) for(let j=Math.max(0,e-S.H);j<e;j++) f[j]=1; return f; }
function renderChart(keep){
  if(!chart) return; const st=cur(); if(!st||!st.P.length){ return; }
  if(!st.loaded) return;
  if(!st.extending) setLoading(null);
  const n=st.P.length, preCol=rgba(css('--pre'),.24), hotCol=rgba(css('--zone'),.42), spCol=css(isBoom(st.sym)?'--up':'--down');
  const symChanged=chartSym!==st.sym; chartSym=st.sym;
  const range=(keep&&!symChanged&&chartDrawn===S.chartMode)?chart.timeScale().getVisibleLogicalRange():null, active=S.chartMode==='tick'?lineS:candS, oldLen=range?active.data().length:0;
  chartDrawn=S.chartMode;
  const pf=preFlags(st);
  // replacing data that live updates have touched makes the library throw while painting and lose the visible range; start from empty series
  lineS.setData([]); candS.setData([]); preS.setData([]); hotS.setData([]);
  const prec={type:'price',precision:st.dec,minMove:Math.pow(10,-st.dec)};
  const markers=[]; const pos=isBoom(st.sym)?'belowBar':'aboveBar', shape=isBoom(st.sym)?'arrowUp':'arrowDown';
  if(S.chartMode==='tick'){
    const a=Math.max(0,n-60000), line=[], pre=[], hot=[];
    for(let i=a;i<n;i++){ line.push({time:st.T[i],value:st.P[i]}); if(pf[i]) pre.push({time:st.T[i],value:1,color:preCol}); if(st.hot[i]) hot.push({time:st.T[i],value:1,color:hotCol}); }
    lineS.applyOptions({visible:true,priceFormat:prec}); candS.applyOptions({visible:false});
    lineS.setData(line); candS.setData([]); preS.setData(pre); hotS.setData(hot);
    if(S.layer==='hunter') markers.push(...hkMarkers(st,st.T[a])); else for(const e of st.ev) if(e>=a) markers.push({time:st.T[e],position:pos,color:spCol,shape,size:1});
    for(let i=Math.max(1,a);i<n;i++) if(st.T[i]-st.T[i-1]>GAP_S) markers.push({time:st.T[i],position:'aboveBar',color:css('--muted'),shape:'square',size:1,text:'فجوة'});
    markers.sort((x,y)=>x.time-y.time);
    lineS.setMarkers(markers.slice(-600)); candS.setMarkers([]);
  } else {
    const c=[], pre=[], hot=[]; let cb=null, o, h, l, cl, pF=0, hF=0;
    const pushC=()=>{ c.push({time:cb,open:o,high:h,low:l,close:cl}); if(pF) pre.push({time:cb,value:1,color:preCol}); if(hF) hot.push({time:cb,value:1,color:hotCol}); };
    for(let i=0;i<n;i++){ const b=bucketOf(st.T[i]), p=st.P[i];
      if(b!==cb){ if(cb!==null) pushC(); cb=b; o=h=l=cl=p; pF=0; hF=0; if(i>0){ o=st.P[i-1]; h=Math.max(h,o); l=Math.min(l,o); } }
      else { h=Math.max(h,p); l=Math.min(l,p); cl=p; }
      if(pf[i]) pF=1; if(st.hot[i]) hF=1; }
    if(cb!==null) pushC();
    candS.applyOptions({visible:true,priceFormat:prec}); lineS.applyOptions({visible:false});
    candS.setData(c); lineS.setData([]); preS.setData(pre); hotS.setData(hot);
    if(S.layer==='hunter') markers.push(...hkMarkers(st,st.T[0]).sort((x,y)=>x.time-y.time));
    let lastB=null; if(S.layer!=='hunter') for(const e of st.ev){ const b=bucketOf(st.T[e]); if(b!==lastB){ markers.push({time:b,position:pos,color:spCol,shape,size:1}); lastB=b; } }
    candS.setMarkers(markers.slice(-600)); lineS.setMarkers([]);
  }
  try{ drawTurnLines(st); }catch(e){} renderTurn();
  if(range){ const k=active.data().length-oldLen; range.from+=k; range.to+=k; } // older history is added on the left: keep the same moment in view
  if(range) chart.timeScale().setVisibleLogicalRange(range); else showRange(S.range);
}
/* ---------------- turn map: where the next spike will start, as probability zones ----------------
   Between spikes the price only bleeds, about J/N per tick (J = average spike). With a memoryless spike every N ticks the depth
   of the next turn below the anchor is exponential with mean J, so the zone reaching -J ln(1-p) holds the turn with probability p.
   Checked on 143 days of the ten indices (60 of them held out): 50/80/95% promised, 49/79/94% delivered. It says where, never when, and it is not an edge. */
const TURN_P=[.5,.8,.95], SPIKE_MED=.95;
const Turn={mode:'spike',now:null,lines:[],y80:NaN,ys:[]};
/* keep the drawn target, stop or 80% line inside the price scale */
function withTurn(orig){ const r=orig(), ys=[Turn.y80,...Turn.ys].filter(fin); if(r&&r.priceRange&&ys.length){ r.priceRange.minValue=Math.min(r.priceRange.minValue,...ys); r.priceRange.maxValue=Math.max(r.priceRange.maxValue,...ys); } return r; }
const turnJ=st=>st&&st.A&&!st.A.insufficient&&fin(st.A.mu)?Math.abs(st.A.mu)*nominal(st.sym):NaN;
function spikeEnd(st,e){ while(e+1<st.P.length&&st.sp[e+1]) e++; return e; }
function turnAnchor(st){
  if(Turn.mode==='now'){ if(Turn.now&&Turn.now.sym===st.sym) return Turn.now; Turn.mode='spike'; }
  if(!st.ev.length) return null; const i=spikeEnd(st,st.ev[st.ev.length-1]); return {sym:st.sym,p:st.P[i],t:st.T[i]};
}
function turnZones(sym,p0,J){ const s=dirOf(sym), N=nominal(sym); return TURN_P.map(p=>{ const k=-Math.log(1-p), y=p0-s*J*k; return {p,y,t:N*k,target:y+s*J*SPIKE_MED}; }); }
/* promise against outcome on this index's own stored history */
function turnScore(st,J){
  const s=dirOf(st.sym), hit=TURN_P.map(()=>0); let n=0;
  for(let k=1;k<st.ev.length;k++){ const a=spikeEnd(st,st.ev[k-1]), b=st.ev[k]-1; if(b<a) continue; let gap=false; for(let i=a+1;i<=b+1;i++) if(st.T[i]-st.T[i-1]>GAP_S){ gap=true; break; } if(gap) continue;
    const d=s*(st.P[a]-st.P[b])/J; n++; TURN_P.forEach((p,j)=>{ if(d<=-Math.log(1-p)) hit[j]++; }); }
  return {n,hit};
}
/* cached per index until its analysis changes; the sum over all indices is the fairer test because one index has few spikes */
const turnCache=new Map();
function turnScoreOf(st){ const J=turnJ(st); if(!fin(J)) return null; const c=turnCache.get(st.sym); if(c&&c.A===st.A&&c.k===st.ev.length) return c; const r={A:st.A,k:st.ev.length,...turnScore(st,J)}; turnCache.set(st.sym,r); return r; }
function turnScoreAll(){ const o={n:0,hit:TURN_P.map(()=>0)}; for(const sym of S.symbols){ const st=stores.get(sym), r=st&&turnScoreOf(st); if(r){ o.n+=r.n; r.hit.forEach((h,i)=>o.hit[i]+=h); } } return o; }
function drawTurnLines(st){
  for(const [ser,l] of Turn.lines) try{ ser.removePriceLine(l); }catch(e){}
  Turn.lines=[]; Turn.y80=NaN; Turn.ys=[]; if(S.layer==='entry'){ drawEntryLines(st); return; } if(S.layer==='hunter'){ drawHunterLines(st); return; } const J=turnJ(st), a=turnAnchor(st); if(!fin(J)||!a) return;
  const ser=S.chartMode==='tick'?lineS:candS, z=turnZones(st.sym,a.p,J), col=css('--zone'); Turn.y80=z[1].y;
  z.forEach((q,i)=>Turn.lines.push([ser,ser.createPriceLine({price:q.y,color:rgba(col,[1,.75,.5][i]),lineWidth:i?1:2,lineStyle:2,axisLabelVisible:true,title:`${Math.round(q.p*100)}%`})]));
}
function renderTurn(){
  const st=cur(), J=turnJ(st), tb=$('tmTable').tBodies[0]; if(!st||!st.P.length||!fin(J)){ tb.innerHTML='<tr><td colspan="7" class="muted">بانتظار تحليل المؤشر…</td></tr>'; $('tmSub').textContent=''; return; }
  const a=turnAnchor(st), px=st.P[st.P.length-1], s=dirOf(st.sym), up=s>0; if(!a) return;
  const sc=turnScoreOf(st), all=turnScoreAll(), cell=(o,i)=>o&&o.n?`${pct(o.hit[i]/o.n,0)} <span class="muted">من ${fmtInt(o.n)}</span>`:'—', f=v=>fmt(v,st.dec), z=turnZones(st.sym,a.p,J);
  document.querySelectorAll('#tmSeg button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.m===Turn.mode)));
  $('tmSub').textContent=`${prettySym(st.sym)} · نقطة البداية ${f(a.p)} (${Turn.mode==='now'?'السعر عند الضغط':'نهاية آخر انفجار'} · ${hhmmss(a.t)}) · السعر الآن ${f(px)}`;
  tb.innerHTML=z.map((q,i)=>{ const past=s*(px-q.y)<0; return `<tr><td class="n">${pct(q.p,0)}</td><td class="n">${f(Math.min(a.p,q.y))} – ${f(Math.max(a.p,q.y))}</td><td>${fmtWait(q.t)}</td><td class="n ${up?'pos':'neg'}">${f(q.target)}</td><td>${past?'<span class="tagp">تجاوزها السعر</span>':'<span class="tagp hot">قائمة</span>'}</td><td class="n">${cell(sc,i)}</td><td class="n">${cell(all,i)}</td></tr>`; }).join('');
  $('tmNow').innerHTML=`من السعر الحالي: نصف الارتدادات تبدأ ${up?'قبل أن ينزل السعر تحت':'قبل أن يصعد السعر فوق'} <b class="num">${f(px-s*J*Math.LN2)}</b>، و80% قبل <b class="num">${f(px-s*J*Math.log(5))}</b>.`;
}
/* ---------------- entry zones: depth below the end of the last spike, each with an entry, a target and a stop ----------------
   Win rates, average win and average loss (in average spikes, J) were measured on 244 days of the ten indices, entering at every minute.
   They depend on the target/stop pair, not on the zone: the zone only says where the plan sits and how likely the price is to get there. */
/* sd: spread per journal trade in J with the overlap of the three zones included; rate: journal trades per spike (long memoryless simulation) */
const ENTRY=[{k:'calm',t:'هادئة',tp:.5,sl:2,win:.63,g:1.21,l:2.05,sd:2.42,rate:1.125},{k:'mid',t:'متوازنة',tp:1,sl:2,win:.555,g:1.66,l:2.05,sd:2.87,rate:.897},{k:'bold',t:'طموحة',tp:2,sl:1,win:.285,g:2.65,l:1.05,sd:2.46,rate:.962}];
const EZONES=[[0,.5],[.5,1],[1,2],[2,Infinity]], entCache=new Map();
const entProfile=()=>ENTRY.find(e=>e.k===S.entP)||ENTRY[1];
/* one trade after another on the stored ticks: how often was the target met before the stop? */
function entScore(st,J,e){
  const key=st.sym+e.k, c=entCache.get(key); if(c&&c.A===st.A) return c;
  const P=st.P,T=st.T,s=dirOf(st.sym); let n=0,w=0,ep=NaN;
  for(let i=1;i<P.length;i++){ if(T[i]-T[i-1]>GAP_S){ ep=NaN; continue; } if(!fin(ep)){ if(!st.sp[i]) ep=P[i]; continue; } const g=s*(P[i]-ep)/J; if(g>=e.tp){ if(st.sp[i+1]) continue; n++; w++; ep=NaN; } else if(g<=-e.sl){ n++; ep=NaN; } }
  const r={A:st.A,n,w}; entCache.set(key,r); return r;
}
function entPlan(st,e=entProfile(),stake=S.pwStake){
  const J=turnJ(st); if(!fin(J)||!st.ev.length) return null;
  const s=dirOf(st.sym), px=st.P[st.P.length-1], p0=st.P[spikeEnd(st,st.ev[st.ev.length-1])], dep=Math.max(0,s*(p0-px)/J), pc=Costs.pctOf(st.sym), mult=Costs.multOf(st.sym);
  let M=0; if(fin(pc)&&mult) mult.forEach((m,i)=>{ if(m*(e.l*J/px+pc)<.9-.1*i&&m>M) M=m; });
  const usd=M*stake/px, rows=EZONES.map(([a,b],i)=>{ const inn=dep>=a&&dep<b, past=dep>=b, E=inn?px:p0-s*a*J; return {i,a,b,inn,past,top:p0-s*a*J,bot:p0-s*b*J,reach:inn?1:past?0:Math.exp(-(a-dep)),E,tp:E+s*e.tp*J,sl:E-s*e.sl*J}; }).filter(r=>r.i<3||r.inn);
  return {e,s,J,px,p0,dep,pc,M,usd,fee:M?pc*px*usd:NaN,gain:M?(e.g*J-pc*px)*usd:NaN,loss:M?(e.l*J+pc*px)*usd:NaN,rows,cur:rows.find(r=>r.inn)};
}
function renderEntry(){
  const st=cur(), tb=$('enTable').tBodies[0], q=st&&st.P.length?entPlan(st):null;
  document.querySelectorAll('#enSeg button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.e===entProfile().k)));
  document.querySelectorAll('#layerSeg button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.l===S.layer)));
  if(!q){ tb.innerHTML='<tr><td colspan="4" class="muted">بانتظار تحليل المؤشر…</td></tr>'; $('enSub').textContent=''; $('enMoney').textContent=''; return; }
  const f=v=>fmt(v,st.dec), span=(a,b)=>`${f(Math.min(a,b))} – ${f(Math.max(a,b))}`, up=q.s>0, e=q.e; let n=0,w=0; for(const sym of S.symbols){ const x=stores.get(sym), J=turnJ(x); if(fin(J)){ const r=entScore(x,J,e); n+=r.n; w+=r.w; } }
  $('enSub').textContent=`${prettySym(st.sym)} · ${up?'شراء مع الانفجار الصاعد':'بيع مع الانهيار الهابط'} · السعر الآن ${f(q.px)}`;
  tb.innerHTML=q.rows.map(r=>`<tr${r.inn?' class="on"':''}><td><b>${r.i<3?`دخول ${r.i+1}`:'بعد المناطق'}</b> ${r.inn?'<span class="tagp hot">السعر فيها الآن</span>':r.past?'<span class="tagp">تجاوزها السعر</span>':`<span class="tagp">يصلها ${pct(r.reach,0)}</span>`}<div class="muted small"><bdi dir="ltr" class="num">${fin(r.bot)?span(r.top,r.bot):(up?'< ':'> ')+f(r.top)}</bdi></div></td>${r.past?'<td colspan="3" class="muted">تتجدد بعد الانفجار القادم</td>':`<td class="n">${f(r.E)}</td><td class="n pos">${f(r.tp)}</td><td class="n neg">${f(r.sl)}</td>`}</tr>`).join('');
  $('enMoney').innerHTML=`<b>النجاح المقاس: ${pct(e.win,0)}</b> على 244 يوماً${n?`، و${pct(w/n,0)} في ${fmtInt(n)} صفقة من التاريخ المحفوظ على جهازك`:''}. `+(q.M?`برهان ${usdS(S.pwStake)} ومضاعف ×${q.M}: متوسط الربح ${usdS(q.gain,1)} ومتوسط الخسارة ${usdS(-q.loss)}. <b>المتوقع للصفقة ${usdS(-q.fee)}</b>، وهو العمولة.`:S.mode==='live'?'بانتظار عمولة Deriv لحساب المبالغ.':'المبالغ تظهر عند الاتصال المباشر.');
  { const b=$('enRec'), on=enActive(st.sym,e.k,S.pwStake), w=enQueue.has(st.sym+e.k); b.disabled=on||w; b.textContent=on?`${prettySym(st.sym)} يُسجَّل`:w?'ينتظر التحميل':`سجّل ${prettySym(st.sym)}`; }
  if(S.layer==='entry') try{ drawTurnLines(st); }catch(err){}
}
function drawEntryLines(st){
  const q=entPlan(st); if(!q) return; const ser=S.chartMode==='tick'?lineS:candS, add=(price,color,title,w,st_)=>Turn.lines.push([ser,ser.createPriceLine({price,color,title,lineWidth:w,lineStyle:st_,axisLabelVisible:true})]);
  const b=css('--band'); q.rows.filter(r=>r.i<3).forEach(r=>add(r.top,b,`دخول ${r.i+1}`,r.inn?2:1,r.inn?0:2)); add(q.rows[2].bot,rgba(b,.5),'نهاية 3',1,2);
  const c=q.cur; if(c){ add(c.tp,css('--up'),'هدف',2,1); add(c.sl,css('--down'),'وقف',2,1); Turn.ys=[c.tp,c.sl]; }
}
/* ---------------- the hunter indicator ----------------
   Signal: enter at the first tick after a spike ends, hold to the next spike, stop at depth D = -J ln(1-p).
   Depth below the entry is exponential with mean J, so the next spike comes before the stop with probability p, whenever it comes.
   It never repaints: every signal uses past ticks only. The expected result of a trade is minus the commission. */
const HK_P=[.8,.9,.95], hkCache=new Map(), hkStop=new Map(), hkDepth=p=>-Math.log(1-p);
function hkRun(st,J,D){
  const P=st.P,T=st.T,sp=st.sp,s=dirOf(st.sym),n=P.length,tr=[]; let o=null, armed=false;
  for(let i=1;i<n;i++){
    if(T[i]-T[i-1]>GAP_S){ o=null; armed=false; }
    if(sp[i]){ const end=i+1>=n||!sp[i+1]; if(o&&end){ tr.push({t0:o.t,t1:T[i],p0:o.p,p1:P[i],why:'caught',g:s*(P[i]-o.p)/J}); o=null; } armed=true; continue; }
    if(o){ const g=s*(P[i]-o.p)/J; if(g<=-D){ tr.push({t0:o.t,t1:T[i],p0:o.p,p1:P[i],why:'stop',g}); o=null; } }
    else if(armed){ armed=false; o={t:T[i],p:P[i]}; }
  }
  return {tr,open:o};
}
function hkOf(st){
  const J=turnJ(st); if(!fin(J)||!st.P.length) return null; const p=S.hkP, D=hkDepth(p), s=dirOf(st.sym), px=st.P[st.P.length-1], last=st.sp[st.sp.length-1];
  let c=hkCache.get(st.sym); const key=[p,st.ev.length,last,st.T[0]].join();
  if(!c||c.key!==key||c.A!==st.A||(c.open&&s*(c.open.p-px)/J>=D)){
    const r=hkRun(st,J,D); c={key,A:st.A,J,...r,n:r.tr.length,hit:r.tr.filter(t=>t.why==='caught').length,win:r.tr.filter(t=>t.g>0).length}; hkCache.set(st.sym,c);
    // the stop of a trade that is open stays where it was announced, even if the average spike is re-estimated meanwhile
    if(c.open){ const k=st.sym+p+c.open.t; if(!hkStop.has(k)) hkStop.set(k,c.open.p-s*D*J); c.open.stop=hkStop.get(k); }
  }
  const pc=Costs.pctOf(st.sym), mult=Costs.multOf(st.sym); let M=0; if(fin(pc)&&mult) mult.forEach((m,i)=>{ if(m*(D*1.02*J/px+pc)<.9-.1*i&&m>M) M=m; });
  const o=c.open, left=o?Math.max(0,s*(px-o.stop)/J):NaN;
  return {...c,p,D,s,px,M,usd:M*S.pwStake/px,pc,share:pc*px/J,chance:o?1-Math.exp(-left):NaN,left};
}
function renderHunter(){
  const ride=S.hkMode==='ride'; $('hkRide').hidden=!ride; $('hkSingle').hidden=ride; document.querySelectorAll('#hkModeSeg button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.m===S.hkMode))); if(ride){ renderRide(); return; }
  const tb=$('hkTable').tBodies[0]; document.querySelectorAll('#hkSeg button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.p===S.hkP)));
  const L=S.symbols.map(y=>stores.get(y)).filter(Boolean).map(st=>({st,q:st.A&&st.loaded?hkOf(st):null}));
  if(!L.some(x=>x.q)){ tb.innerHTML='<tr><td colspan="5" class="muted">بانتظار تحليل المؤشرات…</td></tr>'; $('hkNow').innerHTML=''; $('hkMoney').textContent=''; return; }
  let n=0,hit=0,win=0;
  tb.innerHTML=L.map(({st,q})=>{ const nm=`<button type="button" class="linkish" data-hk="${esc(st.sym)}">${esc(prettySym(st.sym))}</button>`; if(!q) return `<tr><td>${nm}</td><td colspan="4" class="muted">قيد التحميل</td></tr>`;
    n+=q.n; hit+=q.hit; win+=q.win; const f=v=>fmt(v,st.dec), o=q.open;
    return `<tr${st.sym===S.symbol?' class="on"':''}><td>${nm} ${o?`<span class="tagp hot">${q.s>0?'شراء':'بيع'}</span>`:'<span class="tagp">انتظر الانفجار</span>'}</td>${o?`<td class="n">${f(o.p)}</td><td class="n neg">${f(o.stop)}</td><td class="n">${pct(q.chance,0)}</td>`:'<td colspan="3" class="muted">الإشارة التالية بعد الانفجار القادم</td>'}<td class="n">${q.n?`${fmtInt(q.hit)}/${fmtInt(q.n)}`:'—'}</td></tr>`; }).join('');
  const st=cur(), q=st&&st.A&&st.loaded?hkOf(st):null, el=$('hkNow');
  if(q){ const f=v=>fmt(v,st.dec), o=q.open;
    const k=o?[['الإشارة',q.s>0?'شراء مفتوح':'بيع مفتوح',`منذ ${fmtDur(st.T[st.T.length-1]-o.t)}`],['سعر الدخول',f(o.p),`السعر الآن ${f(q.px)}`],['وقف الخسارة',f(o.stop),`يبعد ${f(Math.abs(q.px-o.stop))}`],['فرصة الصيد قبل الوقف',pct(q.chance,0),`كانت ${pct(q.p,0)} عند الدخول`]]
      :[['الإشارة','انتظر','لا صفقة مفتوحة'],['الدخول القادم','بعد الانفجار القادم','مع أول تك بعد انتهائه']];
    el.innerHTML=k.map(x=>`<div class="kpi"><span class="lab">${x[0]}</span><span class="val">${x[1]}</span><span class="sub">${x[2]}</span></div>`).join('');
  } else el.innerHTML='';
  $('hkMoney').innerHTML=(n?`<b>جاء الانفجار قبل الوقف في ${pct(hit/n,0)} من الإشارات</b> (${fmtInt(hit)} من ${fmtInt(n)} في التاريخ المحفوظ للمؤشرات العشرة، والموعود ${pct(S.hkP,0)}). ربحت ${pct(win/n,0)} من الصفقات قبل العمولة. `:'')
    +(q&&q.M?`على ${esc(prettySym(st.sym))} برهان ${usdS(S.pwStake)} ومضاعف ×${q.M}: أقصى خسارة نحو ${usdS(-(q.D*q.J+q.pc*q.px)*q.usd)}، و<b>المتوقع للصفقة ${usdS(-q.pc*q.px*q.usd)}</b>، وهو العمولة.`:'');
}
const fmtDur=x=>x<60?`${Math.round(x)} ث`:x<5400?`${Math.round(x/60)} دقيقة`:`${fmt(x/3600,1)} ساعة`;
/* entries, catches and stops of the last trades as chart markers, plus the open trade's entry and stop lines */
let hkDrawn='';
function hkRedraw(){ const st=cur(); if(!st||!st.P.length||!chart||chartSym!==st.sym) return; const c=rideFor(st.sym), q=S.hkMode==='ride'?null:hkOf(st), k=S.hkMode==='ride'?[st.sym,'ride',c?c.open.t0:0].join():q?[st.sym,q.p,q.n,q.open?q.open.t:0].join():''; if(k===hkDrawn) return; hkDrawn=k; dirty.chart=true; schedule(); }
/* on candles the entry is shown on the bar after the spike bar: on the spike bar itself it would look as if it came first */
function hkMarkers(st,from){
  if(S.hkMode==='ride') return rideMarkers(st,from);
  const q=hkOf(st); if(!q) return []; const tk=S.chartMode==='tick', at=t=>tk?t:bucketOf(t), lastB=tk?0:bucketOf(st.T[st.T.length-1]), en=t=>tk?t:Math.min(lastB,bucketOf(t)+ +S.chartMode), z=css('--zone'), up=css('--up'), dn=css('--down'), be=q.s>0?'belowBar':'aboveBar', ar=q.s>0?'arrowUp':'arrowDown', m=[];
  for(const t of q.tr.slice(-150)){ if(t.t0>=from) m.push({time:en(t.t0),position:be,color:z,shape:ar,size:1,text:'دخول'}); if(t.t1>=from) m.push({time:at(t.t1),position:be==='belowBar'?'aboveBar':'belowBar',color:t.why==='caught'?up:dn,shape:t.why==='caught'?'circle':'square',size:1,text:t.why==='caught'?'صيد':'وقف'}); }
  if(q.open&&q.open.t>=from) m.push({time:en(q.open.t),position:be,color:z,shape:ar,size:1,text:'دخول'});
  return m;
}
function drawHunterLines(st){
  if(S.hkMode==='ride'){ drawRideLines(st); return; }
  const q=hkOf(st), o=q&&q.open; if(!o) return; const ser=S.chartMode==='tick'?lineS:candS, add=(price,color,title)=>Turn.lines.push([ser,ser.createPriceLine({price,color,title,lineWidth:2,lineStyle:1,axisLabelVisible:true})]);
  add(o.p,css('--zone'),'دخول'); add(o.stop,css('--down'),'وقف'); Turn.ys=[o.p,o.stop];
}
/* ---------------- the ride: one trade held through many spikes ----------------
   Buying one contract per spike pays one commission per spike, and that commission is the whole expected loss. A Multiplier contract has no
   expiry and no overnight fee, so one contract can sit through a hundred spikes for one commission. Stop = Deriv's own stop-out (90% of the
   stake) at the lowest multiplier, target = R times the risk. With a fair price: chance = D/(D+T+overshoot), spikes = D(T+overshoot)/E[X²],
   distances in average spikes J. Measured spike sizes: E[X²] = 1.477 J², mean overshoot of a level 0.74 J. */
const RIDE_TRIES=[3,1,0], RIDE_MIN=.02, RIDE_R=[1,3,10], RIDE_V=1.477, RIDE_O=.74, RIDE_FEE={BOOM1000:1.51,CRASH1000:1.2,BOOM900:1.12,CRASH900:1.07,BOOM600:1.31,CRASH600:1.31,BOOM500:1.18,CRASH500:1.48,BOOM300N:4.8,CRASH300N:6.55};
function ridePlan(sym,px,J,R=S.rideR,stake=S.pwStake){
  let pc=Costs.pctOf(sym), ms=Costs.multOf(sym); if(!fin(pc)||!ms){ if(!RIDE_FEE[sym]) return null; pc=RIDE_FEE[sym]*1e-4; ms=[/300/.test(sym)?20:100]; }
  if(!fin(J)||!(px>0)) return null; const s=dirOf(sym), M=Math.min(...ms), small=pc*M*stake<RIDE_MIN?RIDE_MIN/(pc*M):0; if(small) pc=RIDE_MIN/(M*stake); /* Deriv never charges under 2 cents */
  const j=J/px, d=.9/M-pc, t=R*.9/M+pc, D=d/j, T=t/j, p=D/(D+T+RIDE_O), risk=.9*stake, win=R*risk, spikes=D*(T+RIDE_O)/RIDE_V;
  return {sym,s,px,j,pc,M,R,stake,d,t,p,risk,win,fee:pc*M*stake,ev:p*win-(1-p)*risk,spikes,small,secs:spikes*nominal(sym),stop:px*(1-s*d),tp:px*(1+s*t)};
}
/* a campaign: ride again after a stop, up to n rides, and leave at the first target. Same cost per ride, but only a few rides */
function rideCamp(q,n){ const o=[]; let left=1; for(let k=0;k<n;k++){ o.push({k:k+1,m:q.win-k*q.risk,p:left*q.p}); left*=1-q.p; } o.push({k:0,m:-n*q.risk,p:left}); const rides=(1-left)/q.p; return {o,rides,up:o.reduce((a,x)=>a+(x.m>1e-9?x.p:0),0),ev:q.ev*rides,secs:q.secs*rides,max:n*q.risk}; }
const ridePlanOf=st=>st&&st.P.length&&st.A&&st.loaded?ridePlan(st.sym,st.P[st.P.length-1],turnJ(st)):null;
const Rides={list:[],ok:new Set(),busy:false,dirty:false};
try{ const o=JSON.parse(localStorage.getItem('bc-rides-v1')||'null'); if(o&&Array.isArray(o.list)) Rides.list=o.list; }catch(e){}
function rideSave(){ Rides.dirty=false; try{ localStorage.setItem('bc-rides-v1',JSON.stringify({list:Rides.list})); }catch(e){} }
const rideFor=sym=>Rides.list.find(c=>c.sym===sym&&c.open);
function rideEnter(c,t,p){ const s=dirOf(c.sym), d=.9/c.M-c.pc, g=c.R*.9/c.M+c.pc; c.open={t0:t,p0:p,stop:p*(1-s*d),tp:p*(1+s*g),spk:0,seen:t,last:p}; }
const rideMoney=(c,p)=>Math.max(-.9*c.stake,(dirOf(c.sym)*(p/c.open.p0-1)-c.pc)*c.M*c.stake);
const rideChance=(c,p)=>{ const s=dirOf(c.sym), a=Math.max(0,s*(p-c.open.stop)), b=Math.max(0,s*(c.open.tp-p)); return a/(a+b+RIDE_O*c.j*p); };
/* a win is booked at the target itself, not at the top of the spike that crossed it: the cautious reading of a take-profit order */
function rideExit(c,t,p,why,pn){ const o=c.open, pnl=why==='tp'?c.R*.9*c.stake:why==='stop'?-.9*c.stake:rideMoney(c,p);
  c.done.push({t0:o.t0,t1:t,p0:o.p0,p1:p,why,pnl,spk:o.spk}); if(c.done.length>200) c.done.shift(); const a=c.agg; a.n++; a.w+=pnl>0; a.pnl+=pnl; a.spk+=o.spk; a.fee+=c.pc*c.M*c.stake; c.open=null; Rides.dirty=true;
  if(why!=='manual'&&c.auto&&!(c.tries&&(why==='tp'||a.n>=c.tries))) rideEnter(c,t,pn); else c.end=why; }
/* one tick or one closed minute; false once the ride has ended for good */
function rideStep(c,t,lo,hi,last,spike){
  const o=c.open; if(!o||t<=o.seen) return !!o; const s=dirOf(c.sym); if(spike) o.spk++; o.seen=t; o.last=last; Rides.dirty=true;
  if(s>0?lo<=o.stop:hi>=o.stop){ rideExit(c,t,o.stop,'stop',last); return !!c.open; }
  if(s>0?hi>=o.tp:lo<=o.tp){ rideExit(c,t,o.tp,'tp',last); return !!c.open; }
  return true;
}
function rideTick(st,t,p,start){
  for(const c of Rides.list){ if(c.sym!==st.sym||!c.open||!Rides.ok.has(c.id)) continue; if(t-c.open.seen>GAP_S){ Rides.ok.delete(c.id); continue; }
    const n=c.agg.n; rideStep(c,t,p,p,p,start); if(c.agg.n>n){ const d=c.done[c.done.length-1]; rideSave(); fireAlert(st,'ride',`انتهى الركوب ${d.why==='tp'?'عند الهدف':'عند الوقف'}: ${usdS(d.pnl,1)} بعد ${fmtInt(d.spk)} انفجار${c.open?(c.tries?`، وبدأت المحاولة ${c.agg.n+1} من ${c.tries}`:'، ودخل من جديد'):c.tries>1?`. انتهت الحملة بنتيجة ${usdS(c.agg.pnl,1)}`:''}`,true); dirty.chart=true; } }
}
/* what happened while the page was closed: stored ticks when they reach back far enough, otherwise Deriv's minute bars */
async function rideSync(){
  if(Rides.busy||S.mode!=='live') return; Rides.busy=true;
  try{ for(const c of Rides.list){ if(!c.open||Rides.ok.has(c.id)) continue; const st=stores.get(c.sym); if(!st||!st.loaded||!st.P.length||!st.A||st.A.insufficient||st.buffer) continue;
    const n0=c.agg.n; let ok=true;
    const cover=()=>{ const k=lowerBound(st.T,c.open.seen); if(st.T[0]>c.open.seen+GAP_S) return false; for(let i=Math.max(1,k);i<st.T.length;i++) if(st.T[i]-st.T[i-1]>GAP_S) return false; return true; };
    for(let guard=0;c.open&&!cover()&&guard<60;guard++){
      const from=Math.ceil((c.open.seen+1)/60)*60, tq=st.T[st.T.length-1]; if(from+60>tq) break; let r;
      try{ r=await wsSend({ticks_history:c.sym,start:from,end:Math.min(from+1999*60,tq),count:2000,style:'candles',granularity:60}); }catch(e){ ok=false; await sleep(/RateLimit/i.test(e&&e.code||'')?8000:1500); break; }
      const L=(r.candles||[]).filter(q=>+q.epoch>=from&&+q.epoch+60<=tq); if(!L.length){ if(from+1999*60<tq){ c.open.seen=from+1999*60; continue; } break; }
      for(const q of L){ if(!c.open) break; const cl=+q.close; rideStep(c,+q.epoch+59,+q.low,+q.high,cl,dirOf(c.sym)*(cl/c.open.last-1)>.35*c.j); } await sleep(1100); }
    if(!ok) continue;
    if(c.open){ let i=lowerBound(st.T,c.open.seen+1); for(;i<st.T.length&&c.open;i++) rideStep(c,st.T[i],st.P[i],st.P[i],st.P[i],st.sp[i]&&!(i&&st.sp[i-1])); }
    Rides.ok.add(c.id); if(c.agg.n>n0) toast(`${prettySym(c.sym)}: انتهى الركوب ${fmtInt(c.agg.n-n0)} مرة أثناء غيابك`); rideSave(); renderRide(); } }
  finally{ Rides.busy=false; }
}
setInterval(()=>{ rideSync(); if(Rides.dirty) rideSave(); },5000); window.addEventListener('pagehide',()=>{ if(Rides.dirty) rideSave(); });
function rideStart(syms){
  if(S.mode!=='live'){ toast('الركوب الورقي يعمل على بيانات Deriv الحية فقط'); return; } let k=0;
  for(const sym of syms){ if(rideFor(sym)) continue; const st=stores.get(sym), q=ridePlanOf(st); if(!q||!fin(Costs.pctOf(sym))) continue; const n=st.P.length-1;
    const c={id:`${sym}-${Date.now().toString(36)}`,sym,R:q.R,stake:q.stake,auto:S.rideTries!==1,tries:S.rideTries,up:S.rideTries?rideCamp(q,S.rideTries).up:null,M:q.M,pc:q.pc,j:q.j,createdAt:Date.now()/1000,open:null,done:[],agg:{n:0,w:0,pnl:0,spk:0,fee:0}}; rideEnter(c,st.T[n],st.P[n]); Rides.list.unshift(c); Rides.ok.add(c.id); k++; }
  if(!k){ toast('انتظر حتى يكتمل تحميل المؤشر وعمولته ثم أعد المحاولة'); return; } rideSave(); dirty.chart=true; schedule(); renderHunter(); toast(k>1?`بدأ الركوب الورقي على ${k} مؤشرات`:'بدأ الركوب الورقي');
}
const fmtSpan=x=>x<5400?fmtDur(x):x<172800?`${fmtInt(Math.round(x/3600))} ساعة`:`${fmt(x/86400,1)} يوم`;
function renderRide(){
  const L=S.symbols.map(y=>stores.get(y)).filter(Boolean).map(st=>({st,q:ridePlanOf(st)})), tb=$('rdTable').tBodies[0], st=cur(), q=ridePlanOf(st), c=st&&rideFor(st.sym), f=v=>fmt(v,st.dec);
  document.querySelectorAll('#rdSeg button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.r===S.rideR))); document.querySelectorAll('#rdTries button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.n===S.rideTries)));
  const best=Math.min(...L.filter(x=>x.q).map(x=>x.q.fee/x.q.risk));
  tb.innerHTML=L.map(({st:x,q:z})=>{ const nm=`<button type="button" class="linkish" data-hk="${esc(x.sym)}">${esc(prettySym(x.sym))}</button>`; if(!z) return `<tr><td>${nm}</td><td colspan="4" class="muted">قيد التحميل</td></tr>`;
    return `<tr${x.sym===S.symbol?' class="on"':''}><td>${nm} <span class="tagp hot">${z.s>0?'شراء':'بيع'} ×${z.M}</span>${z.fee/z.risk<=best+1e-9?' <span class="tagp">أقل عمولة</span>':''}</td><td class="n neg">${fmt(z.stop,x.dec)}</td><td class="n pos">${fmt(z.tp,x.dec)}</td><td class="n">${fmtInt(Math.round(z.spikes))}</td><td>${fmtSpan(z.secs)}</td></tr>`; }).join('');
  const k=c&&st.P.length?(()=>{ const o=c.open, p=st.P[st.P.length-1], m=rideMoney(c,p); return [['الربح الآن',usdS(m,1),`من ${usdS(-.9*c.stake)} إلى ${usdS(c.R*.9*c.stake,1)}`],['فرصة الهدف الآن',pct(rideChance(c,p),0),`الهدف ${f(o.tp)}`],['انفجارات ركبتها',fmtInt(o.spk),`منذ ${fmtSpan(st.T[st.T.length-1]-o.t0)}`],['الوقف',f(o.stop),`الدخول ${f(o.p0)}`]]; })()
    :q?[['الدخول الآن',`${q.s>0?'شراء':'بيع'} ×${q.M}`,`السعر ${f(q.px)}`],['الهدف',f(q.tp),`ربح ${usdS(q.win,1)}`],['الوقف',f(q.stop),`خسارة ${usdS(-q.risk)}`],['فرصة الهدف قبل الوقف',pct(q.p,0),`نحو ${fmtInt(Math.round(q.spikes))} انفجاراً بعمولة واحدة`]]:[];
  $('rdNow').innerHTML=k.map(x=>`<div class="kpi"><span class="lab">${x[0]}</span><span class="val">${x[1]}</span><span class="sub">${x[2]}</span></div>`).join('');
  $('rdMoney').innerHTML=q?`برهان ${usdS(q.stake)} على ${esc(prettySym(st.sym))}: تخاطر بـ${usdS(q.risk)} لتربح ${usdS(q.win)}. الصفقة تركب نحو <b>${fmtInt(Math.round(q.spikes))} انفجاراً خلال ${fmtSpan(q.secs)}</b> في المتوسط، وتدفع عمولة واحدة ${usdS(q.fee)} بدل ${usdS(q.fee*q.spikes)} لو صدت كل انفجار بصفقة. <b>المتوقع للصفقة ${usdS(q.ev)}.</b>${q.small?` رهانك صغير فتصيبه أدنى عمولة في Deriv (${usdS(RIDE_MIN)})، ونسبتها أعلى. تعود العمولة لنسبتها العادية من رهان ${usdS(Math.ceil(q.small*10)/10)}.`:''}`:'بانتظار تحليل المؤشر…';
  renderCamp(q);
  const b=$('rdGo'), live=S.mode==='live'; b.disabled=!live||!!c||!q; b.textContent=c?`${prettySym(st.sym)} راكب الآن`:`اركب ${prettySym(S.symbol)} ورقياً`; $('rdAll').disabled=!live||S.symbols.every(y=>rideFor(y));
  $('rdDo').innerHTML=q?`<b>لتجربتها على حساب Deriv التجريبي:</b> Multipliers، ثم ${esc(prettySym(st.sym))}، ثم ${q.s>0?'Up':'Down'} بمضاعف ×${q.M} ورهان ${usdS(q.stake)}، وحدد Take profit عند ${usdS(q.win)}. الوقف تلقائي: Deriv يغلق الصفقة عند خسارة 90% من الرهان.`:'';
  renderRides();
}
function renderCamp(q){
  const n=S.rideTries, box=$('rdOut'), tx=$('rdCamp'); box.hidden=!q||!n; tx.hidden=!q; if(!q) return;
  if(!n){ const m=30*86400/q.secs; tx.innerHTML=`<b>بلا توقف:</b> يدخل من جديد بعد كل إغلاق، نحو ${fmtInt(Math.round(m))} صفقة في الشهر على ${esc(prettySym(q.sym))}. المتوقع <b>${usdS(q.ev*m,1)} في الشهر</b>، ولا حد لمجموع الخسارة.`; return; }
  const c=rideCamp(q,n);
  box.innerHTML=c.o.map(x=>`<div class="${x.m>1e-9?'up':x.m<-1e-9?'dn':'ze'}" style="flex-grow:${(100*x.p).toFixed(1)}"><b>${usdS(x.m,x.m>1e-9).replace('.00','')}</b><span>${pct(x.p,0)}</span><small>${x.k?n>1?`هدف ${x.k}`:'الهدف':n>1?`${n} وقفات`:'الوقف'}</small></div>`).join('');
  tx.innerHTML=n>1?`<b>الحملة:</b> إذا ضرب الوقف تدخل من جديد، حتى ${n} محاولات، وتتوقف عند أول هدف. تنتهي بربح في <b>${pct(c.up,0)}</b> من المرات، وأقصى خسارة ${usdS(c.max)}، ومدتها نحو ${fmtSpan(c.secs)}. <b>المتوقع للحملة ${usdS(c.ev)}</b>، وكل حملة جديدة تدفعه مرة أخرى.${c.up>.5?' النسبة فوق النصف لأن الخسارة أكبر حين تقع، لا لأن المؤشر يعرف اتجاه السعر.':''}`:`<b>صفقة واحدة:</b> تتوقف عند الهدف أو الوقف ولا تدخل من جديد. تربح في <b>${pct(c.up,0)}</b> من المرات، والمتوقع ${usdS(c.ev)}.`;
}
function renderRides(){
  const box=$('rdLive'); box.hidden=!Rides.list.length; if(box.hidden) return;
  let spk=0,fee=0,pnl=0,flo=0; const rows=Rides.list.map(c=>{ const st=stores.get(c.sym), o=c.open, a=c.agg, one=c.pc*c.M*c.stake, p=S.mode==='live'&&st&&st.P.length?st.P[st.P.length-1]:o?o.last:NaN, m=o?rideMoney(c,p):0; spk+=a.spk+(o?o.spk:0); fee+=a.fee+(o?one:0); pnl+=a.pnl; flo+=m;
    const s=dirOf(c.sym), pos=o?Math.max(0,Math.min(1,s*(p-o.stop)/(s*(o.tp-o.stop)))):0, e0=o?s*(o.p0-o.stop)/(s*(o.tp-o.stop)):0;
    return `<tr><td><button type="button" class="linkish" data-hk="${esc(c.sym)}">${esc(prettySym(c.sym))}</button> <span class="tagp">1:${c.R}</span><div class="muted small">${o?(Rides.ok.has(c.id)?`منذ ${fmtSpan(Date.now()/1000-o.t0)}`:'يراجع ما فاته…')+(c.tries>1?` · محاولة ${a.n+1} من ${c.tries}`:''):c.tries>1&&c.end!=='manual'?`انتهت الحملة عند ${c.end==='tp'?'الهدف':'الوقف'}`:'انتهى'}${a.n?` · أُغلق ${fmtInt(a.n)}، ربح ${fmtInt(a.w)}`:''}</div></td><td>${o?`<div class="rdbar" role="img" aria-label="السعر عند ${pct(pos,0)} من المسافة بين الوقف والهدف"><i style="left:${(100*e0).toFixed(1)}%"></i><b style="left:${(100*pos).toFixed(1)}%"></b></div><div class="muted small">فرصة الهدف ${pct(rideChance(c,p),0)}</div>`:'—'}</td><td class="n">${fmtInt(a.spk+(o?o.spk:0))}</td><td class="n ${a.pnl+m>0?'pos':a.pnl+m<0?'neg':''}">${usdS(a.pnl+m,1)}</td><td><button type="button" class="btn" data-ride="${esc(c.id)}">${o?'إغلاق':'حذف'}</button></td></tr>`; });
  $('rdRides').tBodies[0].innerHTML=rows.join('');
  const E=Rides.list.filter(c=>c.tries&&!c.open&&c.end!=='manual'&&c.up>0), single=Rides.list.reduce((x,c)=>x+(c.agg.spk+(c.open?c.open.spk:0))*c.pc*c.M*c.stake,0);
  $('rdSum').innerHTML=`<b>${fmtInt(spk)} انفجاراً بعمولات ${usdS(fee)}</b>، ولو صدت كل انفجار بصفقة لدفعت ${usdS(single)}. الرصيد المغلق ${usdS(pnl,1)}، والعائم ${usdS(flo,1)}.${E.length?` الحملات المنتهية: ${fmtInt(E.length)}، وربح منها ${fmtInt(E.filter(c=>c.agg.pnl>1e-9).length)} (المتوقع ${pct(E.reduce((x,c)=>x+c.up,0)/E.length,0)}).`:''}`;
}
function drawRideLines(st){
  const c=rideFor(st.sym); if(!c) return; const o=c.open, ser=S.chartMode==='tick'?lineS:candS, add=(price,color,title)=>Turn.lines.push([ser,ser.createPriceLine({price,color,title,lineWidth:2,lineStyle:1,axisLabelVisible:true})]);
  add(o.p0,css('--zone'),'دخول'); add(o.stop,css('--down'),'وقف'); add(o.tp,css('--up'),'هدف'); if(!S.range) Turn.ys=[o.p0,o.stop,o.tp];
}
/* with a ride open: its entry, then every spike it sat through */
function rideMarkers(st,from){
  const c=rideFor(st.sym), s=dirOf(st.sym), tk=S.chartMode==='tick', at=t=>tk?t:bucketOf(t), be=s>0?'belowBar':'aboveBar', ab=s>0?'aboveBar':'belowBar', m=[], t0=c?c.open.t0:Infinity; let k=0;
  if(c&&t0>=from) m.push({time:at(t0),position:be,color:css('--zone'),shape:s>0?'arrowUp':'arrowDown',size:1,text:'ركوب'});
  for(const e of st.ev){ const t=st.T[e]; if(t>t0) k++; if(t<from) continue; m.push(t>t0?{time:at(t),position:ab,color:css('--up'),shape:'circle',size:1,text:String(k)}:{time:at(t),position:be,color:s>0?css('--up'):css('--down'),shape:s>0?'arrowUp':'arrowDown',size:1}); }
  return m.sort((x,y)=>x.time-y.time);
}
function chartTick(st,spikeStart){
  if(!chart||S.view!=='analysis'||chartSym!==st.sym) return;
  const n=st.P.length, t=st.T[n-1], p=st.P[n-1], hotCol=rgba(css('--zone'),.42);
  try{
    if(S.chartMode==='tick'){ lineS.update({time:t,value:p}); if(st.hot[n-1]) hotS.update({time:t,value:1,color:hotCol}); }
    else { const b=bucketOf(t); const data=candS.data(); const last=data[data.length-1];
      if(last && last.time===b) candS.update({time:b,open:last.open,high:Math.max(last.high,p),low:Math.min(last.low,p),close:p});
      else candS.update({time:b,open:st.P[n-2]??p,high:Math.max(p,st.P[n-2]??p),low:Math.min(p,st.P[n-2]??p),close:p});
      if(st.hot[n-1]) hotS.update({time:b,value:1,color:hotCol}); }
    if(spikeStart) dirty.chart=true;
  }catch(e){ dirty.chart=true; }
}
function showRange(secs){
  if(!chart) return; const st=cur(); if(!st) return;
  const per=S.chartMode==='tick'?1:+S.chartMode, total=S.chartMode==='tick'?Math.min(st.P.length,60000):Math.ceil((st.T[st.T.length-1]-st.T[0])/per)+1;
  const k=secs?Math.ceil(secs/per):0;
  if(!k||k>=total) chart.timeScale().fitContent(); else chart.timeScale().setVisibleLogicalRange({from:total-k,to:total+4});
}

/* ---------------- KPIs + factors ---------------- */
function renderKpis(){
  if(S.view==='analysis'){ renderTurn(); renderEntry(); renderHunter(); if(S.layer==='hunter') hkRedraw(); }
  const st=cur(); $('kSym').textContent=prettySym(S.symbol); $('kProbLab').textContent=`احتمال انفجار خلال ${S.H} تك`;
  if(!st||!st.P.length) return;
  const n=st.P.length, L=st.live||{}, A=st.A;
  $('kPrice').textContent=st.P[n-1].toFixed(st.dec);
  const ch=n>1?st.P[n-1]-st.P[n-2]:0; $('kPriceSub').textContent=`آخر تك ${signed(ch,st.dec)} · ${hhmmss(st.T[n-1])}`;
  if(!A||A.insufficient){ ['kTss','kRem','kProb'].forEach(id=>$(id).textContent='—'); const s=$('kState'); s.dataset.s='none'; s.textContent=!A?'جارٍ التحليل':'بيانات غير كافية'; $('kStateSub').textContent=A?'زد عمق التاريخ أو خفّض حدّ الكشف':' '; $('factors').innerHTML=''; return; }
  $('kTss').textContent=fmtInt(L.tss);
  $('kTssBar').style.width=(fin(L.tssPct)?L.tssPct*100:0)+'%';
  $('kTssSub').textContent=fin(L.tssPct)?`أطول من ${pct(L.tssPct,0)} من الفواصل السابقة (عددها ${fmtInt(A.intervals.length)})`:' ';
  $('kRem').textContent=fin(L.remEmp)?fmtInt(L.remEmp)+' تك':'—';
  $('kRemSub').textContent=`نظرياً بلا ذاكرة ${fmtInt(L.remTheo)} تك${fin(L.remN)?` · محسوب من ${L.remN} فاصل تجاوز الانتظار الحالي`:''}`;
  $('kProb').textContent=pct(L.prob);
  $('kProbSub').textContent=`حسب النموذج · النظري بلا ذاكرة ${pct(L.theoH)}`;
  const el=$('kState'); el.dataset.s=L.state;
  el.innerHTML=(L.state==='hot'?'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1l2 5h5l-4 3.5 1.6 5.5L8 12l-4.6 3 1.6-5.5L1 6h5z" fill="currentColor"/></svg>':'')+(L.state==='hot'?'منطقة ساخنة':L.state==='watch'?'منطقة مراقبة':L.state==='normal'?'منطقة عادية':'—');
  $('kScoreBar').style.width=(fin(L.probPct)?L.probPct*100:0)+'%'; $('kScoreBar').style.background=L.state==='normal'?'var(--muted)':'var(--zone)';
  $('kStateSub').textContent=fin(L.probPct)?`أعلى من ${pct(L.probPct,0)} من التكات السابقة`:' ';
  if(L.contrib){
    const items=L.contrib.map((v,k)=>({v,k})).filter(o=>Math.abs(o.v)>=0.08).sort((a,b)=>Math.abs(b.v)-Math.abs(a.v)).slice(0,4);
    $('factors').innerHTML='<span class="muted small">ما يحرّك احتمال النموذج الآن:</span>'+(items.length?items.map(o=>`<span class="factor ${o.v>0?'up':''}" title="الأثر على لوغاريتم الأرجحية">${o.v>0?'▲ يرفع':'▼ يخفض'} · ${esc(X_NAMES[o.k])} <span class="num">${signed(o.v,2)}</span></span>`).join(''):'<span class="factor">لا شيء يُذكر، الاحتمال قريب من المتوسط</span>');
  }
}

/* ---------------- SVG helpers ---------------- */
function sc(d0,d1,r0,r1){ const k=(r1-r0)/((d1-d0)||1); return v=>r0+(v-d0)*k; }
function ticks(min,max,count){ const span=max-min||1, step0=span/count, mag=Math.pow(10,Math.floor(Math.log10(step0))), err=step0/mag, step=(err>=7.5?10:err>=3.5?5:err>=1.5?2:1)*mag; const out=[]; for(let v=Math.ceil(min/step)*step; v<=max+1e-9; v+=step) out.push(+v.toFixed(10)); return out; }
function svgWrap(W,H,inner,label){ return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${inner}</svg>`; }
function yAxis(ys,yTicks,L,R,W,fmtY){ return yTicks.map(v=>`<line class="grid" x1="${L}" x2="${W-R}" y1="${ys(v)}" y2="${ys(v)}"/><text x="${L-6}" y="${ys(v)+3}" text-anchor="end">${fmtY(v)}</text>`).join(''); }
function barPath(x,y0,w,h,r){ r=Math.min(r,Math.abs(h),w/2); if(h<=0.5) return `M${x},${y0}h${w}v-0.5h${-w}Z`; const y=y0-h; return `M${x},${y0}V${y+r}q0,${-r} ${r},${-r}H${x+w-r}q${r},0 ${r},${r}V${y0}Z`; }

/* ---------------- heavy panels ---------------- */
function renderHeavy(){
  const st=cur(), A=st&&st.A;
  const none=msg=>{ ['hazardFig','survFig','multiples','sizeFig','hourFig','rocFig','calibFig','eventFig'].forEach(id=>$(id).innerHTML=''); $('eventVerdict').innerHTML=''; $('seqTable').tBodies[0].innerHTML=''; $('hazardVerdict').innerHTML=`<div><p>${esc(msg)}</p></div>`; $('testVerdict').innerHTML=`<div><p>${esc(msg)}</p></div>`; $('testStats').innerHTML=''; $('econStats').innerHTML=''; $('survNote').textContent=''; $('fpTable').tBodies[0].innerHTML=`<tr><td colspan="5" class="muted">${esc(msg)}</td></tr>`; $('logTable').tBodies[0].innerHTML=''; };
  if(!A) return none('جارٍ التحليل…');
  if(A.insufficient) return none('لا توجد انفجارات كافية في العينة. زد عمق التاريخ أو خفّض حدّ الكشف.');
  renderHazard(st); renderSurvival(st); renderEvent(st); renderSeq(st); renderFingerprint(st); renderTest(st); renderMultiples(st); renderEcon(st); renderHours(st); renderLog(st);
}
const ICON_OK='<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6 10.5l2.6 2.5L14 7.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
const ICON_EDGE='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2l8 15H2z" fill="none" stroke="var(--zone)" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 8v4M10 14.5v.5" stroke="var(--zone)" stroke-width="1.8" stroke-linecap="round"/></svg>';
function verdict(el,edge,title,body){ el.dataset.v=edge==='neg'?'neg':edge?'edge':'none'; el.innerHTML=`${edge?ICON_EDGE:ICON_OK}<div><b>${esc(title)}</b><p>${esc(body)}</p></div>`; }

function renderHazard(st){
  const A=st.A, hz=A.hazard, rows=hz.rows.filter(r=>r.n>=30), avg=A.avgHaz;
  if(rows.length<3){ $('hazardFig').innerHTML='<p class="empty">لا توجد مشاهدات كافية.</p>'; return; }
  const W=560,H=250,L=40,R=14,T=14,B=36;
  const xMax=rows[rows.length-1].from+hz.w, xs=sc(0,xMax,L,W-R);
  const rel=v=>v/avg, yMax=Math.min(4,Math.max(2,...rows.map(r=>rel(r.hi)).filter(fin))*1.05), ys=sc(0,yMax,H-B,T);
  let g=yAxis(ys,ticks(0,yMax,4),L,R,W,v=>v.toFixed(1)+'×');
  const cx=r=>xs(r.from+hz.w/2);
  g+=`<path class="cifill" d="M${rows.map(r=>`${cx(r)},${ys(Math.min(yMax,rel(r.hi)))}`).join('L')}L${rows.slice().reverse().map(r=>`${cx(r)},${ys(rel(r.lo))}`).join('L')}Z"/>`;
  g+=`<line class="ref" x1="${L}" x2="${W-R}" y1="${ys(1)}" y2="${ys(1)}"/>`;
  g+=`<polyline class="ln zone" points="${rows.map(r=>`${cx(r)},${ys(Math.min(yMax,rel(r.h)))}`).join(' ')}"/>`;
  rows.forEach(r=>{ const tip=`${fmtInt(r.from)}–${fin(r.to)?fmtInt(r.to):'∞'} تك منذ آخر انفجار\nالخطر ×${rel(r.h).toFixed(2)} (نطاق ${rel(r.lo).toFixed(2)}–${rel(r.hi).toFixed(2)})\nالانفجارات: ${fmtInt(r.k)} من ${fmtInt(r.n)} تك`;
    g+=`<circle class="pt zone hit" r="4.5" cx="${cx(r)}" cy="${ys(Math.min(yMax,rel(r.h)))}" data-tip="${esc(tip)}"/>`; });
  ticks(0,xMax,6).forEach(v=>{ g+=`<text x="${xs(v)}" y="${H-B+14}" text-anchor="middle">${shortNum(v,0)}</text>`; });
  g+=`<text x="${W-R}" y="${H-6}" text-anchor="end" class="ar">تكات منذ آخر انفجار</text>`;
  const L0=st.live; if(L0&&fin(L0.tss)&&L0.tss<=xMax) g+=`<line class="now" x1="${xs(L0.tss)}" x2="${xs(L0.tss)}" y1="${T}" y2="${H-B}"/><text x="${xs(L0.tss)+4}" y="${T+10}" class="lbl ar">الآن</text>`;
  $('hazardFig').innerHTML=svgWrap(W,H,g,'خطر الانفجار حسب مدة الانتظار');
  const z=hz.z, r=hz.ratio;
  if(fin(z)&&z>=2) verdict($('hazardVerdict'),true,`الخطر يرتفع مع الانتظار: ×${r.toFixed(2)}`,`بعد انتظار طويل (أكثر من 1.5 ضعف المتوسط) كان الخطر ×${r.toFixed(2)} مقارنة بالانتظار القصير، و z = ${z.toFixed(2)}. أعد الفحص على عمق تاريخ أكبر قبل الاعتماد عليه.`);
  else if(fin(z)&&z<=-2) verdict($('hazardVerdict'),true,`الخطر ينخفض مع الانتظار: ×${r.toFixed(2)}`,`الانفجارات تميل للتقارب في هذه العينة (z = ${z.toFixed(2)}).`);
  else verdict($('hazardVerdict'),false,'لا دليل على أن طول الانتظار يرفع الخطر',`الخطر بعد انتظار طويل ×${fin(r)?r.toFixed(2):'—'} من الخطر بعد انتظار قصير، و z = ${fmt(z,2)} ضمن نطاق الصدفة. هذا ما يتوقع من مؤشر بلا ذاكرة: «تأخّر الانفجار» لا يجعله أقرب.`);
}
function renderSurvival(st){
  const A=st.A, pts=A.surv.pts, maxK=A.surv.maxK, mean=A.interval.mean, q=1/mean;
  const W=560,H=250,L=40,R=14,T=14,B=36, xs=sc(0,maxK,L,W-R), ys=sc(0,1,H-B,T);
  let g=yAxis(ys,[0,.25,.5,.75,1],L,R,W,v=>Math.round(v*100)+'%');
  let d=''; pts.forEach((p,i)=>{ d+= i? `H${xs(p[0])}V${ys(p[1])}` : `M${xs(p[0])},${ys(p[1])}`; });
  const theo=[]; for(let i=0;i<=80;i++){ const k=maxK*i/80; theo.push(`${xs(k)},${ys(Math.pow(1-q,k))}`); }
  g+=`<polyline class="ln zone" style="stroke-dasharray:5 4" points="${theo.join(' ')}"/>`;
  g+=`<path class="ln ink" d="${d}"/>`;
  ticks(0,maxK,6).forEach(v=>{ g+=`<text x="${xs(v)}" y="${H-B+14}" text-anchor="middle">${shortNum(v,0)}</text>`; });
  g+=`<text x="${W-R}" y="${H-6}" text-anchor="end" class="ar">تك بين انفجارين</text>`;
  const L0=st.live; if(L0&&fin(L0.tss)&&L0.tss<=maxK){ const sv=1-pctRankSorted(A.interval.sorted,L0.tss); g+=`<line class="now" x1="${xs(L0.tss)}" x2="${xs(L0.tss)}" y1="${T}" y2="${H-B}"/><text x="${xs(L0.tss)+4}" y="${T+10}" class="lbl ar">الآن: ${Math.round(sv*100)}% تجاوزت</text>`; }
  const hit=pts.filter((_,i)=>i%6===0).map(p=>`<circle cx="${xs(p[0])}" cy="${ys(p[1])}" r="8" fill="transparent" class="hit" data-tip="${esc(`أطول من ${fmtInt(p[0])} تك: فعلي ${pct(p[1],0)} · نظري ${pct(Math.pow(1-q,p[0]),0)}`)}"/>`).join('');
  $('survFig').innerHTML=svgWrap(W,H,g+hit,'منحنى البقاء');
  const I=A.interval;
  $('survNote').textContent=`عدد الفواصل ${fmtInt(A.intervals.length)} · المتوسط ${fmtInt(I.mean)} تك · الوسيط ${fmtInt(I.median)} · معامل الاختلاف ${I.cv.toFixed(2)}. القيمة القريبة من 1 تعني توزيعاً عشوائياً بلا ذاكرة؛ القيمة الأقل بوضوح من 1 تعني انتظاماً في التوقيت.`;
}
function renderEvent(st){
  const A=st.A, ev=A.event; if(!ev){ $('eventFig').innerHTML=''; return; }
  const key=S.evMetric, rows=ev.pre.concat([null],ev.post), thr=ev.thr;
  const W=1100,H=250,L=36,R=10,T=16,B=34, nb=rows.length, bw=(W-L-R)/nb;
  const vals=rows.filter(Boolean).map(r=>r[key]).filter(fin), lim=Math.max(thr*1.15,...vals.map(Math.abs))*1.05, ys=sc(-lim,lim,H-B,T);
  let g=`<rect class="okband" x="${L}" y="${ys(thr)}" width="${W-L-R}" height="${ys(-thr)-ys(thr)}"/>`;
  g+=yAxis(ys,ticks(-lim,lim,4),L,R,W,v=>v.toFixed(0));
  rows.forEach((r,i)=>{ if(!r||!fin(r[key])) return; const v=r[key], x=L+i*bw+0.5, out=Math.abs(v)>thr, y0=ys(0), y1=ys(v);
    g+=`<rect class="hit" x="${x}" y="${Math.min(y0,y1)}" width="${Math.max(1,bw-1)}" height="${Math.max(1,Math.abs(y1-y0))}" fill="var(${r.lag<0?'--ink-2':'--zone'})" opacity="${out?1:0.55}" data-tip="${esc(`${r.lag<0?`قبل الانفجار بـ ${-r.lag} تك`:`بعد نهاية الانفجار بـ ${r.lag} تك`}\n${key==='z'?'اتجاه الحركة':'حجم الحركة'}: z = ${fmt(v,2)}\nمتوسط التك ${fmt(r.m,4)} (العادي ${fmt(A.mu,4)}) · ${fmtInt(r.k)} انفجار`)}"/>`; });
  const xi=i=>L+i*bw+bw/2;
  g+=`<line class="ax" x1="${L}" x2="${W-R}" y1="${ys(0)}" y2="${ys(0)}"/>`;
  g+=`<line class="now" x1="${xi(ev.pre.length)}" x2="${xi(ev.pre.length)}" y1="${T}" y2="${H-B}"/><text x="${xi(ev.pre.length)}" y="${T-3}" text-anchor="middle" class="lbl ar">الانفجار</text>`;
  [-60,-50,-40,-30,-20,-10].forEach(l=>{ const i=ev.pre.findIndex(r=>r.lag===l); if(i>=0) g+=`<text x="${xi(i)}" y="${H-B+14}" text-anchor="middle">${l}</text>`; });
  [10,20,30,40].forEach(l=>{ const i=ev.post.findIndex(r=>r.lag===l); if(i>=0) g+=`<text x="${xi(ev.pre.length+1+i)}" y="${H-B+14}" text-anchor="middle">+${l}</text>`; });
  g+=`<text x="${W-R}" y="${H-4}" text-anchor="end" class="ar">تكات قبل الانفجار وبعده · النطاق الرمادي ±${thr.toFixed(2)}</text>`;
  $('eventFig').innerHTML=svgWrap(W,H,g,'دراسة الحدث');
  const flagged=rows.filter(r=>r&&(Math.abs(r.z)>thr||Math.abs(r.vz)>thr));
  if(flagged.length){ const preF=flagged.filter(r=>r.lag<0);
    verdict($('eventVerdict'),true,preF.length?`بصمة قبل الانفجار عند ${preF.map(r=>r.lag).slice(0,4).join('، ')} تك`:`أثر بعد الانفجار عند +${flagged.map(r=>r.lag).slice(0,4).join('، +')} تك`,
      `${flagged.length} من ${ev.tests/2} تك تخرج عن نطاق الصدفة المصحح (p المجمعة ${fmtP(ev.p)}). ${preF.length?'إن كانت حقيقية فهي منطقة ما قبل الانفجار التي تبحث عنها؛ تحقق منها على عمق أكبر ومؤشرات أخرى في «صائد الأنماط».':'هذا يصف ما بعد الانفجار، لا ما قبله.'}`); }
  else verdict($('eventVerdict'),false,'لا بصمة قبل الانفجار',`أكبر انحراف |z| = ${fmt(Math.max(ev.maxZ,ev.maxV),2)} ضمن نطاق الصدفة ±${thr.toFixed(2)} بعد تصحيح ${ev.tests} اختباراً. التكات التي تسبق الانفجار تشبه أي تكات أخرى في الاتجاه والحجم، فلا توجد إشارة سعرية تسبقه في هذه العينة.`);
}
function renderSeq(st){
  const q=st.A.seq||{};
  $('seqTable').tBodies[0].innerHTML=HYP.map(h=>{ const s=q[h.k]; if(!s||!fin(s.p)) return '';
    const t=PAT.map.get(h.k+'|'+st.sym), v=t&&t.q<0.05?'<span class="tagp hot">يصمد بعد التصحيح</span>':s.p<0.05?'<span class="tagp watch">دال هنا فقط، لا يصمد</span>':'<span class="tagp">صدفة</span>';
    return `<tr><td>${esc(h.t)}</td><td class="n">${esc(h.eff(s))}</td><td class="n">${esc(typeof h.exp==='function'?h.exp(s):h.exp)}</td><td class="n">${fmtP(s.p)}</td><td>${v}</td></tr>`; }).join('');
}
function renderFingerprint(st){
  const A=st.A, tb=$('fpTable').tBodies[0];
  tb.innerHTML=E.FEATS.map(k=>{
    const m=FEAT_META[k], fp=A.fingerprint[k], b=A.bins[k]; let best='—', risk='—';
    if(b){ let j=0; for(let q=1;q<5;q++) if(b.rel[q]>b.rel[j]) j=q; best=`${fmt(b.lo[j],m.d)} → ${fmt(b.hi[j],m.d)}`; const sig=b.ci3[j][0]>1;
      risk=`<span class="tag ${sig?'hi':'lo'}" title="نطاق الثقة ${b.ci[j][0].toFixed(2)}–${b.ci[j][1].toFixed(2)}">×${b.rel[j].toFixed(2)}${sig?'':' ~'}</span>`; }
    const flat=b && b.edges[0]===b.edges[3];
    return `<tr><td>${esc(m.name(st.sym))}${flat?'<br><span class="muted small">ثابت تقريباً في هذا المؤشر، فلا يحمل معلومة</span>':''}</td><td class="n">${fmt(fp.pre,m.d)}</td><td class="n">${fmt(fp.all,m.d)}</td><td class="n">${best}</td><td>${risk}</td></tr>`;
  }).join('')+`<tr><td colspan="5" class="muted small">العلامة ~ تعني أن الفرق لا يصمد بعد تصحيح تعدد المقارنات (نطاق 99.7%)، أي لا يختلف عن الصدفة.</td></tr>`;
}
function renderTest(st){
  const A=st.A, t=A.test;
  $('testSub').textContent=`يتعلّم من أول 70% (${fmtInt(A.n*0.7)} تك) ويُختبر على آخر 30%`;
  if(!t){ verdict($('testVerdict'),false,'لا يمكن تدريب النموذج','عدد الانفجارات في جزء التدريب قليل. زد عمق التاريخ.'); $('testStats').innerHTML=''; $('rocFig').innerHTML=''; $('calibFig').innerHTML=''; return; }
  const edge = fin(t.z)&&t.z>=2&&t.lift>=1.2&&fin(t.aucZ)&&t.aucZ>=2;
  if(edge) verdict($('testVerdict'),true,`المنطقة الساخنة تفوقت على الصدفة: ×${t.lift.toFixed(2)}`,`عدد الانفجارات داخل المنطقة الساخنة في بيانات الاختبار ${fmtInt(t.hotSpikes)}، والمتوقع بالصدفة ${fmt(t.expSpikes,1)}. النتيجة دالة إحصائياً على هذه العينة؛ تحقق منها على مؤشرات وأعماق أخرى.`);
  else verdict($('testVerdict'),false,`لا ميزة موثوقة${fin(t.lift)?`: ×${t.lift.toFixed(2)} من المتوقع`:''}`,`عدد الانفجارات داخل المنطقة الساخنة ${fmtInt(t.hotSpikes)}، والمتوقع بالصدفة ${fmt(t.expSpikes,1)} (z = ${fmt(t.z,2)}). AUC = ${fmt(t.auc,3)} حيث 0.5 تعني تخميناً عشوائياً.`);
  const rows=[['انفجارات فترة الاختبار',fmtInt(t.evTest)],['AUC (0.5 = عشوائي)',`${fmt(t.auc,3)} ± ${fmt(t.aucSE,3)}`],['الانفجارات داخل المنطقة الساخنة',`${fmtInt(t.hotSpikes)} / ${fmt(t.expSpikes,1)} متوقع`],['التحسّن (Lift)',fin(t.lift)?'×'+t.lift.toFixed(2):'—'],['الدلالة (z)',fmt(t.z,2)],[`معدل الانفجار خلال ${S.H} تك: ساخنة · عام`,`${pct(t.hRate)} · ${pct(t.tBase)}`],['انفجارات سبقتها منطقة ساخنة',`${t.caught} / ${t.evTest}`]];
  $('testStats').innerHTML=rows.map(r=>`<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join('');
  // ROC
  { const W=240,H=200,L=30,R=8,T=18,B=28, xs=sc(0,1,L,W-R), ys=sc(0,1,H-B,T);
    let g=yAxis(ys,[0,.5,1],L,R,W,v=>v.toFixed(1));
    g+=`<line class="ref" x1="${xs(0)}" y1="${ys(0)}" x2="${xs(1)}" y2="${ys(1)}"/>`;
    g+=`<polyline class="ln zone" points="${t.roc.map(p=>`${xs(p[0])},${ys(p[1])}`).join(' ')}"/>`;
    g+=`<text x="${L}" y="11" class="ar lbl">منحنى ROC · AUC ${fmt(t.auc,2)}</text>`;
    [0,.5,1].forEach(v=>g+=`<text x="${xs(v)}" y="${H-B+14}" text-anchor="middle">${v}</text>`);
    $('rocFig').innerHTML=svgWrap(W,H,g,'منحنى ROC'); }
  // calibration
  { const W=240,H=200,L=36,R=8,T=18,B=28, mx=Math.max(...t.calib.map(c=>Math.max(c.pred,c.act)),0.01)*1.1, xs=sc(0,mx,L,W-R), ys=sc(0,mx,H-B,T);
    let g=yAxis(ys,ticks(0,mx,3),L,R,W,v=>Math.round(v*100)+'%');
    g+=`<line class="ref" x1="${xs(0)}" y1="${ys(0)}" x2="${xs(mx)}" y2="${ys(mx)}"/>`;
    g+=t.calib.map(c=>`<circle class="pt ink hit" r="4.5" cx="${xs(c.pred)}" cy="${ys(c.act)}" data-tip="${esc(`توقّع النموذج ${pct(c.pred)}\nالفعلي ${pct(c.act)} · ${fmtInt(c.n)} تك`)}"/>`).join('');
    g+=`<text x="${L}" y="11" class="ar lbl">المعايرة: التوقع مقابل الفعلي</text>`;
    ticks(0,mx,3).forEach(v=>g+=`<text x="${xs(v)}" y="${H-B+14}" text-anchor="middle">${Math.round(v*100)}%</text>`);
    $('calibFig').innerHTML=svgWrap(W,H,g,'معايرة النموذج'); }
}
function renderMultiples(st){
  const A=st.A;
  $('multiples').innerHTML=E.FEATS.map(k=>{
    const m=FEAT_META[k], b=A.bins[k]; if(!b) return '';
    const W=260,H=170,L=30,R=6,T=12,B=34, iw=W-L-R;
    const yMax=Math.min(4,Math.max(1.6,...b.ci.map(c=>c[1]).filter(fin))*1.08), ys=sc(0,yMax,H-B,T), bw=iw/5, gap=8;
    let g=yAxis(ys,ticks(0,yMax,3),L,R,W,v=>v.toFixed(1)+'×');
    for(let j=0;j<5;j++){
      const r=b.rel[j]||0, x=L+j*bw+gap/2, w=bw-gap, sig=b.ci3[j][0]>1, y0=ys(0);
      const tip=`${m.name(st.sym)}: ${fmt(b.lo[j],m.d)} → ${fmt(b.hi[j],m.d)}\nالخطر ×${r.toFixed(2)} (نطاق ${b.ci[j][0].toFixed(2)}–${b.ci[j][1].toFixed(2)})\nالانفجارات: ${fmtInt(b.hits[j])} من ${fmtInt(b.cnt[j])} تك`;
      g+=`<path class="bar hit${sig?' hot':''}" d="${barPath(x,y0,w,y0-ys(Math.min(r,yMax)),4)}" data-tip="${esc(tip)}"/>`;
      g+=`<line class="whisk" x1="${x+w/2}" x2="${x+w/2}" y1="${ys(Math.min(yMax,b.ci[j][1]))}" y2="${ys(b.ci[j][0])}"/>`;
      g+=`<text x="${x+w/2}" y="${H-B+13}" text-anchor="middle">${esc(shortNum(b.lo[j],m.d))}</text><text x="${x+w/2}" y="${H-B+24}" text-anchor="middle">${esc(shortNum(b.hi[j],m.d))}</text>`;
    }
    g+=`<line class="ref" x1="${L}" x2="${W-R}" y1="${ys(1)}" y2="${ys(1)}"/>`;
    return `<div class="mult"><h3>${esc(m.name(st.sym))}</h3><div class="figure">${svgWrap(W,H,g,m.name(st.sym))}</div></div>`;
  }).join('');
}
function renderEcon(st){
  const A=st.A, e=A.econ, dec=Math.min(st.dec,3);
  const rows=[['وسيط حجم الانفجار',fmt(e.spikeMed,2)+' نقطة'],['متوسط · أكبر انفجار',`${fmt(e.spikeMean,2)} · ${fmt(e.spikeMax,2)}`],['الانحدار لكل تك (متوسط)',signed(e.driftPerTick,4)],['الانحدار خلال فاصل متوسط',signed(e.driftPerInterval,2)+' نقطة'],['التوازن (الانفجار ÷ الانحدار)',fin(e.balance)?'×'+e.balance.toFixed(2):'—']];
  $('econStats').innerHTML=rows.map(r=>`<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join('')+`<dt style="grid-column:1/-1;font-size:.8rem">التوازن القريب من ×1 يعني أن ما يكسبه الانفجار يخسره الانحدار بين الانفجارات؛ لا يميل المؤشر لصالح أي اتجاه على المدى الطويل.</dt>`;
  const sizes=e.sizes.slice().sort((a,b)=>a-b); if(sizes.length<3){ $('sizeFig').innerHTML=''; return; }
  const W=520,H=170,L=30,R=8,T=10,B=28, mn=sizes[0], mx=sizes[sizes.length-1], nb=Math.min(18,Math.max(6,Math.round(Math.sqrt(sizes.length)*1.5))), bw=(mx-mn)/nb||1;
  const cnt=new Array(nb).fill(0); sizes.forEach(v=>cnt[Math.min(nb-1,Math.floor((v-mn)/bw))]++);
  const ym=Math.max(...cnt)*1.1, ys=sc(0,ym,H-B,T), xw=(W-L-R)/nb;
  let g=yAxis(ys,ticks(0,ym,3).filter(v=>Number.isInteger(v)),L,R,W,v=>v);
  cnt.forEach((c,k)=>{ const x=L+k*xw+1, y0=ys(0); g+=`<path class="bar hit ${isBoom(st.sym)?'up':'down'}" d="${barPath(x,y0,xw-2,y0-ys(c),3)}" data-tip="${esc(`${fmt(mn+k*bw,2)}–${fmt(mn+(k+1)*bw,2)} نقطة · العدد ${c}`)}"/>`; if(k%Math.ceil(nb/6)===0) g+=`<text x="${x}" y="${H-B+14}" text-anchor="middle">${fmt(mn+k*bw,1)}</text>`; });
  g+=`<text x="${W-R}" y="${H-4}" text-anchor="end" class="ar">حجم الانفجار (نقاط)</text>`;
  $('sizeFig').innerHTML=svgWrap(W,H,g,'توزيع حجم الانفجار');
}
function renderHours(st){
  const A=st.A, rows=A.hours.filter(r=>r.ticks>=200), avg=A.avgHaz;
  if(rows.length<2){ $('hourFig').innerHTML='<p class="empty">التاريخ أقصر من أن يغطي ساعات اليوم.</p>'; return; }
  const W=560,H=200,L=34,R=8,T=10,B=28, xw=(W-L-R)/24;
  const yMax=Math.min(5,Math.max(2,...rows.map(r=>r.hi/avg).filter(fin))*1.05), ys=sc(0,yMax,H-B,T);
  let g=yAxis(ys,ticks(0,yMax,4),L,R,W,v=>v.toFixed(1)+'×');
  rows.forEach(r=>{ const x=L+r.h*xw+2, w=xw-4, rel=r.rate/avg, y0=ys(0), sig=r.lo3/avg>1;
    g+=`<path class="bar hit${sig?' hot':''}" d="${barPath(x,y0,w,y0-ys(Math.min(rel,yMax)),3)}" data-tip="${esc(`الساعة ${String(r.h).padStart(2,'0')}:00 UTC\nالمعدل ×${rel.toFixed(2)} (نطاق ${(r.lo/avg).toFixed(2)}–${(r.hi/avg).toFixed(2)})\nالانفجارات: ${r.spikes} من ${fmtInt(r.ticks)} تك`)}"/>`;
    g+=`<line class="whisk" x1="${x+w/2}" x2="${x+w/2}" y1="${ys(Math.min(yMax,r.hi/avg))}" y2="${ys(r.lo/avg)}"/>`; });
  for(let h=0;h<24;h+=3) g+=`<text x="${L+h*xw+xw/2}" y="${H-B+14}" text-anchor="middle">${String(h).padStart(2,'0')}</text>`;
  g+=`<line class="ref" x1="${L}" x2="${W-R}" y1="${ys(1)}" y2="${ys(1)}"/>`;
  $('hourFig').innerHTML=svgWrap(W,H,g,'معدل الانفجار حسب الساعة');
}
function renderLog(st){
  const A=st.A, rows=A.logs.slice(-40).reverse();
  $('logTable').tBodies[0].innerHTML=rows.length?rows.map(r=>`<tr><td class="n">${hhmmss(r.t)}</td><td class="n" style="color:var(${isBoom(st.sym)?'--up':'--down'})">${signed(r.size,2)}</td><td class="n">${fmtInt(r.gap)}</td><td class="n">${fmt(r.rsi,1)}</td><td class="n">${fmt(r.drift,1)}</td><td class="n">${pct(r.prob)}</td><td>${r.hotBefore?'<span class="tag hi">نعم</span>':'<span class="tag lo">لا</span>'}</td></tr>`).join(''):'<tr><td colspan="7" class="muted">لا توجد انفجارات.</td></tr>';
}

/* ---------------- lab ---------------- */
function renderLabStatus(){ const st=cur(); $('labRun').disabled=!(st&&st.A&&!st.A.insufficient); }
function labOpts(){ return {dir:$('labDir').value,rule:$('labRule').value,tssPct:Math.min(.99,Math.max(.1,(+$('labTss').value||80)/100)),rsiOp:$('labRsiOp').value,rsiLv:+$('labRsi').value||30,
  maxHold:Math.max(1,+$('labHold').value||60),stop:Math.max(0,+$('labStop').value||0),cost:Math.max(0,+$('labCost').value||0),cooldown:Math.max(0,+$('labCool').value||0),oos:$('labOos').checked,runs:200}; }
async function runLab(){
  const st=cur(); if(!st||!st.A||st.A.insufficient){ toast('انتظر حتى يكتمل تحليل المؤشر'); return; }
  const o=labOpts(); $('labProg').hidden=false; $('labRun').disabled=true;
  try{ const r=await Runner.run('backtest',{key:S.symbol,opts:o}); renderLab(st,r,o); }
  catch(e){ toast('تعذّر تشغيل الاختبار: '+e.message); }
  $('labProg').hidden=true; $('labRun').disabled=false;
}
function renderLab(st,r,o){
  const out=$('labOut'); out.querySelectorAll('[data-lab]').forEach(n=>n.remove()); $('labEmpty').hidden=true;
  const edge=r.pctRank>=0.95&&r.total>0;
  const ruleTxt={zone:'عند المنطقة الساخنة',tss:`بعد انتظار أطول من ${Math.round(o.tssPct*100)}% من الفواصل (${fmtInt(r.tssThr)} تك)`,rsi:`عندما RSI ${o.rsiOp==='<'?'أقل من':'أكبر من'} ${o.rsiLv}`,always:'دائماً'}[o.rule];
  const sec=document.createElement('div'); sec.dataset.lab='1'; sec.className='view';
  const k=[['الصفقات',fmtInt(r.nT)],['نسبة الربح',pct(r.winRate,0)],['صافي النقاط',signed(r.total,2)],['متوسط الصفقة',signed(r.avg,3)],['عامل الربح',fin(r.pf)?r.pf.toFixed(2):r.pf===Infinity?'∞':'—'],['أقصى تراجع',fmt(r.mdd,2)],['متوسط المدة',fmtInt(r.avgHold)+' تك'],['أغلقت بانفجار',fmtInt(r.spikesHit)]];
  sec.innerHTML=`<div class="verdict" data-v="${edge?'edge':'none'}">${edge?ICON_EDGE:ICON_OK}<div><b>${edge?`القاعدة تفوقت على ${pct(r.pctRank,0)} من المحاولات العشوائية`:`القاعدة لم تتفوق على الصدفة: أفضل من ${pct(r.pctRank,0)} فقط من المحاولات العشوائية`}</b>
    <p>${esc(`${prettySym(st.sym)} · ${o.dir==='spike'?'مع الانفجار':'مع الانحدار'} · ${ruleTxt} · ${o.oos?'خارج العينة':'كل البيانات'} · ${hhmmss(r.tStart)}–${hhmmss(r.tEnd)}. وسيط المحاولات العشوائية ${signed(r.randMedian,2)} نقطة. ${edge?'تحقق من النتيجة على مؤشرات وأعماق أخرى قبل الاعتماد عليها.':'نتيجة أي قاعدة تقع داخل نطاق الحظ لا تعني شيئاً، ربحاً كانت أو خسارة.'}`)}</p></div></div>
    <section class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr))">${k.map(x=>`<div class="kpi"><span class="lab">${esc(x[0])}</span><span class="val">${esc(x[1])}</span></div>`).join('')}</section>
    <div class="grid2 wide-start">
      <section class="card"><div class="card-head"><h3>منحنى الرصيد مقابل نطاق الحظ</h3></div><div class="figure scroll" dir="ltr">${labEquity(r)}</div>
        <div class="legend"><span><i class="sw line" style="background:var(--zone)"></i>القاعدة</span><span><i class="sw" style="background:color-mix(in srgb,var(--band) 22%,transparent)"></i>90% من المحاولات العشوائية</span><span><i class="sw dash"></i>وسيط العشوائي</span></div></section>
      <section class="card"><div class="card-head"><h3>توزيع نتائج 200 محاولة عشوائية</h3></div><div class="figure" dir="ltr">${labDist(r)}</div></section>
    </div>
    <section class="card"><div class="card-head"><h3>آخر الصفقات</h3></div><div class="tbl-wrap"><table><thead><tr><th>الدخول</th><th>المدة</th><th>سبب الخروج</th><th>النتيجة</th></tr></thead><tbody>${r.trades.map(t=>`<tr><td class="n">${hhmmss(t.t)}</td><td class="n">${fmtInt(t.hold)}</td><td>${{spike:'انفجار',stop:'وقف خسارة',time:'انتهاء المدة'}[t.why]}</td><td class="n" style="color:var(${t.pnl>=0?'--up':'--down'})">${signed(t.pnl,3)}</td></tr>`).join('')||'<tr><td colspan="4" class="muted">لا صفقات.</td></tr>'}</tbody></table></div></section>`;
  out.appendChild(sec);
}
function labEquity(r){
  const W=620,H=260,L=48,R=10,T=12,B=30, n=r.curve.length, xs=sc(0,n-1,L,W-R);
  const all=r.curve.concat(r.band.p5,r.band.p95), mn=Math.min(0,...all), mx=Math.max(0,...all), padv=(mx-mn)*0.06||1, ys=sc(mn-padv,mx+padv,H-B,T);
  let g=yAxis(ys,ticks(mn-padv,mx+padv,5),L,R,W,v=>shortNum(v,1));
  g+=`<path class="bandfill" d="M${r.band.p95.map((v,i)=>`${xs(i)},${ys(v)}`).join('L')}L${r.band.p5.map((v,i)=>[i,v]).reverse().map(([i,v])=>`${xs(i)},${ys(v)}`).join('L')}Z"/>`;
  g+=`<polyline class="ln muted" style="stroke-dasharray:4 3;stroke-width:1.5" points="${r.band.p50.map((v,i)=>`${xs(i)},${ys(v)}`).join(' ')}"/>`;
  g+=`<line class="ax" x1="${L}" x2="${W-R}" y1="${ys(0)}" y2="${ys(0)}"/>`;
  g+=`<polyline class="ln zone" points="${r.curve.map((v,i)=>`${xs(i)},${ys(v)}`).join(' ')}"/>`;
  g+=`<circle class="pt zone" r="4.5" cx="${xs(n-1)}" cy="${ys(r.curve[n-1])}"/>`;
  [0,Math.floor((n-1)/2),n-1].forEach(i=>g+=`<text x="${xs(i)}" y="${H-B+16}" text-anchor="${i===0?'start':i===n-1?'end':'middle'}">${hhmmss(r.sampleT[i])}</text>`);
  for(let i=0;i<n;i+=10) g+=`<rect x="${xs(i)-6}" y="${T}" width="12" height="${H-B-T}" fill="transparent" class="hit" data-tip="${esc(`${hhmmss(r.sampleT[i])}\nالقاعدة ${signed(r.curve[i],2)}\nالعشوائي: ${signed(r.band.p5[i],2)} إلى ${signed(r.band.p95[i],2)}`)}"/>`;
  return svgWrap(W,H,g,'منحنى الرصيد');
}
function labDist(r){
  const v=r.randTotals, W=360,H=220,L=30,R=10,T=14,B=30, mn=Math.min(v[0],r.total), mx=Math.max(v[v.length-1],r.total), nb=20, bw=(mx-mn)/nb||1;
  const cnt=new Array(nb).fill(0); v.forEach(x=>cnt[Math.min(nb-1,Math.floor((x-mn)/bw))]++);
  const ym=Math.max(...cnt)*1.15, ys=sc(0,ym,H-B,T), xs=sc(mn,mx,L,W-R), xw=(W-L-R)/nb;
  let g=yAxis(ys,ticks(0,ym,3).filter(Number.isInteger),L,R,W,x=>x);
  cnt.forEach((c,k)=>{ const x=L+k*xw+1, y0=ys(0); g+=`<path class="bar hit" d="${barPath(x,y0,xw-2,y0-ys(c),2)}" data-tip="${esc(`${signed(mn+k*bw,1)} إلى ${signed(mn+(k+1)*bw,1)}: عدد المحاولات ${c}`)}"/>`; });
  g+=`<line class="now" style="stroke:var(--zone)" x1="${xs(r.total)}" x2="${xs(r.total)}" y1="${T}" y2="${H-B}"/><text x="${xs(r.total)}" y="${T-2}" text-anchor="middle" class="lbl ar">القاعدة</text>`;
  ticks(mn,mx,4).forEach(x=>g+=`<text x="${xs(x)}" y="${H-B+14}" text-anchor="middle">${shortNum(x,1)}</text>`);
  g+=`<text x="${W-R}" y="${H-3}" text-anchor="end" class="ar">صافي النقاط</text>`;
  return svgWrap(W,H,g,'توزيع النتائج العشوائية');
}

/* ---------------- hunt planner ---------------- */
function huntOpts(){ return {dir:$('huntDir').value,K:+$('huntK').value||100,stop:Math.max(0,+$('huntStop').value||0),cost:Math.max(0,+$('huntCost').value||0),N:Math.max(1,Math.min(2000,+$('huntN').value||50)),budget:Math.max(0,+$('huntBudget').value||0)}; }
function renderHuntStatus(){ const st=cur(); $('huntRun').disabled=!(st&&st.A&&!st.A.insufficient); }
async function runHunt(){
  const st=cur(); if(!st||!st.A||st.A.insufficient){ toast('انتظر حتى يكتمل تحليل المؤشر'); return; }
  const o=huntOpts(), pv=Math.max(0,+$('huntPV').value||0);
  $('huntProg').hidden=false; $('huntRun').disabled=true;
  try{ const r=await Runner.run('hunt',{key:S.symbol,opts:o}); renderHunt(st,r,o,pv); }
  catch(e){ toast('تعذّر الحساب: '+e.message); }
  $('huntProg').hidden=true; $('huntRun').disabled=false;
}
const money=(v,pv)=>pv>0&&fin(v)?` ($${(v*pv).toFixed(2)})`:'';
function renderHunt(st,r,o,pv){
  const out=$('huntOut'); out.querySelectorAll('[data-hunt]').forEach(n=>n.remove());
  if(r.insufficient){ $('huntEmpty').hidden=false; $('huntEmpty').textContent='لا توجد صفقات كافية لهذه الإعدادات.'; return; }
  $('huntEmpty').hidden=true;
  const s=r.session, cls=r.z>=Z_CONF?'edge':r.z<=-Z_CONF?'neg':false, weak=!cls&&(r.ci[0]>0||r.ci[1]<0);
  const title=cls==='edge'?`الخطة رابحة على التاريخ حتى بعد تصحيح اختيار المؤشر: ${signed(r.mean,3)} نقطة للصفقة`:cls==='neg'?`الخطة خاسرة على التاريخ: ${signed(r.mean,3)} نقطة للصفقة`:weak?`نتيجة ${r.mean>0?'موجبة':'سالبة'} ضعيفة: ${signed(r.mean,3)} نقطة للصفقة، لا تصمد مع اختيار مؤشر من 10`:`الخطة لا تختلف عن التعادل: ${signed(r.mean,3)} نقطة للصفقة`;
  const body=`${prettySym(st.sym)} · ${o.dir==='spike'?'مع الانفجار':'ضد الانفجار'} · انتظار حتى ${fmtInt(o.K)} تك${o.stop>0?` · وقف ${o.stop} نقطة`:''} · تكلفة ${o.cost}. محسوبة على ${fmtInt(r.m)} لحظة دخول${r.stride>1?` (كل ${r.stride} تك)`:''}. نطاق الثقة 95% من ${signed(r.ci[0],3)} إلى ${signed(r.ci[1],3)} بإعادة معاينة دورات الانفجار، و z = ${fmt(r.z,2)} (المطلوب ${Z_CONF} لأن اختيار الأفضل من 10 مؤشرات يصنع «ميزة» بالصدفة). ${cls==='edge'?'أعد الحساب على عمق أكبر ومؤشرات أخرى قبل الاعتماد عليها.':'النتيجة داخل نطاق الحظ أو تحته.'}`;
  const sec=document.createElement('div'); sec.dataset.hunt='1'; sec.className='view';
  const k=[['القيمة المتوقعة / صفقة',signed(r.mean,3)+money(r.mean,pv)],['نسبة الصفقات الرابحة',pct(r.winRate,1)],['الوسيط',signed(r.median,3)],['متوسط المدة',fmtInt(r.avgHold)+' تك'],
    ['5% الأسوأ أقل من',signed(r.p5,2)],['5% الأفضل أكثر من',signed(r.p95,2)],['أسوأ · أفضل صفقة',`${signed(r.worst,2)} · ${signed(r.best,2)}`],['الخروج: انفجار · وقف · مدة',`${pct(r.whys[0]/r.m,0)} · ${pct(r.whys[1]/r.m,0)} · ${pct(r.whys[2]/r.m,0)}`]];
  const sk=[['احتمال إنهاء الجلسة رابحاً',pct(s.pPos,0)],['احتمال خسارة الميزانية كاملة',fin(s.pRuin)?pct(s.pRuin,1):'—'],['نتيجة الجلسة الوسيطة',signed(s.endMed,1)+money(s.endMed,pv)],['90% من الجلسات بين',`${signed(s.end5,1)} … ${signed(s.end95,1)}`],['أقصى تراجع: وسيط · 95%',`${fmt(s.ddMed,1)} · ${fmt(s.dd95,1)}`]];
  sec.innerHTML=`<div class="verdict" data-v="${cls||'none'}">${cls==='edge'?ICON_EDGE:ICON_OK}<div><b>${esc(title)}</b><p>${esc(body)}</p></div></div>
    <section class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr))">${k.map(x=>`<div class="kpi"><span class="lab">${esc(x[0])}</span><span class="val" style="font-size:1.05rem">${esc(x[1])}</span></div>`).join('')}</section>
    <div class="grid2 wide-start">
      <section class="card"><div class="card-head"><h3>جلسة من ${fmtInt(s.N)} صفقة: 1,000 محاكاة</h3><p>كل محاكاة تعيد معاينة التاريخ أولاً، فالمروحة تشمل عدم اليقين في التقدير نفسه.</p></div>
        <div class="figure scroll" dir="ltr">${fanChart(s,o)}</div>
        <div class="legend"><span><i class="sw" style="background:color-mix(in srgb,var(--band) 30%,transparent)"></i>50% من الجلسات</span><span><i class="sw" style="background:color-mix(in srgb,var(--band) 15%,transparent)"></i>90% من الجلسات</span><span><i class="sw line" style="background:var(--zone)"></i>الوسيط</span>${o.budget>0?'<span><i class="sw" style="background:var(--down);height:2px"></i>حد الميزانية</span>':''}</div>
        <dl class="stats">${sk.map(x=>`<dt>${esc(x[0])}</dt><dd>${esc(x[1])}</dd>`).join('')}</dl></section>
      <section class="card"><div class="card-head"><h3>توزيع نتيجة الصفقة الواحدة</h3><p>كل لحظات الدخول الممكنة في التاريخ</p></div><div class="figure" dir="ltr">${pnlHist(r)}</div></section>
    </div>`;
  out.appendChild(sec);
}
function fanChart(s,o){
  const W=620,H=270,L=48,R=10,T=12,B=30, n=s.at.length, xs=sc(0,s.N,L,W-R);
  const all=s.fan.p5.concat(s.fan.p95,[0]); if(o.budget>0) all.push(-o.budget);
  const mn=Math.min(...all), mx=Math.max(...all), pad=(mx-mn)*0.06||1, ys=sc(mn-pad,mx+pad,H-B,T);
  let g=yAxis(ys,ticks(mn-pad,mx+pad,5),L,R,W,v=>shortNum(v,1));
  const band=(a,b,c)=>`<path class="${c}" d="M${s.at.map((t,i)=>`${xs(t)},${ys(s.fan[a][i])}`).join('L')}L${s.at.map((t,i)=>[t,i]).reverse().map(([t,i])=>`${xs(t)},${ys(s.fan[b][i])}`).join('L')}Z"/>`;
  g+=band('p95','p5','bandfill')+band('p75','p25','bandfill2');
  s.paths.forEach(p=>{ g+=`<polyline class="ln muted thin" points="${p.map((v,i)=>`${xs(s.at[i])},${ys(v)}`).join(' ')}"/>`; });
  g+=`<line class="ax" x1="${L}" x2="${W-R}" y1="${ys(0)}" y2="${ys(0)}"/>`;
  if(o.budget>0) g+=`<line class="now" x1="${L}" x2="${W-R}" y1="${ys(-o.budget)}" y2="${ys(-o.budget)}"/><text x="${L+4}" y="${ys(-o.budget)-4}" class="lbl ar">الميزانية</text>`;
  g+=`<polyline class="ln zone" points="${s.at.map((t,i)=>`${xs(t)},${ys(s.fan.p50[i])}`).join(' ')}"/>`;
  ticks(0,s.N,5).filter(Number.isInteger).forEach(v=>g+=`<text x="${xs(v)}" y="${H-B+15}" text-anchor="middle">${v}</text>`);
  g+=`<text x="${W-R}" y="${H-3}" text-anchor="end" class="ar">رقم الصفقة</text>`;
  for(let i=0;i<n;i+=Math.max(1,Math.floor(n/25))) g+=`<rect x="${xs(s.at[i])-6}" y="${T}" width="12" height="${H-B-T}" fill="transparent" class="hit" data-tip="${esc(`بعد ${s.at[i]} صفقة\nالوسيط ${signed(s.fan.p50[i],1)}\n50%: ${signed(s.fan.p25[i],1)} … ${signed(s.fan.p75[i],1)}\n90%: ${signed(s.fan.p5[i],1)} … ${signed(s.fan.p95[i],1)}`)}"/>`;
  return svgWrap(W,H,g,'مروحة نتائج الجلسة');
}
function pnlHist(r){
  const h=r.hist, W=380,H=230,L=34,R=8,T=12,B=30, nb=h.counts.length, ym=Math.max(...h.counts)*1.1, ys=sc(0,ym,H-B,T), xw=(W-L-R)/nb, xs=sc(h.lo,h.lo+h.bw*nb,L,W-R);
  let g=yAxis(ys,ticks(0,ym,3).filter(Number.isInteger),L,R,W,v=>shortNum(v,0));
  h.counts.forEach((c,k)=>{ const x0=h.lo+k*h.bw, x=L+k*xw+0.5, y0=ys(0); g+=`<path class="bar hit ${x0+h.bw/2>=0?'up':'down'}" d="${barPath(x,y0,Math.max(1,xw-1),y0-ys(c),1.5)}" data-tip="${esc(`${signed(x0,2)} إلى ${signed(x0+h.bw,2)}\nعدد الصفقات ${fmtInt(c)}`)}"/>`; });
  if(0>h.lo && 0<h.lo+h.bw*nb) g+=`<line class="ref" x1="${xs(0)}" x2="${xs(0)}" y1="${T}" y2="${H-B}"/>`;
  g+=`<line class="now" style="stroke:var(--zone)" x1="${xs(Math.max(h.lo,Math.min(h.lo+h.bw*nb,r.mean)))}" x2="${xs(Math.max(h.lo,Math.min(h.lo+h.bw*nb,r.mean)))}" y1="${T}" y2="${H-B}"/>`;
  ticks(h.lo,h.lo+h.bw*nb,4).forEach(v=>g+=`<text x="${xs(v)}" y="${H-B+14}" text-anchor="middle">${shortNum(v,1)}</text>`);
  g+=`<text x="${W-R}" y="${H-3}" text-anchor="end" class="ar">نقاط · الخط البرتقالي = المتوسط</text>`;
  return svgWrap(W,H,g,'توزيع نتيجة الصفقة');
}
function renderHuntGrid(){
  const st=cur(), A=st&&st.A, o=huntOpts();
  const msg=t=>{ $('evkFig').innerHTML=`<p class="empty">${esc(t)}</p>`; $('pcFig').innerHTML=''; };
  renderCmp(o);
  if(!A) return msg('جارٍ التحليل…'); if(A.insufficient||!A.hunt) return msg('انفجارات قليلة في العينة.');
  const h=A.hunt, rows=h.Ks.map(K=>Object.assign({K},huntAt(A,K,o.cost,o.dir)));
  $('evkSub').textContent=`${prettySym(st.sym)} · ${o.dir==='spike'?'مع الانفجار':'ضد الانفجار'} · تكلفة ${o.cost} · ${h.C} دورة انفجار`;
  const W=560,H=250,L=46,R=12,T=14,B=34, lx=v=>Math.log10(v), xs=sc(lx(h.Ks[0]),lx(h.Ks[h.Ks.length-1]),L,W-R);
  const vals=rows.flatMap(r=>[r.lo,r.hi]).concat([0]).filter(fin), mn=Math.min(...vals), mx=Math.max(...vals), pad=(mx-mn)*0.08||1, ys=sc(mn-pad,mx+pad,H-B,T);
  let g=yAxis(ys,ticks(mn-pad,mx+pad,5),L,R,W,v=>shortNum(v,2));
  g+=`<path class="cifill" d="M${rows.map(r=>`${xs(lx(r.K))},${ys(r.hi)}`).join('L')}L${rows.slice().reverse().map(r=>`${xs(lx(r.K))},${ys(r.lo)}`).join('L')}Z"/>`;
  g+=`<line class="ref" x1="${L}" x2="${W-R}" y1="${ys(0)}" y2="${ys(0)}"/>`;
  g+=`<polyline class="ln zone" points="${rows.map(r=>`${xs(lx(r.K))},${ys(r.ev)}`).join(' ')}"/>`;
  rows.forEach(r=>{ g+=`<circle class="pt ${r.conf?'zone':'muted'} hit" r="4" cx="${xs(lx(r.K))}" cy="${ys(r.ev)}" data-tip="${esc(`K = ${fmtInt(r.K)} تك\nالقيمة المتوقعة ${signed(r.ev,3)} نقطة\nنطاق 95%: ${signed(r.lo,3)} … ${signed(r.hi,3)}\nاحتمال الاصطياد ${pct(r.pc,1)}`)}"/>`; });
  const sel=rows.find(r=>r.K===o.K); if(sel) g+=`<line class="now" style="stroke:var(--ink-2);stroke-dasharray:3 3" x1="${xs(lx(sel.K))}" x2="${xs(lx(sel.K))}" y1="${T}" y2="${H-B}"/>`;
  const KL=h.Ks.filter(K=>[1,3,10,30,100,300,1000,3000].includes(K));
  KL.forEach(K=>{ g+=`<text x="${xs(lx(K))}" y="${H-B+14}" text-anchor="middle">${shortNum(K,0)}</text>`; });
  g+=`<text x="${W-R}" y="${H-5}" text-anchor="end" class="ar">أقصى انتظار K (تك، مقياس لوغاريتمي)</text>`;
  $('evkFig').innerHTML=svgWrap(W,H,g,'القيمة المتوقعة حسب K');
  { const ys2=sc(0,1,H-B,T); let g2=yAxis(ys2,[0,.25,.5,.75,1],L,R,W,v=>Math.round(v*100)+'%');
    g2+=`<polyline class="ln zone" style="stroke-dasharray:5 4" points="${rows.map(r=>`${xs(lx(r.K))},${ys2(r.pt)}`).join(' ')}"/>`;
    g2+=`<polyline class="ln ink" points="${rows.map(r=>`${xs(lx(r.K))},${ys2(r.pc)}`).join(' ')}"/>`;
    rows.forEach(r=>{ g2+=`<circle class="pt ink hit" r="3.5" cx="${xs(lx(r.K))}" cy="${ys2(r.pc)}" data-tip="${esc(`K = ${fmtInt(r.K)}\nفعلي ${pct(r.pc,1)} · بلا ذاكرة ${pct(r.pt,1)}`)}"/>`; });
    KL.forEach(K=>{ g2+=`<text x="${xs(lx(K))}" y="${H-B+14}" text-anchor="middle">${shortNum(K,0)}</text>`; });
    g2+=`<text x="${W-R}" y="${H-5}" text-anchor="end" class="ar">أقصى انتظار K (تك)</text>`;
    $('pcFig').innerHTML=svgWrap(W,H,g2,'احتمال الاصطياد'); }
}
/* ---------------- patient hunter: one long wait instead of many short trades ----------------
   Waiting T = -N ln(1-p) ticks catches a memoryless spike with probability p. The bleed over T is known in advance,
   so the largest multiplier that is not stopped out before T is too. Deriv stops out at 90,80,70,60,50% of the stake
   for its five multiplier steps, lowest step first. The game is fair before commission, so the expected result is minus the commission. */
const fmtWait=t=>t<5400?`${Math.round(t/60)} دقيقة`:`${fmt(t/3600,1)} ساعة`;
function patientPlan(sym,p,stake){
  const N=nominal(sym), st=stores.get(sym), A=st&&st.A, px=st&&st.P.length?st.P[st.P.length-1]:NaN, pc=Costs.pctOf(sym), mult=Costs.multOf(sym);
  // average spike = bleed per tick x N in a fair game; far steadier than averaging the few spikes in the sample
  const J=A&&!A.insufficient&&fin(A.mu)&&fin(px)?Math.abs(A.mu)*N/px:NaN;
  if(!fin(pc)||!mult||!fin(J)) return null;
  const T=Math.ceil(-N*Math.log(1-p)), drop=Math.abs(A.mu)*T/px; let M=0;
  let so=0; mult.forEach((m,i)=>{ if(m*(drop+pc)<.9-.1*i&&m>M){ M=m; so=.9-.1*i; } });
  return {sym,T,M,so,pc,px,J,fee:pc*M*stake,miss:(drop+pc)*M*stake,gain:J*M*stake,share:pc/J,scalp:pc/(J*60/N)};
}
const pwActive=(r,p,stake)=>J.plans.some(q=>!q.stopped&&q.pw&&q.sym===r.sym&&q.pw.p===p&&q.pw.M===r.M&&q.pw.stake===stake);
/* forward-test the patient plan: always in, out at the spike, at time T, or at Deriv's stop-out level */
const pwQueue=new Map(); // requested before the index finished loading: recorded as soon as it is ready
function recordPatient(syms,p=S.pwP,stake=S.pwStake,retry=false){
  if(S.mode!=='live'){ toast('السجل الورقي يعمل على بيانات Deriv الحية فقط، لا على المحاكاة'); return; }
  let added=0, had=0, wait=0;
  for(const sym of syms){
    const st=stores.get(sym), r=patientPlan(sym,p,stake);
    if(!r||!st.A||st.A.insufficient||!st.ready){ wait++; pwQueue.set(sym,{p,stake}); continue; }
    pwQueue.delete(sym); if(!r.M) continue;
    if(pwActive(r,p,stake)){ had++; continue; }
    const now=st.T[st.T.length-1], plan={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),sym,dir:'spike',rule:'always',K:r.T,stop:+((r.so/r.M-r.pc)*r.px).toFixed(5),cost:r.pc*r.px,
      createdAt:now,stopped:false,trades:[],agg:aggOf([]),voids:0,state:null,lastT:now,pw:{p,M:r.M,stake,usd:r.M*stake/r.px}};
    const h=planRun(st,plan,1,st.P.length,null), ha=aggOf(h.trades);
    // expected result is known (minus the commission); past trades only supply the spread and the win rate
    plan.hist={n:ha.n,mean:-plan.cost,sd:ha.n>=20?ha.sd:1.22*r.J*r.px,win:ha.n?ha.wins/ha.n:NaN,from:st.T[0],to:now,theory:true};
    J.plans.unshift(plan); added++;
  }
  if(added){ jSave(); if(S.view==='journal') renderJournal(); }
  if(retry&&!added) return;
  renderPatient();
  toast([added?`بدأ التسجيل الورقي على ${added===1?'مؤشر واحد':added===2?'مؤشرين':cntIdx(added)}. تابعه في «السجل الورقي»`:'',had?`${had} مسجّل من قبل`:'',wait&&!retry?`${cntIdx(wait)} قيد التحميل، يبدأ تسجيلها تلقائياً عند اكتماله`:''].filter(Boolean).join(' · ')||'لا مضاعف يصمد هذه المدة');
}
function renderPatient(){
  const p=S.pwP, stake=S.pwStake, L=S.symbols.map(s=>patientPlan(s,p,stake)).filter(Boolean).sort((a,b)=>a.share-b.share), el=$('pwTable').tBodies[0];
  document.querySelectorAll('#pwSeg button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.p===p)));
  if(!L.length){ el.innerHTML=`<tr><td colspan="9" class="muted">${S.mode==='live'?'بانتظار عمولة Deriv وبيانات المؤشرات…':'تحتاج هذه الخطة إلى عمولة Deriv الحقيقية، وهي متاحة عند الاتصال المباشر فقط.'}</td></tr>`; $('pwSub').textContent=''; return; }
  const usd=(v,sg='')=>`<bdi dir="ltr">${sg}$${fmt(v,2)}</bdi>`;
  el.innerHTML=L.map((r,i)=>`<tr><td>${esc(prettySym(r.sym))}${i?'':' <span class="tagp hot">الأرخص</span>'}</td><td>${fmtWait(r.T)}</td>${r.M?`<td class="n">×${r.M}</td><td class="n pos">${usd(r.gain,'+')}</td><td class="n neg">${usd(r.miss,'−')}</td><td class="n neg">${usd(r.fee,'−')}</td>`:'<td colspan="4" class="muted">لا مضاعف يصمد هذه المدة</td>'}<td class="n">${pct(r.share/p,0)}</td><td class="n muted">${pct(r.scalp,0)}</td><td>${r.M?(pwActive(r,p,stake)?'<span class="tagp pos">يُسجَّل</span>':pwQueue.has(r.sym)?'<span class="tagp">ينتظر التحميل</span>':`<button type="button" class="btn" data-pw="${esc(r.sym)}">سجّل</button>`):''}</td></tr>`).join('');
  $('pwSub').textContent=`رهان ${fmt(stake,2)} دولار · احتمال الاصطياد ${pct(p,0)}`;
}
function renderCmp(o){
  o=o||huntOpts();
  $('cmpSub').textContent=`أقصى انتظار ${fmtInt(o.K)} تك · ${o.dir==='spike'?'مع الانفجار':'ضد الانفجار'} · ${S.realCost&&Costs.known()?'بعد عمولة Deriv الحقيقية لكل مؤشر':`تكلفة ${o.cost} نقطة`}. مرتبة حسب القيمة المتوقعة.`;
  const rows=S.symbols.map(sym=>{ const A=stores.get(sym).A; return {sym,x:A&&!A.insufficient?huntAt(A,o.K,S.realCost&&fin(Costs.pts(sym))?Costs.pts(sym):o.cost,o.dir):null}; });
  rows.sort((a,b)=>(b.x?b.x.ev:-Infinity)-(a.x?a.x.ev:-Infinity));
  $('cmpTable').tBodies[0].innerHTML=rows.map(({sym,x})=>`<tr data-sym="${esc(sym)}" style="cursor:pointer"><td>${esc(prettySym(sym))}</td>${x?`<td class="n">${pct(x.pc,1)}</td><td class="n">${signed(x.win,2)}</td><td class="n">${signed(x.loss,2)}</td><td class="n ${edgeCls(x)}">${signed(x.ev,3)}</td><td class="n">${signed(x.lo,2)} … ${signed(x.hi,2)}</td><td>${edgeTag(x)}</td>`:'<td colspan="6" class="muted">لا بيانات كافية أو الأفق أطول من 3× متوسط الفاصل</td>'}</tr>`).join('');
}

/* ---------------- pattern hunter: every hypothesis × every index, Benjamini-Hochberg ---------------- */
const HYP=[
  {k:'hazard',t:'الانتظار الطويل يقرّب الانفجار',eff:s=>`×${fmt(s.ratio,2)}`,exp:'×1.00'},
  {k:'quick',t:'الانفجار يتبعه انفجار سريع',eff:s=>`${fmtInt(s.obs)} / ${fmt(s.exp,1)}`,exp:'النسبة ×1'},
  {k:'disp',t:'الانفجارات تتجمع في فترات نشاط',eff:s=>`D = ${fmt(s.D,2)}`,exp:'D = 1'},
  {k:'ac',t:'الفاصل الطويل يتبعه فاصل طويل',eff:s=>`r = ${signed(s.r,2)}`,exp:'r = 0'},
  {k:'size',t:'الانفجار الكبير يتبعه انتظار أطول',eff:s=>`r = ${signed(s.r,2)}`,exp:'r = 0'},
  {k:'ks',t:'توزيع الفواصل يختلف عن العشوائي',eff:s=>`D = ${fmt(s.D,3)}`,exp:'هندسي'},
  {k:'pre',t:'للسعر بصمة قبل الانفجار أو بعده',eff:s=>`|z| أقصى ${fmt(s.maxZ,2)}`,exp:'ضمن الصدفة'},
  {k:'sec',t:'ثوانٍ معينة من الدقيقة',eff:s=>`χ² = ${fmt(s.chi,1)}`,exp:`χ² ≈ 5`},
  {k:'digit',t:'آخر رقم في السعر قبل الانفجار',eff:s=>`χ² = ${fmt(s.chi,1)}`,exp:'χ² ≈ 9'},
  {k:'hour',t:'ساعات معينة من اليوم',eff:s=>`χ² = ${fmt(s.chi,1)}`,exp:s=>`χ² ≈ ${s.df}`},
  {k:'model',t:'نموذج المؤشرات الستة يتنبأ',eff:s=>`AUC ${fmt(s.auc,3)}`,exp:'AUC 0.5'}
];
let PAT={m:0,tests:[],map:new Map()}, patVer=0;
function computePatterns(){
  const tests=[];
  for(const sym of S.symbols){ const st=stores.get(sym), A=st&&st.A; if(!A||A.insufficient||!A.seq) continue;
    for(const h of HYP){ const s=A.seq[h.k]; if(s&&fin(s.p)) tests.push({h:h.k,sym,p:s.p,s}); } }
  const m=tests.length, ord=tests.slice().sort((a,b)=>a.p-b.p); let mq=1;
  for(let i=m-1;i>=0;i--){ mq=Math.min(mq,ord[i].p*m/(i+1)); ord[i].q=mq; }
  PAT={m,tests,map:new Map(tests.map(t=>[t.h+'|'+t.sym,t]))}; patVer++;
}
const shortSym=s=>(isBoom(s)?'B':'C')+String(s).replace(/^(BOOM|CRASH)/i,'');
function renderPatterns(){
  const m=PAT.m, raw=PAT.tests.filter(t=>t.p<0.05), bh=PAT.tests.filter(t=>t.q<0.05), nIdx=new Set(PAT.tests.map(t=>t.sym)).size;
  $('pTests').textContent=fmtInt(m); $('pTestsSub').textContent=`${HYP.length} فرضية × ${nIdx} مؤشر`;
  $('pExp').textContent=fmt(m*0.05,1);
  $('pRaw').textContent=fmtInt(raw.length); $('pRawSub').textContent=raw.length<=m*0.05*1.6?'قريب مما تنتجه الصدفة':'أكثر مما تنتجه الصدفة';
  $('pBH').textContent=fmtInt(bh.length); $('pBHSub').textContent=bh.length?bh.slice(0,3).map(t=>`${shortSym(t.sym)}: ${HYP.find(h=>h.k===t.h).t}`).join(' · '):'لا شيء يصمد';
  const syms=S.symbols.filter(s=>PAT.tests.some(t=>t.sym===s));
  const color=p=>{ const v=Math.min(1,-Math.log10(Math.max(p,1e-6))/4); return `color-mix(in srgb,var(--zone) ${Math.round(v*85)}%,var(--surface-2))`; };
  $('heatScale').innerHTML='p:'+[1,0.3,0.1,0.05,0.01,0.001].map(p=>`<span style="display:inline-flex;align-items:center;gap:4px"><i style="background:${color(p)}"></i>${p}</span>`).join('')+'<span style="display:inline-flex;align-items:center;gap:4px;margin-inline-start:8px"><i style="outline:2px solid var(--zone);outline-offset:-2px;background:var(--surface-2)"></i>يصمد بعد التصحيح</span>';
  if(!syms.length){ $('heatWrap').innerHTML='<p class="empty">بانتظار تحليل المؤشرات…</p>'; }
  else $('heatWrap').innerHTML=`<table class="heat"><thead><tr><th class="hyp">الفرضية</th>${syms.map(s=>`<th title="${esc(prettySym(s))}">${esc(shortSym(s))}</th>`).join('')}<th class="hyp" style="min-width:150px">الحكم</th></tr></thead><tbody>${HYP.map(h=>{
    const cells=syms.map(sym=>{ const t=PAT.map.get(h.k+'|'+sym); if(!t) return '<td><span class="c">·</span></td>';
      const tip=`${prettySym(sym)} · ${h.t}\nالمقاس ${h.eff(t.s)} · المتوقع لو عشوائي ${typeof h.exp==='function'?h.exp(t.s):h.exp}\np = ${fmtP(t.p)} · بعد التصحيح q = ${fmtP(t.q)}`;
      return `<td><span class="c hit${t.q<0.05?' q':''}" style="background:${color(t.p)}" data-tip="${esc(tip)}">${t.p<0.001?'***':t.p<0.01?'**':t.p<0.05?'*':''}</span></td>`; }).join('');
    const ts=PAT.tests.filter(t=>t.h===h.k), nb=ts.filter(t=>t.q<0.05).length, nr=ts.filter(t=>t.p<0.05).length;
    const v=nb?`<span class="tagp hot">يصمد في ${nb}</span>`:nr?`<span class="tagp">${nr} دال قبل التصحيح فقط</span>`:'<span class="tagp">لا دليل</span>';
    return `<tr><th class="hyp" scope="row">${esc(h.t)}</th>${cells}<td class="v">${v}</td></tr>`; }).join('')}</tbody></table>`;
  const sy=syncTest(), el=$('syncVerdict');
  if(!sy) el.innerHTML='<div><p>بانتظار مؤشرين على الأقل.</p></div>';
  else verdict(el, sy.p<0.05/ (m+1) && sy.z>0, sy.z>0&&sy.p<0.05/(m+1)?`تتزامن أكثر من الصدفة: ${fmtInt(sy.obs)} مرة مقابل ${fmt(sy.exp,1)} متوقعة`:`لا تزامن يُذكر: ${fmtInt(sy.obs)} تزامن مقابل ${fmt(sy.exp,1)} متوقعة بالصدفة`,
    `فحصنا ${fmtInt(sy.spikes)} انفجاراً في ${cntIdx(sy.idx)}: كم مرة انفجر مؤشر آخر خلال ثانية واحدة منه. z = ${fmt(sy.z,2)}، p = ${fmtP(sy.p)}. ${sy.z>0&&sy.p<0.05/(m+1)?'تحقق على عمق أكبر قبل الاعتماد عليه.':'انفجار مؤشر لا يخبرك بشيء عن انفجار مؤشر آخر.'}`);
}
function syncTest(){
  const L=[]; for(const sym of S.symbols){ const st=stores.get(sym); if(!st||!st.A||st.A.insufficient||st.P.length<2) continue; const t0=st.T[0], t1=st.T[st.T.length-1];
    L.push({sym,set:new Set(st.ev.map(i=>st.T[i])),t0,t1,rate:st.ev.length/Math.max(1,t1-t0)}); }
  if(L.length<2) return null;
  let obs=0, exp=0, n=0;
  for(const a of L) for(const t of a.set){ n++; for(const b of L){ if(b===a||t<b.t0||t>b.t1) continue; exp+=3*b.rate; if(b.set.has(t-1)||b.set.has(t)||b.set.has(t+1)) obs++; } }
  obs/=2; exp/=2; const z=(obs-exp)/Math.sqrt(Math.max(exp,1e-9));
  return {obs,exp,z,p:E.pNorm2(z),idx:L.length,spikes:n};
}

/* ---------------- paper-trading journal: a forward test on ticks that did not exist when the plan was made ---------------- */
const J={plans:[]};
const RULES={always:'باستمرار: صفقة تلو الأخرى',after:'بعد كل انفجار مباشرة',wait:'بعد انتظار طويل'};
function jLoad(){ try{ const o=JSON.parse(localStorage.getItem('bc-journal-v1')||'null'); if(o&&Array.isArray(o.plans)) J.plans=o.plans; }catch(e){} }
function jSave(){ try{ localStorage.setItem('bc-journal-v1',JSON.stringify({plans:J.plans})); }catch(e){} }
function planRun(st,plan,from,to,state){
  const P=st.P,T=st.T,sp=st.sp,dirT=(plan.dir==='spike'?1:-1)*dirOf(st.sym);
  let open=state&&state.open?{ei:from-1-state.open.held,ep:state.open.ep,t0:state.open.t0}:null;
  let last=-1; for(let i=from-1;i>=0&&i>=from-400000;i--){ if(i<from-1 && T[i+1]-T[i]>GAP_S) break; if(sp[i]){ last=i; break; } }
  const trades=[], sig=plan.rule.startsWith('f:')?planMask(st,plan,from,to):null; let voids=0;
  for(let i=from;i<to;i++){
    if(i>0 && T[i]-T[i-1]>GAP_S){ if(open){ voids++; open=null; } last=-1; }
    if(open){
      let why='';
      const runEnd=sp[i] && !(i+1<to && sp[i+1]);
      if(sp[i] && plan.dir==='spike'){ if(runEnd) why='spike'; }
      else if(sp[i] && !(i>0&&sp[i-1]) && plan.stop>0) why='stop';
      if(!why){ const pnl=dirT*(P[i]-open.ep); if(plan.stop>0 && pnl<=-plan.stop) why='stop'; else if(i-open.ei>=plan.K && !(sp[i] && plan.dir==='spike')) why='time'; }
      if(why){ trades.push({t0:open.t0,t1:T[i],pnl:+(dirT*(P[i]-open.ep)-plan.cost).toFixed(5),why,hold:i-open.ei}); open=null; if(sp[i]) last=i; continue; }
    }
    if(sp[i]){ last=i; continue; }
    if(!open){
      const ok = sig ? sig(i) : plan.rule==='always' || (plan.rule==='after' && i>0 && sp[i-1] && T[i]-T[i-1]<=GAP_S) || (plan.rule==='wait' && last>=0 && i-last>=plan.tssThr);
      if(ok) open={ei:i,ep:P[i],t0:T[i]};
    }
  }
  return {trades,voids,open:open?{t0:open.t0,ep:open.ep,held:(to-1)-open.ei}:null,lastT:to>0?T[to-1]:0};
}
/* ---- entry zones in the journal: after every spike each zone gets at most one trade, opened when the price reaches it and closed at the
   first tick beyond its target or stop. Only past ticks are used, so a run can be cut anywhere and resumed from its state. ---- */
const enActive=(sym,k,stake)=>J.plans.some(q=>!q.stopped&&q.en&&q.sym===sym&&q.en.k===k&&q.en.stake===stake);
const enQueue=new Map(), usdPlan=p=>p.pw||p.en, enOpen=p=>p.en&&p.state&&p.state.o?p.state.o.map((o,z)=>o&&{...o,z}).filter(Boolean):[];
function enRun(st,plan,from,to,state){
  const P=st.P,T=st.T,sp=st.sp,s=dirOf(st.sym),{J:Jp,tp,sl}=plan.en, a=[0,.5,1], trades=[]; let voids=0;
  let ref=state?state.ref:null, arm=state?state.arm.slice():[0,0,0], o=state?state.o.map(x=>x&&{...x}):[null,null,null];
  for(let i=from;i<to;i++){
    if(i>0&&T[i]-T[i-1]>GAP_S){ voids+=o.filter(Boolean).length; o=[null,null,null]; ref=null; arm=[0,0,0]; }
    for(let z=0;z<3;z++) if(o[z]){ o[z].held++; const g=s*(P[i]-o[z].ep), why=g>=tp*Jp?'target':g<=-sl*Jp?'stop':''; if(why){ trades.push({t0:o[z].t0,t1:T[i],pnl:+(g-plan.cost).toFixed(5),why,hold:o[z].held,z}); o[z]=null; } }
    if(sp[i]){ ref=P[i]; arm=[1,1,1]; continue; }
    if(ref===null) continue; const dep=s*(ref-P[i])/Jp;
    for(let z=0;z<3;z++) if(arm[z]&&dep>=a[z]){ arm[z]=0; if(!o[z]) o[z]={ep:P[i],t0:T[i],held:0}; }
  }
  return {trades,voids,state:{ref,arm,o},lastT:to>0?T[to-1]:0};
}
function recordZones(syms,e=entProfile(),stake=S.pwStake,retry=false){
  if(S.mode!=='live'){ toast('السجل الورقي يعمل على بيانات Deriv الحية فقط، لا على المحاكاة'); return; }
  let added=0, had=0, wait=0, none=0;
  for(const sym of syms){
    if(enActive(sym,e.k,stake)){ enQueue.delete(sym+e.k); had++; continue; }
    const st=stores.get(sym), q=st&&st.ready&&st.A&&!st.A.insufficient&&fin(Costs.pctOf(sym))?entPlan(st,e,stake):null;
    if(!q){ wait++; enQueue.set(sym+e.k,{sym,e,stake}); continue; }
    enQueue.delete(sym+e.k); if(!q.M){ none++; continue; }
    const now=st.T[st.T.length-1], plan={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),sym,dir:'spike',rule:'zones',K:0,stop:0,cost:q.pc*q.px,createdAt:now,stopped:false,trades:[],agg:aggOf([]),voids:0,lastT:now,
      en:{k:e.k,tp:e.tp,sl:e.sl,win:e.win,J:q.J,M:q.M,stake,usd:q.usd},state:{ref:q.p0,arm:EZONES.slice(0,3).map(z=>q.dep<z[1]?1:0),o:[null,null,null]}};
    plan.hist={n:0,mean:-plan.cost,sd:e.sd*q.J,win:e.win,perDay:86400/nominal(sym)*e.rate,from:now,to:now,theory:true};
    J.plans.unshift(plan); added++;
  }
  if(added){ jSave(); if(S.view==='journal') renderJournal(); }
  if(S.view==='analysis') renderEntry();
  if(retry&&!added) return;
  toast([added?`بدأ تسجيل المناطق على ${added===1?'مؤشر واحد':added===2?'مؤشرين':cntIdx(added)}. تابعها في «السجل الورقي»`:'',had?`${had} مسجّل من قبل`:'',wait&&!retry?`${cntIdx(wait)} قيد التحميل، يبدأ تسجيلها تلقائياً عند اكتماله`:'',none?`${none} بلا مضاعف مناسب`:''].filter(Boolean).join(' · '));
}
/* does the zone matter? all recorded indices together, by plan and zone */
function renderZoneSum(){
  const L=J.plans.filter(p=>p.en), el=$('jZones'); el.hidden=!L.length; if(!L.length) return;
  let h=''; for(const e of ENTRY){ const Q=L.filter(p=>p.en.k===e.k); if(!Q.length) continue; const tot={n:0,w:0,u:0};
    const row=(t,x,b)=>`<tr${b?' class="tot"':''}><td>${t}</td><td class="n">${fmtInt(x.n)}</td><td class="n">${pct(x.n?x.w/x.n:NaN,0)}</td><td class="n">${pct(e.win,0)}</td><td class="n ${x.u<0?'neg':x.u>0?'pos':''}">${x.n?usdS(x.u,1):'—'}</td></tr>`;
    h+=[0,1,2].map(z=>{ const x={n:0,w:0,u:0}; for(const p of Q){ const q=(p.agg.z||[])[z]; if(q){ x.n+=q.n; x.w+=q.w; x.u+=q.s*p.en.usd; } } tot.n+=x.n; tot.w+=x.w; tot.u+=x.u; return row(`${e.t} · دخول ${z+1}`,x); }).join('')+row(`<b>${e.t} · المجموع</b> <span class="muted small">${Q.length===1?'مؤشر واحد':Q.length===2?'مؤشران':cntIdx(Q.length)}</span>`,tot,true); }
  $('jzTable').tBodies[0].innerHTML=h;
}
function aggOf(trades){ let n=0,s=0,s2=0,w=0,hits=0; for(const t of trades){ n++; if(t.why==='spike') hits++; s+=t.pnl; s2+=t.pnl*t.pnl; if(t.pnl>0) w++; } const mean=n?s/n:NaN; return {n,sum:s,sum2:s2,wins:w,hits,mean,sd:n>1?Math.sqrt(Math.max(0,(s2-n*mean*mean)/(n-1))):NaN}; }
function addPlan(){
  if(S.mode!=='live'){ toast('السجل الورقي يعمل على بيانات Deriv الحية فقط، لا على المحاكاة'); return; }
  const sym=$('jSym').value, st=stores.get(sym);
  if(!st||!st.A||st.A.insufficient||!st.ready){ toast('انتظر حتى يكتمل تحميل المؤشر وتحليله'); return; }
  const plan={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),sym,dir:$('jDir').value,rule:$('jRule').value,K:+$('jK').value||100,
    stop:Math.max(0,+$('jStop').value||0),cost:Math.max(0,+$('jCost').value||0),waitPct:Math.min(99,Math.max(50,+$('jWait').value||80)),createdAt:st.T[st.T.length-1],stopped:false,trades:[],agg:aggOf([]),voids:0,state:null,lastT:st.T[st.T.length-1]};
  if(plan.rule==='wait') plan.tssThr=Math.round(E.quant(Float64Array.from(st.A.interval.sorted),plan.waitPct/100));
  const h=planRun(st,plan,1,st.P.length,null), ha=aggOf(h.trades);
  plan.hist={n:ha.n,mean:ha.mean,sd:ha.sd,win:ha.n?ha.wins/ha.n:NaN,from:st.T[0],to:plan.createdAt};
  J.plans.unshift(plan); jSave(); renderJournal(); toast('بدأ التسجيل. النتائج تُحسب على التكات القادمة فقط.');
}
function stepJournal(){
  if(S.mode!=='live') return; let changed=false;
  for(const plan of J.plans){
    if(plan.stopped) continue; const st=stores.get(plan.sym); if(!st||!st.loaded||!st.ready||!st.A||st.hole) continue;
    const n=st.T.length; if(!n||st.T[n-1]<=plan.lastT) continue;
    let from=lowerBound(st.T,plan.lastT+1), state=plan.state;
    if(from===0 && st.T[0]>plan.lastT+GAP_S){ state=null; plan.voids+=plan.en?enOpen(plan).length:plan.state&&plan.state.open?1:0; } // ticks were lost for longer than the API keeps
    const r=(plan.en?enRun:planRun)(st,plan,Math.max(1,from),n,state);
    if(plan.en) for(const t of r.trades){ const z=(plan.agg.z=plan.agg.z||[0,1,2].map(()=>({n:0,w:0,s:0})))[t.z]; z.n++; if(t.pnl>0) z.w++; z.s+=t.pnl; }
    if(r.trades.length){ plan.trades=plan.trades.concat(r.trades); const a=plan.agg; r.trades.forEach(t=>{ a.n++; if(t.why==='spike') a.hits=(a.hits||0)+1; if(t.why==='stop') a.stops=(a.stops||0)+1; a.sum+=t.pnl; a.sum2+=t.pnl*t.pnl; if(t.pnl>0) a.wins++; }); a.mean=a.sum/a.n; a.sd=a.n>1?Math.sqrt(Math.max(0,(a.sum2-a.n*a.mean*a.mean)/(a.n-1))):NaN;
      const cap=plan.en?1500:3000; if(plan.trades.length>cap){ const cut=plan.trades.length-cap; plan.cumBefore=(plan.cumBefore||0)+plan.trades.slice(0,cut).reduce((x,t)=>x+t.pnl,0); plan.trades=plan.trades.slice(cut); } }
    plan.voids+=r.voids; plan.state=plan.en?r.state:{open:r.open}; plan.lastT=r.lastT; changed=true;
  }
  if(changed){ jSave(); if(S.view==='journal') renderJournal(); }
}
setInterval(stepJournal,4000);
setInterval(()=>{ if(S.mode==='live') for(const [sym,o] of [...pwQueue]) recordPatient([sym],o.p,o.stake,true); },4000);
setInterval(()=>{ if(S.mode==='live') for(const o of [...enQueue.values()]) recordZones([o.sym],o.e,o.stake,true); },4000);
const usdS=(v,sg)=>fin(v)?`\u2066${v<0?'−\u2060':sg?'+\u2060':''}$${fmt(Math.abs(v),2)}\u2069`:'—';
function jVerdict(p){
  const a=p.agg, h=p.hist;
  if(p.en){
    const f=p.en.usd, need=Math.ceil((2*h.sd/p.cost)**2), z=(a.mean-h.mean)/(h.sd/Math.sqrt(a.n)), days=need/h.perDay;
    const tail=`لتمييز خسارة العمولة عن الحظ تحتاج نحو ${fmtInt(need)} صفقة${fin(days)?` (${fmt(days,days<10?1:0)} يوم تسجيل متواصل)`:''}. الربح قبل ذلك قد يكون حظاً.`;
    if(a.n<30||!fin(z)) return {cls:'none',t:`يجمع الصفقات: ${a.n} من 30 قبل أول حكم`,b:`الموعود: نجاح ${pct(p.en.win,0)} من الصفقات، وخسارة ${usdS(p.cost*f)} للصفقة في المتوسط. ${tail}`};
    const cmp=`نجاح ${pct(a.wins/a.n,0)} مقابل ${pct(p.en.win,0)}، و${usdS(a.mean*f,1)} للصفقة مقابل ${usdS(h.mean*f,1)}`, b=`z = ${fmt(z,2)} على ${fmtInt(a.n)} صفقة، بعد احتساب تداخل صفقات المناطق. ${tail}`;
    return z<=-2?{cls:'neg',t:`أسوأ من الحساب: ${cmp}`,b}:z>=2?{cls:'edge',t:`أفضل من الحساب: ${cmp}`,b}:{cls:'none',t:`مطابق للحساب: ${cmp}`,b};
  }
  if(p.pw){
    const f=p.pw.usd, need=Math.ceil((2*h.sd/p.cost)**2), z=(a.mean-h.mean)/(a.sd/Math.sqrt(a.n)), days=need*(nominal(p.sym)*p.pw.p)/86400;
    const tail=`لتمييز خسارة العمولة عن الحظ تحتاج نحو ${fmtInt(need)} صفقة (${fmt(days,days<10?1:0)} يوم تسجيل متواصل). الربح قبل ذلك قد يكون حظاً.`;
    if(a.n<15||!fin(z)) return {cls:'none',t:`يجمع الصفقات: ${a.n} حتى الآن`,b:`الموعود: اصطياد الانفجار في ${pct(p.pw.p,0)} من الصفقات، وخسارة ${usdS(p.cost*f)} للصفقة في المتوسط. ${tail}`};
    const cmp=`${usdS(a.mean*f,1)} للصفقة مقابل ${usdS(h.mean*f,1)} متوقعة`;
    if(z<=-2) return {cls:'neg',t:`أسوأ من الحساب: ${cmp}`,b:`z = ${fmt(z,2)} على ${fmtInt(a.n)} صفقة. ${tail}`};
    if(z>=2) return {cls:'edge',t:`أفضل من الحساب: ${cmp}`,b:`z = ${fmt(z,2)} على ${fmtInt(a.n)} صفقة. ${tail}`};
    return {cls:'none',t:`مطابق للحساب: ${cmp}`,b:`z = ${fmt(z,2)} على ${fmtInt(a.n)} صفقة. ${tail}`};
  }
  if(a.n<15) return {cls:'none',t:`يجمع الصفقات: ${a.n} حتى الآن`,b:`يحتاج 15 صفقة على الأقل قبل أي حكم، والأفضل 50 أو أكثر. التاريخ توقّع ${signed(h.mean,3)} نقطة للصفقة.`};
  const se=Math.sqrt((a.sd*a.sd)/a.n+(h.n>1?(h.sd*h.sd)/h.n:0)), z=(a.mean-h.mean)/se, z0=a.mean/(a.sd/Math.sqrt(a.n));
  const vs0=fin(z0)?(Math.abs(z0)>=2?(z0>0?'والربح الفعلي فوق الصفر بدلالة إحصائية':'والخسارة الفعلية دون الصفر بدلالة إحصائية'):'والنتيجة الفعلية لا تختلف عن الصفر بعد'):'';
  if(!fin(z)) return {cls:'none',t:'لا يمكن المقارنة بعد',b:''};
  if(z<=-2) return {cls:'neg',t:`المستقبل أسوأ من التاريخ: ${signed(a.mean,3)} مقابل ${signed(h.mean,3)} للصفقة`,b:`z = ${fmt(z,2)}. ما قاله التاريخ عن هذه الخطة لم يصمد على ${a.n} صفقة جديدة، ${vs0}.`};
  if(z>=2) return {cls:'edge',t:`المستقبل أفضل من التاريخ: ${signed(a.mean,3)} مقابل ${signed(h.mean,3)} للصفقة`,b:`z = ${fmt(z,2)} على ${a.n} صفقة، ${vs0}. الحظ الجيد أيضاً يبدو هكذا؛ استمر في التسجيل.`};
  return {cls:'none',t:`المستقبل يطابق التاريخ: ${signed(a.mean,3)} مقابل ${signed(h.mean,3)} للصفقة`,b:`z = ${fmt(z,2)} على ${a.n} صفقة جديدة، ${vs0}.`};
}
function jChart(p){
  const tr=p.trades; if(tr.length<2) return '<p class="empty">يظهر المنحنى بعد صفقتين.</p>';
  const W=1100,H=230,L=46,R=10,T=10,B=26, f=usdPlan(p)?usdPlan(p).usd:1, base=(p.cumBefore||0)*f, off=p.agg.n-tr.length, cum=[base]; tr.forEach(t=>cum.push(cum[cum.length-1]+t.pnl*f));
  const n=cum.length-1, h=p.hist, exp=k=>base+h.mean*f*k, band=k=>2*(h.sd||0)*f*Math.sqrt(k);
  const vals=cum.concat([exp(n)+band(n),exp(n)-band(n),0]), mn=Math.min(...vals), mx=Math.max(...vals), pad=(mx-mn)*0.06||1, xs=sc(0,n,L,W-R), ys=sc(mn-pad,mx+pad,H-B,T);
  let g=yAxis(ys,ticks(mn-pad,mx+pad,4),L,R,W,v=>shortNum(v,1));
  const steps=Math.min(n,120), ks=Array.from({length:steps+1},(_,i)=>Math.round(i*n/steps));
  g+=`<path class="bandfill" d="M${ks.map(k=>`${xs(k)},${ys(exp(k)+band(k))}`).join('L')}L${ks.slice().reverse().map(k=>`${xs(k)},${ys(exp(k)-band(k))}`).join('L')}Z"/>`;
  g+=`<line class="ax" x1="${L}" x2="${W-R}" y1="${ys(0)}" y2="${ys(0)}"/>`;
  g+=`<polyline class="ln muted" style="stroke-dasharray:5 4" points="${xs(0)},${ys(exp(0))} ${xs(n)},${ys(exp(n))}"/>`;
  g+=`<polyline class="ln zone" points="${cum.map((v,k)=>`${xs(k)},${ys(v)}`).join(' ')}"/>`;
  [0,Math.floor(n/2),n].forEach(k=>g+=`<text x="${xs(k)}" y="${H-B+14}" text-anchor="middle">${k+off}</text>`);
  for(let k=1;k<=n;k+=Math.max(1,Math.floor(n/40))) g+=`<rect x="${xs(k)-5}" y="${T}" width="10" height="${H-B-T}" fill="transparent" class="hit" data-tip="${esc(`الصفقة ${k+off} · ${hhmmss(tr[k-1].t1)}\nنتيجتها ${signed(tr[k-1].pnl*f,usdPlan(p)?2:3)}${usdPlan(p)?' دولار':''} (${p.en?`دخول ${tr[k-1].z+1}، `:''}${{spike:'انفجار',target:'هدف',stop:p.pw?'تصفية':'وقف',time:'انتهاء المدة'}[tr[k-1].why]})\nالتراكمي ${signed(cum[k],2)} · المتوقع ${signed(exp(k),2)}`)}"/>`;
  return svgWrap(W,H,g,'الربح التراكمي مقابل المتوقع');
}
function renderJournal(){
  const live=S.mode==='live';
  $('jDemoNote').hidden=live; $('jAdd').disabled=!live;
  $('jEmpty').hidden=J.plans.length>0; renderZoneSum();
  const list=$('jList'); list.querySelectorAll('[data-plan]').forEach(n=>n.remove());
  for(const p of J.plans){
    const v=jVerdict(p), a=p.agg, h=p.hist, st=stores.get(p.sym), o=p.state&&p.state.open;
    let openVal='—', openSub=p.stopped?'الخطة متوقفة':EXCLUDED.test(p.sym)?'توقفت: حُذف المؤشر من الموقع':'لا صفقة مفتوحة';
    if(!p.stopped && o && st && st.P.length){ const dirT=(p.dir==='spike'?1:-1)*dirOf(p.sym); const g=dirT*(st.P[st.P.length-1]-o.ep); openVal=p.pw?usdS((g-p.cost)*p.pw.usd,1):signed(g,2); openSub=`مفتوحة منذ ${fmtInt(o.held)} تك (ربح عائم)`; }
    if(!p.stopped&&p.en&&st&&st.P.length){ const O=enOpen(p); if(O.length){ openVal=usdS(O.reduce((x,q)=>x+(dirOf(p.sym)*(st.P[st.P.length-1]-q.ep)-p.cost)*p.en.usd,0),1); openSub=`مفتوحة: ${O.map(q=>`دخول ${q.z+1}`).join('، ')} (ربح عائم)`; } }
    const sec=document.createElement('section'); sec.className='card'; sec.dataset.plan=p.id;
    const k=[['صفقات منذ البدء',`${fmtInt(a.n)}${p.voids?` · ${p.voids} أُلغيت لفجوة`:''}`],['الربح التراكمي',signed(a.sum+(0),2)],['متوسط الصفقة: فعلي · متوقع',`${signed(a.mean,3)} · ${signed(h.mean,3)}`],['نسبة الربح: فعلي · متوقع',`${pct(a.n?a.wins/a.n:NaN,0)} · ${pct(h.win,0)}`],['الصفقة الحالية',openVal,openSub]];
    if(p.pw) k.splice(0,4,['صفقات منذ البدء',`${fmtInt(a.n)}`,p.voids?`${p.voids} أُلغيت لفجوة`:''],['اصطاد الانفجار: فعلي · موعود',`${pct(a.n?(a.hits||0)/a.n:NaN,0)} · ${pct(p.pw.p,0)}`,`تصفيات: ${a.stops||0}`],['الرصيد التراكمي',usdS(a.sum*p.pw.usd,1)],['متوسط الصفقة: فعلي · متوقع',`${usdS(a.mean*p.pw.usd,1)} · ${usdS(h.mean*p.pw.usd,1)}`]);
    if(p.en) k.splice(0,5,['صفقات منذ البدء',`${fmtInt(a.n)}`,p.voids?`${p.voids} أُلغيت لفجوة`:''],['النجاح: فعلي · موعود',`${pct(a.n?a.wins/a.n:NaN,0)} · ${pct(p.en.win,0)}`,(a.z||[]).some(q=>q.n)?a.z.map((q,z)=>`دخول ${z+1}: ${q.w} من ${q.n}`).join(' · '):''],['الرصيد التراكمي',usdS(a.sum*p.en.usd,1)],['متوسط الصفقة: فعلي · متوقع',`${usdS(a.mean*p.en.usd,1)} · ${usdS(h.mean*p.en.usd,1)}`],['الصفقات الحالية',openVal,openSub]);
    const head=p.en?`${esc(prettySym(p.sym))} · مناطق الدخول · ${ENTRY.find(e=>e.k===p.en.k).t} · ×${p.en.M} · رهان ${usdS(p.en.stake)} لكل صفقة`:p.pw?`${esc(prettySym(p.sym))} · الصياد الصبور ${pct(p.pw.p,0)} · ×${p.pw.M} · رهان ${usdS(p.pw.stake)} · انتظار حتى ${fmtWait(p.K)}`:'';
    sec.innerHTML=`<div class="card-head"><h3>${head||`${esc(prettySym(p.sym))} · ${p.dir==='spike'?'مع الانفجار':'ضد الانفجار'} · ${esc(ruleName(p))}${p.rule==='wait'?` (≥ ${fmtInt(p.tssThr)} تك، ${p.waitPct}%)`:''} · K ${fmtInt(p.K)}${p.stop>0?` · وقف ${p.stop}`:''} · تكلفة ${fmt(p.cost,p.cost?3:0)}`}</h3>
      <div class="toolbar"><span class="muted small">بدأت ${ago(p.createdAt)} · ${usdPlan(p)?'المتوقع: خسارة العمولة':`التوقع من ${fmtInt(h.n)} صفقة تاريخية`}</span>${p.stopped?'':`<button type="button" class="btn" data-act="stop">إيقاف</button>`}<button type="button" class="btn" data-act="csv">CSV</button><button type="button" class="btn" data-act="del">حذف</button></div></div>
      <div class="verdict" data-v="${v.cls}">${v.cls==='edge'?ICON_EDGE:ICON_OK}<div><b>${esc(v.t)}</b><p>${esc(v.b)}</p></div></div>
      <section class="kpis">${k.map(x=>`<div class="kpi"><span class="lab">${esc(x[0])}</span><span class="val" style="font-size:1rem">${esc(x[1])}</span>${x[2]?`<span class="sub">${esc(x[2])}</span>`:''}</div>`).join('')}</section>
      <div class="figure scroll" dir="ltr">${jChart(p)}</div>
      <div class="legend"><span><i class="sw line" style="background:var(--zone)"></i>الربح التراكمي الفعلي</span><span><i class="sw dash" style="border-color:var(--muted)"></i>${usdPlan(p)?'المتوقع (العمولة)':'ما توقعه التاريخ'}</span><span><i class="sw" style="background:color-mix(in srgb,var(--band) 22%,transparent)"></i>نطاق ±2σ حول التوقع</span></div>`;
    list.appendChild(sec);
  }
}
function jAct(e){
  const b=e.target.closest('[data-plan] [data-act]'); if(!b) return false; const id=b.closest('[data-plan]').dataset.plan, i=J.plans.findIndex(p=>p.id===id); if(i<0) return true; const p=J.plans[i];
  if(b.dataset.act==='stop'){ p.stopped=true; }
  else if(b.dataset.act==='del'){ if(!confirm('حذف هذه الخطة وكل صفقاتها؟')) return true; J.plans.splice(i,1); }
  else if(b.dataset.act==='csv'){ const lines=['entry_utc,exit_utc,pnl,exit_reason,hold_ticks'+(usdPlan(p)?',pnl_usd':'')+(p.en?',zone':'')]; p.trades.forEach(t=>lines.push([new Date(t.t0*1000).toISOString(),new Date(t.t1*1000).toISOString(),t.pnl,t.why,t.hold].concat(usdPlan(p)?[(t.pnl*usdPlan(p).usd).toFixed(3)]:[],p.en?[t.z+1]:[]).join(','))); saveFile(`paper-${p.sym}-${p.id}.csv`,lines.join('\n')); return true; }
  jSave(); renderJournal(); return true;
}

/* ---------------- real commission: Deriv quotes it publicly for Multiplier contracts, as a fixed share of exposure ---------------- */
const Costs=(()=>{
  let map={}, busy=false; try{ map=JSON.parse(localStorage.getItem('bc-cost-v1')||'{}')||{}; }catch(e){}
  const fresh=c=>c&&Date.now()-c.t<864e5;
  async function load(){
    if(busy||S.mode!=='live') return; busy=true; const ws=Live.ws;
    for(const sym of S.symbols){ if(fresh(map[sym])) continue; if(Live.ws!==ws||S.mode!=='live') break;
      try{ const c=await wsSend({contracts_for:sym}), m=((c.contracts_for||{}).available||[]).find(x=>x.contract_type==='MULTUP');
        if(!m){ map[sym]={none:true,t:Date.now()}; }
        else { const mu=m.multiplier_range[0], r=(await wsSend({proposal:1,amount:100,basis:'stake',contract_type:'MULTUP',currency:'USD',underlying_symbol:sym,multiplier:mu})).proposal; if(r&&r.commission>=0) map[sym]={pct:r.commission/(100*mu),mult:m.multiplier_range,t:Date.now()}; }
        try{ localStorage.setItem('bc-cost-v1',JSON.stringify(map)); }catch(e){}
        markScan(sym); }catch(e){ if(e&&/RateLimit/i.test(e.code||'')) await sleep(20000); }
      await sleep(1300); }
    busy=false; fillCosts(); refreshStats(); if(S.view==='hunt'){ dirty.cmp=true; schedule(); } if(Deep.res&&S.view==='deep') renderDeep();
  }
  const pts=sym=>{ const c=map[sym], st=stores.get(sym); return S.mode==='live'&&c&&c.pct>=0&&st&&st.P.length?c.pct*st.P[st.P.length-1]:NaN; };
  const pctOf=sym=>S.mode==='live'&&map[sym]&&map[sym].pct>=0?map[sym].pct:NaN, multOf=sym=>S.mode==='live'&&map[sym]&&map[sym].mult||null;
  return {load,pts,pctOf,multOf,none:sym=>!!(map[sym]&&map[sym].none),known:()=>S.symbols.filter(s=>fin(pts(s))).length};
})();
/* cost used on the board: the real commission where Deriv offers a contract, otherwise the manual figure */
function costOf(sym){ if(S.realCost){ const c=Costs.pts(sym); if(fin(c)) return c; } return S.cost; }
function fillCosts(){ if(!S.realCost) return; const a=Costs.pts($('huntSym').value||S.symbol), b=Costs.pts($('jSym').value||S.symbol); if(fin(a)) $('huntCost').value=a.toFixed(3); if(fin(b)) $('jCost').value=b.toFixed(3); }

/* ---------------- deep engine: its own worker pool, results compared with shuffled markets ---------------- */
const DE=BCDeep(E);
const Deep={running:false,res:null,cost:'real',list:'top',log:[],waiting:false};
try{ Deep.log=JSON.parse(localStorage.getItem('bc-deeplog-v1')||'[]')||[]; }catch(e){}
function deepPool(size,jobs,onProg){
  const url=URL.createObjectURL(new Blob([BCEngine.toString()+'\n'+BCDeep.toString()+'\n('+BCDeepWorker.toString()+')();'],{type:'text/javascript'}));
  return new Promise((res,rej)=>{ const out=new Array(jobs.length), ws=[]; let next=0, left=jobs.length, dead=false;
    const end=err=>{ if(dead) return; dead=true; ws.forEach(w=>w.terminate()); URL.revokeObjectURL(url); err?rej(err):res(out); };
    const feed=w=>{ if(next>=jobs.length) return; const id=next++, j=jobs[id].make(); w.postMessage({id,type:jobs[id].type,payload:j.payload},j.transfer); };
    for(let k=0;k<Math.min(size,jobs.length);k++){ let w; try{ w=new Worker(url); }catch(e){ return end(e); } ws.push(w);
      w.onerror=e=>{ e.preventDefault&&e.preventDefault(); end(new Error(e.message||'worker')); };
      w.onmessage=e=>{ const d=e.data; if(d.prog!==undefined){ onProg(d.id,d.prog); return; } if(!d.ok) return end(new Error(d.error)); out[d.id]=d.result; if(--left===0) end(); else feed(w); };
      feed(w); } });
}
const deepReady=force=>S.symbols.map(s=>stores.get(s)).filter(st=>st&&st.loaded&&!st.error&&(force||S.mode==='demo'||st.ready)&&st.A&&!st.A.insufficient);
async function runDeep(auto){
  if(Deep.running) return; const sts=deepReady(Deep.forced), miss=S.symbols.filter(s=>{ const st=stores.get(s); return st&&!st.error; }).length-sts.length;
  if(sts.length<2||(miss>0&&!Deep.forced)){ Deep.waiting=true; $('dState').textContent=`بانتظار اكتمال التاريخ: ${sts.length} من ${cntIdx(sts.length+miss)}. يبدأ البحث وحده عند الاكتمال، أو اضغط الزر للبدء بالمتاح الآن.`; return; }
  Deep.waiting=false; Deep.forced=false; Deep.waitT=undefined; Deep.running=true; $('dRun').disabled=true; $('dProg').hidden=false; $('dBar').style.width='0%';
  const cap=innerWidth<700?86400:400000, sh=+$('dSh').value, mode=S.mode, t0=Date.now();
  const pack=(st,lim)=>{ const a=Math.max(0,st.P.length-lim), P=stitched(st.P.slice(a),st.T.slice(a)), T=Float64Array.from(st.T.slice(a)); return {sym:st.sym,s:dirOf(st.sym),N:nominal(st.sym),sens:S.sens,dec:st.dec,P,T}; };
  const jobs=[{type:'research',make:()=>{ const list=sts.map(st=>pack(st,Math.min(cap,200000))); return {payload:{list,opts:{}},transfer:list.flatMap(q=>[q.P.buffer,q.T.buffer])}; }}]
    .concat(sts.map((st,i)=>({type:'factory',make:()=>{ const q=pack(st,cap); q.seed=1000+i*97; return {payload:{q,opts:{shuffles:sh}},transfer:[q.P.buffer,q.T.buffer]}; }})));
  let fa=0, units=0; const tot=sts.length*(sh+1), stage={features:'يبني 50 عاملاً لكل تك مختار',factors:'يختبر كل عامل وحده',model:'يدرّب النموذج ويختبره على المستقبل',power:'يزرع إشارات مخفية ليقيس حساسيته',done:'انتهى الذكاء الاصطناعي'}; let st1='features';
  const size=Math.max(1,Math.min(4,(navigator.hardwareConcurrency||2)-1));
  try{
    const out=await deepPool(size,jobs,(id,p)=>{ if(id===0){ fa=p.f; st1=p.t; } else units++; $('dBar').style.width=(100*(0.35*fa+0.65*units/tot)).toFixed(1)+'%'; $('dState').textContent=`${stage[st1]||''} · المصنع اختبر ${fmtInt(units*DE.NPLAN)} خطة`; });
    if(mode!==S.mode) throw new Error('mode');
    Deep.res={ai:out[0],fac:out.slice(1).filter(r=>!r.insufficient),sh,at:Date.now(),ms:Date.now()-t0,demo:mode==='demo'}; Deep.comb={};
    const c=deepComb(deepCostMode()), a=Deep.res.ai;
    if(!Deep.res.demo&&a.main){ Deep.log.unshift({t:Date.now(),ticks:a.ticks,pos:a.pos,auc:a.main.auc,z:a.main.z,p:c.p}); Deep.log=Deep.log.slice(0,60); try{ localStorage.setItem('bc-deeplog-v1',JSON.stringify(Deep.log)); }catch(e){} }
    $('dState').textContent=`انتهى خلال ${fmtInt(Deep.res.ms/1000)} ث على ${size} أنوية · ${hhmmss(Date.now()/1000)}`;
    if(auto&&!Deep.res.demo&&a.main&&a.main.z>=3.5){ alertLog.unshift({t:Date.now(),sym:S.symbol,kind:'hot',text:`المحرك العميق وجد إشارة: AUC ${fmt(a.main.auc,3)}، z ${fmt(a.main.z,1)}`}); unread++; $('alertBadge').textContent=String(unread); $('alertBadge').hidden=false; toast('المحرك العميق وجد إشارة قبل الانفجار. افتح «المحرك العميق».'); if(S.alerts.sound) beep('hot'); }
    if(S.view==='deep') renderDeep();
  }catch(e){ console.warn('deep',e); $('dState').textContent='تعذّر البحث العميق في هذا المتصفح أو تغيّر الاتصال أثناءه. أعد المحاولة.'; }
  Deep.running=false; $('dRun').disabled=false; $('dRun').textContent='أعد البحث'; $('dProg').hidden=true;
}
setInterval(()=>{ if(Deep.running) return; if(Deep.waiting){ if(Deep.waitT===undefined) Deep.waitT=Date.now(); if(Date.now()-Deep.waitT>240000) Deep.forced=true; runDeep(); } else if(S.deepAuto&&S.mode==='live'&&Deep.res&&Date.now()-Deep.res.at>36e5) runDeep(true); },4000);
const deepCostMode=()=>Deep.cost==='real'&&!(Deep.res&&Deep.res.demo)&&Costs.known()>0?'real':'zero';
function deepComb(m){ const key=m+(m==='real'?Costs.known():''); if(!Deep.comb[key]) Deep.comb[key]=DE.combine(Deep.res.fac,m==='real'?s=>{ const c=Costs.pts(s); return fin(c)?c:null; }:()=>0,30); return Deep.comb[key]; }
function planText(id,f){ const q=DE.planOf(id), stop=DE.SM[q.stop]*f.med; return `${q.dir==='spike'?'مع الانفجار':'ضد الانفجار'} · ${DE.RULE[q.r].name} · حتى ${fmtInt(DE.Kof(f.mean,q.k))} تك${stop?` · وقف ${fmt(stop,2)}`:''}`; }
function renderDeep(){
  const R=Deep.res; $('dEmpty').hidden=!!R; $('dOut').hidden=!R; if(!R) return;
  const a=R.ai, m=a.main, mode=deepCostMode(), c=deepComb(mode), c0=deepComb('zero'), avg=k=>c.sh.reduce((x,s)=>x+s[k],0)/Math.max(1,c.sh.length);
  const aiHit=!!(m&&m.z>=Z_CONF), facHit=c.p<=0.05&&c.real.sig12>0, seen=a.power?a.power.filter(p=>p.found).sort((x,y)=>x.boost-y.boost)[0]:null, tested=R.fac.length*DE.NPLAN*(R.sh+1);
  // headline
  verdict($('dVerdict'),aiHit||facHit,
    aiHit&&facHit?'إشارة وخطة تتجاوزان الحظ معاً: سجّل أقوى الخطط في السجل الورقي قبل أي مال':aiHit?'النموذج يتوقع الانفجار أفضل من الصدفة، لكن لا خطة تحوّل ذلك إلى ربح بعد':facHit?'خطة واحدة على الأقل تتجاوز أفضل ما يصنعه الحظ':'لا إشارة تسبق الانفجار، ولا خطة تتجاوز الحظ',
    `${R.demo?'بيانات محاكاة، للعرض فقط. ':''}بحث المحرك في ${fmtInt(a.ticks||0)} تك و${fmtInt(a.pos||0)} انفجاراً، وأجرى ${fmtInt(tested)} اختبار خطة. ${m?`دقة النموذج AUC ${fmt(m.auc,3)} (0.5 = تخمين).`:''} أفضل خطة ${facHit?'تفوقت على':'لم تتفوق على'} أفضل ما وجدناه في ${c.sh.length} سوقاً مخلوطاً عشوائياً (p = ${fmtP(c.p)}).${aiHit?'':seen&&seen.boost<=1.6?` والمحرك ليس أعمى: كشف إشارة مزروعة ترفع الخطر ${Math.round((seen.boost-1)*100)}%.`:` لكن حساسيته محدودة بهذه الكمية من الانفجارات: ${seen?`لم يكشف إلا إشارة مزروعة ترفع الخطر ${Math.round((seen.boost-1)*100)}%`:'لم يكشف أي إشارة مزروعة'}، فقد تفوته إشارة أضعف. تتحسن كلما تراكم التاريخ.`}`);
  const cells=[['التكات المدروسة',shortNum(a.ticks||0,0),cntIdx(a.idx||0)],['الانفجارات',fmtInt(a.pos||0),'كلها تدخل في التعليم أو الاختبار'],['العوامل لكل تك',fmtInt(a.nf||0),`${a.trees||0} شجرة في كل نموذج`],['اختبارات الخطط',shortNum(tested,0),`${fmtInt(R.fac.length*DE.NPLAN)} خطة × ${R.sh+1} سوقاً`],['دقة النموذج AUC',m?fmt(m.auc,3):'—',m?`z = ${fmt(m.z,2)} · المطلوب ${Z_CONF}`:''],['خطط قوية في الفترتين',fmtInt(c.real.sig12),`بالحظ وحده ${fmt(avg('sig12'),1)}`]];
  $('dStrip').innerHTML=cells.map(x=>`<div><span class="lab">${esc(x[0])}</span><span class="val">${esc(x[1])}</span><span class="sub">${esc(x[2])}</span></div>`).join('');
  if(m) renderDeepAI(a,m,aiHit,seen); renderDeepFactory(R,c,mode,avg,facHit); renderDeepNeed(m); renderDeepLog();
}
function renderDeepAI(a,m,hit,seen){
  $('dAiSub').textContent=`نموذج أشجار معززة يتعلم من ${fmtInt(a.rows)} تك مختارة: كل تك سبق انفجاراً مقابل 8 تكات عادية من المؤشر نفسه. يتعلم من الماضي فقط ويُختبر ${m.folds.length} مرات على ما جاء بعده.`;
  { const W=560,H=240,L=38,R=8,T=12,B=32, mx=Math.max(1.4,...m.lifts.map(l=>l.lift+1.96*l.se))*1.03, ys=sc(0,mx,H-B,T), bw=(W-L-R)/10; let g=yAxis(ys,ticks(0,mx,4),L,R,W,v=>v.toFixed(1)+'×');
    m.lifts.forEach((l,i)=>{ const x=L+i*bw+5,w=bw-10,y0=ys(0), lo=l.lift-1.96*l.se, hi=l.lift+1.96*l.se; g+=`<path class="bar hit${lo>1&&hit?' hot':''}" d="${barPath(x,y0,w,y0-ys(l.lift),4)}" data-tip="${esc(`الشريحة ${i+1} من 10\nالخطر الفعلي ×${l.lift.toFixed(2)} (${lo.toFixed(2)}–${hi.toFixed(2)})\n${fmtInt(l.k)} انفجاراً`)}"/><line class="whisk" x1="${x+w/2}" x2="${x+w/2}" y1="${ys(hi)}" y2="${ys(Math.max(0,lo))}"/><text x="${x+w/2}" y="${H-B+14}" text-anchor="middle">${i+1}</text>`; });
    g+=`<line class="ref" x1="${L}" x2="${W-R}" y1="${ys(1)}" y2="${ys(1)}"/><text x="${W-R}" y="${H-3}" text-anchor="end" class="ar">شريحة الثقة (10 = الأخطر حسب النموذج)</text>`; $('dLift').innerHTML=svgWrap(W,H,g,'الخطر الفعلي حسب شريحة الثقة'); }
  const top=m.lifts[9]; verdict($('dAiVerdict'),hit,hit?`النموذج يتفوق على الصدفة: AUC ${fmt(m.auc,3)}`:`النموذج يخمّن: AUC ${fmt(m.auc,3)}`,`في أخطر 10% من التكات حسب النموذج كان الخطر الفعلي ×${top.lift.toFixed(2)} من المتوسط (نطاق 95% من ${(top.lift-1.96*top.se).toFixed(2)} إلى ${(top.lift+1.96*top.se).toFixed(2)}). نتائج الفترات: ${m.folds.map(f=>f.auc.toFixed(3)).join('، ')}.`);
  $('dPower').tBodies[0].innerHTML=a.power.map(p=>`<tr><td>ترفع الخطر ${Math.round((p.boost-1)*100)}% في ${pct(p.share,0)} من التكات</td><td class="n">${fmt(p.auc,3)}</td><td class="n">${fmt(p.z,1)}</td><td>${p.found?'<span class="tagp hot">كشفها</span>':'<span class="tagp">أضعف من أن تُرى</span>'}</td></tr>`).join('')+`<tr><td><b>السوق الحقيقي</b></td><td class="n">${fmt(m.auc,3)}</td><td class="n">${fmt(m.z,1)}</td><td>${hit?'<span class="tagp hot">إشارة</span>':'<span class="tagp">لا شيء</span>'}</td></tr>`;
  $('dPowerNote').textContent=seen?`لو كانت في السوق إشارة ترفع خطر الانفجار ${Math.round((seen.boost-1)*100)}% أو أكثر في سُبع الوقت تقريباً، لرآها المحرك بهذه الكمية من البيانات.`:'البيانات الحالية أقل من أن تكشف حتى الإشارات المزروعة. زد عمق التاريخ أو انتظر تراكمه.';
  const z=a.size; if(z) verdict($('dSize'),z.z>=Z_CONF,z.z>=Z_CONF?`حجم الانفجار القادم متوقع جزئياً: r = ${signed(z.r,2)}`:`حجم الانفجار القادم أيضاً لا يمكن توقعه: r = ${signed(z.r,2)}`,`اختبرنا نموذجاً ثانياً يتوقع حجم الانفجار على ${fmtInt(z.n)} انفجاراً لم يرها (z = ${fmt(z.z,2)}).`); else $('dSize').innerHTML='';
  const color=p=>{ const v=Math.min(1,-Math.log10(Math.max(p,1e-6))/4); return `color-mix(in srgb,var(--zone) ${Math.round(v*85)}%,var(--surface-2))`; };
  $('dFactors').innerHTML=Object.keys(DE.GROUPS).map(k=>{ const L=a.factors.filter(f=>f.g===k&&fin(f.p)); return L.length?`<div><h4>${esc(DE.GROUPS[k])}</h4><ul>${L.map(f=>`<li class="${f.q<0.05?'q':''}" style="background:${color(f.p)}" data-tip="${esc(`${f.name}\np = ${fmtP(f.p)} · بعد التصحيح q = ${fmtP(f.q)}\nأخطر شريحة ×${fmt(f.mx,2)}`)}">${esc(f.name)}</li>`).join('')}</ul></div>`:''; }).join('');
  const raw=a.factors.filter(f=>f.p<0.05).length, bh=a.factors.filter(f=>f.q<0.05); $('dFacNote').textContent=`${raw} من ${a.factors.length} عاملاً دالة قبل التصحيح، والمتوقع بالصدفة ${fmt(a.factors.length*0.05,1)}. ${bh.length?`يصمد بعد التصحيح: ${bh.map(f=>f.name).join('، ')}.`:'لا عامل يصمد بعد التصحيح.'}`;
}
function renderDeepFactory(R,c,mode,avg,hit){
  const noC=S.symbols.filter(s=>Costs.none(s)), real=mode==='real';
  $('dFacSub').textContent=`كل خطة = اتجاه × لحظة دخول (${DE.RULE.length} قاعدة) × أقصى انتظار × وقف خسارة، على كل مؤشر. تُختار الخطط من أول 60% من التاريخ وتُختبر على آخر 40%. ثم يُعاد كل شيء على ${R.sh} سوقاً مخلوطاً: التكات والانفجارات نفسها بترتيب عشوائي.`;
  document.querySelectorAll('#dCostSeg button').forEach(b=>{ b.setAttribute('aria-pressed',b.dataset.c===mode); b.disabled=b.dataset.c==='real'&&(R.demo||!Costs.known()); });
  $('dCostNote').textContent=R.demo?'العمولة الحقيقية تظهر مع البيانات المباشرة فقط.':real?`${cntIdx(c.nIdx)} لها عقود Multipliers.${noC.length?` لا تتيح Deriv هذا العقد على ${noC.map(prettySym).join('، ')}، فهي مستبعدة هنا.`:''}`:'بدون عمولة: يبين هل يوجد نمط أصلاً، لا هل يربح.';
  const rows=[['خطط لها صفقات كافية','plans'],['رابحة في فترة البحث','pos1'],['رابحة في الفترتين','pos12'],['رابحة بقوة في البحث (t ≥ 2)','sig1'],['رابحة بقوة في الفترتين','sig12']], mx=Math.max(c.real.plans,avg('plans'),1), w=v=>(v>0?Math.max(1,100*Math.sqrt(v/mx)):0).toFixed(1);
  $('dFunnel').innerHTML=`<div class="funnel">${rows.map(([t,k])=>`<div class="r"><span>${t}</span><div class="b"><i style="width:${w(c.real[k])}%"></i><span class="num">${fmtInt(c.real[k])}</span></div><div class="b s"><i style="width:${w(avg(k))}%"></i><span class="num">${fmt(avg(k),avg(k)<10?1:0)}</span></div></div>`).join('')}</div><div class="legend" style="margin-top:12px"><span><i class="sw" style="background:var(--zone)"></i>السوق الحقيقي</span><span><i class="sw" style="background:var(--muted)"></i>متوسط السوق المخلوط</span><span class="muted">طول الشريط بمقياس الجذر التربيعي</span></div>`;
  { const W=560,H=150,L=16,R2=16,B=34, v=c.sh.map(s=>s.best).filter(fin), rb=c.real.best, all=v.concat(fin(rb)?[rb]:[],[0]), mn=Math.min(...all)-.3, mxx=Math.max(...all)+.3, xs=sc(mn,mxx,L,W-R2), y=H-B-10; let g='';
    ticks(mn,mxx,6).forEach(t=>g+=`<line class="grid" x1="${xs(t)}" x2="${xs(t)}" y1="14" y2="${H-B}"/><text x="${xs(t)}" y="${H-B+14}" text-anchor="middle">${t}</text>`);
    const used=[]; v.slice().sort((a,b)=>a-b).forEach(b=>{ const x=xs(b); let k=0; while(used.some(u=>u[1]===k&&Math.abs(u[0]-x)<11)) k++; used.push([x,k]); g+=`<circle class="pt muted hit" r="4.5" cx="${x}" cy="${y-k*11}" data-tip="${esc(`أفضل خطة في سوق مخلوط: ${b.toFixed(2)}`)}"/>`; });
    if(fin(rb)) g+=`<line class="now" style="stroke:var(--zone);stroke-width:2" x1="${xs(rb)}" x2="${xs(rb)}" y1="14" y2="${H-B}"/><text x="${xs(rb)}" y="10" text-anchor="middle" class="lbl ar">الحقيقي ${rb.toFixed(2)}</text>`;
    g+=`<text x="${W-R2}" y="${H-3}" text-anchor="end" class="ar">درجة أفضل خطة</text>`; $('dBest').innerHTML=svgWrap(W,H,g,'أفضل خطة حقيقية مقابل الحظ'); }
  verdict($('dFacVerdict'),hit,hit?`أفضل خطة تتجاوز الحظ (p = ${fmtP(c.p)})`:`أفضل خطة لا تتجاوز الحظ (p = ${fmtP(c.p)})`,`في ${c.sh.filter(s=>s.best>=c.real.best).length} من ${c.sh.length} سوقاً مخلوطاً وجد البحث نفسه خطة بهذه القوة أو أقوى. ${hit?'سجّلها في السجل الورقي وراقبها على المستقبل.':real&&c.real.pos1<c.real.plans*.1?`وبعد العمولة ربحت ${pct(c.real.pos1/Math.max(1,c.real.plans),1)} فقط من الخطط في فترة البحث.`:''}`);
  document.querySelectorAll('#dTopSeg button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.t===Deep.list));
  const seenK=new Set(), pick=[]; for(const x of c[Deep.list]){ const q=DE.planOf(x.id), k=x.sym+q.dir+q.r; if(seenK.has(k)) continue; seenK.add(k); pick.push(x); if(pick.length>=12) break; }
  $('dTop').tBodies[0].innerHTML=pick.map(x=>{ const f=R.fac.find(r=>r.sym===x.sym), st=x.z1>=2&&x.z2>=2, sg=v=>v>0?'pos':'neg'; return `<tr><td>${esc(prettySym(x.sym))}</td><td>${esc(planText(x.id,f))}</td><td class="n"><span class="${sg(x.m1)}">${signed(x.m1,3)}</span> <span class="muted">× ${fmtInt(x.n1)}</span></td><td class="n">${fmt(x.z1,2)}</td><td class="n"><span class="${sg(x.m2)}">${signed(x.m2,3)}</span> <span class="muted">× ${fmtInt(x.n2)}</span></td><td class="n">${fmt(x.z2,2)}</td><td>${st&&hit?'<span class="tagp hot">تتجاوز الحظ</span>':st?'<span class="tagp watch">قوية، لكن الحظ يصنع مثلها</span>':x.m2<=0?'<span class="tagp neg">انهارت في التأكيد</span>':x.m1<=0?'<span class="tagp neg">خاسرة</span>':'<span class="tagp">ضعيفة</span>'}</td><td><button type="button" class="btn" data-rec="${esc(x.sym)}|${x.id}"${R.demo?' disabled title="يحتاج بيانات مباشرة"':''}>سجّل</button></td></tr>`; }).join('')||'<tr><td colspan="8" class="muted">لا خطة لها صفقات كافية.</td></tr>';
}
function renderDeepNeed(m){
  const cap=m?m.lifts[9].lift+1.96*m.lifts[9].se:NaN, L=[];
  for(const sym of S.symbols){ const A=stores.get(sym).A, cost=Costs.pts(sym); if(!A||A.insufficient||!A.hunt||!fin(cost)) continue; const tgt=A.interval.mean/4, K=A.hunt.Ks.reduce((a,b)=>Math.abs(b-tgt)<Math.abs(a-tgt)?b:a), x=huntAt(A,K,0); if(!x||!(x.win>x.loss)) continue; const need=x.pc+cost/(x.win-x.loss); L.push({sym,cost,K,x,need,lift:need/x.pc}); }
  L.sort((a,b)=>a.lift-b.lift);
  $('dNeed').tBodies[0].innerHTML=L.map(r=>`<tr><td>${esc(prettySym(r.sym))}</td><td class="n">${fmt(r.cost,2)}</td><td class="n">${fmtInt(r.K)}</td><td class="n">${signed(r.x.win,2)}</td><td class="n">${signed(r.x.loss,2)}</td><td class="n">${pct(r.x.pc,1)}</td><td class="n">${r.need>1?'أكثر من 100%':pct(r.need,1)}</td><td class="n"><b>×${fmt(r.lift,2)}</b></td></tr>`).join('')||'<tr><td colspan="8" class="muted">تظهر بعد جلب العمولات من Deriv (بيانات مباشرة فقط).</td></tr>';
  $('dNeedNote').textContent=L.length?`نفترض أن المؤشر متعادل قبل العمولة، وهو ما تقوله البيانات. أسهل مؤشر الآن يحتاج إشارة ترفع احتمال الاصطياد ×${fmt(L[0].lift,2)} (${prettySym(L[0].sym)}).${fin(cap)?` وأقصى رفع يمكن أن يكون عند النموذج في أخطر 10% من التكات هو ×${fmt(cap,2)} (الحد الأعلى لنطاق 95%).`:''} العمولة من عقود Multipliers. إذا كنت تتداول على MT5 فالتكلفة هي الفارق (السبريد) هناك، وقد تختلف.`:'';
}
function renderDeepLog(){ $('dLog').tBodies[0].innerHTML=Deep.log.slice(0,15).map(l=>`<tr><td class="n">${new Date(l.t).toLocaleString('en-GB',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</td><td class="n">${fmtInt(l.ticks)}</td><td class="n">${fmtInt(l.pos)}</td><td class="n">${fmt(l.auc,3)}</td><td class="n">${fmt(l.z,2)}</td><td class="n">${fmtP(l.p)}</td></tr>`).join('')||'<tr><td colspan="6" class="muted">يُسجّل كل بحث على البيانات المباشرة هنا.</td></tr>'; }
function recordDeep(key){
  const [sym,ids]=key.split('|'), id=+ids, f=Deep.res.fac.find(r=>r.sym===sym), q=DE.planOf(id), st=stores.get(sym); if(!st||!st.ready||S.mode!=='live'){ toast('يحتاج بيانات Deriv المباشرة'); return; }
  const c=Costs.pts(sym), n=st.P.length, plan={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),sym,dir:q.dir,rule:'f:'+DE.RULE[q.r].k,K:DE.Kof(f.mean,q.k),stop:+(DE.SM[q.stop]*f.med).toFixed(4),cost:Deep.cost==='real'&&fin(c)?+c.toFixed(4):0,
    fx:{mean:f.mean,med:f.med,sig:f.sig,mu:f.mu,thr:f.thr},createdAt:st.T[n-1],stopped:false,trades:[],agg:aggOf([]),voids:0,state:null,lastT:st.T[n-1]};
  const ha=aggOf(planRun(st,plan,Math.max(1,lowerBound(st.T,f.tc)),n,null).trades); // expectation from the confirm period only, never from the ticks that selected the plan
  plan.hist={n:ha.n,mean:ha.mean,sd:ha.sd,win:ha.n?ha.wins/ha.n:NaN,from:f.tc,to:plan.createdAt};
  J.plans.unshift(plan); jSave(); toast(`بدأ تسجيل الخطة على ${prettySym(sym)} في السجل الورقي`);
}
/* entry signal of a factory plan on live ticks, with the constants frozen when the plan was recorded */
function planMask(st,plan,from,to){
  const back=Math.ceil(12*plan.fx.mean)+600, a=Math.max(0,from-back), P=stitched(st.P.slice(a,to),st.T.slice(a,to)), T=st.T.slice(a,to), sp=Uint8Array.from(st.sp.slice(a,to)), n=P.length, d=new Float64Array(n), ev=[]; sp[0]=0;
  for(let i=1;i<n;i++){ d[i]=P[i]-P[i-1]; if(sp[i]&&!sp[i-1]) ev.push(i); }
  const c=DE.context(P,T,dirOf(st.sym),nominal(st.sym),0,st.dec,{d,sp,ev,sig:plan.fx.sig,mu:plan.fx.mu,thr:plan.fx.thr,medSize:plan.fx.med,mean:plan.fx.mean}), m=DE.mask(plan.rule.slice(2),c); return i=>m[i-a]===1;
}
const ruleName=p=>p.rule.startsWith('f:')?(DE.RULE.find(r=>r.k===p.rule.slice(2))||{name:p.rule}).name:RULES[p.rule];

/* ---------------- alerts ---------------- */
const alertLog=[]; let unread=0, audio=null;
function fireAlert(st,kind,text,all){
  if(!S.alerts[kind]) return; if(!all && S.alerts.onlyCur && st.sym!==S.symbol) return;
  alertLog.unshift({t:Date.now(),sym:st.sym,kind,text}); if(alertLog.length>100) alertLog.pop();
  unread++; $('alertBadge').textContent=unread>99?'99+':String(unread); $('alertBadge').hidden=false;
  if(!$('drawer').hidden) renderAlertLog();
  const label=`${prettySym(st.sym)}${S.mode==='demo'?' (محاكاة)':''}`;
  toast(`${label} · ${text}`);
  if(S.alerts.sound) beep(kind);
  if(S.alerts.notif && 'Notification' in window && Notification.permission==='granted' && document.hidden){ try{ new Notification('رادار الانفجار · '+label,{body:text,tag:st.sym+kind}); }catch(e){} }
  if(document.hidden) document.title='● '+baseTitle;
}
const baseTitle=document.title;
document.addEventListener('visibilitychange',()=>{ if(!document.hidden) document.title=baseTitle; });
function beep(kind){ try{ if(!audio) audio=new (window.AudioContext||window.webkitAudioContext)(); const t0=audio.currentTime; const tones=kind==='hunt'?[990,990]:kind==='spike'?[880,1320]:kind==='hot'?[660]:[520];
  tones.forEach((f,i)=>{ const o=audio.createOscillator(), g=audio.createGain(); o.frequency.value=f; o.type='sine'; g.gain.setValueAtTime(0.0001,t0+i*0.16); g.gain.exponentialRampToValueAtTime(0.25,t0+i*0.16+0.02); g.gain.exponentialRampToValueAtTime(0.0001,t0+i*0.16+0.15); o.connect(g).connect(audio.destination); o.start(t0+i*0.16); o.stop(t0+i*0.16+0.16); }); }catch(e){} }
function toast(text){ const el=document.createElement('div'); el.className='toast'; el.textContent=text; $('toasts').appendChild(el); while($('toasts').children.length>3) $('toasts').firstChild.remove(); setTimeout(()=>el.remove(),6000); }
function renderAlertLog(){ $('alertLog').innerHTML=alertLog.length?alertLog.map(a=>`<li><time>${new Date(a.t).toLocaleTimeString('en-GB',{hour12:false})} · ${esc(prettySym(a.sym))}</time><span>${esc(a.text)}</span></li>`).join(''):'<li class="muted">لا توجد تنبيهات بعد.</li>'; }
function openDrawer(open){ $('drawer').hidden=!open; $('scrim').hidden=!open; if(open){ unread=0; $('alertBadge').hidden=true; renderAlertLog(); renderStorageInfo(); $('closeDrawer').focus(); } }

/* ---------------- export ---------------- */
async function saveFile(name,text){
  try{ if(window.claude&&window.claude.use){ const dl=await window.claude.use('downloads'); if(dl){ await dl.save({filename:name,data:'\ufeff'+text}); toast('تم حفظ الملف'); return; } } }
  catch(e){ if(e&&e.code==='declined') return; }
  try{ const url=URL.createObjectURL(new Blob(['\ufeff'+text],{type:'text/csv;charset=utf-8'})); const a=document.createElement('a'); a.href=url; a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),5000); }
  catch(e){ toast('تعذّر حفظ الملف في هذه الصفحة'); }
}
function exportSpikes(){
  const st=cur(); if(!st||!st.ev.length){ toast('لا توجد انفجارات للتصدير'); return; }
  const logs=new Map(((st.A&&st.A.logs)||[]).map(l=>[l.t,l]));
  const lines=['time_utc,epoch,size,ticks_since_previous,rsi_before,drift_before,model_prob_before'];
  st.ev.forEach((e,k)=>{ let end=e; while(end+1<st.P.length&&st.sp[end+1]) end++; const l=logs.get(st.T[e])||{};
    lines.push([new Date(st.T[e]*1000).toISOString(),st.T[e],(st.P[end]-st.P[e-1]).toFixed(4),k?e-st.ev[k-1]:'',fin(l.rsi)?l.rsi.toFixed(2):'',fin(l.drift)?l.drift.toFixed(3):'',fin(l.prob)?l.prob.toFixed(5):''].join(',')); });
  saveFile(`${st.sym}-spikes.csv`,lines.join('\n'));
}
function exportTicks(){
  const st=cur(); if(!st||!st.P.length) return;
  const lines=['epoch,quote,spike']; for(let i=0;i<st.P.length;i++) lines.push(`${st.T[i]},${st.P[i]},${st.sp[i]?1:0}`);
  saveFile(`${st.sym}-ticks.csv`,lines.join('\n'));
}

/* ---------------- router + events ---------------- */
const VIEWS=['board','real','deep','analysis','bands','hunt','patterns','journal','lab'];
function route(){
  const h=(location.hash||'').slice(1), v=VIEWS.includes(h)?h:'board';
  if(S.view!==v) window.scrollTo(0,0);
  S.view=v; VIEWS.forEach(x=>$('view-'+x).hidden=x!==v);
  document.querySelectorAll('.tabs a').forEach(a=>a.toggleAttribute('aria-current',a.dataset.view===v)); document.querySelectorAll('.tabs a').forEach(a=>{ if(a.dataset.view===v) a.setAttribute('aria-current','page'); });
  if(v!=='board'){ ensureDepth(S.symbol); dirty.chart=true; dirty.kpi=true; dirty.heavy=true; dirty.hunt=true; }
  else { S.symbols.forEach(markScan); dirty.sort=true; dirty.tape=true; lastStrip=0; }
  if(v==='patterns') renderPatterns();
  if(v==='deep'){ renderDeep(); if(!Deep.res&&!Deep.running) runDeep(); }
  if(v==='journal'){ stepJournal(); renderJournal(); }
  if(v==='bands'){ brPump(); brRenderFwd(); brAll(); }
  if(v==='real'){ rlAll(); rlPump(); }
  schedule();
}
window.addEventListener('hashchange',route);
document.addEventListener('click',e=>{
  if(jAct(e)) return;
  const rec=e.target.closest('[data-rec]'); if(rec){ recordDeep(rec.dataset.rec); rec.disabled=true; rec.textContent='مسجّلة'; return; }
  const dc=e.target.closest('#dCostSeg button'); if(dc){ Deep.cost=dc.dataset.c; if(Deep.res) renderDeep(); return; }
  const dt=e.target.closest('#dTopSeg button'); if(dt){ Deep.list=dt.dataset.t; if(Deep.res) renderDeep(); return; }
  const row=e.target.closest('#boardBody tr[data-sym], #tape li[data-sym], #cmpTable tr[data-sym]'); if(row){ setSymbol(row.dataset.sym); location.hash='#analysis'; return; }
  const th=e.target.closest('#boardTable th[data-sort]'); if(th){ const k=th.dataset.sort; S.sort = S.sort.key===k ? {key:k,dir:-S.sort.dir} : {key:k,dir:k==='name'||k==='last'?1:-1}; save(); updateHeaders(); dirty.sort=true; schedule(); return; }
  const kc=e.target.closest('#kindChips button'); if(kc){ S.kind=kc.dataset.k; save(); updateChips(); applyFilters(); return; }
  const fc=e.target.closest('#flagChips button'); if(fc){ S.flags[fc.dataset.f]=!S.flags[fc.dataset.f]; save(); updateChips(); applyFilters(); return; }
  const eb=e.target.closest('#evSeg button'); if(eb){ S.evMetric=eb.dataset.m; document.querySelectorAll('#evSeg button').forEach(b=>b.setAttribute('aria-pressed',b===eb)); const st=cur(); if(st&&st.A&&!st.A.insufficient) renderEvent(st); return; }
  const mb=e.target.closest('#modeSeg button'); if(mb){ S.chartMode=mb.dataset.mode; save(); document.querySelectorAll('#modeSeg button').forEach(b=>b.setAttribute('aria-pressed',b===mb)); chartSym=null; dirty.chart=true; schedule(); return; }
  const rb=e.target.closest('#rangeSeg button'); if(rb){ S.range=+rb.dataset.range; document.querySelectorAll('#rangeSeg button').forEach(b=>b.setAttribute('aria-pressed',b===rb)); showRange(S.range); return; }
});
$('symSel').addEventListener('change',e=>setSymbol(e.target.value));
$('labSym').addEventListener('change',e=>setSymbol(e.target.value));
$('brSym').addEventListener('change',e=>{ setSymbol(e.target.value); brPump(); });
$('brTf').addEventListener('click',e=>{ const b=e.target.closest('button[data-tf]'); if(b) brSet({tf:b.dataset.tf}); });
$('brPre').addEventListener('change',e=>{ if(e.target.value==='custom') S.br.p=Object.assign({},brPar(S.br.tf)); brSet({pre:e.target.value}); if(S.br.pre==='custom') document.querySelector('.brvals').open=true; });
$('brAlert').addEventListener('change',e=>{ brSet({alert:e.target.checked}); brPump(); if(S.br.alert) toast('سيصلك تنبيه عند إغلاق الشمعة ما دام الموقع مفتوحاً'); });
document.querySelector('.brvals .lab-form').addEventListener('change',e=>{ const k=(e.target.id||'').slice(4); if(!k) return; const p=Object.assign({},brPar(S.br.tf)); if(k==='trail') p.tp=e.target.checked?0:Math.max(1,p.sl); else p[k]=k==='inv'?e.target.checked:+e.target.value; if(k==='tp'&&!(p.tp>0)) p.tp=.25; e.target.blur(); S.br.p=p; brFix(); brSet({pre:'custom'}); });
$('brMapSeg').addEventListener('click',e=>{ const b=e.target.closest('button[data-m]'); if(b) brSet({map:b.dataset.m}); });
$('brMap').addEventListener('click',e=>{ const b=e.target.closest('button[data-br]'); if(!b) return; setSymbol(b.dataset.br); brSet({tf:b.dataset.tf}); $('brTitle').scrollIntoView({block:'center'}); });
[['rlAmt','amt'],['rlStart','start'],['rlAdd','add'],['rlYrs','yrs']].forEach(([i,k])=>$(i).addEventListener('change',e=>{ const v=parseFloat(e.target.value); if(fin(v)) S.rl[k]=v; e.target.blur(); rlSet({}); }));
$('rlCr').addEventListener('change',e=>rlSet({cr:e.target.checked}));
$('rlBody').addEventListener('change',e=>{ const i=+e.target.dataset.rl; const off=S.rl.off.filter(x=>x!==i); if(!e.target.checked) off.push(i); if(!RLD.keys.some((_,j)=>(j<16||S.rl.cr)&&!off.includes(j))){ e.target.checked=true; return toast('أبقِ سوقاً واحداً على الأقل'); } rlSet({off}); });
let rlW=0; addEventListener('resize',()=>{ clearTimeout(rlW); rlW=setTimeout(()=>{ if(S.view==='real') rlChart(); },150); });
setInterval(rlPump,3000);
$('brRes').addEventListener('click',e=>{ const b=e.target.closest('button[data-brtf]'); if(b){ brSet({tf:b.dataset.brtf}); $('brTitle').scrollIntoView({block:'center'}); } });
$('brFwd').addEventListener('click',e=>{ const b=e.target.closest('button[data-brw]'), w=b&&BRD.watch.find(x=>x.id===b.dataset.brw); if(!w) return; if(w.sym) setSymbol(w.sym); if(!w.p) brSet({pre:w.pre,tf:w.tf}); else { S.br.p=Object.assign({},w.p); brSet({pre:'custom',tf:w.tf}); } $('brTitle').scrollIntoView({block:'center'}); });
$('huntSym').addEventListener('change',e=>setSymbol(e.target.value));
$('boardBody').addEventListener('keydown',e=>{ const tr=e.target.closest('tr[data-sym]'); if(tr && (e.key==='Enter'||e.key===' ')){ e.preventDefault(); setSymbol(tr.dataset.sym); location.hash='#analysis'; } });
$('kSlider').addEventListener('input',e=>{ S.kIdx=+e.target.value; updateK(); });
$('kSlider').addEventListener('change',()=>save());
$('costIn').addEventListener('change',e=>{ S.cost=Math.max(0,+e.target.value||0); save(); refreshStats(); });
$('huntRun').addEventListener('click',runHunt);
$('enSeg').addEventListener('click',e=>{ const b=e.target.closest('button[data-e]'); if(b){ S.entP=b.dataset.e; save(); renderEntry(); } });
if(!HK_P.includes(S.hkP)) S.hkP=.95;
if(!['entry','turn','hunter'].includes(S.layer)||!S.hkSeen){ S.layer='hunter'; S.hkSeen=true; }
$('layerSeg').addEventListener('click',e=>{ const b=e.target.closest('button[data-l]'); if(!b) return; S.layer=b.dataset.l; save(); dirty.chart=true; schedule(); renderEntry(); });
$('hkSeg').addEventListener('click',e=>{ const b=e.target.closest('button[data-p]'); if(b){ S.hkP=+b.dataset.p; save(); renderHunter(); if(S.layer==='hunter'){ dirty.chart=true; schedule(); } } });
$('hunter').addEventListener('click',e=>{ const b=e.target.closest('button[data-hk]'); if(b){ setSymbol(b.dataset.hk); return; }
  const r=e.target.closest('button[data-ride]'); if(!r) return; const i=Rides.list.findIndex(c=>c.id===r.dataset.ride), c=Rides.list[i]; if(!c) return;
  if(c.open){ const st=stores.get(c.sym); if(S.mode!=='live'||!Rides.ok.has(c.id)||!st||!st.P.length){ toast('انتظر حتى يتصل الموقع ويراجع ما فاته'); return; } rideExit(c,st.T[st.T.length-1],st.P[st.P.length-1],'manual'); }
  else { if(!confirm('حذف هذا الركوب وسجله؟')) return; Rides.list.splice(i,1); }
  rideSave(); dirty.chart=true; schedule(); renderHunter(); });
if(!['ride','single'].includes(S.hkMode)) S.hkMode='ride'; if(!RIDE_R.includes(S.rideR)) S.rideR=3; if(!RIDE_TRIES.includes(S.rideTries)) S.rideTries=3;
$('hkModeSeg').addEventListener('click',e=>{ const b=e.target.closest('button[data-m]'); if(b){ S.hkMode=b.dataset.m; save(); renderHunter(); dirty.chart=true; schedule(); } });
$('rdSeg').addEventListener('click',e=>{ const b=e.target.closest('button[data-r]'); if(b){ S.rideR=+b.dataset.r; save(); renderHunter(); } });
$('rdGo').addEventListener('click',()=>rideStart([S.symbol])); $('rdAll').addEventListener('click',()=>rideStart(S.symbols));
$('rdTries').addEventListener('click',e=>{ const b=e.target.closest('button[data-n]'); if(b){ S.rideTries=+b.dataset.n; save(); renderHunter(); } });
$('rdStake').value=S.pwStake; $('rdStake').addEventListener('input',e=>{ const v=+e.target.value; if(v>=1&&v<=1000){ S.pwStake=v; $('pwStake').value=v; save(); renderHunter(); } });
$('hkRec').addEventListener('click',()=>recordPatient([S.symbol],S.hkP));
$('tmSeg').addEventListener('click',e=>{ const b=e.target.closest('button[data-m]'); if(!b) return; const st=cur(); Turn.mode=b.dataset.m; if(Turn.mode==='now'&&st&&st.P.length) Turn.now={sym:st.sym,p:st.P[st.P.length-1],t:st.T[st.T.length-1]}; if(st){ try{ drawTurnLines(st); }catch(err){} renderTurn(); } });
$('pwTable').addEventListener('click',e=>{ const b=e.target.closest('button[data-pw]'); if(b) recordPatient([b.dataset.pw]); });
$('enRec').addEventListener('click',()=>recordZones([S.symbol]));
$('enAll').addEventListener('click',()=>recordZones(S.symbols));
$('pwAll').addEventListener('click',()=>recordPatient(S.symbols));
$('pwSeg').addEventListener('click',e=>{ const b=e.target.closest('button[data-p]'); if(b){ S.pwP=+b.dataset.p; save(); renderPatient(); } });
if(![.8,.9,.95].includes(S.pwP)) S.pwP=.95; if(!(S.pwStake>=1)) S.pwStake=10;
$('pwStake').value=S.pwStake; $('pwStake').addEventListener('input',e=>{ const v=+e.target.value; if(v>=1&&v<=1000){ S.pwStake=v; $('rdStake').value=v; save(); renderPatient(); } });
$('realCost').checked=S.realCost; $('realCost').addEventListener('change',e=>{ S.realCost=e.target.checked; save(); fillCosts(); refreshStats(); dirty.cmp=true; });
$('dRun').addEventListener('click',()=>{ Deep.forced=true; runDeep(); }); $('dAuto').checked=!!S.deepAuto; $('dAuto').addEventListener('change',e=>{ S.deepAuto=e.target.checked; save(); });
$('jSym').addEventListener('change',fillCosts);
$('jAdd').addEventListener('click',addPlan);
$('jRule').addEventListener('change',e=>{ $('jWaitWrap').hidden=e.target.value!=='wait'; });
$('jWaitWrap').hidden=true;
['huntDir','huntCost'].forEach(id=>$(id).addEventListener('change',()=>{ dirty.hunt=true; schedule(); }));
$('huntK').addEventListener('change',()=>{ dirty.hunt=true; schedule(); });
$('depth').addEventListener('change',async e=>{ S.depth=+e.target.value; save(); renderStorageInfo(); for(const sym of [S.symbol].concat(S.symbols.filter(x=>x!==S.symbol))) await ensureDepth(sym); });
const reanalyzeAll=()=>{ S.symbols.forEach(s=>requestAnalysis(s,s===S.symbol)); };
$('horizon').addEventListener('change',e=>{ S.H=+e.target.value; save(); reanalyzeAll(); });
$('sens').addEventListener('change',e=>{ S.sens=+e.target.value; save(); reanalyzeAll(); });
$('retry').addEventListener('click',()=>{ setLoading('جارٍ الاتصال…'); connect(); });
$('wsGo').addEventListener('click',()=>{ S.customUrl=$('wsUrl').value.trim(); save(); openDrawer(false); connect(); });
$('openDrawer').addEventListener('click',()=>openDrawer(true));
$('storeClear').addEventListener('click',async()=>{ if(!confirm('مسح كل التكات المحفوظة على هذا الجهاز؟ يبقى ما في الذاكرة الآن حتى تغلق الصفحة.')) return; const ok=await DB.clear(); stores.forEach(st=>{ st.dbB=[]; st.savedUpTo=st.T.length?st.T[st.T.length-1]:0; st.fromDisk=0; }); toast(ok?'تم مسح التاريخ المحفوظ':'تعذّر الوصول إلى التخزين المحلي'); renderStorageInfo(); });
$('closeDrawer').addEventListener('click',()=>openDrawer(false));
$('scrim').addEventListener('click',()=>openDrawer(false));
document.addEventListener('keydown',e=>{ if(e.key==='Escape' && !$('drawer').hidden) openDrawer(false); });
$('clearLog').addEventListener('click',()=>{ alertLog.length=0; renderAlertLog(); });
[['alRide','ride'],['alHunt','hunt'],['alHot','hot'],['alSpike','spike'],['alTss','tss'],['alOnlyCur','onlyCur']].forEach(([id,k])=>{ $(id).checked=!!S.alerts[k]; $(id).addEventListener('change',e=>{ S.alerts[k]=e.target.checked; save(); }); });
$('alTssPct').value=S.alerts.tssPct; $('alTssPct').addEventListener('change',e=>{ S.alerts.tssPct=Math.min(99,Math.max(50,+e.target.value||90)); save(); stores.forEach(st=>st.tssAlerted=false); });
$('alSound').addEventListener('change',e=>{ S.alerts.sound=e.target.checked; if(S.alerts.sound){ try{ audio=audio||new (window.AudioContext||window.webkitAudioContext)(); audio.resume&&audio.resume(); }catch(_){ } } });
$('alNotif').checked=!!S.alerts.notif;
$('alNotif').addEventListener('change',async e=>{ S.alerts.notif=e.target.checked; save(); if(S.alerts.notif){ if(!('Notification' in window)){ $('notifNote').textContent='المتصفح لا يدعم الإشعارات.'; return; } try{ const p=await Notification.requestPermission(); $('notifNote').textContent=p==='granted'?'ستصلك الإشعارات عندما تكون الصفحة في الخلفية.':'رفض المتصفح الإشعارات في هذه الصفحة. التنبيهات داخل الصفحة تعمل.'; }catch(_){ $('notifNote').textContent='الإشعارات غير متاحة هنا. التنبيهات داخل الصفحة تعمل.'; } } });
$('alTest').addEventListener('click',()=>{ const st=cur(); if(st){ const s=S.alerts.hot; S.alerts.hot=true; fireAlert(st,'hot','تنبيه تجريبي'); S.alerts.hot=s; } });
$('labRun').addEventListener('click',runLab);
$('labRule').addEventListener('change',e=>{ $('labTssWrap').hidden=e.target.value!=='tss'; $('labRsiWrap').hidden=e.target.value!=='rsi'; });
$('labTssWrap').hidden=true;
$('expSpikes').addEventListener('click',exportSpikes);
$('expTicks').addEventListener('click',exportTicks);
if(!SANDBOXED){ $('themeBtn').hidden=false; if(S.theme) document.documentElement.dataset.theme=S.theme;
  $('themeBtn').addEventListener('click',()=>{ const th=document.documentElement.dataset.theme, dark=th?th==='dark':matchMedia('(prefers-color-scheme: dark)').matches; S.theme=dark?'light':'dark'; document.documentElement.dataset.theme=S.theme; save(); applyChartTheme(); }); }
const tip=$('tip');
document.addEventListener('mousemove',e=>{ const t=e.target.closest&&e.target.closest('[data-tip]');
  if(!t){ tip.hidden=true; return; } tip.textContent=''; t.dataset.tip.split('\n').forEach((l,i)=>{ if(i) tip.appendChild(document.createElement('br')); tip.appendChild(document.createTextNode(l)); });
  tip.hidden=false; const w=tip.offsetWidth,h=tip.offsetHeight; let x=e.clientX+14,y=e.clientY+14; if(x+w>innerWidth-8) x=e.clientX-w-14; if(y+h>innerHeight-8) y=e.clientY-h-14; tip.style.left=x+'px'; tip.style.top=y+'px'; });
const mq=matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener&&mq.addEventListener('change',applyChartTheme);
new MutationObserver(applyChartTheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
setInterval(()=>{ if(S.view==='board') { S.symbols.forEach(markScan); dirty.tape=true; schedule(); } },5000);

/*@include bands*/

/* ---------------- boot ---------------- */
restore(); brFix(); rlFix();
$('depth').value=String(S.depth); $('horizon').value=String(S.H); $('sens').value=String(S.sens); $('wsUrl').value=S.customUrl||'';
$('kSlider').max=String(HUNT_KS.length-1); $('kSlider').value=String(S.kIdx); $('costIn').value=String(S.cost);
$('huntK').innerHTML=HUNT_KS.map(k=>`<option value="${k}">${fmtInt(k)} تك</option>`).join('');
$('huntK').value=String(kNow()); $('jK').innerHTML=$('huntK').innerHTML; $('jK').value='100';
jLoad();
if(/[?&]debug\b/.test(location.search)) window.__bc={RL,RLD,RlV,rlUse,BR,BrV,wsSend,BRD,brCell,brPar,brForward,stores,S,J,Deep,DE,Costs,planRun,enRun,hkRun,hkOf,Rides,rideSync,rideSave,ridePlanOf,rideCamp,rideStep,rideEnter,chartInfo:()=>{ const s=S.chartMode==="tick"?lineS:candS, r=chart.timeScale().getVisibleLogicalRange(), d=s.data(); return {from:r&&Math.round(r.from),to:r&&Math.round(r.to),n:d.length,extending:cur().extending,len:cur().P.length}; }};
updateK(); updateChips(); updateHeaders();
document.querySelectorAll('#modeSeg button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===S.chartMode));
ensureStores(); buildBoard(); buildSelects(); initChart(); route(); setLoading('جارٍ الاتصال بـ Deriv…');
connect();
})();
