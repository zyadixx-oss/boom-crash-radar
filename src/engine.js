/* Analysis engine: pure functions, runs inside a Web Worker (or on the main thread as fallback).
   Everything here must be self-contained: the function source is stringified into the worker. */
function BCEngine(){
'use strict';
const FEATS = ['tss','rsi','z','drift','streak','vol'];

/* ---------- small stats ---------- */
function quant(a,q){ const n=a.length; if(!n) return NaN; const i=(n-1)*q, lo=Math.floor(i), hi=Math.ceil(i); return a[lo]+(a[hi]-a[lo])*(i-lo); }
function sortedCopy(arr){ const a=Float64Array.from(arr.filter? arr.filter(Number.isFinite) : Array.prototype.filter.call(arr,Number.isFinite)); a.sort(); return a; }
function median(arr){ return quant(sortedCopy(arr),.5); }
function wilson(k,n,z){ z=z||1.96; if(!n) return [NaN,NaN]; const p=k/n, d=1+z*z/n, c=p+z*z/(2*n), m=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n)); return [Math.max(0,(c-m)/d),Math.min(1,(c+m)/d)]; }
function twoPropZ(k1,n1,k2,n2){ if(!n1||!n2) return NaN; const p=(k1+k2)/(n1+n2); const se=Math.sqrt(p*(1-p)*(1/n1+1/n2)); return se>0?(k1/n1-k2/n2)/se:NaN; }
function binOf(v,edges){ let b=0; while(b<edges.length && v>edges[b]) b++; return b; }
const fin=Number.isFinite;
/* p-values */
function erfc(x){ const z=Math.abs(x), t=1/(1+0.5*z);
  const r=t*Math.exp(-z*z-1.26551223+t*(1.00002368+t*(0.37409196+t*(0.09678418+t*(-0.18628806+t*(0.27886807+t*(-1.13520398+t*(1.48851587+t*(-0.82215223+t*0.17087277)))))))));
  return x>=0?r:2-r; }
function pNorm2(z){ return fin(z)? Math.min(1,erfc(Math.abs(z)/Math.SQRT2)) : NaN; }
function gammaln(x){ const c=[76.18009172947146,-86.50532032941677,24.01409824083091,-1.231739572450155,0.1208650973866179e-2,-0.5395239384953e-5]; let y=x, tmp=x+5.5; tmp-=(x+0.5)*Math.log(tmp); let ser=1.000000000190015; for(let j=0;j<6;j++) ser+=c[j]/++y; return -tmp+Math.log(2.5066282746310005*ser/x); }
function gammaQ(a,x){
  if(!(x>0)) return 1;
  if(x<a+1){ let sum=1/a, del=sum, ap=a; for(let k=0;k<1000;k++){ ap++; del*=x/ap; sum+=del; if(Math.abs(del)<Math.abs(sum)*1e-13) break; } return Math.max(0,1-sum*Math.exp(-x+a*Math.log(x)-gammaln(a))); }
  let b=x+1-a, c=1e300, d=1/b, h=d; for(let i=1;i<1000;i++){ const an=-i*(i-a); b+=2; d=an*d+b; if(Math.abs(d)<1e-300) d=1e-300; c=b+an/c; if(Math.abs(c)<1e-300) c=1e-300; d=1/d; const del=d*c; h*=del; if(Math.abs(del-1)<1e-13) break; }
  return Math.min(1,Math.exp(-x+a*Math.log(x)-gammaln(a))*h); }
function pChi2(x,df){ return df>0&&fin(x)? gammaQ(df/2,x/2) : NaN; }
function pKS(D,n){ const en=Math.sqrt(n), lam=(en+0.12+0.11/en)*D; if(lam<0.3) return 1; let s=0; for(let j=1;j<=100;j++){ const t=2*(j%2?1:-1)*Math.exp(-2*lam*lam*j*j); s+=t; if(Math.abs(t)<1e-12) break; } return Math.max(0,Math.min(1,s)); }
function corr(a,b){ const n=Math.min(a.length,b.length); if(n<3) return NaN; let ma=0,mb=0; for(let i=0;i<n;i++){ ma+=a[i]; mb+=b[i]; } ma/=n; mb/=n; let sab=0,saa=0,sbb=0; for(let i=0;i<n;i++){ const x=a[i]-ma, y=b[i]-mb; sab+=x*y; saa+=x*x; sbb+=y*y; } return saa>0&&sbb>0? sab/Math.sqrt(saa*sbb) : NaN; }
function chi2Test(obs,exp){ let x=0,k=0; for(let i=0;i<obs.length;i++){ if(!(exp[i]>0)) continue; x+=(obs[i]-exp[i])**2/exp[i]; k++; } return {chi:x,df:k-1,p:pChi2(x,k-1)}; }

/* ---------- spike detection ---------- */
function detect(P,s,sens){
  const n=P.length, d=new Float64Array(n), abs=new Float64Array(Math.max(0,n-1));
  for(let i=1;i<n;i++){ d[i]=P[i]-P[i-1]; abs[i-1]=Math.abs(d[i]); }
  abs.sort();
  let med=quant(abs,.5); if(!(med>0)) med=quant(abs,.75); if(!(med>0)) med=quant(abs,.9)||1e-9;
  const thr=sens*med, sp=new Uint8Array(n), ev=[];
  for(let i=1;i<n;i++) if(s*d[i]>thr) sp[i]=1;
  for(let i=1;i<n;i++) if(sp[i] && !sp[i-1]) ev.push(i);
  let sm=0,sq=0,c=0; for(let i=1;i<n;i++) if(!sp[i]){ sm+=d[i]; sq+=d[i]*d[i]; c++; }
  const mu=c?sm/c:0, sig=Math.sqrt(Math.max(c?sq/c-mu*mu:0,1e-18));
  return {d,sp,ev,thr,med,sig,mu};
}

