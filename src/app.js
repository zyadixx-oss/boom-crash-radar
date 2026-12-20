(function(){
'use strict';
const E = BCEngine();
const APP_ID = 1089;
const FALLBACK = ['BOOM1000','BOOM900','BOOM600','BOOM500','BOOM300N','BOOM200','BOOM150N','BOOM100','BOOM99','BOOM50','CRASH1000','CRASH900','CRASH600','CRASH500','CRASH300N','CRASH200','CRASH150N','CRASH100','CRASH99','CRASH50'];
const SCAN_DEPTH = 10000;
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
const S = { symbol:'BOOM1000', depth:50000, H:20, sens:8, view:'scanner', chartMode:'tick', range:900, scanSort:'prob', customUrl:'', theme:'',
  symbols:FALLBACK.slice(), mode:'connecting', armedAt:Infinity,
  alerts:{hot:true,spike:true,tss:false,tssPct:90,onlyCur:false,sound:false,notif:false} };
const stores = new Map();
function newStore(sym){ return {sym,P:[],T:[],sp:[],hot:[],ev:[],dec:2,A:null,version:0,analyzing:false,pendingAnalyze:false,since:0,live:null,loaded:false,buffer:null,prevState:'none',tssAlerted:false,targetDepth:SCAN_DEPTH,extending:false}; }
function ensureStores(){ S.symbols.forEach(s=>{ if(!stores.has(s)) stores.set(s,newStore(s)); }); }
const cur = () => stores.get(S.symbol);

function save(){ try{ localStorage.setItem('bc-radar-v2',JSON.stringify({symbol:S.symbol,depth:S.depth,H:S.H,sens:S.sens,chartMode:S.chartMode,scanSort:S.scanSort,customUrl:S.customUrl,theme:S.theme,alerts:S.alerts})); }catch(e){} }
function restore(){ try{ const o=JSON.parse(localStorage.getItem('bc-radar-v2')||'null'); if(o){ ['symbol','depth','H','sens','chartMode','scanSort','customUrl','theme'].forEach(k=>{ if(o[k]!=null) S[k]=o[k]; }); if(o.alerts) Object.assign(S.alerts,o.alerts); S.alerts.sound=false; } }catch(e){} }

/* ---------------- analysis runner (worker with main-thread fallback) ---------------- */
const Runner = (()=>{
  let worker=null, seq=0; const cbs=new Map(), localCache={};
  function local(type,payload){
    if(type==='analyze'){ const r=E.analyze(payload.P,payload.T,payload.opts); if(r._cache){ localCache[payload.key]=r._cache; delete r._cache; } return r; }
    const C=localCache[payload.key]; if(!C) throw new Error('no-cache'); return E.backtest(C,payload.opts);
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
async function pump(){
  if(busy||!queue.length) return; busy=true;
  const sym=queue.shift(), st=stores.get(sym); st.analyzing=true; st.since=0;
  const ver=st.version, n0=st.P.length, opts={s:dirOf(sym),N:nominal(sym),H:S.H,sens:S.sens,split:.7};
  try{ const r=await Runner.run('analyze',{key:sym,P:Float64Array.from(st.P),T:Float64Array.from(st.T),opts}); applyAnalysis(st,r,ver,n0); }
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
  markScan(st.sym);
  if(st.sym===S.symbol){ dirty.heavy=true; dirty.chart=true; dirty.kpi=true; }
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
  if(A && A.thr && m>1){ spike = dirOf(st.sym)*(quote-st.P[m-2])>A.thr ? 1:0; start = spike && !st.sp[m-2]; }
  st.sp.push(spike); st.hot.push(0);
  if(start) st.ev.push(m-1);
  computeLive(st);
  if(st.live && st.live.state==='hot') st.hot[m-1]=1;
  // trim
  const cap=Math.max(st.targetDepth,SCAN_DEPTH)+5000;
  if(st.P.length>cap+2000){ const k=st.P.length-cap; st.P.splice(0,k); st.T.splice(0,k); st.sp.splice(0,k); st.hot.splice(0,k); st.ev=st.ev.map(i=>i-k).filter(i=>i>=0); st.version++; }
  // alerts
  if(st.live && Date.now()>S.armedAt && st.A){
    if(start) fireAlert(st,'spike',`انفجار ${signed(st.live.lastSpike?st.live.lastSpike.size:NaN,2)} بعد ${fmtInt(prevGap(st))} تك`);
    const s=st.live.state;
    const nowMs=Date.now();
    if(s==='hot' && st.prevState!=='hot' && nowMs-(st.lastHotAlert||0)>120000){ st.lastHotAlert=nowMs; fireAlert(st,'hot',`دخل المنطقة الساخنة · احتمال ${pct(st.live.prob)} للانفجار خلال ${S.H} تك حسب النموذج`); }
    if(fin(st.live.tssPct)){ if(st.live.tssPct*100>=S.alerts.tssPct && !st.tssAlerted){ st.tssAlerted=true; fireAlert(st,'tss',`انتظار ${fmtInt(st.live.tss)} تك، أطول من ${pct(st.live.tssPct,0)} من الفواصل`); } if(start) st.tssAlerted=false; }
  }
  if(st.live) st.prevState=st.live.state;
  // analysis cadence
  st.since++;
  if(start || st.since>=(st.sym===S.symbol?30:120)) requestAnalysis(st.sym, st.sym===S.symbol);
  markScan(st.sym);
  if(st.sym===S.symbol){ chartTick(st,start); dirty.kpi=true; }
  schedule();
}
function prevGap(st){ const e=st.ev; return e.length>1?e[e.length-1]-e[e.length-2]:NaN; }

/* ---------------- render scheduling ---------------- */
const dirty={scan:new Set(),kpi:false,heavy:false,chart:false,sort:true};
let rafPending=false, lastSort=0;
function markScan(sym){ dirty.scan.add(sym); }
function schedule(){ if(rafPending) return; rafPending=true; (document.hidden?setTimeout:requestAnimationFrame)(flush,document.hidden?500:undefined); }
function flush(){
  rafPending=false;
  if(S.view==='scanner'){ dirty.scan.forEach(renderScanCard); dirty.scan.clear(); if(dirty.sort || Date.now()-lastSort>6000){ sortScanner(); dirty.sort=false; lastSort=Date.now(); } }
  else dirty.scan.clear();
  if(S.view==='analysis'){ if(dirty.chart){ renderChart(true); dirty.chart=false; } if(dirty.kpi){ renderKpis(); dirty.kpi=false; } if(dirty.heavy){ renderHeavy(); dirty.heavy=false; } }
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
      .filter(x=>x.sym && (/^(BOOM|CRASH)/i.test(x.sym) || /boom|crash/i.test(x.name)));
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
async function fetchHistory(sym,count,end,onProg){
  let P=[],T=[],pip=null,remaining=count;
  while(remaining>0){
    const cnt=Math.min(5000,remaining); let r, tries=0;
    for(;;){ try{ r=await wsSend({ticks_history:sym,end,count:cnt,style:'ticks'}); break; }
      catch(e){ if(e&&/RateLimit/i.test(e.code||'') && tries++<4){ await sleep(1500*tries); continue; } throw e; } }
    const h=r.history||{}, pr=h.prices||[], tm=h.times||[]; if(r.pip_size!=null) pip=r.pip_size;
    if(!pr.length) break;
    // the public API caps each reply (2,000 ticks today), so keep paging backwards until we have enough
    const take=Math.min(pr.length,remaining), a=pr.length-take;
    P=pr.slice(a).concat(P); T=tm.slice(a).concat(T); remaining-=take;
    onProg&&onProg(P.length);
    const next=tm[0]-1; if(end!=='latest' && next>=end) break; end=next;
  }
  return {P:P.map(Number),T:T.map(Number),pip};
}
function inferDec(P,pip){ if(pip!=null && fin(+pip)) return Math.max(0,Math.min(6,Math.round(+pip))); const s=P.slice(-60).map(v=>String(v)); return Math.min(5,Math.max(2,...s.map(v=>(v.split('.')[1]||'').length))); }
async function liveBoot(list){
  setConn('connecting','جارٍ تحميل التكات…');
  if(list){ S.symbols=list; if(!S.symbols.includes(S.symbol)) S.symbol=S.symbols[0]; }
  ensureStores(); buildScanner(); buildSelects();
  const order=[S.symbol].concat(S.symbols.filter(s=>s!==S.symbol));
  let ok=0;
  for(const sym of order){
    if(!Live.ws||Live.closing) return;
    try{ await liveLoad(sym); ok++; }catch(e){ console.warn('load',sym,e); const st=stores.get(sym); st.error=(e&&e.message)||'error'; markScan(sym); schedule(); }
    if(ok===1){ setConn('live',`مباشر من Deriv`); S.armedAt=Date.now()+10000; }
  }
  if(!ok){ Live.diag.push(`${Live.endpoint}: ticks_history فشل لكل المؤشرات`); Demo.start('اتصلت الصفحة بـ Deriv لكن تعذّر تحميل تاريخ المؤشرات. تُعرض بيانات محاكاة.'); return; }
  if(S.view!=='scanner') ensureDepth(S.symbol);
}
async function liveLoad(sym){
  const st=stores.get(sym); st.buffer=[]; st.loaded=false;
  Live.ws.send(JSON.stringify({ticks:sym,subscribe:1}));
  const depth=Math.max(SCAN_DEPTH, sym===S.symbol&&S.view!=='scanner'?S.depth:0);
  if(sym===S.symbol) setLoading(`جارٍ تحميل ${prettySym(sym)}…`);
  const h=await fetchHistory(sym,depth,'latest',k=>{ if(sym===S.symbol) setLoading(`جارٍ تحميل ${prettySym(sym)}… ${fmtInt(k)} / ${fmtInt(depth)}`); });
  if(!h.P.length) throw new Error('لا توجد تكات');
  st.P=h.P; st.T=h.T; st.sp=new Array(h.P.length).fill(0); st.hot=new Array(h.P.length).fill(0); st.ev=[]; st.version++; st.dec=inferDec(h.P,h.pip);
  st.targetDepth=depth; st.loaded=true;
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
        try{ const r=await wsSend({ticks_history:st.sym,start:st.T[st.T.length-1]+1,end:'latest',count:5000,style:'ticks'}); const h=r.history||{}; (h.prices||[]).forEach((p,k)=>onTick(st,h.times[k],p)); }catch(e){}
        const b=st.buffer; st.buffer=null; b.forEach(t=>onTick(st,t.epoch,t.quote));
      }
      setConn('live','مباشر من Deriv');
    };
  };
  attempt();
}
async function ensureDepth(sym){
  const st=stores.get(sym); if(!st||!st.loaded||st.extending) return;
  st.targetDepth=Math.max(st.targetDepth,S.depth);
  const need=S.depth-st.P.length; if(need<=Math.max(200,S.depth*0.02)) return;
  st.extending=true; if(sym===S.symbol) setLoading(`جارٍ تحميل تاريخ أعمق لـ ${prettySym(sym)}…`);
  try{
    let P,T;
    if(S.mode==='demo'){ ({P,T}=Demo.history(sym,need,st.T[0]-1,st.P[0])); }
    else { const h=await fetchHistory(sym,need,st.T[0]-1,k=>{ if(sym===S.symbol) setLoading(`جارٍ تحميل تاريخ أعمق… ${fmtInt(st.P.length+k)} / ${fmtInt(S.depth)}`); }); P=h.P; T=h.T; }
    const k=P.length; if(k){ st.P=P.concat(st.P); st.T=T.concat(st.T); st.sp=new Array(k).fill(0).concat(st.sp); st.hot=new Array(k).fill(0).concat(st.hot); st.ev=st.ev.map(i=>i+k); st.version++; }
  }catch(e){ console.warn('extend',e); }
  st.extending=false; if(sym===S.symbol){ dirty.chart=true; schedule(); }
  requestAnalysis(sym,true);
}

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
    stores.clear(); chartSym=null; ensureStores(); buildScanner(); buildSelects();
    const now=Math.floor(Date.now()/1000);
    for(const sym of S.symbols){
      const st=stores.get(sym), depth=sym===S.symbol&&S.view!=='scanner'?Math.max(S.depth,SCAN_DEPTH):SCAN_DEPTH;
      const g=this.gen(sym,depth,now,isBoom(sym)?8000+Math.random()*4000:5000+Math.random()*4000);
      Object.assign(st,{P:g.P,T:g.T,sp:new Array(depth).fill(0),hot:new Array(depth).fill(0),ev:[],dec:4,loaded:true,targetDepth:depth}); st.version++;
      computeLive(st); markScan(sym); requestAnalysis(sym,sym===S.symbol);
    }
    dirty.chart=true; dirty.kpi=true; schedule();
    S.armedAt=Date.now()+15000;
    this.timer=setInterval(()=>{ for(const st of stores.values()){ const n=st.P.length; onTick(st,st.T[n-1]+1,+this.step(st.P[n-1],st.sym).toFixed(4)); } },1000);
  },
  stop(){ clearInterval(this.timer); this.timer=null; }
};
function showBanner(t){ $('bannerText').textContent=t; $('diagList').innerHTML=(Live.diag||[]).map(x=>`<li class="num">${esc(x)}</li>`).join(''); $('diag').hidden=!(Live.diag&&Live.diag.length); $('banner').hidden=false; }

/* ---------------- scanner ---------------- */
function buildScanner(){
  $('scanGrid').innerHTML=S.symbols.map(sym=>`<a class="scard" href="#analysis" data-sym="${esc(sym)}">
    <div class="scard-h"><span><i class="kind" style="background:var(${isBoom(sym)?'--up':'--down'})"></i><b>${esc(prettySym(sym))}</b></span><span class="state" data-s="none" data-f="state">جارٍ التحميل</span></div>
    <div class="price" data-f="price">—</div>
    <canvas data-f="spark" aria-hidden="true"></canvas>
    <div class="meter" title="مدة الانتظار نسبة إلى الفواصل السابقة"><i data-f="bar"></i></div>
    <div class="srow"><span>منذ آخر انفجار</span><span class="num" data-f="tss">—</span></div>
    <div class="srow"><span>أطول من الفواصل السابقة</span><span class="num" data-f="tssPct">—</span></div>
    <div class="srow"><span data-f="probLab">احتمال خلال ${S.H} تك (نموذج · نظري)</span><span class="num" data-f="prob">—</span></div>
    <div class="srow"><span>آخر انفجار</span><span class="num" data-f="last">—</span></div>
    <div class="srow"><span>متوسط الفاصل · المعلن</span><span class="num" data-f="avg">—</span></div>
  </a>`).join('');
  S.symbols.forEach(markScan); dirty.sort=true; schedule();
}
function renderScanCard(sym){
  const st=stores.get(sym), card=document.querySelector(`.scard[data-sym="${CSS.escape(sym)}"]`); if(!st||!card) return;
  const f=k=>card.querySelector(`[data-f="${k}"]`), L=st.live, A=st.A, n=st.P.length;
  if(st.error && !st.loaded){ f('state').textContent='تعذّر التحميل'; return; }
  if(!n) return;
  f('price').textContent=st.P[n-1].toFixed(st.dec);
  const stEl=f('state'), s=L?L.state:'none';
  stEl.dataset.s=A?(A.insufficient?'none':s):'none';
  stEl.textContent=!A?'جارٍ التحليل':A.insufficient?'بيانات قليلة':s==='hot'?'منطقة ساخنة':s==='watch'?'مراقبة':'عادية';
  if(card.dataset.s!==s && s==='hot'){ card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash'); }
  card.dataset.s=s;
  if(L){
    f('tss').textContent=fin(L.tss)?fmtInt(L.tss)+' تك':'—';
    f('tssPct').textContent=pct(L.tssPct,0);
    f('bar').style.width=(fin(L.tssPct)?L.tssPct*100:0)+'%';
    f('bar').style.background=fin(L.tssPct)&&L.tssPct>=0.9?'var(--zone)':'var(--ink-2)';
    f('prob').textContent=`${pct(L.prob)} · ${pct(L.theoH)}`;
    f('last').textContent=L.lastSpike?`${signed(L.lastSpike.size,2)} · ${ago(L.lastSpike.t)}`:'—';
  }
  if(A && !A.insufficient) f('avg').textContent=`${fmtInt(A.interval.mean)} · ${fmtInt(nominal(sym))}`;
  drawSpark(f('spark'),st);
}
function drawSpark(cv,st){
  const dpr=window.devicePixelRatio||1, w=cv.clientWidth||260, h=cv.clientHeight||56;
  if(cv.width!==Math.round(w*dpr)){ cv.width=Math.round(w*dpr); cv.height=Math.round(h*dpr); }
  const ctx=cv.getContext('2d'); ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,w,h);
  const n=st.P.length, K=Math.min(n,400), a=n-K; if(K<2) return;
  let mn=Infinity,mx=-Infinity; for(let i=a;i<n;i++){ mn=Math.min(mn,st.P[i]); mx=Math.max(mx,st.P[i]); }
  const pad=4, sx=i=>(i-a)/(K-1)*(w-2), sy=v=>h-pad-(v-mn)/((mx-mn)||1)*(h-2*pad);
  ctx.fillStyle=rgba(css('--zone'),.22);
  for(let i=a;i<n;i++) if(st.hot[i]) ctx.fillRect(sx(i),0,Math.max(1,(w-2)/K),h);
  ctx.strokeStyle=css('--ink-2'); ctx.lineWidth=1.5; ctx.beginPath();
  for(let i=a;i<n;i++){ const x=sx(i)+1,y=sy(st.P[i]); i===a?ctx.moveTo(x,y):ctx.lineTo(x,y); } ctx.stroke();
  ctx.fillStyle=css(isBoom(st.sym)?'--up':'--down');
  for(const e of st.ev) if(e>=a){ ctx.beginPath(); ctx.arc(sx(e)+1,sy(st.P[e]),3,0,7); ctx.fill(); }
}
function sortScanner(){
  const grid=$('scanGrid'), cards=[...grid.children];
  const key=c=>{ const st=stores.get(c.dataset.sym), L=st&&st.live;
    if(S.scanSort==='name') return S.symbols.indexOf(c.dataset.sym);
    if(S.scanSort==='tss') return -(L&&fin(L.tssPct)?L.tssPct:-1);
    return -(L&&fin(L.probPct)?L.probPct:-1); };
  const sorted=cards.slice().sort((a,b)=>key(a)-key(b));
  if(sorted.some((c,i)=>c!==cards[i])) sorted.forEach(c=>grid.appendChild(c));
}

/* ---------------- selects ---------------- */
function buildSelects(){
  const opts=`<optgroup label="Boom">${S.symbols.filter(isBoom).map(s=>`<option value="${esc(s)}">${esc(prettySym(s))}</option>`).join('')}</optgroup><optgroup label="Crash">${S.symbols.filter(s=>!isBoom(s)).map(s=>`<option value="${esc(s)}">${esc(prettySym(s))}</option>`).join('')}</optgroup>`;
  $('symSel').innerHTML=opts; $('labSym').innerHTML=opts; $('symSel').value=S.symbol; $('labSym').value=S.symbol;
}
function setSymbol(sym){
  if(!stores.has(sym)) return; S.symbol=sym; save(); $('symSel').value=sym; $('labSym').value=sym;
  $('labOut').querySelectorAll('[data-lab]').forEach(n=>n.remove()); $('labEmpty').hidden=false;
  if(S.view!=='scanner') ensureDepth(sym);
  dirty.chart=true; dirty.kpi=true; dirty.heavy=true; schedule(); applyChartTheme();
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
  lineS=chart.addLineSeries({lineWidth:2,priceLineVisible:true,lastValueVisible:true,crosshairMarkerRadius:4});
  candS=chart.addCandlestickSeries({visible:false,priceLineVisible:true});
  applyChartTheme(); return true;
}
function applyChartTheme(){
  if(chart){
    const muted=css('--muted'), line=css('--line'), surf=css('--surface');
    chart.applyOptions({layout:{background:{type:'solid',color:surf},textColor:muted,fontFamily:'IBM Plex Mono, monospace'},grid:{vertLines:{color:rgba(line,.5)},horzLines:{color:rgba(line,.7)}},rightPriceScale:{borderColor:line},timeScale:{borderColor:line}});
    lineS.applyOptions({color:css('--ink-2')});
    candS.applyOptions({upColor:css('--up'),downColor:css('--down'),borderUpColor:css('--up'),borderDownColor:css('--down'),wickUpColor:css('--up'),wickDownColor:css('--down')});
    $('lgSpike').style.background=css(isBoom(S.symbol)?'--up':'--down');
  }
  dirty.chart=true; S.symbols.forEach(markScan); schedule();
}
function bucketOf(t){ const b=+S.chartMode; return Math.floor(t/b)*b; }
function preFlags(st){ const n=st.P.length, f=new Uint8Array(n); for(const e of st.ev) for(let j=Math.max(0,e-S.H);j<e;j++) f[j]=1; return f; }
function renderChart(keep){
  if(!chart) return; const st=cur(); if(!st||!st.P.length){ return; }
  if(!st.loaded) return;
  if(!st.extending) setLoading(null);
  const n=st.P.length, preCol=rgba(css('--pre'),.24), hotCol=rgba(css('--zone'),.42), spCol=css(isBoom(st.sym)?'--up':'--down');
  const symChanged=chartSym!==st.sym; chartSym=st.sym;
  const range=(keep&&!symChanged)?chart.timeScale().getVisibleLogicalRange():null;
  const pf=preFlags(st);
  const prec={type:'price',precision:st.dec,minMove:Math.pow(10,-st.dec)};
  const markers=[]; const pos=isBoom(st.sym)?'belowBar':'aboveBar', shape=isBoom(st.sym)?'arrowUp':'arrowDown';
  if(S.chartMode==='tick'){
    const a=Math.max(0,n-60000), line=[], pre=[], hot=[];
    for(let i=a;i<n;i++){ line.push({time:st.T[i],value:st.P[i]}); if(pf[i]) pre.push({time:st.T[i],value:1,color:preCol}); if(st.hot[i]) hot.push({time:st.T[i],value:1,color:hotCol}); }
    lineS.applyOptions({visible:true,priceFormat:prec}); candS.applyOptions({visible:false});
    lineS.setData(line); candS.setData([]); preS.setData(pre); hotS.setData(hot);
    for(const e of st.ev) if(e>=a) markers.push({time:st.T[e],position:pos,color:spCol,shape,size:1});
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
    let lastB=null; for(const e of st.ev){ const b=bucketOf(st.T[e]); if(b!==lastB){ markers.push({time:b,position:pos,color:spCol,shape,size:1}); lastB=b; } }
    candS.setMarkers(markers.slice(-600)); lineS.setMarkers([]);
  }
  if(range) chart.timeScale().setVisibleLogicalRange(range); else showRange(S.range);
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
  const none=msg=>{ ['hazardFig','survFig','multiples','sizeFig','hourFig','rocFig','calibFig'].forEach(id=>$(id).innerHTML=''); $('hazardVerdict').innerHTML=`<div><p>${esc(msg)}</p></div>`; $('testVerdict').innerHTML=`<div><p>${esc(msg)}</p></div>`; $('testStats').innerHTML=''; $('econStats').innerHTML=''; $('survNote').textContent=''; $('fpTable').tBodies[0].innerHTML=`<tr><td colspan="5" class="muted">${esc(msg)}</td></tr>`; $('logTable').tBodies[0].innerHTML=''; };
  if(!A) return none('جارٍ التحليل…');
  if(A.insufficient) return none('لا توجد انفجارات كافية في العينة. زد عمق التاريخ أو خفّض حدّ الكشف.');
  renderHazard(st); renderSurvival(st); renderFingerprint(st); renderTest(st); renderMultiples(st); renderEcon(st); renderHours(st); renderLog(st);
}
const ICON_OK='<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6 10.5l2.6 2.5L14 7.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
const ICON_EDGE='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2l8 15H2z" fill="none" stroke="var(--zone)" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 8v4M10 14.5v.5" stroke="var(--zone)" stroke-width="1.8" stroke-linecap="round"/></svg>';
function verdict(el,edge,title,body){ el.dataset.v=edge?'edge':'none'; el.innerHTML=`${edge?ICON_EDGE:ICON_OK}<div><b>${esc(title)}</b><p>${esc(body)}</p></div>`; }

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

/* ---------------- alerts ---------------- */
const alertLog=[]; let unread=0, audio=null;
function fireAlert(st,kind,text){
  if(!S.alerts[kind]) return; if(S.alerts.onlyCur && st.sym!==S.symbol) return;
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
function beep(kind){ try{ if(!audio) audio=new (window.AudioContext||window.webkitAudioContext)(); const t0=audio.currentTime; const tones=kind==='spike'?[880,1320]:kind==='hot'?[660]:[520];
  tones.forEach((f,i)=>{ const o=audio.createOscillator(), g=audio.createGain(); o.frequency.value=f; o.type='sine'; g.gain.setValueAtTime(0.0001,t0+i*0.16); g.gain.exponentialRampToValueAtTime(0.25,t0+i*0.16+0.02); g.gain.exponentialRampToValueAtTime(0.0001,t0+i*0.16+0.15); o.connect(g).connect(audio.destination); o.start(t0+i*0.16); o.stop(t0+i*0.16+0.16); }); }catch(e){} }
function toast(text){ const el=document.createElement('div'); el.className='toast'; el.textContent=text; $('toasts').appendChild(el); while($('toasts').children.length>3) $('toasts').firstChild.remove(); setTimeout(()=>el.remove(),6000); }
function renderAlertLog(){ $('alertLog').innerHTML=alertLog.length?alertLog.map(a=>`<li><time>${new Date(a.t).toLocaleTimeString('en-GB',{hour12:false})} · ${esc(prettySym(a.sym))}</time><span>${esc(a.text)}</span></li>`).join(''):'<li class="muted">لا توجد تنبيهات بعد.</li>'; }
function openDrawer(open){ $('drawer').hidden=!open; $('scrim').hidden=!open; if(open){ unread=0; $('alertBadge').hidden=true; renderAlertLog(); $('closeDrawer').focus(); } }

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
function route(){
  const h=(location.hash||'').slice(1), v=['scanner','analysis','lab'].includes(h)?h:'scanner';
  S.view=v; ['scanner','analysis','lab'].forEach(x=>$('view-'+x).hidden=x!==v);
  document.querySelectorAll('.tabs a').forEach(a=>a.toggleAttribute('aria-current',a.dataset.view===v)); document.querySelectorAll('.tabs a').forEach(a=>{ if(a.dataset.view===v) a.setAttribute('aria-current','page'); });
  if(v!=='scanner'){ ensureDepth(S.symbol); dirty.chart=true; dirty.kpi=true; dirty.heavy=true; }
  else { S.symbols.forEach(markScan); dirty.sort=true; }
  schedule();
}
window.addEventListener('hashchange',route);
document.addEventListener('click',e=>{
  const card=e.target.closest('.scard'); if(card){ setSymbol(card.dataset.sym); return; }
  const mb=e.target.closest('#modeSeg button'); if(mb){ S.chartMode=mb.dataset.mode; save(); document.querySelectorAll('#modeSeg button').forEach(b=>b.setAttribute('aria-pressed',b===mb)); chartSym=null; dirty.chart=true; schedule(); return; }
  const rb=e.target.closest('#rangeSeg button'); if(rb){ S.range=+rb.dataset.range; document.querySelectorAll('#rangeSeg button').forEach(b=>b.setAttribute('aria-pressed',b===rb)); showRange(S.range); return; }
});
$('symSel').addEventListener('change',e=>setSymbol(e.target.value));
$('labSym').addEventListener('change',e=>setSymbol(e.target.value));
$('depth').addEventListener('change',e=>{ S.depth=+e.target.value; save(); ensureDepth(S.symbol); });
const reanalyzeAll=()=>{ S.symbols.forEach(s=>requestAnalysis(s,s===S.symbol)); };
$('horizon').addEventListener('change',e=>{ S.H=+e.target.value; save(); document.querySelectorAll('[data-f="probLab"]').forEach(n=>n.textContent=`احتمال خلال ${S.H} تك (نموذج · نظري)`); reanalyzeAll(); });
$('sens').addEventListener('change',e=>{ S.sens=+e.target.value; save(); reanalyzeAll(); });
$('scanSort').addEventListener('change',e=>{ S.scanSort=e.target.value; save(); dirty.sort=true; schedule(); });
$('retry').addEventListener('click',()=>{ setLoading('جارٍ الاتصال…'); connect(); });
$('wsGo').addEventListener('click',()=>{ S.customUrl=$('wsUrl').value.trim(); save(); openDrawer(false); connect(); });
$('openDrawer').addEventListener('click',()=>openDrawer(true));
$('closeDrawer').addEventListener('click',()=>openDrawer(false));
$('scrim').addEventListener('click',()=>openDrawer(false));
document.addEventListener('keydown',e=>{ if(e.key==='Escape' && !$('drawer').hidden) openDrawer(false); });
$('clearLog').addEventListener('click',()=>{ alertLog.length=0; renderAlertLog(); });
[['alHot','hot'],['alSpike','spike'],['alTss','tss'],['alOnlyCur','onlyCur']].forEach(([id,k])=>{ $(id).checked=!!S.alerts[k]; $(id).addEventListener('change',e=>{ S.alerts[k]=e.target.checked; save(); }); });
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
  $('themeBtn').addEventListener('click',()=>{ const dark=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase()==='#0c131e'; S.theme=dark?'light':'dark'; document.documentElement.dataset.theme=S.theme; save(); applyChartTheme(); }); }
const tip=$('tip');
document.addEventListener('mousemove',e=>{ const t=e.target.closest&&e.target.closest('[data-tip]');
  if(!t){ tip.hidden=true; return; } tip.textContent=''; t.dataset.tip.split('\n').forEach((l,i)=>{ if(i) tip.appendChild(document.createElement('br')); tip.appendChild(document.createTextNode(l)); });
  tip.hidden=false; const w=tip.offsetWidth,h=tip.offsetHeight; let x=e.clientX+14,y=e.clientY+14; if(x+w>innerWidth-8) x=e.clientX-w-14; if(y+h>innerHeight-8) y=e.clientY-h-14; tip.style.left=x+'px'; tip.style.top=y+'px'; });
const mq=matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener&&mq.addEventListener('change',applyChartTheme);
new MutationObserver(applyChartTheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
setInterval(()=>{ if(S.view==='scanner') { S.symbols.forEach(markScan); schedule(); } },5000);

/* ---------------- boot ---------------- */
restore();
$('depth').value=String(S.depth); $('horizon').value=String(S.H); $('sens').value=String(S.sens); $('scanSort').value=S.scanSort; $('wsUrl').value=S.customUrl||'';
document.querySelectorAll('#modeSeg button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===S.chartMode));
ensureStores(); buildScanner(); buildSelects(); initChart(); route(); setLoading('جارٍ الاتصال بـ Deriv…');
connect();
})();
