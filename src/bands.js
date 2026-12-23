/* ---------------- RSI + Bollinger candidates: ten indices, ten timeframes ----------------
   Same formulas and rules as tradingview/RsiBollinger_*.pine: signals are read when a candle closes, a trade fills at the next open,
   the stop and the target are judged when a candle closes. L? and S? are candidates, not an edge. */
const BR=(()=>{
  const TFS=[['M1',60],['M2',120],['M3',180],['M5',300],['M10',600],['M15',900],['M30',1800],['H1',3600],['H2',7200],['H4',14400]], SEC=Object.fromEntries(TFS), KEYS=TFS.map(x=>x[0]);
  const BASE={60:['M1','M2','M3'],300:['M5','M10'],900:['M15','M30'],3600:['H1'],7200:['H2'],14400:['H4']}, WARM=450, KEEP=2000;
  const P=(rsi,bb,sd,buy,sell,o)=>Object.assign({rsi,bb,sd,buy,sell,win:0,type:0,side:2,inv:false,flt:0,sl:2,tp:3},o);
  const PRESETS={orig:P(6,200,2,50,50),m2:P(6,60,1.5,50,50),m15:P(6,150,2.5,30,70),m30:P(10,200,1.5,50,50)};

  /* ---- calculation ---- */
  function rma(x,n){ const o=new Float64Array(x.length).fill(NaN); let s=0,c=0; for(let i=0;i<x.length;i++){ if(!(x[i]===x[i])) continue; if(c<n){ s+=x[i]; if(++c===n) o[i]=s/n; } else o[i]=(o[i-1]*(n-1)+x[i])/n; } return o; }
  function rsi(c,n){ const u=new Float64Array(c.length), d=new Float64Array(c.length); u[0]=d[0]=NaN; for(let i=1;i<c.length;i++){ const k=c[i]-c[i-1]; u[i]=Math.max(k,0); d[i]=Math.max(-k,0); } const a=rma(u,n), b=rma(d,n); return a.map((v,i)=>v!==v?NaN:b[i]===0?100:v===0?0:100-100/(1+v/b[i])); }
  function bands(c,n,k){ const m=c.length, mid=new Float64Array(m).fill(NaN), up=mid.slice(), lo=mid.slice(), z=c[0]; let s=0,q=0; for(let i=0;i<m;i++){ const v=c[i]-z; s+=v; q+=v*v; if(i>=n){ const w=c[i-n]-z; s-=w; q-=w*w; } if(i>=n-1){ const a=s/n, d=k*Math.sqrt(Math.max(0,q/n-a*a)); mid[i]=a+z; up[i]=a+z+d; lo[i]=a+z-d; } } return {mid,up,lo}; }
  function atr(b,n){ const x=new Float64Array(b.c.length); for(let i=0;i<x.length;i++){ x[i]=b.h[i]-b.l[i]; if(i) x[i]=Math.max(x[i],Math.abs(b.h[i]-b.c[i-1]),Math.abs(b.l[i]-b.c[i-1])); } return rma(x,n); }
  /* sg: +1 buy, -1 sell, read at the close of each finished candle. dir: +1 Boom, -1 Crash. side 0 = only with the slow drift, 1 = only with the spike.
     type 0 = back inside the bands, 1 = out of the bands, 2 = across the middle line. flt 1 = only with the direction of the last 100 candles, 2 = only against it */
  function signals(b,p,dir){
    const c=b.c, n=c.length, r=rsi(c,p.rsi), B=bands(c,p.bb,p.sd), sg=new Int8Array(n); let pu=-1e9,pd=-1e9,ru=-1e9,rd=-1e9;
    for(let i=1;i<n;i++){
      if(p.type===2){ if(c[i]>B.mid[i]&&c[i-1]<=B.mid[i-1]) pu=i; if(c[i]<B.mid[i]&&c[i-1]>=B.mid[i-1]) pd=i; } else if(p.type===0){ if(c[i]>B.lo[i]&&c[i-1]<=B.lo[i-1]) pu=i; if(c[i]<B.up[i]&&c[i-1]>=B.up[i-1]) pd=i; } else { if(c[i]>B.up[i]&&c[i-1]<=B.up[i-1]) pu=i; if(c[i]<B.lo[i]&&c[i-1]>=B.lo[i-1]) pd=i; }
      if(r[i]>p.buy&&r[i-1]<=p.buy) ru=i; if(r[i]<p.sell&&r[i-1]>=p.sell) rd=i;
      let g=(pu===i||ru===i)&&i-pu<=p.win&&i-ru<=p.win?1:(pd===i||rd===i)&&i-pd<=p.win&&i-rd<=p.win?-1:0; if(!g) continue;
      if(p.inv) g=-g; if(p.side===0&&g===dir||p.side===1&&g!==dir) continue; if(p.flt){ const m=i<100?0:Math.sign(c[i]-c[i-100])*g; if(p.flt===1?m<=0:m>=0) continue; } sg[i]=g; }
    return {r,B,sg};
  }
  /* one position at a time, opposite signals ignored while it is open; result in units of the stop, after cost (share of the price).
     tp 0 = no target: the stop trails the best price of the earlier candles by sl ATR */
  function trades(b,sg,A,p,cost,from){
    const o=[], n=b.c.length; let free=0, open=null;
    for(let i=0;i<n-1;i++){ const g=sg[i]; if(!g||i<free||!(A[i]>0)||(from&&b.t[i]<from)) continue;
      const e=b.o[i+1], u=p.sl*A[i], tg=p.tp?e+g*p.tp*A[i]:g*Infinity; let st=e-g*u, x=-1; for(let j=i+1;j<n-1;j++){ if(g>0?(b.l[j]<=st||b.h[j]>=tg):(b.h[j]>=st||b.l[j]<=tg)){ x=j+1; break; } if(!p.tp) st=g>0?Math.max(st,b.h[j]-u):Math.min(st,b.l[j]+u); }
      if(x<0){ open={i:i+1,t:b.t[i+1],g,e,st,tg,u}; break; }
      o.push({i:i+1,x,t:b.t[i+1],xt:b.t[x],g,e,px:b.o[x],r:(g*(b.o[x]-e)-cost*e)/u}); free=x; }
    return {o,open};
  }
  function stats(o){ let n=0,w=0,s=0,q=0,g=0,l=0,pk=0,dd=0; for(const {r} of o){ n++; s+=r; q+=r*r; if(r>0){ w++; g+=r; } else l-=r; pk=Math.max(pk,s); dd=Math.max(dd,pk-s); } const m=s/n, v=(q-n*m*m)/(n-1); return {n,net:s,pf:l>0?g/l:NaN,dd,win:w/n,t:n>2&&v>0?m/Math.sqrt(v/n):NaN}; }

  /* ---- candles ---- */
  const D={}, Q={busy:false,done:new Set()}; let onClose=null;
  const mk=()=>({t:[],o:[],h:[],l:[],c:[],v:0});
  function aggregate(rows,sec){ const b=mk(); for(const r of rows){ const k=Math.floor(r[0]/sec)*sec, n=b.t.length-1; if(n>=0&&b.t[n]===k){ b.h[n]=Math.max(b.h[n],r[2]); b.l[n]=Math.min(b.l[n],r[3]); b.c[n]=r[4]; } else { b.t.push(k); b.o.push(r[1]); b.h.push(r[2]); b.l.push(r[3]); b.c.push(r[4]); } } if(rows.length&&rows[0][0]%sec) ['t','o','h','l','c'].forEach(k=>b[k].shift()); return b; }
  const get=(sym,tf)=>D[sym]&&D[sym][tf];
  function put(sym,sec,rows){ D[sym]=D[sym]||{}; for(const tf of BASE[sec]) D[sym][tf]=aggregate(rows,SEC[tf]); }
  async function candles(sym,sec,o){ for(let k=0;;k++){ try{ const r=await wsSend(Object.assign({ticks_history:sym,style:'candles',granularity:sec,count:KEEP,end:'latest'},o)); return (r.candles||[]).map(c=>[+c.epoch,+c.open,+c.high,+c.low,+c.close]).filter(c=>c[0]%sec===0); } catch(e){ if(k>=5||!Live.ws||Live.ws.readyState!==1) throw e; await sleep(/RateLimit/i.test(e&&e.code||'')?7000:1500); } } }
  /* the tick that closes a candle belongs to the next one; a hole in the ticks means the series must be fetched again */
  function tick(sym,t,p){ const d=D[sym]; if(!d) return; for(const [tf,sec] of TFS){ const b=d[tf]; if(!b||!b.t.length) continue; const k=Math.floor(t/sec)*sec, n=b.t.length-1;
      if(k===b.t[n]){ if(p>b.h[n]) b.h[n]=p; if(p<b.l[n]) b.l[n]=p; b.c[n]=p; }
      else if(k===b.t[n]+sec){ b.t.push(k); b.o.push(p); b.h.push(p); b.l.push(p); b.c.push(p); if(b.t.length>KEEP+400) ['t','o','h','l','c'].forEach(q=>b[q].splice(0,400)); b.v++; onClose&&onClose(sym,tf); }
      else if(k>b.t[n]) Q.done.delete(sym+baseOf(tf)); } }
  const baseOf=tf=>+Object.keys(BASE).find(s=>BASE[s].includes(tf));
  /* six requests per index give all ten timeframes; what is on screen goes first */
  function next(sym,tf){ let best=null, q=9; for(const s of S.symbols) for(const sec of Object.keys(BASE)){ if(Q.done.has(s+sec)) continue; const k=(s===sym?0:2)+(BASE[sec].includes(tf)?0:1); if(k<q){ q=k; best=[s,+sec]; } } return best; }
  async function load(want,note){
    if(Q.busy||S.mode!=='live') return; Q.busy=true; const ws=Live.ws;
    try{ for(let j;(j=next(...want()))&&Live.ws===ws&&S.mode==='live';){ const rows=await candles(j[0],j[1]); if(S.mode!=='live') break; put(j[0],j[1],rows); Q.done.add(j[0]+j[1]); note(j[0],j[1]); await sleep(600); } }
    catch(e){} finally{ Q.busy=false; }
  }
  /* candles from `from` until now: older pages are fetched once and kept */
  const older={};
  async function since(sym,tf,from){
    const b=get(sym,tf); if(!b||!b.t.length) return null; const k=sym+tf, sec=SEC[tf]; let o=older[k]; if(!o||o[o.length-1][0]<b.t[0]-sec) o=older[k]=[];
    let a=o.length?o[0][0]:b.t[0]; while(a>from&&S.mode==='live'){ const r=(await candles(sym,sec,{end:a-1,count:Math.min(KEEP,Math.ceil((a-from)/sec)+2)})).filter(c=>c[0]<a); if(!r.length) break; o.unshift(...r); a=r[0][0]; await sleep(600); }
    const h=o.filter(c=>c[0]<b.t[0]); return {t:h.map(c=>c[0]).concat(b.t),o:h.map(c=>c[1]).concat(b.o),h:h.map(c=>c[2]).concat(b.h),l:h.map(c=>c[3]).concat(b.l),c:h.map(c=>c[4]).concat(b.c)}; }
  /* no connection: simulated candles with the same spike rate and drift, ending at the simulated price */
  function fake(sym,price,now){ const N=nominal(sym), s=dirOf(sym), J=N/100+4, z=()=>Math.sqrt(-2*Math.log(1-Math.random()))*Math.cos(6.2832*Math.random()); D[sym]={};
    for(const [tf,sec] of TFS){ const n=700, m=12, q=sec/m/N, b=mk(); let p=0; for(let i=0;i<n;i++){ b.t.push(Math.floor(now/sec)*sec-(n-1-i)*sec); let h=p,l=p; b.o.push(p); for(let j=0;j<m;j++){ let c=0; if(q>4) c=Math.max(0,q+Math.sqrt(q)*z()); else for(let u=Math.random(),e=Math.exp(-q),f=e;u>f;){ c++; e*=q/c; f+=e; if(c>60) break; } p+=s*J*(c-q)/price+.024*Math.sqrt(sec/m)*z()/price; h=Math.max(h,p); l=Math.min(l,p); } b.h.push(h); b.l.push(l); b.c.push(p); }
      for(const k of ['o','h','l','c']) b[k]=b[k].map(v=>price*Math.exp(v-p)); D[sym][tf]=b; } }
  return {TFS,KEYS,SEC,WARM,PRESETS,P,rsi,bands,atr,signals,trades,stats,aggregate,get,D,Q,load,next,since,tick,fake,reset(){ for(const k in D) delete D[k]; for(const k in older) delete older[k]; Q.done.clear(); },set onClose(f){ onClose=f; }};
})();
