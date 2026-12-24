/* ---------------- Real-markets page: this month's portfolio, 30-year chart, money plan, paper race ---------------- */
const RL_T0=Date.UTC(2026,11,24)/1000, RL_CORE=Array.from({length:16},(_,i)=>i), RL_BP={BOOM1000:1.71,CRASH1000:1.4,BOOM900:1.32,CRASH900:1.27,BOOM600:1.51,CRASH600:1.51,BOOM500:1.38,CRASH500:1.68,BOOM300N:5.32,CRASH300N:7.07};
const RlV={day:RLD.keys.map(()=>null),hour:{},at:0,busy:false,err:'',h:null,key:'',race:null};
const rlUse=()=>RLD.keys.map((_,i)=>i).filter(i=>(i<16||S.rl.cr)&&!S.rl.off.includes(i));
const rlP=(v,d=1)=>fin(v)?`${v>=0?'+':'−'}${Math.abs(v*100).toFixed(d)}%`:'—', rlU=(v,d=0)=>fin(v)?'$'+v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const rlMonth=m=>{ const [y,q]=m.split('-'); return ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'][q-1]+' '+y; };
function rlFix(){ const r=S.rl=Object.assign({amt:100,start:100,add:50,yrs:10,cr:false,off:[]},S.rl||{}), n=(k,a,b,d)=>{ const v=+r[k]; r[k]=fin(v)?Math.min(b,Math.max(a,v)):d; }; n('amt',1,1e7,100); n('start',0,1e7,100); n('add',0,1e6,50); n('yrs',1,40,10); if(!Array.isArray(r.off)) r.off=[]; r.off=r.off.filter(i=>i>=0&&i<18); if(!rlUse().length) r.off=[]; }
function rlCloses(i){ const m=new Map(); RLD.last[i].forEach((v,k)=>m.set(RL.nextYm(RLD.lastFrom,k),v)); if(RlV.day[i]) RL.monthEnds(RlV.day[i],m); return m; }
function rlSet(o){ Object.assign(S.rl,o); rlFix(); save(); rlAll(); }
function rlHist(){ const u=rlUse(), k=u.join(); if(RlV.key!==k){ RlV.h=RL.hist(RLD,u); RlV.h.st=RL.stats(RlV.h.timed,RlV.h.rf); RlV.h.sh=RL.stats(RlV.h.held,RlV.h.rf); RlV.h.sc=RL.stats(RlV.h.cash,RlV.h.rf); RlV.key=k; } return RlV.h; }
function rlAll(){ if(S.view!=='real') return; rlHead(); rlTable(); rlChart(); rlPlan(); rlRace(); }
function rlHead(){
  const h=rlHist(), a=h.st, b=h.sh, k=(id,v,s,c)=>{ const e=$(id); e.children[1].textContent=v; e.children[1].className='val '+(c||''); e.children[2].textContent=s; }, ok=a.lo>0;
  $('rlVer').dataset.v=ok?'edge':''; $('rlVerT').textContent=ok?'طريقة اجتازت الفحص، بربح بطيء':'مع هذا الاختيار لا يكفي الدليل'; 
  $('rlVerP').textContent=`احتفظ بالسوق ما دام سعره في نهاية الشهر فوق متوسط آخر 10 أشهر، واخرج إلى النقد إذا نزل تحته. القاعدة منشورة منذ 2007 ولم أضبط قيمها. ${ok?'ربحها فوق فائدة البنك أكبر من هامش الخطأ.':'ربحها فوق فائدة البنك أصغر من هامش الخطأ.'}`;
  k('rlK1',rlP(a.cagr),`مقابل ${rlP(b.cagr)} لمن احتفظ دائماً`,a.cagr>0?'pos':'neg'); k('rlK2',rlP(-a.dd,0),`مقابل ${rlP(-b.dd,0)} لمن احتفظ دائماً`,'neg'); k('rlK3',rlP(a.ex),`الحد الأدنى المرجّح ${rlP(a.lo)}`,a.lo>0?'pos':''); k('rlK4',(100*a.lose12).toFixed(0)+'%','من كل 12 شهراً متتالية انتهت بخسارة'); k('rlK5',rlP(a.worst12,0),`مقابل ${rlP(b.worst12,0)} لمن احتفظ دائماً`,'neg');
}
function rlTable(){
  const u=rlUse(), now=RL.ym(Date.now()/1000), dec=RL.nextYm(now,-1), per=S.rl.amt/u.length; let inn=0,miss=0;
  $('rlBody').innerHTML=RLD.keys.map((k,i)=>{ if(i>15&&!S.rl.cr) return ''; const c=rlCloses(i), g=RL.signal(c,dec), n=RlV.day[i]?RL.signal(c,now):null, on=u.includes(i); if(!g) miss++; if(on&&g&&g.on) inn++; const p=n?n.last:g?g.last:NaN, d=v=>v>=1000?0:v>=100?1:2;
    return `<tr class="${on?'':'rl-off'}"><th scope="row"><label class="check"><input type="checkbox" data-rl="${i}" ${on?'checked':''}> ${esc(RLD.names[i])}</label></th><td class="num">${RLD.funds[i]}</td><td>${g?`<span class="rl-tag" data-on="${g.on?1:0}">${g.on?'✓ داخل':'✕ خارج'}</span>`:'—'}</td><td class="num">${on&&g?(g.on?rlU(per,2):'$0'):'—'}</td><td class="num">${fin(p)?p.toLocaleString('en-US',{maximumFractionDigits:d(p)}):'—'}</td><td class="num ${n||g?((n||g).gap>=0?'pos':'neg'):''}">${n||g?rlP((n||g).gap):'—'}</td><td>${n?`${n.on?'داخل':'خارج'}${g&&n.on!==g.on?' <b class="rl-chg">تغيّر</b>':''}`:'—'}</td></tr>`; }).join('');
  const end=new Date(Date.UTC(+now.slice(0,4),+now.slice(5),0)), left=Math.ceil((end-Date.now())/864e5)+1;
  $('rlDec').textContent=miss?`تنقص أسعار إغلاق ${rlMonth(dec)}. افتح الصفحة والاتصال بـ Deriv يعمل.`:`القرار مبني على إغلاق ${rlMonth(dec)}. ${inn} من ${u.length} داخل السوق: ${rlU(per*inn,2)} في الصناديق و${rlU(S.rl.amt-per*inn,2)} نقداً. القرار القادم مع آخر إغلاق في ${rlMonth(now)}، ${left>10?`بعد ${left} يوماً`:left>2?`بعد ${left} أيام`:left===2?'بعد يومين':'اليوم أو غداً'}.`;
  const got=RlV.day.filter(Boolean).length; $('rlSrc').textContent=got===18&&RlV.upd?`الأسعار حية من Deriv، آخر تحديث ${new Date(RlV.upd).toLocaleTimeString('ar-u-nu-latn',{hour:'2-digit',minute:'2-digit'})}.`:S.mode==='live'?`جارٍ جلب الأسعار من Deriv: ${got} من 18`:'لا يوجد اتصال حي الآن. الحالة من آخر إغلاق شهري محفوظ، وتبقى صحيحة حتى نهاية الشهر.';
}
function rlChart(){
  const h=rlHist(), el=$('rlChart'), W=Math.max(300,el.clientWidth||900), H=W<600?250:320, L=46, Rr=W<600?14:92, T=12, B=26, ser=[['held','الاحتفاظ دائماً',h.sh.eq],['timed','القاعدة',h.st.eq],['cash','فائدة البنك',h.sc.eq]], n=h.months.length, top=Math.max(...ser.flatMap(s=>s[2]))*100, step=[50,100,200,250,500,1000,2500,5000,1e4].find(s=>top/s<=6)||2e4, max=Math.ceil(top/step)*step, x=i=>L+(W-L-Rr)*i/n, y=v=>T+(H-T-B)*(1-v/max);
  const grid=[]; for(let v=0;v<=max;v+=step) grid.push(`<line x1="${L}" x2="${W-Rr}" y1="${y(v)}" y2="${y(v)}" class="g"/><text x="${L-7}" y="${y(v)+4}" text-anchor="end">$${v.toLocaleString('en-US')}</text>`); const ev=W<600?10:5; h.months.forEach((m,i)=>{ if(m.endsWith('-01')&&+m.slice(0,4)%ev===0) grid.push(`<text x="${x(i)}" y="${H-7}" text-anchor="middle">${m.slice(0,4)}</text>`); });
  const ends=ser.map(s=>[s,y(s[2][n]*100)]).sort((a,b)=>a[1]-b[1]); ends.forEach((e,i)=>{ if(i&&e[1]-ends[i-1][1]<15) e[1]=ends[i-1][1]+15; });
  el.innerHTML=`<svg width="${W}" height="${H}" role="img" aria-label="نمو 100 دولار منذ 1997: القاعدة ${rlU(h.st.eq[n]*100)}، الاحتفاظ دائماً ${rlU(h.sh.eq[n]*100)}، فائدة البنك ${rlU(h.sc.eq[n]*100)}">${grid.join('')}${ser.map(s=>`<path class="l ${s[0]}" d="M${s[2].map((v,i)=>x(i).toFixed(1)+' '+y(v*100).toFixed(1)).join('L')}"/>`).join('')}${W<600?'':ends.map(([s,Y])=>`<text x="${W-Rr+8}" y="${Y+4}" class="e">${rlU(s[2][n]*100)}</text>`).join('')}<g class="cur" hidden><line class="c" y1="${T}" y2="${H-B}"/>${ser.map(s=>`<circle r="4.5" class="${s[0]}"/>`).join('')}</g></svg>`;
  const g=el.querySelector('.cur'), t=$('tip'), mv=e=>{ const b=el.getBoundingClientRect(), i=Math.max(0,Math.min(n,Math.round((e.clientX-b.left-L)/(W-L-Rr)*n))); g.removeAttribute('hidden'); g.firstChild.setAttribute('x1',x(i)); g.firstChild.setAttribute('x2',x(i)); ser.forEach((s,k)=>{ const c=g.children[k+1]; c.setAttribute('cx',x(i)); c.setAttribute('cy',y(s[2][i]*100)); });
    t.innerHTML=''; [i?rlMonth(h.months[i-1]):'البداية',...[ser[1],ser[0],ser[2]].map(s=>`${s[1]}: ${rlU(s[2][i]*100)}`)].forEach((l,k)=>{ if(k) t.appendChild(document.createElement('br')); t.appendChild(document.createTextNode(l)); }); t.hidden=false; const w=t.offsetWidth; let X=e.clientX+14; if(X+w>innerWidth-8) X=e.clientX-w-14; t.style.left=Math.max(4,X)+'px'; t.style.top=Math.min(innerHeight-t.offsetHeight-8,e.clientY+14)+'px'; };
  el.onpointermove=e=>{ e.stopPropagation(); mv(e); }; el.onpointerdown=mv; el.onmousemove=e=>e.stopPropagation(); el.onpointerleave=()=>{ g.setAttribute('hidden',''); t.hidden=true; };
  const a=RL.byYear(h.months,h.timed), b=RL.byYear(h.months,h.held); $('rlYears').innerHTML=a.map(([y2,v],i)=>`<tr><th scope="row" class="num">${y2}</th><td class="num ${v<0?'neg':'pos'}">${rlP(v,0)}</td><td class="num ${b[i][1]<0?'neg':'pos'}">${rlP(b[i][1],0)}</td></tr>`).reverse().join('');
}
function rlPlan(){
  const h=rlHist(), r=S.rl, p=RL.plan(h.timed,{start:r.start,add:r.add,years:r.yrs}); [['rlAmt','amt'],['rlStart','start'],['rlAdd','add'],['rlYrs','yrs']].forEach(([i,k])=>{ if(document.activeElement!==$(i)) $(i).value=r[k]; }); $('rlCr').checked=r.cr;
  $('rlP1').textContent=rlU(p.dep); $('rlP2').textContent=rlU(p.bad); $('rlP3').textContent=rlU(p.mid); $('rlP4').textContent=rlU(p.good);
  $('rlPlanSay').textContent=p.dep>0?`في النتيجة المتوسطة تربح ${rlU(p.mid-p.dep)} فوق ما أودعته خلال ${r.yrs} ${r.yrs>10?'سنة':'سنوات'}. واحتمال أن ينتهي حسابك بأقل من إيداعاتك ${p.pLoss<.01?'أقل من 1':(100*p.pLoss).toFixed(0)}%.`:'أدخل مبلغاً للبداية أو إضافة شهرية.';
}
function rlRace(){
  const rows=[], full=RL_CORE.every(j=>RlV.day[j]); if(full){ const cl=RLD.keys.map((_,i)=>rlCloses(i)), a=RL.race(RL_CORE,RlV.day,cl,RL_T0,true), b=RL.race(RL_CORE,RlV.day,cl,RL_T0,false); if(a) rows.push(['القاعدة على 16 سوقاً',a.val,`${a.inside} داخل السوق`]); if(b) rows.push(['الاحتفاظ بالـ16 دائماً',b.val,'16 داخل السوق']); }
  const q=Object.keys(RL_BP).filter(s=>RlV.hour[s]&&RlV.hour[s].length>14&&RlV.hour[s][0][0]<RL_T0-14*3600+3600); if(q.length===10){ const o=q.map(s=>RL.ride(RlV.hour[s],RL_T0,/^BOOM/.test(s)?1:-1,RL_BP[s])), n=o.reduce((a,b)=>a+b.n,0), w=o.reduce((a,b)=>a+b.win,0); rows.push(['ركوب Boom وCrash على H1',o.reduce((a,b)=>a+b.eq,0)*10,`${n} صفقة مغلقة، ربح منها ${w}، و${o.filter(x=>x.open).length} مفتوحة`]); }
  RlV.race=rows; const wait=S.mode!=='live'?'يحتاج السباق اتصالاً حياً بـ Deriv.':'جارٍ جلب الأسعار…';
  $('rlRace').innerHTML=rows.length?rows.map(r=>`<tr><th scope="row">${r[0]}</th><td class="num">${rlU(r[1],2)}</td><td class="num ${r[1]>=100?'pos':'neg'}">${rlP(r[1]/100-1,2)}</td><td>${r[2]}</td></tr>`).join(''):`<tr><td colspan="4" class="muted">${wait}</td></tr>`;
}
async function rlAsk(q){ for(let i=0;;i++){ try{ return await wsSend(q); }catch(e){ if(i>=4||S.mode!=='live') throw e; await sleep(/RateLimit/i.test(e&&e.code||'')?7000:1500*(i+1)); } } }
async function rlPump(){
  if(RlV.busy||S.mode!=='live'||S.view!=='real'||Date.now()-RlV.at<6e5) return; RlV.busy=true;
  try{
    for(let i=0;i<18;i++){ if(S.view!=='real') return; const r=await rlAsk({ticks_history:RLD.keys[i],end:'latest',count:1000,style:'candles',granularity:86400}); if(r.candles&&r.candles.length) RlV.day[i]=r.candles.map(c=>[+c.epoch,+c.close]); rlTable(); await sleep(450); }
    RlV.at=RlV.upd=Date.now(); rlTable(); rlRace();
    for(const s of Object.keys(RL_BP)){ if(S.view!=='real') return; let end='latest', a=[]; const from=RL_T0-20*3600; for(let k=0;k<10;k++){ const r=await rlAsk({ticks_history:s,end,count:1000,style:'candles',granularity:3600}), c=(r.candles||[]).map(v=>[+v.epoch,+v.open,+v.high,+v.low,+v.close]); if(!c.length) break; a=c.filter(v=>!a.length||v[0]<a[0][0]).concat(a); if(a[0][0]<=from) break; end=a[0][0]-1; await sleep(450); } RlV.hour[s]=a.filter(v=>v[0]>=from); await sleep(450); }
    rlRace();
  }catch(e){ RlV.at=Date.now()-54e4; }finally{ RlV.busy=false; }
}
