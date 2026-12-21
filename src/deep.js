/* Deep engine: heavy research that runs in its own worker pool so live analysis never waits.
   1. Boosted trees on ~50 causal features, pooled over every index, scored only on later data.
   2. Plan factory: tens of thousands of hunting plans per run, compared with the same search on a shuffled market.
   Self-contained apart from BCEngine: the source is stringified into the worker. */
function BCDeep(E){
'use strict';
const {quant,detect,pNorm2}=E, fin=Number.isFinite;
function rng(seed){ let x=(seed>>>0)||1; return ()=>{ x^=x<<13; x>>>=0; x^=x>>17; x^=x<<5; x>>>=0; return x/4294967296; }; }
const clip=(v,a)=>v>a?a:v<-a?-a:v;

/* ---------- per-index context: everything below only looks backwards ---------- */
function context(P,T,s,N,sens,dec,pre){
  const n=P.length, D=pre||detect(P,s,sens||8), {d,sp,sig,mu}=D, ev=D.ev;
  const nm=new Float64Array(n), ab=new Float64Array(n), sq=new Float64Array(n), last=new Int32Array(n).fill(-1), evIdx=new Int32Array(n).fill(-1);
  let k=-1; for(let i=1;i<n;i++){ const ok=!sp[i], v=ok?(d[i]-mu)/sig*s:0; nm[i]=nm[i-1]+v; ab[i]=ab[i-1]+Math.abs(v); sq[i]=sq[i-1]+v*v;
    if(sp[i]&&!sp[i-1]) k++; evIdx[i]=k; last[i]=sp[i]?i:last[i-1]; }
  const size=new Float64Array(ev.length), endOf=new Int32Array(ev.length);
  for(let j=0;j<ev.length;j++){ let e=ev[j]; while(e+1<n&&sp[e+1]) e++; endOf[j]=e; size[j]=Math.abs(P[e]-P[ev[j]-1]); }
  const ss=Float64Array.from(size); ss.sort(); const med=pre&&pre.medSize||quant(ss,.5)||1;
  const ema=[20,50,200].map(w=>{ const a=2/(w+1), o=new Float64Array(n); o[0]=P[0]; for(let i=1;i<n;i++) o[i]=o[i-1]+a*(P[i]-o[i-1]); return o; });
  const rsi=[14,50].map(w=>{ const o=new Float64Array(n).fill(50); let g=0,l=0; for(let i=1;i<n;i++){ const v=s*d[i]; g+=(Math.max(v,0)-g)/w; l+=(Math.max(-v,0)-l)/w; o[i]=g+l>0?100*g/(g+l):50; } return o; });
  const mean=pre&&pre.mean||(ev.length>1?(ev[ev.length-1]-ev[0])/(ev.length-1):N);
  return {P,T,s,N,n,d,sp,ev,sig,mu,nm,ab,sq,last,evIdx,size,endOf,med,ema,rsi,mean,dec:dec||2,thr:D.thr};
}

/* ---------- features ---------- */
const DF=[];
const G={mem:'الانتظار والتكرار',mom:'الزخم',vol:'التذبذب',pos:'موقع السعر',last:'آخر التكات',num:'أرقام السعر',time:'الوقت',cross:'المؤشرات الأخرى'};
const add=(g,k,name,f)=>DF.push({g,k,name,f});
const win=(a,i,w)=>a[i]-a[Math.max(0,i-w)];
add('mem','tss','التكات منذ آخر انفجار',(c,i)=>c.last[i]<0?NaN:(i-c.last[i])/c.N);
[1,2,3].forEach(j=>add('mem','gap'+j,j===1?'الفاصل السابق':`الفاصل قبل ${j}`,(c,i)=>{ const k=c.evIdx[i]-j+1; return k<1?NaN:(c.ev[k]-c.ev[k-1])/c.N; }));
add('mem','gap5','متوسط آخر 5 فواصل',(c,i)=>{ const k=c.evIdx[i]; return k<5?NaN:(c.ev[k]-c.ev[k-5])/5/c.N; });
[2,5,10].forEach(m=>add('mem','cnt'+m,`عدد الانفجارات في آخر ${m}× الفاصل`,(c,i)=>{ const w=i-m*c.N; if(w<0) return NaN; const a=c.evIdx[w|0]; return c.evIdx[i]-a; }));
add('mem','size1','حجم آخر انفجار',(c,i)=>c.evIdx[i]<0?NaN:c.size[c.evIdx[i]]/c.med);
add('mem','size2','حجم الانفجار قبل الأخير',(c,i)=>c.evIdx[i]<1?NaN:c.size[c.evIdx[i]-1]/c.med);
add('mem','retr','نسبة استرجاع آخر انفجار',(c,i)=>{ const k=c.evIdx[i]; return k<0?NaN:clip(c.s*(c.P[c.endOf[k]]-c.P[i])/c.size[k],20); });
add('mem','bled','النزف منذ آخر انفجار',(c,i)=>{ const k=c.evIdx[i]; return k<0?NaN:c.s*(c.P[c.endOf[k]]-c.P[i])/c.med; });
[5,10,20,50,100,200].forEach(w=>add('mom','dr'+w,`زخم ${w} تك`,(c,i)=>i<w?NaN:win(c.nm,i,w)/Math.sqrt(w)));
[0,1].forEach(j=>add('mom','rsi'+j,`RSI ${[14,50][j]}`,(c,i)=>c.rsi[j][i]));
[5,20,100].forEach(w=>add('vol','ab'+w,`متوسط حجم الحركة ${w} تك`,(c,i)=>i<w?NaN:win(c.ab,i,w)/w));
add('vol','vr','تذبذب 10 ÷ 100',(c,i)=>{ if(i<100) return NaN; const b=win(c.sq,i,100)/100; return b>0?Math.sqrt(win(c.sq,i,10)/10/b):NaN; });
add('vol','ac','ارتباط ذاتي 50 تك',(c,i)=>{ if(i<52) return NaN; let a=0,b=0; for(let j=i-49;j<=i;j++){ const x=c.sp[j]?0:c.d[j]-c.mu, y=c.sp[j-1]?0:c.d[j-1]-c.mu; a+=x*y; b+=x*x; } return b>0?a/b:0; });
[0,1,2].forEach(j=>add('pos','ema'+j,`البعد عن EMA${[20,50,200][j]}`,(c,i)=>c.s*(c.P[i]-c.ema[j][i])/c.sig));
[100,500].forEach(w=>add('pos','rng'+w,`موقع السعر في مدى ${w} تك`,(c,i)=>{ if(i<w) return NaN; let lo=Infinity,hi=-Infinity; for(let j=i-w;j<=i;j++){ const p=c.P[j]; if(p<lo) lo=p; if(p>hi) hi=p; } const v=hi>lo?(c.P[i]-lo)/(hi-lo):.5; return c.s>0?v:1-v; }));
for(let j=0;j<6;j++) add('last','x'+j,j?`التك قبل ${j}`:'آخر تك',(c,i)=>i-j<1?NaN:clip(c.s*(c.d[i-j]-c.mu)/c.sig,6));
add('last','up','تكات متتالية مع الانفجار',(c,i)=>{ let k=0; while(k<40&&i-k>0&&!c.sp[i-k]&&c.s*c.d[i-k]>0) k++; return k; });
add('last','dn','تكات متتالية ضد الانفجار',(c,i)=>{ let k=0; while(k<40&&i-k>0&&!c.sp[i-k]&&c.s*c.d[i-k]<0) k++; return k; });
const digs=(c,i,m)=>{ const f=Math.pow(10,Math.min(c.dec,3)); return ((Math.round(c.P[i]*f)%m)+m)%m; };
add('num','dig','آخر رقم في السعر',(c,i)=>digs(c,i,10));
add('num','dig2','آخر رقمين',(c,i)=>digs(c,i,100));
add('num','frac','البعد عن رقم صحيح',(c,i)=>Math.abs(c.P[i]-Math.round(c.P[i])));
add('num','r10','البعد عن مضاعف 10',(c,i)=>Math.abs(c.P[i]-Math.round(c.P[i]/10)*10));
add('time','sec','الثانية من الدقيقة',(c,i)=>c.T[i]%60);
add('time','min','الدقيقة من الساعة',(c,i)=>Math.floor(c.T[i]/60)%60);
add('time','hr','الساعة من اليوم',(c,i)=>Math.floor(c.T[i]/3600)%24);
const lbT=(a,t)=>{ let lo=0,hi=a.length; while(lo<hi){ const m=(lo+hi)>>1; if(a[m]<=t) lo=m+1; else hi=m; } return lo; };
const since=(a,t)=>{ const k=lbT(a,t); return k?Math.min(3600,t-a[k-1]):NaN; };
add('cross','same','ثوانٍ منذ انفجار مؤشر من نفس النوع',(c,i)=>c.X?since(c.X.same,c.T[i]):NaN);
add('cross','opp','ثوانٍ منذ انفجار من النوع المعاكس',(c,i)=>c.X?since(c.X.opp,c.T[i]):NaN);
add('cross','twin','ثوانٍ منذ انفجار المؤشر التوأم',(c,i)=>c.X?since(c.X.twin,c.T[i]):NaN);
[10,60].forEach(w=>add('cross','n'+w,`انفجارات السوق في آخر ${w} ث`,(c,i)=>c.X?(lbT(c.X.same,c.T[i])-lbT(c.X.same,c.T[i]-w))+(lbT(c.X.opp,c.T[i])-lbT(c.X.opp,c.T[i]-w)):NaN));
const NF=DF.length, NB=32;

/* ---------- case-control matrix: every pre-spike tick + a fixed number of ordinary ticks per spike, per index.
   One index is expanded at a time, so memory stays near a single context. ---------- */
function matrix(input,negPer,maxPos,prog){
  const det=input.map(q=>detect(q.P,q.s,q.sens||8)), tm=det.map((D,i)=>Float64Array.from(D.ev,e=>input[i].T[e])), parts=[], R=rng(20240607); let ticks=0;
  input.forEach((q,si)=>{
    const c=context(q.P,q.T,q.s,q.N,q.sens,q.dec,det[si]); ticks+=c.n; det[si]=null;
    const same=[],opp=[]; let twin=new Float64Array(0); input.forEach((z,j)=>{ if(j===si) return; const tgt=z.s===q.s?same:opp; for(const t of tm[j]) tgt.push(t); if(z.s!==q.s&&z.N===q.N) twin=tm[j]; });
    c.X={same:Float64Array.from(same).sort(),opp:Float64Array.from(opp).sort(),twin};
    const st=new Uint8Array(c.n+1); c.ev.forEach(e=>st[e]=1);
    const lo=Math.max(600,c.ev.length?c.ev[0]+1:600); let pos=c.ev.filter(e=>e-1>=lo&&!c.sp[e-1]); if(maxPos&&pos.length>maxPos) pos=pos.slice(-maxPos); prog&&prog((si+1)/input.length); if(pos.length<10) return;
    const from=pos[0]-1, idx=[], lab=[]; pos.forEach(e=>{ idx.push(e-1); lab.push(1); });
    const want=pos.length*negPer; let got=0,guard=0; while(got<want&&guard++<want*4){ const i=from+Math.floor(R()*(c.n-1-from)); if(c.sp[i]||st[i+1]) continue; idx.push(i); lab.push(0); got++; }
    parts.push({t:Float64Array.from(idx,i=>c.T[i]),y:lab,X:DF.map(f=>Float32Array.from(idx,i=>f.f(c,i))),sz:Float32Array.from(idx,(i,r)=>lab[r]?Math.log(c.size[c.evIdx[i+1]]/c.med):0)});
  });
  const ref=[]; parts.forEach((q,k)=>{ for(let r=0;r<q.y.length;r++) ref.push([q.t[r],k,r]); }); ref.sort((x,y)=>x[0]-y[0]);
  const m=ref.length, X=Array.from({length:NF},()=>new Float32Array(m)), y=new Uint8Array(m), sz=new Float32Array(m);
  for(let r=0;r<m;r++){ const q=parts[ref[r][1]], j=ref[r][2]; y[r]=q.y[j]; sz[r]=q.sz[j]; for(let f=0;f<NF;f++) X[f][r]=q.X[f][j]; }
  return {m,X,y,sz,ticks,idx:parts.length};
}
function binner(X,m,trainEnd){ // edges learnt from the training part only; bin 0 = missing
  return X.map(x=>{ const v=[]; const st=Math.max(1,Math.floor(trainEnd/8000)); for(let r=0;r<trainEnd;r+=st) if(fin(x[r])) v.push(x[r]); v.sort((a,b)=>a-b);
    const e=[]; if(v.length) for(let b=1;b<NB-1;b++){ const q=v[Math.floor((v.length-1)*b/(NB-1))]; if(!e.length||q>e[e.length-1]) e.push(q); } return e; });
}
function applyBins(X,edges,m){ return X.map((x,f)=>{ const e=edges[f], o=new Uint8Array(m); for(let r=0;r<m;r++){ const v=x[r]; if(!fin(v)) continue; let lo=0,hi=e.length; while(lo<hi){ const md=(lo+hi)>>1; if(v>e[md]) lo=md+1; else hi=md; } o[r]=lo+1; } return o; }); }

/* ---------- gradient-boosted trees (histogram, level-wise) ---------- */
function gbdt(B,y,n,o){
  const {trees=60,depth=4,lr=.08,lam=5,minH=8,seed=5,loss='log'}=o||{}, R=rng(seed), nf=B.length;
  let my=0; for(let r=0;r<n;r++) my+=y[r]; my/=n; const base=loss==='log'?Math.log(my/(1-my)):my;
  const F=new Float32Array(n).fill(base), g=new Float32Array(n), h=new Float32Array(n), node=new Int8Array(n), out=[], gain=new Float64Array(nf);
  const L=1<<(depth-1), hg=new Float64Array(L*NB), hh=new Float64Array(L*NB);
  for(let t=0;t<trees;t++){
    for(let r=0;r<n;r++){ if(loss==='log'){ const p=1/(1+Math.exp(-F[r])); g[r]=y[r]-p; h[r]=p*(1-p); } else { g[r]=y[r]-F[r]; h[r]=1; } node[r]=R()<.7?0:-1; }
    const feats=[]; for(let f=0;f<nf;f++) if(R()<.5) feats.push(f);
    const tree={f:new Int16Array((1<<depth)-1).fill(-1),b:new Uint8Array((1<<depth)-1),v:new Float32Array(1<<depth)};
    let used=new Int32Array(0); { const u=[]; for(let r=0;r<n;r++) if(node[r]===0) u.push(r); used=Int32Array.from(u); }
    for(let dp=0;dp<depth;dp++){ const nn=1<<dp, best=Array.from({length:nn},()=>({s:1e-6,f:-1,b:0}));
      for(const f of feats){ const bf=B[f]; hg.fill(0,0,nn*NB); hh.fill(0,0,nn*NB);
        for(let q=0;q<used.length;q++){ const r=used[q], k=node[r]*NB+bf[r]; hg[k]+=g[r]; hh[k]+=h[r]; }
        for(let a=0;a<nn;a++){ let G0=0,H0=0; const o0=a*NB; for(let b=0;b<NB;b++){ G0+=hg[o0+b]; H0+=hh[o0+b]; } if(H0<2*minH) continue; const par=G0*G0/(H0+lam); let gl=0,hl=0;
          for(let b=0;b<NB-1;b++){ gl+=hg[o0+b]; hl+=hh[o0+b]; if(hl<minH) continue; const hr=H0-hl; if(hr<minH) break; const gr=G0-gl, sc=gl*gl/(hl+lam)+gr*gr/(hr+lam)-par; if(sc>best[a].s){ best[a].s=sc; best[a].f=f; best[a].b=b; } } } }
      const off=nn-1; for(let a=0;a<nn;a++){ tree.f[off+a]=best[a].f; tree.b[off+a]=best[a].b; if(best[a].f>=0) gain[best[a].f]+=best[a].s; }
      for(let q=0;q<used.length;q++){ const r=used[q], a=node[r], f=best[a].f; node[r]=a*2+(f>=0&&B[f][r]>best[a].b?1:0); } }
    const leaves=1<<depth, lg=new Float64Array(leaves), lh=new Float64Array(leaves); for(let q=0;q<used.length;q++){ const r=used[q]; lg[node[r]]+=g[r]; lh[node[r]]+=h[r]; }
    for(let a=0;a<leaves;a++) tree.v[a]=lr*lg[a]/(lh[a]+lam);
    out.push(tree); addTree(tree,depth,B,F,0,n);
  }
  return {base,trees:out,depth,gain};
}
function addTree(t,depth,B,F,a,b){ for(let r=a;r<b;r++){ let k=0; for(let d=0;d<depth;d++){ const id=(1<<d)-1+k, f=t.f[id]; k=k*2+(f>=0&&B[f][r]>t.b[id]?1:0); } F[r]+=t.v[k]; } }
function score(M,B,a,b){ const F=new Float32Array(b).fill(M.base); M.trees.forEach(t=>addTree(t,M.depth,B,F,a,b)); return F.subarray(a,b); }

/* ---------- evaluation ---------- */
function aucOf(s,y){ const n=s.length, o=new Uint32Array(n); for(let i=0;i<n;i++) o[i]=i; o.sort((a,b)=>s[a]-s[b]); let np=0,rk=0; for(let i=0;i<n;){ let j=i; while(j+1<n&&s[o[j+1]]===s[o[i]]) j++; const r=(i+j)/2+1; for(let k=i;k<=j;k++) if(y[o[k]]){ rk+=r; np++; } i=j+1; }
  const nn=n-np; if(!np||!nn) return null; const auc=(rk-np*(np+1)/2)/(np*nn); return {auc,se:Math.sqrt((np+nn+1)/(12*np*nn)),np,nn,order:o}; }
/* folds in time order: train on everything before the block, score the block */
function walk(X,y,m,blocks,opt,subset){
  const cut=Array.from({length:blocks+1},(_,k)=>Math.floor(m*k/blocks)), res=[]; const dec=Array.from({length:10},()=>[0,0]);
  for(let k=opt.first||1;k<blocks;k++){ const tr=cut[k], te=cut[k+1]; let ed=binner(X,m,tr), B=applyBins(X,ed,te); if(subset) B=subset.map(f=>B[f]);
    const M=gbdt(B,y,tr,opt), s=score(M,B,tr,te), yy=y.subarray(tr,te), A=aucOf(s,yy); if(!A) continue; res.push({auc:A.auc,se:A.se,np:A.np,nn:A.nn});
    const L=A.order.length; for(let i=0;i<L;i++) dec[Math.min(9,Math.floor(i*10/L))][yy[A.order[i]]?1:0]++; opt.prog&&opt.prog(k); }
  if(!res.length) return null; let w=0,a=0; res.forEach(r=>{ const q=1/r.se/r.se; w+=q; a+=q*r.auc; }); const auc=a/w, se=1/Math.sqrt(w), P1=dec.reduce((q,v)=>q+v[1],0), N1=dec.reduce((q,v)=>q+v[0],0);
  const lifts=dec.map(v=>({k:v[1],lift:(v[1]/P1)/(v[0]/N1),se:Math.sqrt(1/Math.max(1,v[1])+1/Math.max(1,v[0]))*(v[1]/P1)/(v[0]/N1)}));
  return {auc,se,z:(auc-.5)/se,p:pNorm2((auc-.5)/se),folds:res,lifts,np:P1,nn:N1};
}

function research(input,o,prog){
  const t0=Date.now(), say=(f,t)=>prog&&prog({f,t});
  const M=matrix(input,o.neg||8,o.maxPos||3000,f=>say(.22*f,'features')); if(M.m<2000) return {insufficient:true};
  say(.22,'factors');
  // single factors: a shift between pre-spike and ordinary ticks, judged on all data with Benjamini-Hochberg.
  const fac=[]; for(let f=0;f<NF;f++){ const x=M.X[f], s=[],y=[]; for(let r=0;r<M.m;r++) if(fin(x[r])){ s.push(x[r]); y.push(M.y[r]); }
    const ed=binner([x],M.m,M.m)[0], b=applyBins([x],[ed],M.m)[0], nb=ed.length+1, G5=Math.min(8,nb), c1=new Float64Array(G5), c0=new Float64Array(G5);
    let tot=0; const cn=new Float64Array(NB); for(let r=0;r<M.m;r++) if(b[r]){ cn[b[r]]++; tot++; } const grp=new Uint8Array(NB); let acc=0; for(let k=1;k<NB;k++){ grp[k]=Math.min(G5-1,Math.floor((acc+cn[k]/2)*G5/Math.max(1,tot))); acc+=cn[k]; }
    for(let r=0;r<M.m;r++) if(b[r]) (M.y[r]?c1:c0)[grp[b[r]]]++;
    let n1=0,n0=0; for(let k=0;k<G5;k++){ n1+=c1[k]; n0+=c0[k]; } let chi=0,df=-1,mx=0; for(let k=0;k<G5;k++){ const t=c1[k]+c0[k]; if(t<20) continue; const e1=t*n1/(n1+n0), e0=t*n0/(n1+n0); chi+=(c1[k]-e1)**2/e1+(c0[k]-e0)**2/e0; df++; mx=Math.max(mx,c1[k]/e1); }
    const A=aucOf(Float32Array.from(s),y); fac.push({k:DF[f].k,name:DF[f].name,g:DF[f].g,auc:A?A.auc:NaN,p:df>0?E.pChi2(chi,df):NaN,mx}); }
  { const ord=fac.filter(v=>fin(v.p)).sort((a,b)=>a.p-b.p), L=ord.length; let q=1; for(let i=L-1;i>=0;i--){ q=Math.min(q,ord[i].p*L/(i+1)); ord[i].q=q; } }
  say(.3,'model');
  const blocks=o.blocks||5, main=walk(M.X,M.y,M.m,blocks,{trees:o.trees||60,prog:k=>say(.3+.35*k/(blocks-1),'model')});
  // sensitivity: hide a known signal in the same matrix and see whether the same machine finds it
  const power=[]; const pf=[DF.findIndex(d=>d.k==='dr20'),DF.findIndex(d=>d.k==='ab20'),DF.findIndex(d=>d.k==='gap1')], qs=pf.map(f=>{ const v=Float32Array.from(M.X[f].filter(fin)); v.sort(); return [v[Math.floor(v.length*.55)]]; });
  const boosts=o.boosts||[1.15,1.3,1.6]; boosts.forEach((bo,bi)=>{ const R=rng(77+bi), y2=new Uint8Array(M.m); let cn=0; const base=1/((o.neg||8)+1);
    for(let r=0;r<M.m;r++){ const hit=M.X[pf[0]][r]>qs[0][0]&&M.X[pf[1]][r]>qs[1][0]; if(hit) cn++; y2[r]=R()<base*(hit?bo:1)?1:0; }
    const w=walk(M.X,y2,M.m,3,{trees:Math.round((o.trees||60)*.7),first:1}); power.push({boost:bo,share:cn/M.m,auc:w.auc,z:w.z,found:w.z>=3}); say(.65+.25*(bi+1)/boosts.length,'power'); });
  // can the size of the coming spike be known?
  let size=null; { const idx=[]; for(let r=0;r<M.m;r++) if(M.y[r]) idx.push(r); const m2=idx.length, X2=M.X.map(x=>Float32Array.from(idx,r=>x[r])), y2=Float32Array.from(idx,r=>M.sz[r]), tr=Math.floor(m2*.6);
    if(m2>400){ const B=applyBins(X2,binner(X2,m2,tr),m2), G2=gbdt(B,y2,tr,{trees:50,depth:3,loss:'sq',minH:40}), s=score(G2,B,tr,m2); let a=0,b=0; const k=s.length; for(let i=0;i<k;i++){ a+=s[i]; b+=y2[tr+i]; } a/=k; b/=k; let ab=0,aa=0,bb=0; for(let i=0;i<k;i++){ const u=s[i]-a,v=y2[tr+i]-b; ab+=u*v; aa+=u*u; bb+=v*v; } const r=ab/Math.sqrt(aa*bb||1); size={r,n:k,z:r*Math.sqrt(k-1),p:pNorm2(r*Math.sqrt(k-1))}; const top=Array.from(G2.gain,(v,f)=>[v,f]).sort((p,q)=>q[0]-p[0]).slice(0,3).map(v=>DF[v[1]].name); size.top=top; } }
  say(1,'done');
  return {rows:M.m,pos:M.y.reduce((a,b)=>a+b,0),nf:NF,ticks:M.ticks,idx:M.idx,main,power,size,factors:fac,ms:Date.now()-t0,trees:o.trees||60,at:Date.now()};
}

/* ---------- plan factory ---------- */
const RULE=[
  ['always','في أي لحظة'],['after','بعد كل انفجار مباشرة'],
  ['w50','بعد انتظار أطول من 50% من الفواصل'],['w80','بعد انتظار أطول من 80% من الفواصل'],['w90','بعد انتظار أطول من 90% من الفواصل'],['w95','بعد انتظار أطول من 95% من الفواصل'],
  ['quick','بعد انفجارين متقاربين'],['dry','بعد انفجار سبقه فاصل طويل جداً'],['big','بعد انفجار كبير'],['small','بعد انفجار صغير'],
  ['ret1','عندما يمحو النزف آخر انفجار كاملاً'],['ret2','عندما يبلغ النزف ضعف آخر انفجار'],
  ['momA','عند زخم قوي ضد الانفجار'],['momW','عند زخم قوي مع الانفجار'],['calm','عندما يهدأ التذبذب'],['wild','عندما يرتفع التذبذب'],
  ['rsiL','عند RSI متشبع ضد الانفجار'],['rsiH','عند RSI متشبع مع الانفجار'],['few','في فترة شحيحة الانفجارات'],['many','في فترة كثيفة الانفجارات']
].map(r=>({k:r[0],name:r[1]}));
function mask(rule,c){
  const n=c.n, o=new Uint8Array(n), {sp,last,evIdx,ev,size,med,mean,P,s,endOf,nm,sq,rsi}=c;
  const W5=Math.max(50,Math.round(5*mean)), wq={w50:.5,w80:.8,w90:.9,w95:.95}[rule], wt=wq?-Math.log(1-wq)*mean:0;
  for(let i=1;i<n;i++){ if(sp[i]) continue; const k=evIdx[i], first=sp[i-1]===1; let v=false;
    switch(rule){ case 'always': v=true; break; case 'after': v=first; break;
      case 'w50': case 'w80': case 'w90': case 'w95': v=k>=0&&i-last[i]>=wt; break;
      case 'quick': v=first&&k>0&&ev[k]-ev[k-1]<=.25*mean; break; case 'dry': v=first&&k>0&&ev[k]-ev[k-1]>=2*mean; break;
      case 'big': v=first&&size[k]>=1.4*med; break; case 'small': v=first&&k>=0&&size[k]<=.65*med; break;
      case 'ret1': case 'ret2': v=k>=0&&s*(P[endOf[k]]-P[i])>=size[k]*(rule==='ret1'?1:2); break;
      case 'momA': v=i>=20&&(nm[i]-nm[i-20])<=-2*4.472; break; case 'momW': v=i>=20&&(nm[i]-nm[i-20])>=2*4.472; break;
      case 'calm': case 'wild': if(i>=200){ const b=(sq[i]-sq[i-200])/200, a=(sq[i]-sq[i-20])/20; v=rule==='calm'?a<.6*b:a>1.5*b; } break;
      case 'rsiL': v=i>=60&&rsi[0][i]<=25; break; case 'rsiH': v=i>=60&&rsi[0][i]>=75; break;
      case 'few': case 'many': if(i>=W5){ const q=k-evIdx[i-W5]; v=rule==='few'?q<=2:q>=8; } break; }
    if(v) o[i]=1; }
  return o;
}
const KM=[.05,.1,.25,.5,1,1.5,2,3], SM=[0,.5,1,2];
const Kof=(mean,j)=>Math.max(2,Math.round(mean*KM[j]));
const NPLAN=2*RULE.length*KM.length*SM.length;
function planOf(id){ const nS=SM.length,nK=KM.length,nR=RULE.length; const stop=id%nS, k=Math.floor(id/nS)%nK, r=Math.floor(id/nS/nK)%nR, dir=Math.floor(id/nS/nK/nR); return {dir:dir?'drift':'spike',r,k,stop}; }
/* sequential, non-overlapping trades for every plan; gross points. Two time segments: search, then confirm. */
function runPlans(c,cut){
  const n=c.n, {P,sp,s,mean,med}=c, out=new Float32Array(NPLAN*6), nextEv=new Int32Array(n+1), runEnd=new Int32Array(n);
  let nx=n; for(let i=n-1;i>=0;i--){ nextEv[i]=nx; if(sp[i]&&!(i>0&&sp[i-1])) nx=i; } // first spike start strictly after i
  nextEv[n]=n; let re=-1; for(let i=n-1;i>=0;i--){ if(sp[i]){ if(re<0) re=i; runEnd[i]=re; } else re=-1; }
  const nxt=RULE.map(r=>{ const m=mask(r.k,c), o=new Int32Array(n+2).fill(n); for(let i=n-1;i>=0;i--) o[i]=m[i]?i:o[i+1]; return o; });
  const Ks=KM.map((_,j)=>Kof(mean,j));
  for(let dir=0;dir<2;dir++){ const dT=(dir?-1:1)*s;
    for(let si=0;si<SM.length;si++){ const stop=SM[si]*med, memo=stop>0?new Int32Array(n):null; // first tick at which the stop is hit (memoised: shared by all rules and horizons)
      const stopAt=i=>{ let v=memo[i]; if(v) return v; const lim=Math.min(n-1,i+Ks[Ks.length-1]), p0=P[i], ne=nextEv[i]; let j=i+1; for(;j<=lim;j++){ if(dir===0&&j>=ne) break; if(dir===1&&j===ne) break; if(dT*(P[j]-p0)<=-stop) break; } v=(dir===0&&j>=ne)||j>lim?n+1:j; memo[i]=v; return v; };
      for(let ri=0;ri<RULE.length;ri++){ const nx2=nxt[ri];
        for(let ki=0;ki<Ks.length;ki++){ const K=Ks[ki], id=((dir*RULE.length+ri)*KM.length+ki)*SM.length+si, q=id*6; let i=nx2[1], n1=0,a1=0,b1=0,n2=0,a2=0,b2=0;
          while(i<n){ let x=i+K; if(dir===0){ const ne=nextEv[i]; if(ne<=x) x=ne<n?runEnd[ne]:n; } if(memo){ const sa=stopAt(i); if(sa<x) x=sa; } if(x>=n) break;
            const v=dT*(P[x]-P[i]); if(i<cut){ if(x<cut){ n1++; a1+=v; b1+=v*v; } } else { n2++; a2+=v; b2+=v*v; } i=nx2[x+1]; }
          out[q]=n1; out[q+1]=n1?a1/n1:0; out[q+2]=n1>1?Math.sqrt(Math.max(0,(b1-a1*a1/n1)/(n1-1))):0; out[q+3]=n2; out[q+4]=n2?a2/n2:0; out[q+5]=n2>1?Math.sqrt(Math.max(0,(b2-a2*a2/n2)/(n2-1))):0; } } } }
  return out;
}
/* same ticks, same spikes, random order: any timing information is gone, price behaviour per tick is unchanged */
function shuffled(c,R){
  const u=[]; for(let i=1;i<c.n;){ if(c.sp[i]){ let j=i; while(j+1<c.n&&c.sp[j+1]) j++; u.push([i,j]); i=j+1; } else { u.push(i); i++; } }
  for(let i=u.length-1;i>0;i--){ const j=Math.floor(R()*(i+1)), t=u[i]; u[i]=u[j]; u[j]=t; }
  const P=new Float64Array(c.n), d=new Float64Array(c.n), sp=new Uint8Array(c.n), ev=[]; P[0]=c.P[0]; let k=1;
  const put=i=>{ d[k]=c.d[i]; P[k]=P[k-1]+d[k]; sp[k]=c.sp[i]; if(sp[k]&&!sp[k-1]) ev.push(k); k++; };
  for(const v of u) if(typeof v==='number') put(v); else for(let i=v[0];i<=v[1];i++) put(i);
  return context(P,c.T,c.s,c.N,0,c.dec,{d,sp,ev,sig:c.sig,mu:c.mu,thr:c.thr});
}
function factory(q,o,prog){
  const c=context(q.P,q.T,q.s,q.N,q.sens,q.dec); if(c.ev.length<20) return {sym:q.sym,insufficient:true};
  const cut=Math.floor(c.n*.6), real=runPlans(c,cut), R=rng(q.seed||9), sh=[]; prog&&prog(1);
  for(let k=0;k<o.shuffles;k++){ sh.push(runPlans(shuffled(c,R),cut)); prog&&prog(1); }
  return {sym:q.sym,real,sh,mean:c.mean,med:c.med,sig:c.sig,mu:c.mu,thr:c.thr,n:c.n,nev:c.ev.length,t0:q.T[0],tc:q.T[cut],t1:q.T[c.n-1]};
}
/* combine: net of cost, joint score = the weaker of the two t-values, compared with the same score on shuffled markets */
function combine(res,costOf,minN){
  const nSh=Math.min(...res.map(r=>r.sh.length)), T1=2, mk=()=>({plans:0,pos1:0,sig1:0,pos12:0,sig12:0,best:-Infinity});
  const real=mk(), sh=Array.from({length:nSh},mk), rows=[];
  // a plan that rarely meets a spike looks riskless until it does: demand enough expected spikes, and never let the
  // measured spread fall below what the spike risk alone implies
  const eat=(a,F,cost,med,cb)=>{ for(let id=0;id<NPLAN;id++){ const q=id*6, n1=a[q], n2=a[q+3]; if(n1<minN||n2<minN) continue; const pk=1-Math.exp(-KM[Math.floor(id/SM.length)%KM.length]); if(Math.min(n1,n2)*pk<8) continue;
      const fl=pk<.5?med*Math.sqrt(pk*(1-pk)):0, m1=a[q+1]-cost, m2=a[q+4]-cost, s1=Math.max(fl,a[q+2]), s2=Math.max(fl,a[q+5]); if(!(s1>0&&s2>0)) continue; const z1=m1/(s1/Math.sqrt(n1)), z2=m2/(s2/Math.sqrt(n2));
      F.plans++; if(m1>0){ F.pos1++; if(m2>0) F.pos12++; } if(z1>=T1){ F.sig1++; if(z2>=T1) F.sig12++; } const j=Math.min(z1,z2); if(j>F.best) F.best=j; cb&&cb(id,n1,m1,z1,n2,m2,z2,j); } };
  for(const r of res){ const cost=costOf(r.sym); if(cost==null) continue; eat(r.real,real,cost,r.med,(id,n1,m1,z1,n2,m2,z2,j)=>rows.push({sym:r.sym,id,n1,m1,z1,n2,m2,z2,j,cost})); for(let k=0;k<nSh;k++) eat(r.sh[k],sh[k],cost,r.med); }
  const bySearch=rows.slice().sort((a,b)=>b.z1-a.z1), byJoint=rows.slice().sort((a,b)=>b.j-a.j).slice(0,400);
  const p=nSh?(1+sh.filter(x=>x.best>=real.best).length)/(1+nSh):NaN;
  return {real,sh,p,top:bySearch.slice(0,200),joint:byJoint,nIdx:new Set(rows.map(r=>r.sym)).size};
}
return {DF,NF,GROUPS:G,RULE,KM,SM,NPLAN,Kof,planOf,context,mask,research,factory,combine,shuffled,runPlans};
}

function BCDeepWorker(){
  const D=BCDeep(BCEngine());
  self.onmessage=e=>{ const {id,type,payload}=e.data; const prog=p=>self.postMessage({id,prog:p});
    try{ const r=type==='research'?D.research(payload.list,payload.opts,prog):D.factory(payload.q,payload.opts,prog);
      self.postMessage({id,ok:true,result:r}, r.real?[r.real.buffer].concat(r.sh.map(x=>x.buffer)):[]); }
    catch(err){ self.postMessage({id,ok:false,error:String(err&&err.stack||err)}); } };
}