/* ---------- features ---------- */
function features(P,d,sp,s,sig,tss0){
  const n=P.length, F={};
  FEATS.forEach(k=>F[k]=new Float64Array(n).fill(NaN));
  let last = Number.isFinite(tss0) ? -tss0 : null;
  for(let i=0;i<n;i++){ if(sp[i]) last=i; if(last!==null) F.tss[i]=i-last; }
  let ag=0,al=0;
  for(let i=1;i<n;i++){
    const g=Math.max(d[i],0), l=Math.max(-d[i],0);
    if(i<=14){ ag+=g/14; al+=l/14; if(i===14) F.rsi[i]= al===0?100:100-100/(1+ag/al); }
    else { ag=(ag*13+g)/14; al=(al*13+l)/14; F.rsi[i]= al===0?100:100-100/(1+ag/al); }
  }
  const k=2/51; let ema=P[0];
  for(let i=0;i<n;i++){ ema = i===0?P[0]:P[i]*k+ema*(1-k); if(i>=50) F.z[i]=(P[i]-ema)/sig; }
  const cs=new Float64Array(n), cs2=new Float64Array(n), cc=new Float64Array(n);
  for(let i=1;i<n;i++){ const ok=!sp[i]; cs[i]=cs[i-1]+(ok?d[i]:0); cs2[i]=cs2[i-1]+(ok?d[i]*d[i]:0); cc[i]=cc[i-1]+(ok?1:0); }
  const dn=sig*Math.sqrt(20);
  for(let i=20;i<n;i++) F.drift[i]=(cs[i]-cs[i-20])/dn;
  for(let i=50;i<n;i++){ const c=cc[i]-cc[i-50]; if(c<10) continue; const m=(cs[i]-cs[i-50])/c, v=(cs2[i]-cs2[i-50])/c-m*m; F.vol[i]=Math.sqrt(Math.max(v,0))/sig; }
  let st=0; for(let i=1;i<n;i++){ if(!sp[i] && Math.sign(d[i])===-s) st++; else st=0; F.streak[i]=st; }
  return F;
}
function labels(n,sp,ev,H){
  const y=new Int8Array(n).fill(-1);
  let ne=Infinity, ei=ev.length-1;
  for(let i=n-1;i>=0;i--){
    while(ei>=0 && ev[ei]>i){ ne=Math.min(ne,ev[ei]); ei--; }
    if(sp[i]) continue;
    if(ne-i<=H) y[i]=1; else if(i+H<=n-1) y[i]=0;
  }
  return y;
}

/* ---------- logistic model ---------- */
const XK=7;
function rowX(F,i,N,out){
  const t=F.tss[i], r=F.rsi[i], z=F.z[i], dr=F.drift[i], st=F.streak[i], v=F.vol[i];
  if(!(Number.isFinite(t)&&Number.isFinite(r)&&Number.isFinite(z)&&Number.isFinite(dr)&&Number.isFinite(v))) return false;
  out[0]=Math.log1p(t); out[1]=Math.min(t/N,5); out[2]=r/100; out[3]=Math.max(-10,Math.min(10,z));
  out[4]=Math.max(-10,Math.min(10,dr)); out[5]=Math.min(st,40)/10; out[6]=Math.min(v,5);
  return true;
}
function solve(A,b,m){ // gaussian elimination, A m*m flat
  A=A.slice(); b=b.slice();
  for(let c=0;c<m;c++){
    let p=c; for(let r=c+1;r<m;r++) if(Math.abs(A[r*m+c])>Math.abs(A[p*m+c])) p=r;
    if(Math.abs(A[p*m+c])<1e-12) return null;
    if(p!==c){ for(let k=0;k<m;k++){ const t=A[c*m+k]; A[c*m+k]=A[p*m+k]; A[p*m+k]=t; } const t=b[c]; b[c]=b[p]; b[p]=t; }
    for(let r=c+1;r<m;r++){ const f=A[r*m+c]/A[c*m+c]; if(!f) continue; for(let k=c;k<m;k++) A[r*m+k]-=f*A[c*m+k]; b[r]-=f*b[c]; }
  }
  const x=new Float64Array(m);
  for(let r=m-1;r>=0;r--){ let s=b[r]; for(let k=r+1;k<m;k++) s-=A[r*m+k]*x[k]; x[r]=s/A[r*m+r]; }
  return x;
}
function fitLogit(F,y,N,lo,hi){
  const tmp=new Float64Array(XK), idx=[];
  for(let i=lo;i<hi;i++) if(y[i]>=0 && rowX(F,i,N,tmp)) idx.push(i);
  let pos=0; for(const i of idx) pos+=y[i];
  if(idx.length<300 || pos<8) return null;
  const stride=Math.max(1,Math.floor(idx.length/60000));
  const rows=[]; for(let j=0;j<idx.length;j+=stride) rows.push(idx[j]);
  const R=rows.length, X=new Float64Array(R*XK), Y=new Float64Array(R);
  const mean=new Float64Array(XK), sd=new Float64Array(XK);
  rows.forEach((i,r)=>{ rowX(F,i,N,tmp); for(let k=0;k<XK;k++){ X[r*XK+k]=tmp[k]; mean[k]+=tmp[k]; } Y[r]=y[i]; });
  for(let k=0;k<XK;k++) mean[k]/=R;
  for(let r=0;r<R;r++) for(let k=0;k<XK;k++){ const v=X[r*XK+k]-mean[k]; sd[k]+=v*v; }
  for(let k=0;k<XK;k++){ sd[k]=Math.sqrt(sd[k]/R)||1; }
  for(let r=0;r<R;r++) for(let k=0;k<XK;k++) X[r*XK+k]=(X[r*XK+k]-mean[k])/sd[k];
  const m=XK+1, w=new Float64Array(m); let py=0; for(let r=0;r<R;r++) py+=Y[r]; py/=R;
  w[0]=Math.log(py/(1-py));
  const lam=1.0;
  for(let it=0;it<14;it++){
    const Hm=new Float64Array(m*m), g=new Float64Array(m), x=new Float64Array(m); x[0]=1;
    for(let r=0;r<R;r++){
      let eta=w[0]; for(let k=0;k<XK;k++){ x[k+1]=X[r*XK+k]; eta+=w[k+1]*x[k+1]; }
      const p=1/(1+Math.exp(-eta)), W=Math.max(p*(1-p),1e-9), e=Y[r]-p;
      for(let a=0;a<m;a++){ g[a]+=e*x[a]; const wa=W*x[a]; for(let b=a;b<m;b++) Hm[a*m+b]+=wa*x[b]; }
    }
    for(let a=0;a<m;a++){ for(let b=0;b<a;b++) Hm[a*m+b]=Hm[b*m+a]; if(a>0){ Hm[a*m+a]+=lam; g[a]-=lam*w[a]; } }
    const step=solve(Hm,g,m); if(!step) break;
    let mx=0; for(let a=0;a<m;a++){ w[a]+=step[a]; mx=Math.max(mx,Math.abs(step[a])); }
    if(mx<1e-5) break;
  }
  return {w:Array.from(w),mean:Array.from(mean),sd:Array.from(sd),N};
}
function predictRow(model,F,i,tmp){
  tmp=tmp||new Float64Array(XK);
  if(!rowX(F,i,model.N,tmp)) return NaN;
  let eta=model.w[0]; for(let k=0;k<XK;k++) eta+=model.w[k+1]*(tmp[k]-model.mean[k])/model.sd[k];
  return 1/(1+Math.exp(-eta));
}
function predictAll(model,F,n){ const out=new Float32Array(n).fill(NaN), tmp=new Float64Array(XK); for(let i=0;i<n;i++) out[i]=predictRow(model,F,i,tmp); return out; }
function contributions(model,F,i){
  const tmp=new Float64Array(XK); if(!rowX(F,i,model.N,tmp)) return null;
  const out=[]; for(let k=0;k<XK;k++) out.push(model.w[k+1]*(tmp[k]-model.mean[k])/model.sd[k]); return out;
}

