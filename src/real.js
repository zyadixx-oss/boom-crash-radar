/* ---------------- Real markets: the ten-month rule. Pure functions, no DOM ---------------- */
const RL=(()=>{
  const COST=.001, HAIR=.0025, N=10;                       // cost per side; what cash loses against T-bills in a year; months in the mean
  const ym=t=>new Date(t*1000).toISOString().slice(0,7);
  const nextYm=(m,k=1)=>{ let [y,q]=m.split('-').map(Number); q+=k-1; y+=Math.floor(q/12); q=((q%12)+12)%12; return y+'-'+String(q+1).padStart(2,'0'); };
  let D=null;
  function data(raw){ if(D) return D; D={n:raw.sig[0].length,sig:raw.sig,ret:raw.ret.map(s=>s.split(',').map(v=>v===''?0:+v/1e4)),rf:raw.rf.split(',').map(v=>+v/1e6)}; D.months=Array.from({length:D.n},(_,i)=>nextYm(raw.from,i)); return D; }
  /* month by month since 1997 for the chosen markets: the rule, always holding, and cash. Decisions use the month before. */
  function hist(raw,use){
    const d=data(raw), run=timed=>{ let dr=use.map(()=>0); const out=[];
      for(let t=1;t<d.n;t++){ const ok=use.filter(j=>d.sig[j][t-1]!=='-').length, w=use.map(j=>{ const s=d.sig[j][t-1]; return ok&&(timed?s==='1':s!=='-')?1/ok:0; });
        const inv=w.reduce((a,b)=>a+b,0), turn=w.reduce((a,b,i)=>a+Math.abs(b-dr[i]),0), g=w.reduce((a,b,i)=>a+b*d.ret[use[i]][t],0);
        out.push(ok?g+(1-inv)*Math.max(0,d.rf[t]-HAIR/12)-turn*COST:0); const v=w.map((b,i)=>b*(1+d.ret[use[i]][t])), tot=v.reduce((a,b)=>a+b,0)+1-inv; dr=v.map(x=>x/tot); }
      return out; };
    return {months:d.months.slice(1),timed:run(true),held:run(false),cash:d.rf.slice(1).map(x=>Math.max(0,x-HAIR/12)),rf:d.rf.slice(1)};
  }
  function stats(r,rf){
    const n=r.length, x=r.map((v,i)=>v-rf[i]), mean=x.reduce((a,b)=>a+b,0)/n, sd=Math.sqrt(x.reduce((a,b)=>a+(b-mean)**2,0)/(n-1)); let e=1,pk=1,dd=0; const eq=[1]; r.forEach(v=>{ e*=1+v; eq.push(e); pk=Math.max(pk,e); dd=Math.max(dd,1-e/pk); });
    let lose=0,worst=9,c=0; for(let i=12;i<eq.length;i++){ const q=eq[i]/eq[i-12]-1; c++; if(q<0) lose++; worst=Math.min(worst,q); }
    return {years:n/12,cagr:Math.pow(e,12/n)-1,ex:mean*12,lo:(mean-1.96*sd/Math.sqrt(n))*12,dd,worst12:worst,lose12:lose/c,eq};
  }
  function byYear(months,r){ const o=new Map(); months.forEach((m,i)=>{ const y=m.slice(0,4); o.set(y,(o.has(y)?o.get(y):1)*(1+r[i])); }); return [...o].map(([y,v])=>[y,v-1]); }
  function rng(s){ return ()=>{ s|=0; s=s+0x6D2B79F5|0; let t=Math.imul(s^s>>>15,1|s); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
  /* many possible futures, each built from random twelve-month pieces of the past */
  function plan(r,o){
    const R=rng(o.seed||11), T=Math.max(1,Math.round(o.years*12)), P=o.paths||2000, end=[]; let low=0; const dep=o.start+o.add*T;
    for(let p=0;p<P;p++){ let v=o.start,i=0; for(let t=0;t<T;t++){ if(t%12===0) i=Math.floor(R()*(r.length-11)); v=(v+o.add)*(1+r[i+t%12]); } end.push(v); if(v<dep) low++; }
    end.sort((a,b)=>a-b); const q=k=>end[Math.min(P-1,Math.floor(k*P))]; return {dep,bad:q(.1),mid:q(.5),good:q(.9),pLoss:low/P};
  }
  /* closes: Map month -> last close of that month */
  function monthEnds(candles,into){ const m=into||new Map(); candles.forEach(c=>m.set(ym(c[0]),c[1])); return m; }
  function signal(closes,month){ let s=0; for(let k=0;k<N;k++){ const v=closes.get(nextYm(month,-k)); if(!(v>0)) return null; s+=v; } const mean=s/N, last=closes.get(month); return {on:last>mean,mean,last,gap:last/mean-1}; }
  /* $100 followed from t0 with live closes. candles[j] = [[epoch, close], …] daily; closes[j] = month ends */
  function race(use,candles,closes,t0,timed){
    const start=ym(t0), px=use.map(j=>{ let v=NaN; for(const c of candles[j]) if(c[0]<t0) v=c[1]; else break; return v; }); if(px.some(v=>!(v>0))) return null;
    const days=[...new Set(use.flatMap(j=>candles[j].filter(c=>c[0]>=t0).map(c=>c[0])))].sort((a,b)=>a-b), at=use.map(j=>candles[j].findIndex(c=>c[0]>=t0)); let unit=use.map(()=>0), cash=100, cur=null, val=100, trades=0; const path=[];
    const reb=m=>{ const g=use.map(j=>signal(closes[j],nextYm(m,-1))); if(g.some(x=>!x)) return false; const w=g.map(x=>(timed?x.on:true)?1/use.length:0), V=cash+unit.reduce((a,u,i)=>a+u*px[i],0); let fee=0; const nu=w.map((x,i)=>{ const b=V*x, d=Math.abs(b-unit[i]*px[i]); fee+=d*COST; if((x>0)!==(unit[i]>0)) trades++; return b/px[i]; }); cash=V-nu.reduce((a,u,i)=>a+u*px[i],0)-fee; unit=nu; return true; };
    if(!reb(start)) return null; cur=start; val=cash+unit.reduce((a,u,i)=>a+u*px[i],0);
    for(const d of days){ const m=ym(d); if(m!==cur){ if(!reb(m)) return null; cur=m; } use.forEach((j,i)=>{ const c=candles[j]; while(at[i]>=0&&at[i]<c.length&&c[at[i]][0]<=d) px[i]=c[at[i]++][1]; }); val=cash+unit.reduce((a,u,i)=>a+u*px[i],0); path.push([d,val]); }
    return {val,path,trades,inside:unit.filter(u=>u>0).length};
  }
  /* The best Boom/Crash candidate: hourly candles, one trade at a time in the spike direction, stop two average ranges, target three times the stop, 1% at risk. c = [epoch,open,high,low,close]; the stop comes first when one candle touches both */
  function ride(c,t0,g,bp){
    let eq=1,n=0,win=0,i=14,open=null; while(i<c.length&&c[i][0]<t0) i++;
    while(i<c.length){ let s=0; for(let k=i-14;k<i;k++){ const pc=k?c[k-1][4]:c[k][1]; s+=Math.max(c[k][2],pc)-Math.min(c[k][3],pc); } const d=2*s/14, e=c[i][1], sl=e-g*d, tp=e+3*g*d; let x=null, k=i;
      for(;k<c.length;k++){ if((g>0?c[k][3]-sl:sl-c[k][2])<=0){ x=-1; break; } if((g>0?c[k][2]-tp:tp-c[k][3])>=0){ x=3; break; } }
      if(x===null){ open={r:g*(c[c.length-1][4]-e)/d}; break; } const r=x-bp*1e-4*e/d; eq*=1+.01*r; n++; if(r>0) win++; i=k+1; }
    return {eq,n,win,open};
  }
  return {hist,stats,byYear,plan,monthEnds,signal,race,ride,ym,nextYm,data,N,COST};
})();