/* ---------- evaluation ---------- */
function auc(scores,ys){
  const n=scores.length; let np=0; for(let i=0;i<n;i++) np+=ys[i]; const nn=n-np;
  if(!np||!nn) return {auc:NaN,se:NaN,roc:[]};
  const ord=Array.from({length:n},(_,i)=>i).sort((a,b)=>scores[a]-scores[b]);
  let rankSum=0, i=0;
  while(i<n){ let j=i; while(j+1<n && scores[ord[j+1]]===scores[ord[i]]) j++; const r=(i+j)/2+1; for(let k=i;k<=j;k++) if(ys[ord[k]]) rankSum+=r; i=j+1; }
  const A=(rankSum-np*(np+1)/2)/(np*nn);
  const Q1=A/(2-A), Q2=2*A*A/(1+A);
  const se=Math.sqrt((A*(1-A)+(np-1)*(Q1-A*A)+(nn-1)*(Q2-A*A))/(np*nn));
  const roc=[[0,0]]; let tp=0,fp=0; const step=Math.max(1,Math.floor(n/150));
  for(let k=n-1,c=0;k>=0;k--,c++){ if(ys[ord[k]]) tp++; else fp++; if(c%step===0) roc.push([fp/nn,tp/np]); }
  roc.push([1,1]);
  return {auc:A,se,roc,np,nn};
}

/* ---------- spike cycles: each cycle = drift segment after a spike + the next spike ---------- */
function spikeEnds(sp,ev,n){ const out=new Int32Array(ev.length); for(let k=0;k<ev.length;k++){ let e=ev[k]; while(e+1<n && sp[e+1]) e++; out[k]=e; } return out; }

/* Hunting economics, exact on history. Entry = close of any normal tick; hold up to K ticks in the spike direction;
   exit at the end of the spike if it comes within K ticks, otherwise at tick i+K. Cycles are independent under a
   memoryless process, so the bootstrap resamples whole cycles. */
const HUNT_KS=[1,2,3,5,8,10,15,20,30,50,75,100,150,200,300,500,750,1000,1500,2000,3000];
function huntGrid(P,ev,endOf,s,meanInt){
  const Ks=HUNT_KS.filter(k=>k<=Math.max(50,meanInt*3)), nk=Ks.length, C=ev.length-1, n=P.length;
  if(C<3) return null;
  const sums=new Float64Array(C*nk), cnts=new Float64Array(C*nk), cat=new Float64Array(C*nk), winS=new Float64Array(nk), lossS=new Float64Array(nk), lossN=new Float64Array(nk);
  const gain=new Float64Array(C), len=new Float64Array(C), spk=new Float64Array(C), dr=new Float64Array(C);
  for(let c=1;c<=C;c++){
    const a=endOf[c-1], e=ev[c], zEnd=P[endOf[c]], row=(c-1)*nk;
    gain[c-1]=s*(P[endOf[c]]-P[a]); len[c-1]=endOf[c]-a; spk[c-1]=s*(zEnd-P[e-1]); dr[c-1]=s*(P[e-1]-P[a]);
    for(let i=a;i<e;i++){
      const tau=e-i, pi=P[i];
      for(let k=0;k<nk;k++){ const K=Ks[k]; let pnl;
        if(tau<=K){ pnl=s*(zEnd-pi); cat[row+k]++; winS[k]+=pnl; }
        else { if(i+K>=n) continue; pnl=s*(P[i+K]-pi); lossS[k]+=pnl; lossN[k]++; }
        sums[row+k]+=pnl; cnts[row+k]++; }
    }
  }
  const est=(w)=>{ const S=new Float64Array(nk), N=new Float64Array(nk), H=new Float64Array(nk);
    for(let c=0;c<C;c++){ const wc=w?w[c]:1; if(!wc) continue; for(let k=0;k<nk;k++){ S[k]+=wc*sums[c*nk+k]; N[k]+=wc*cnts[c*nk+k]; H[k]+=wc*cat[c*nk+k]; } }
    return {ev:Array.from(S,(v,k)=>v/N[k]), pc:Array.from(H,(v,k)=>v/N[k]), N}; };
  const base=est(null);
  const ratio=(num,den,w)=>{ let a=0,b=0; for(let c=0;c<C;c++){ const wc=w?w[c]:1; a+=wc*num[c]; b+=wc*den[c]; } return a/b; };
  const negDr=Array.from(dr,v=>-v);
  const B=300, R=rng(97), evB=Array.from({length:nk},()=>new Float64Array(B)), holdB=new Float64Array(B), balB=new Float64Array(B), w=new Float64Array(C);
  for(let b=0;b<B;b++){ w.fill(0); for(let c=0;c<C;c++) w[Math.floor(R()*C)]++;
    const r=est(w); for(let k=0;k<nk;k++) evB[k][b]=r.ev[k];
    holdB[b]=ratio(gain,len,w)*100; balB[b]=ratio(spk,negDr,w); }
  const ci=a=>{ const x=Float64Array.from(a.filter(fin)); x.sort(); return [quant(x,.025),quant(x,.975)]; };
  const q=1/meanInt, sdOf=a=>{ let m=0,c=0; for(const v of a) if(fin(v)){ m+=v; c++; } m/=c; let v2=0; for(const v of a) if(fin(v)) v2+=(v-m)**2; return Math.sqrt(v2/Math.max(1,c-1)); };
  return {Ks, C, ev:base.ev, se:evB.map(sdOf), lo:evB.map(a=>ci(a)[0]), hi:evB.map(a=>ci(a)[1]), pCatch:base.pc, pTheo:Ks.map(K=>1-Math.pow(1-q,K)),
    winAvg:Array.from(winS,(v,k)=>v/Math.max(1,base.pc[k]*base.N[k])), lossAvg:Array.from(lossS,(v,k)=>lossN[k]?v/lossN[k]:NaN),
    hold100:{v:ratio(gain,len)*100,ci:ci(holdB)}, bal:{v:ratio(spk,negDr),ci:ci(balB)}};
}

/* Detailed hunt for one rule, with stop-loss and a Monte-Carlo session. */
function huntDetail(C,o){
  const {P,sp,ev,s}=C, n=P.length, endOf=spikeEnds(sp,ev,n), dirT=(o.dir==='spike'?1:-1)*s;
  const K=Math.max(1,o.K|0), stop=Math.max(0,+o.stop||0), cost=Math.max(0,+o.cost||0);
  let total=0; for(let c=1;c<ev.length;c++) total+=ev[c]-endOf[c-1];
  const stride=Math.max(1,Math.ceil(total*Math.min(K,600)/2.5e7));
  const pnls=[], holds=[], cyc=[], whys=[0,0,0];
  for(let c=1;c<ev.length;c++){
    const a=endOf[c-1], e=ev[c];
    for(let i=a;i<e;i+=stride){
      const p0=P[i]; let j=i+1, pnl=NaN, why=-1;
      for(;j<n && j-i<=K; j++){
        if(sp[j] && !sp[j-1]){ if(o.dir==='spike'){ let z=j; while(z+1<n&&sp[z+1]) z++; pnl=dirT*(P[z]-p0); why=0; j=z; break; }
          if(stop>0){ pnl=dirT*(P[j]-p0); why=1; break; } }
        const cur=dirT*(P[j]-p0);
        if(stop>0 && cur<=-stop){ pnl=cur; why=1; break; }
        if(j-i>=K){ pnl=cur; why=2; break; }
      }
      if(!fin(pnl)) continue;
      pnls.push(pnl-cost); holds.push(j-i); cyc.push(c-1); whys[why]++;
    }
  }
  const m=pnls.length; if(m<20) return {insufficient:true};
  const sorted=Float64Array.from(pnls); sorted.sort();
  let sum=0,wins=0; for(const v of pnls){ sum+=v; if(v>0) wins++; }
  const mean=sum/m;
  // cycle bootstrap for the mean
  const nc=ev.length-1, cs=new Float64Array(nc), cn=new Float64Array(nc); for(let k=0;k<m;k++){ cs[cyc[k]]+=pnls[k]; cn[cyc[k]]++; }
  const R=rng(4242), B=400, mb=new Float64Array(B);
  for(let b=0;b<B;b++){ let a=0,d=0; for(let c=0;c<nc;c++){ const r=Math.floor(R()*nc); a+=cs[r]; d+=cn[r]; } mb[b]=d?a/d:NaN; }
  let mm=0; for(const v of mb) mm+=v; mm/=B; let sv=0; for(const v of mb) sv+=(v-mm)**2; const se=Math.sqrt(sv/(B-1));
  mb.sort();
  // histogram
  const lo=quant(sorted,.005), hi=quant(sorted,.995), nb=40, bw=(hi-lo)/nb||1, hist=new Array(nb).fill(0);
  for(const v of pnls) hist[Math.max(0,Math.min(nb-1,Math.floor((v-lo)/bw)))]++;
  // Monte-Carlo session of N sequential trades drawn at random entry times
  const N=Math.max(1,Math.min(2000,o.N|0||100)), runs=1000, pts=Math.min(N,100), fan={p5:[],p25:[],p50:[],p75:[],p95:[]}, paths=[];
  const at=Array.from({length:pts+1},(_,k)=>Math.round(k*N/pts)), cols=Array.from({length:pts+1},()=>new Float64Array(runs));
  const budget=+o.budget||0, ends=new Float64Array(runs), dds=new Float64Array(runs); let ruin=0, pos=0;
  const R2=rng(777);
  // each run first resamples whole cycles (so the fan also carries the uncertainty of the estimate itself), then draws trades from them
  const cStart=new Int32Array(nc+1); for(let k=0;k<m;k++) cStart[cyc[k]+1]++; for(let c=0;c<nc;c++) cStart[c+1]+=cStart[c];
  const pick=new Int32Array(nc), cum=new Float64Array(nc);
  for(let r=0;r<runs;r++){ let eq=0, peak=0, dd=0, ruined=false, ai=1; const path=r<12?[0]:null;
    let tot=0; for(let c=0;c<nc;c++){ const cc=Math.floor(R2()*nc); pick[c]=cc; tot+=cStart[cc+1]-cStart[cc]; cum[c]=tot; }
    const draw=()=>{ const u=R2()*tot; let lo=0,hi=nc-1; while(lo<hi){ const md=(lo+hi)>>1; if(cum[md]>u) hi=md; else lo=md+1; } const cc=pick[lo], a=cStart[cc], b=cStart[cc+1]; return pnls[a+Math.floor(R2()*(b-a))]; };
    for(let t=1;t<=N;t++){ eq+=draw(); if(eq>peak) peak=eq; if(peak-eq>dd) dd=peak-eq; if(budget>0 && !ruined && eq<=-budget) ruined=true;
      while(ai<=pts && at[ai]===t){ cols[ai][r]=eq; if(path) path.push(eq); ai++; } }
    ends[r]=eq; dds[r]=dd; if(ruined) ruin++; if(eq>0) pos++; if(path) paths.push(path); }
  for(let k=0;k<=pts;k++){ const col=cols[k]; col.sort(); ['p5','p25','p50','p75','p95'].forEach((key,j)=>fan[key].push(quant(col,[.05,.25,.5,.75,.95][j]))); }
  ends.sort(); dds.sort();
  return {m,stride,mean,se,z:mean/se,ci:[quant(mb,.025),quant(mb,.975)],winRate:wins/m,median:quant(sorted,.5),p5:quant(sorted,.05),p95:quant(sorted,.95),worst:sorted[0],best:sorted[m-1],
    avgHold:holds.reduce((a,b)=>a+b,0)/m,whys,hist:{lo,bw,counts:hist},
    session:{N,at,fan,paths,pPos:pos/runs,pRuin:budget>0?ruin/runs:NaN,endMed:quant(ends,.5),end5:quant(ends,.05),end95:quant(ends,.95),ddMed:quant(dds,.5),dd95:quant(dds,.95)}};
}

/* Event study: does the price do anything unusual in the ticks right before (or after) a spike?
   For each lag, the mean tick change and mean absolute deviation are compared with all normal ticks. */
function eventStudy(d,sp,ev,endOf,mu,sig,n){
  const L=60, A=40;
  let ad=0,ad2=0,c=0; for(let i=1;i<n;i++) if(!sp[i]){ const v=Math.abs(d[i]-mu); ad+=v; ad2+=v*v; c++; }
  const aMu=ad/c, aSd=Math.sqrt(Math.max(ad2/c-aMu*aMu,1e-30));
  const row=(vals)=>{ const k=vals.length; if(k<5) return {k,m:NaN,z:NaN,vz:NaN}; let s=0,sa=0; for(const v of vals){ s+=v; sa+=Math.abs(v-mu); }
    return {k,m:s/k,z:(s/k-mu)/(sig/Math.sqrt(k)),vz:(sa/k-aMu)/(aSd/Math.sqrt(k))}; };
  const pre=[], post=[];
  for(let lag=1;lag<=L;lag++){ const vals=[]; for(let k=0;k<ev.length;k++){ const i=ev[k]-lag; if(i<1) continue; const prevEnd=k?endOf[k-1]:-1; if(i<=prevEnd) continue; vals.push(d[i]); } pre.push(Object.assign({lag:-lag},row(vals))); }
  for(let lag=1;lag<=A;lag++){ const vals=[]; for(let k=0;k<ev.length;k++){ const i=endOf[k]+lag; if(i>=n) continue; const nextStart=k+1<ev.length?ev[k+1]:n; if(i>=nextStart) continue; vals.push(d[i]); } post.push(Object.assign({lag},row(vals))); }
  const all=pre.concat(post).filter(r=>fin(r.z)); let maxZ=0, maxV=0; all.forEach(r=>{ maxZ=Math.max(maxZ,Math.abs(r.z)); maxV=Math.max(maxV,Math.abs(r.vz)); });
  const tests=all.length*2, pMin=Math.min(1,pNorm2(Math.max(maxZ,maxV))*tests);
  const thr=(()=>{ let z=2; while(pNorm2(z)*tests>0.05 && z<6) z+=0.01; return z; })();
  return {pre:pre.reverse(),post,maxZ,maxV,p:pMin,thr,tests};
}

/* Sequence tests on spike timing + popular trader myths. */
function seqTests(P,T,sp,ev,endOf,iv,sizes,meanInt,n,dec){
  const m=iv.length, q=1/meanInt, out={};
  // 1. dispersion of spike counts in windows of ~4 mean intervals
  { const W=Math.max(50,Math.round(meanInt*4)), first=ev[0], nw=Math.floor((n-first)/W);
    if(nw>=5){ const cnt=new Float64Array(nw); for(const e of ev){ const w=Math.floor((e-first)/W); if(w<nw) cnt[w]++; }
      let mc=0; for(const v of cnt) mc+=v; mc/=nw; let vc=0; for(const v of cnt) vc+=(v-mc)**2; vc/=(nw-1);
      const D=vc/mc, chi=(nw-1)*D, pu=pChi2(chi,nw-1); out.disp={W,nw,D,p:Math.min(1,2*Math.min(pu,1-pu))}; } }
  // 2. lag-1 autocorrelation of intervals
  { const r=corr(iv.slice(0,-1),iv.slice(1)); out.ac={r,p:pNorm2(r*Math.sqrt(m-1)),m:m-1}; }
  // 3. quick repeat
  { const k0=Math.max(1,Math.round(meanInt*0.1)); let obs=0; for(const v of iv) if(v<=k0) obs++;
    const pt=1-Math.pow(1-q,k0), ex=m*pt, z=(obs-ex)/Math.sqrt(m*pt*(1-pt)); out.quick={k0,obs,exp:ex,ratio:obs/ex,p:pNorm2(z)}; }
  // 4. KS vs geometric
  { const sv=Float64Array.from(iv); sv.sort(); let D=0; for(let j=0;j<m;j++){ const F=1-Math.pow(1-q,sv[j]); D=Math.max(D,(j+1)/m-F,F-j/m); } out.ks={D,p:pKS(D,m)}; }
  // 5. spike size vs following gap
  { const a=[],b=[]; for(let k=0;k<ev.length-1;k++){ a.push(sizes[k]); b.push(ev[k+1]-ev[k]); } const r=corr(a,b); out.size={r,p:pNorm2(r*Math.sqrt(a.length)),m:a.length}; }
  // myth: second of the minute (6 buckets of 10 s)
  { const tb=new Float64Array(6), sb=new Float64Array(6); for(let i=0;i<n;i++) if(!sp[i]) tb[Math.floor((((T[i]%60)+60)%60)/10)]++;
    for(const e of ev) sb[Math.floor((((T[e]%60)+60)%60)/10)]++;
    let tt=0; for(const v of tb) tt+=v; const ex=Array.from(tb,v=>v/tt*ev.length); out.sec=Object.assign(chi2Test(Array.from(sb),ex),{obs:Array.from(sb),exp:ex}); }
  // myth: last digit of the price on the tick before the spike
  { const f=Math.pow(10,dec||0), db=new Float64Array(10), sb=new Float64Array(10); const dig=v=>((Math.round(v*f)%10)+10)%10;
    for(let i=0;i<n-1;i++) if(!sp[i] && !sp[i+1]) db[dig(P[i])]++;
    for(const e of ev) if(e>0) sb[dig(P[e-1])]++;
    let tt=0; for(const v of db) tt+=v; const ex=Array.from(db,v=>v/tt*ev.length); out.digit=Object.assign(chi2Test(Array.from(sb),ex),{obs:Array.from(sb),exp:ex}); }
  // myth: hour of day
  { const tb=new Float64Array(24), sb=new Float64Array(24); for(let i=0;i<n;i++) if(!sp[i]) tb[new Date(T[i]*1000).getUTCHours()]++;
    for(const e of ev) sb[new Date(T[e]*1000).getUTCHours()]++;
    let tt=0; for(const v of tb) tt+=v; const ex=Array.from(tb,v=>v/tt*ev.length);
    const o2=[],e2=[]; for(let h=0;h<24;h++) if(ex[h]>=5){ o2.push(sb[h]); e2.push(ex[h]); }
    out.hour=o2.length>=2?chi2Test(o2,e2):{chi:NaN,df:0,p:NaN}; }
  return out;
}

/* ---------- full analysis ---------- */
function analyze(P,T,o){
  const n=P.length, s=o.s, N=o.N, H=o.H;
  if(n<500) return {n,insufficient:true,reason:'short'};
  const D=detect(P,s,o.sens), {d,sp,ev}=D;
  const F=features(P,d,sp,s,D.sig,NaN);
  const y=labels(n,sp,ev,H);
  const intervals=[]; for(let i=1;i<ev.length;i++) intervals.push(ev[i]-ev[i-1]);
  const meanInt = intervals.length ? intervals.reduce((a,b)=>a+b,0)/intervals.length : NaN;
  const base={n,thr:D.thr,med:D.med,sig:D.sig,mu:D.mu,ev:Int32Array.from(ev),sp,meanInt,N,H,s};
  if(ev.length<6) return Object.assign(base,{insufficient:true,reason:'few'});

  // next-tick spike indicator: independent per tick under a memoryless process, so CIs and z-tests stay honest
  const y1=new Int8Array(n).fill(-1), evStart=new Uint8Array(n); ev.forEach(e=>evStart[e]=1);
  for(let i=0;i<n-1;i++) if(!sp[i]) y1[i]=evStart[i+1];
  let cnt=0,hits=0; for(let i=0;i<n;i++) if(y[i]>=0){ cnt++; hits+=y[i]; }
  const baseRate=hits/cnt;
  let hc0=0,hk0=0; for(let i=ev[0];i<n;i++) if(y1[i]>=0){ hc0++; hk0+=y1[i]; }
  const avgHaz=hk0/hc0;
  const bins={};
  for(const key of FEATS){
    const arr=F[key], vals=[];
    for(let i=ev[0];i<n;i++) if(y1[i]>=0 && Number.isFinite(arr[i])) vals.push(arr[i]);
    if(vals.length<100){ bins[key]=null; continue; }
    const sv=Float64Array.from(vals); sv.sort();
    const edges=[.2,.4,.6,.8].map(q=>quant(sv,q));
    const bc=[0,0,0,0,0], bh=[0,0,0,0,0], lo=[Infinity,Infinity,Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity,-Infinity,-Infinity];
    for(let i=ev[0];i<n;i++){ const v=arr[i]; if(y1[i]<0||!Number.isFinite(v)) continue; const b=binOf(v,edges); bc[b]++; bh[b]+=y1[i]; if(v<lo[b]) lo[b]=v; if(v>hi[b]) hi[b]=v; }
    bins[key]={edges,cnt:bc,hits:bh,rel:bc.map((c,b)=>c?bh[b]/c/avgHaz:NaN),ci:bc.map((c,b)=>wilson(bh[b],c).map(v=>v/avgHaz)),ci3:bc.map((c,b)=>wilson(bh[b],c,3).map(v=>v/avgHaz)),lo,hi};
  }
  // fingerprint: value right before each spike vs all
  const fingerprint={};
  for(const key of FEATS){
    const pre=ev.map(e=>F[key][e-1]);
    const all=[]; for(let i=0;i<n;i+=Math.max(1,Math.floor(n/40000))) if(!sp[i]) all.push(F[key][i]);
    fingerprint[key]={pre:median(pre),all:median(all),preQ:[quant(sortedCopy(pre),.25),quant(sortedCopy(pre),.75)]};
  }
  // hazard by ticks-since-spike
  const hz=(()=>{
    const w=Math.max(1,Math.round(meanInt/8)), maxK=Math.ceil(meanInt*2.5), nb=Math.ceil(maxK/w)+1;
    const atRisk=new Float64Array(nb), hit=new Float64Array(nb), evSet=new Uint8Array(n); ev.forEach(e=>evSet[e]=1);
    for(let i=ev[0];i<n-1;i++){ if(sp[i]) continue; const t=F.tss[i]; if(!Number.isFinite(t)) continue; const b=Math.min(nb-1,Math.floor(t/w)); atRisk[b]++; if(evSet[i+1]) hit[b]++; }
    const rows=[]; for(let b=0;b<nb;b++){ const ci=wilson(hit[b],atRisk[b]); rows.push({from:b*w,to:b===nb-1?Infinity:(b+1)*w,n:atRisk[b],k:hit[b],h:atRisk[b]?hit[b]/atRisk[b]:NaN,lo:ci[0],hi:ci[1]}); }
    // early third vs late third of the typical range
    const cut1=meanInt*0.5, cut2=meanInt*1.5; let k1=0,n1=0,k2=0,n2=0;
    rows.forEach(r=>{ if(r.to<=cut1){k1+=r.k;n1+=r.n;} else if(r.from>=cut2){k2+=r.k;n2+=r.n;} });
    return {w,rows,early:{k:k1,n:n1},late:{k:k2,n:n2},ratio:(k2/n2)/(k1/n1),z:twoPropZ(k2,n2,k1,n1),avg:1/meanInt};
  })();
  // survival of intervals
  const sv=Float64Array.from(intervals); sv.sort();
  const sd=Math.sqrt(intervals.reduce((a,b)=>a+(b-meanInt)**2,0)/intervals.length);
  const surv=(()=>{ const maxK=Math.max(sv[sv.length-1],meanInt*3), steps=120, pts=[]; let j=0;
    for(let t=0;t<=steps;t++){ const k=maxK*t/steps; while(j<sv.length && sv[j]<=k) j++; pts.push([k,1-j/sv.length]); }
    return {pts,maxK}; })();
  // out-of-sample test of logistic model
  const split=Math.floor(n*(o.split||0.7));
  const mTrain=fitLogit(F,y,N,0,split);
  let test=null, probTrain=null, p90Train=NaN;
  if(mTrain){
    probTrain=predictAll(mTrain,F,n);
    const trS=[]; for(let i=0;i<split;i++) if(y[i]>=0 && Number.isFinite(probTrain[i])) trS.push(probTrain[i]);
    const ts=Float64Array.from(trS); ts.sort(); p90Train=quant(ts,.9);
    const sc=[], ys=[], sc1=[], ys1=[]; let hc=0,hh=0,tc=0,th=0, n1=0,k1=0,hn1=0,hk1=0;
    for(let i=split;i<n;i++){ if(!Number.isFinite(probTrain[i])) continue;
      if(y[i]>=0){ sc.push(probTrain[i]); ys.push(y[i]); tc++; th+=y[i]; if(probTrain[i]>=p90Train){hc++;hh+=y[i];} }
      if(y1[i]>=0){ sc1.push(probTrain[i]); ys1.push(y1[i]); n1++; k1+=y1[i]; if(probTrain[i]>=p90Train){hn1++;hk1+=y1[i];} } }
    const A=auc(sc1,ys1), haz1=k1/n1, Eh=hn1*haz1;
    // calibration by decile
    const ordIdx=sc.map((_,i)=>i).sort((a,b)=>sc[a]-sc[b]); const calib=[];
    for(let q=0;q<10;q++){ const a=Math.floor(ordIdx.length*q/10), b=Math.floor(ordIdx.length*(q+1)/10); let sp_=0,sy=0; for(let k=a;k<b;k++){ sp_+=sc[ordIdx[k]]; sy+=ys[ordIdx[k]]; } const c=b-a; if(c) calib.push({pred:sp_/c,act:sy/c,n:c,ci:wilson(sy,c)}); }
    let evTest=0,caught=0; for(const e of ev){ if(e<split+H) continue; evTest++; for(let j=e-H;j<e;j++) if(probTrain[j]>=p90Train){caught++;break;} }
    const tBase=tc?th/tc:NaN, hRate=hc?hh/hc:NaN;
    test={split,tc,tBase,hc,hRate,hotSpikes:hk1,expSpikes:Eh,lift:Eh>0?hk1/Eh:NaN,z:Eh>0?(hk1-Eh)/Math.sqrt(Eh):NaN,
      auc:A.auc,aucSE:A.se,aucZ:(A.auc-0.5)/A.se,roc:A.roc,calib,evTest,caught,
      weights:mTrain.w.slice(1)};
  }
  // full refit for live scoring
  const model=fitLogit(F,y,N,0,n);
  let prob=null, p70=NaN, p90=NaN;
  if(model){
    prob=predictAll(model,F,n);
    const fs=[]; for(let i=0;i<n;i++) if(!sp[i] && Number.isFinite(prob[i])) fs.push(prob[i]);
    const fa=Float64Array.from(fs); fa.sort(); p70=quant(fa,.7); p90=quant(fa,.9);
    model.p70=p70; model.p90=p90; model.dist=Array.from({length:101},(_,i)=>quant(fa,i/100));
  }
  const hot=new Uint8Array(n); if(prob) for(let i=0;i<n;i++) if(!sp[i] && prob[i]>=p90) hot[i]=1;
  // spike economics
  const sizes=[], logs=[];
  ev.forEach((e,k)=>{ let end=e; while(end+1<n && sp[end+1]) end++; const size=P[end]-P[e-1]; sizes.push(size);
    if(k>=ev.length-80) logs.push({i:e,t:T[e],size,gap:k>0?e-ev[k-1]:NaN,rsi:F.rsi[e-1],drift:F.drift[e-1],z:F.z[e-1],prob:prob?prob[e-1]:NaN,hotBefore:(()=>{ for(let j=Math.max(0,e-H);j<e;j++) if(hot[j]) return true; return false; })()}); });
  const absSizes=sizes.map(Math.abs);
  const econ={spikeMed:median(absSizes),spikeMean:absSizes.reduce((a,b)=>a+b,0)/absSizes.length,spikeMax:Math.max(...absSizes),
    driftPerTick:D.mu, driftPerInterval:D.mu*meanInt, sizes:absSizes,
    balance:(absSizes.reduce((a,b)=>a+b,0)/absSizes.length)/Math.abs(D.mu*meanInt)};
  // hour of day (UTC)
  const endOf=spikeEnds(sp,ev,n);
  let hunt=null, event=null, seq=null;
  try{ hunt=huntGrid(P,ev,endOf,s,meanInt); }catch(e){}
  try{ event=eventStudy(d,sp,ev,endOf,D.mu,D.sig,n); }catch(e){}
  try{ seq=seqTests(P,T,sp,ev,endOf,intervals,absSizes,meanInt,n,o.dec); seq.hazard={ratio:hz.ratio,z:hz.z,p:pNorm2(hz.z)}; if(test) seq.model={auc:test.auc,z:test.aucZ,p:pNorm2(test.aucZ)}; if(event) seq.pre={maxZ:Math.max(event.maxZ,event.maxV),p:event.p}; }catch(e){}
  let span=0, steps=0; for(let i=1;i<n;i++){ const dt=T[i]-T[i-1]; if(dt>0 && dt<=120){ span+=dt; steps++; } } const tickRate=span>0?steps/span:1;
  const hours=Array.from({length:24},(_,h)=>({h,ticks:0,spikes:0}));
  for(let i=0;i<n;i++){ if(sp[i]) continue; hours[new Date(T[i]*1000).getUTCHours()].ticks++; }
  ev.forEach(e=>hours[new Date(T[e]*1000).getUTCHours()].spikes++);
  hours.forEach(r=>{ r.rate=r.ticks?r.spikes/r.ticks:NaN; const c=wilson(r.spikes,r.ticks), c3=wilson(r.spikes,r.ticks,3.1); r.lo=c[0]; r.hi=c[1]; r.lo3=c3[0]; });
  // current state
  const li=n-1, cur={}; FEATS.forEach(k=>cur[k]=F[k][li]);
  return Object.assign(base,{avgHaz,baseRate,bins,fingerprint,hazard:hz,intervals:Int32Array.from(intervals),
    interval:{mean:meanInt,sd,cv:sd/meanInt,median:quant(sv,.5),p90:quant(sv,.9),sorted:Array.from(sv)},surv,
    test,model,hot,prob,econ,hours,logs,cur,curProb:prob?prob[li]:NaN,curContrib:model?contributions(model,F,li):null,
    hunt,event,seq,tickRate,spikesPerHour:3600*tickRate/meanInt,tStart:T[0],tEnd:T[n-1],
    _cache:{P,T,sp,F,ev,y,probTrain,p90Train,prob,p90,split,intervals,s}});
}

/* ---------- live tail scoring (main thread) ---------- */
function tailState(Ptail,spTail,s,sig,tss0,model){
  const n=Ptail.length, d=new Float64Array(n); for(let i=1;i<n;i++) d[i]=Ptail[i]-Ptail[i-1];
  const F=features(Ptail,d,spTail,s,sig,tss0), li=n-1, cur={};
  FEATS.forEach(k=>cur[k]=F[k][li]);
  const prob = model ? predictRow(model,F,li) : NaN;
  return {cur,prob,contrib:model?contributions(model,F,li):null};
}

/* ---------- backtest ---------- */
function rng(seed){ let x=seed>>>0||1; return ()=>{ x^=x<<13; x>>>=0; x^=x>>17; x^=x<<5; x>>>=0; return x/4294967296; }; }
function backtest(C,o){
  const {P,T,sp,F,ev,s}=C, n=P.length;
  const lo=o.oos?C.split:0, hi=n;
  const dirT = (o.dir==='spike'?1:-1)*s;
  const probArr = o.oos ? C.probTrain : C.prob, pThr = o.oos ? C.p90Train : C.p90;
  let tssThr=Infinity;
  if(o.rule==='tss'){ const iv=o.oos? (()=>{ const out=[]; for(let k=1;k<ev.length;k++) if(ev[k]<C.split) out.push(ev[k]-ev[k-1]); return out; })() : Array.from(C.intervals);
    const a=Float64Array.from(iv); a.sort(); tssThr=quant(a,o.tssPct); }
  const signal=i=>{
    switch(o.rule){
      case 'always': return true;
      case 'zone': return probArr && probArr[i]>=pThr;
      case 'tss': return F.tss[i]>=tssThr;
      case 'rsi': return o.rsiOp==='<' ? F.rsi[i]<o.rsiLv : F.rsi[i]>o.rsiLv;
    } return false; };
  const SAMPLES=200, sampleAt=[]; for(let k=0;k<=SAMPLES;k++) sampleAt.push(Math.min(hi-1,lo+Math.round((hi-1-lo)*k/SAMPLES)));
  function sim(isEntry,keepTrades){
    let inPos=false, ei=0, ep=0, cool=lo, eq=0, si=0, trades=keepTrades?[]:null, nT=0, wins=0, gp=0, gl=0, peak=0, mdd=0, holdSum=0, spikesHit=0;
    const curve=new Float64Array(SAMPLES+1);
    for(let i=lo;i<hi;i++){
      if(inPos){
        const pnl=dirT*(P[i]-ep); let why=null;
        if(sp[i] && (i+1>=n || !sp[i+1])) why='spike';
        else if(o.stop>0 && pnl<=-o.stop) why='stop';
        else if(i-ei>=o.maxHold) why='time';
        if(why){ const net=pnl-o.cost; eq+=net; nT++; if(net>0){wins++;gp+=net;} else gl-=net; holdSum+=i-ei; if(why==='spike') spikesHit++;
          if(eq>peak) peak=eq; if(peak-eq>mdd) mdd=peak-eq;
          if(trades) trades.push({i:ei,t:T[ei],j:i,pnl:net,why,hold:i-ei});
          inPos=false; cool=i+o.cooldown; }
      } else if(i>=cool && !sp[i] && isEntry(i)){ inPos=true; ei=i; ep=P[i]; }
      while(si<=SAMPLES && sampleAt[si]===i){ curve[si]=eq; si++; }
    }
    while(si<=SAMPLES){ curve[si]=eq; si++; }
    return {eq,nT,wins,gp,gl,mdd,holdSum,spikesHit,curve,trades};
  }
  const strat=sim(signal,true);
  // random-entry baseline with the same number of entries
  const runs=o.runs||200, totals=new Float64Array(runs), curves=[];
  const elig=[]; for(let i=lo;i<hi;i++) if(!sp[i]) elig.push(i);
  const want=Math.max(1,strat.nT);
  for(let r=0;r<runs;r++){
    const rand=rng(1234+r*7919), mark=new Uint8Array(n);
    // propose more entries than needed; the simulator skips overlaps
    const k=Math.min(elig.length, want*3);
    for(let j=0;j<k;j++) mark[elig[Math.floor(rand()*elig.length)]]=1;
    // thin to roughly the same executed trade count
    const res=sim(i=>mark[i]===1,false);
    totals[r]=res.eq/Math.max(1,res.nT)*want; curves.push(res.curve.map(v=>v/Math.max(1,res.nT)*want));
  }
  const tsorted=Float64Array.from(totals); tsorted.sort();
  let below=0; for(let r=0;r<runs;r++) if(totals[r]<strat.eq) below++;
  const band={p5:[],p50:[],p95:[]};
  for(let k=0;k<=SAMPLES;k++){ const col=Float64Array.from(curves.map(c=>c[k])); col.sort(); band.p5.push(quant(col,.05)); band.p50.push(quant(col,.5)); band.p95.push(quant(col,.95)); }
  return {lo,hi,tStart:T[lo],tEnd:T[hi-1],sampleT:sampleAt.map(i=>T[i]),
    trades:strat.trades.slice(-40).reverse(),nT:strat.nT,winRate:strat.nT?strat.wins/strat.nT:NaN,total:strat.eq,avg:strat.nT?strat.eq/strat.nT:NaN,
    pf:strat.gl>0?strat.gp/strat.gl:(strat.gp>0?Infinity:NaN),mdd:strat.mdd,avgHold:strat.nT?strat.holdSum/strat.nT:NaN,spikesHit:strat.spikesHit,
    curve:Array.from(strat.curve),band,randTotals:Array.from(tsorted),pctRank:below/runs,randMedian:quant(tsorted,.5),tssThr};
}

return {FEATS,HUNT_KS,quant,median,wilson,detect,features,analyze,tailState,backtest,huntDetail,binOf,pNorm2,pChi2,pKS};
}

/* Worker entry: keeps the last analysis cache per symbol so backtests need no re-transfer. */
function BCWorkerMain(){
  const E=BCEngine(), cache={};
  self.onmessage=e=>{
    const {id,type,payload}=e.data;
    try{
      if(type==='analyze'){
        const P=payload.P, T=payload.T;
        const r=E.analyze(P,T,payload.opts);
        if(r._cache){ cache[payload.key]=r._cache; delete r._cache; }
        self.postMessage({id,ok:true,result:r});
      } else if(type==='backtest'){
        const C=cache[payload.key]; if(!C) throw new Error('no-cache');
        self.postMessage({id,ok:true,result:E.backtest(C,payload.opts)});
      } else if(type==='hunt'){
        const C=cache[payload.key]; if(!C) throw new Error('no-cache');
        self.postMessage({id,ok:true,result:E.huntDetail(C,payload.opts)});
      }
    }catch(err){ self.postMessage({id,ok:false,error:String(err&&err.message||err)}); }
  };
}
