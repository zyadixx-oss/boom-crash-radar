/* ---------------- RSI + Bollinger page: chart, matrix, research tables, forward test ---------------- */
const BR_NAMES={cell:'قيم خاصة بكل مؤشر وفريم',uni:'قيم موحّدة لكل فريم',orig:'الأصلي',m2:'M2',m15:'M15',m30:'M30',custom:'قيمي الخاصة'};
const BR_FIELDS={rsi:[2,50,1],bb:[5,400,1],sd:[.5,5,.1],buy:[1,99,1],sell:[1,99,1],win:[0,20,1],sl:[.25,20,.25],tp:[0,20,.25]};
const BrV={chart:null,s:{},drawn:'',lines:[],cells:new Map(),fwd:{},fwdBusy:false,t:0};
/* commission as a share of the price: the live figure when the page has it, otherwise the one used in the research; slippage as in the research */
const brCost=sym=>{ const c=Costs.pctOf(sym); return (fin(c)?c:(BRD.cost[sym]||1.5)*1e-4)+(/300/.test(sym)?.52:.2)*1e-4; };
const brVal=a=>({rsi:a[0],bb:a[1],sd:a[2],buy:a[3],sell:100-a[3],win:a[4],type:a[5],side:a[6],inv:!!a[7],flt:a[8],sl:a[9],tp:a[10]});
/* every index and timeframe has its own values in the `cell` set; `uni` is one set per timeframe */
const brPar=(tf,sym=S.symbol,pre=S.br.pre)=>{ if(pre==='custom') return S.br.p; if(BR.PRESETS[pre]) return BR.PRESETS[pre]; const i=BRD.sy.indexOf(sym); return brVal(pre==='cell'&&i>=0?BRD.cellv[tf][i]:BRD.univ[tf]); };
function brFix(){
  const d={tf:'H4',pre:'cell',p:null,alert:false,map:'now'}, o=S.br=Object.assign(d,S.br&&typeof S.br==='object'?S.br:null);
  if(!BR.SEC[o.tf]) o.tf='H4'; if(!BR_NAMES[o.pre]) o.pre='cell'; if(!['now','set','val'].includes(o.map)) o.map='now';
  const p=Object.assign({},BR.PRESETS.orig,o.p||null); for(const k in BR_FIELDS){ const [a,b]=BR_FIELDS[k]; p[k]=fin(+p[k])?Math.min(b,Math.max(a,+p[k])):BR.PRESETS.orig[k]; } ['rsi','bb','win'].forEach(k=>p[k]=Math.round(p[k])); p.type=[0,1,2].includes(+p.type)?+p.type:0; p.flt=[0,1,2].includes(+p.flt)?+p.flt:0; p.side=[0,1,2].includes(+p.side)?+p.side:2; p.inv=!!p.inv; o.p=p;
}
/* signals of one index and timeframe; the candle that is still forming never carries a mark */
function brCell(sym,tf){
  const b=BR.get(sym,tf); if(!b||b.t.length<3) return null; const p=brPar(tf,sym), n=b.t.length, id=JSON.stringify(p)+b.t[0]+'|'+n, k=sym+tf; let c=BrV.cells.get(k); if(c&&c.id===id&&c.b===b) return c;
  const x=BR.signals(b,p,dirOf(sym)); x.sg[n-1]=0; c={id,b,n,p,sg:x.sg,A:BR.atr(b,14),enough:n>p.bb+30,last:null}; for(let i=n-2;i>0;i--) if(x.sg[i]){ c.last={i,g:x.sg[i],ago:n-2-i}; break; } BrV.cells.set(k,c); return c;
}
const brMark=g=>g>0?'L?':'S?', brTag=g=>`\u2066${brMark(g)}\u2069`; // isolated, so Arabic text around it does not move the question mark
const brSide=p=>['مع الزحف البطيء فقط','مع الانفجار فقط','في الاتجاهين'][p.side];
const brText=p=>`RSI ${p.rsi} (${p.buy}/${p.sell}) · بولينجر ${p.type===2?p.bb:`${p.bb}×${p.sd}`} · ${['عودة إلى النطاق','خروج من النطاق','عبور خط المتوسط'][p.type]}${p.win?` خلال ${p.win} شموع`:''} · ${brSide(p)}${p.flt?p.flt===1?' · مع اتجاه آخر 100 شمعة':' · عكس اتجاه آخر 100 شمعة':''}${p.inv?' · معكوس':''} · ${p.tp?`وقف ${p.sl} وهدف ${p.tp} ATR`:`وقف متحرك ${p.sl} ATR`}`;
const brLeft=s=>s<3600?`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`:`${Math.floor(s/3600)}:${String(Math.floor(s%3600/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
const brUsd=v=>`\u2066${v<0?'−':v>0?'+':''}$${fmtInt(Math.abs(v))}\u2069`;
const brTime=t=>new Date(t*1000).toLocaleString('en-GB',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).replace(',','');

/* ---- chart ---- */
function brInitChart(){
  if(BrV.chart||!window.LightweightCharts) return !!BrV.chart;
  const pad=x=>String(x).padStart(2,'0');
  const ch=BrV.chart=LightweightCharts.createChart($('brChart'),{autoSize:true,crosshair:{mode:0},localization:{timeFormatter:brTime},timeScale:{timeVisible:true,rightOffset:5,barSpacing:7,tickMarkFormatter:(t,k)=>{ const d=new Date(t*1000); return k<3?`${pad(d.getDate())}/${pad(d.getMonth()+1)}`:`${pad(d.getHours())}:${pad(d.getMinutes())}`; }}});
  const line=o=>ch.addLineSeries(Object.assign({lineWidth:1,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false},o));
  Object.assign(BrV.s,{up:line(),lo:line(),mid:line({lineStyle:2}),rsi:line({priceScaleId:'rsi',priceFormat:{type:'price',precision:0,minMove:1},lineWidth:2,autoscaleInfoProvider:()=>({priceRange:{minValue:0,maxValue:100}})}),c:ch.addCandlestickSeries({})});
  ch.priceScale('right').applyOptions({scaleMargins:{top:.06,bottom:.27}}); ch.priceScale('rsi').applyOptions({scaleMargins:{top:.79,bottom:.02}}); brTheme(); return true;
}
function brTheme(){
  BrV.drawn=''; dirty.br=true; if(!BrV.chart) return; const muted=css('--muted'), line=css('--line'), s=BrV.s;
  BrV.chart.applyOptions({layout:{background:{type:'solid',color:css('--surface')},textColor:muted,fontFamily:'IBM Plex Mono, monospace'},grid:{vertLines:{color:rgba(line,.5)},horzLines:{color:rgba(line,.7)}},rightPriceScale:{borderColor:line},timeScale:{borderColor:line}});
  s.c.applyOptions({upColor:css('--up'),downColor:css('--down'),borderUpColor:css('--up'),borderDownColor:css('--down'),wickUpColor:css('--up'),wickDownColor:css('--down')});
  s.up.applyOptions({color:css('--band')}); s.lo.applyOptions({color:css('--band')}); s.mid.applyOptions({color:rgba(css('--muted'),.8)}); s.rsi.applyOptions({color:css('--zone')});
}
function brDraw(){
  const sym=S.symbol, tf=S.br.tf, c=brCell(sym,tf), wait=$('brWait'), st=cur(); if(!brInitChart()){ wait.hidden=false; wait.textContent='تعذّر تحميل مكتبة الرسم البياني'; return; }
  if(!c){ if(BrV.drawn){ Object.values(BrV.s).forEach(x=>x.setData([])); BrV.s.c.setMarkers([]); BrV.drawn=''; } wait.hidden=false; wait.textContent=S.mode==='live'?`جارٍ تحميل شموع ${prettySym(sym)}…`:'جارٍ الاتصال بـ Deriv…'; return; }
  wait.hidden=true; const {b,p}=c, n=b.t.length, B=BR.bands(b.c,p.bb,p.sd), r=BR.rsi(b.c,p.rsi), s=BrV.s, view=sym+tf, id=view+c.id, bar=i=>({time:b.t[i],open:b.o[i],high:b.h[i],low:b.l[i],close:b.c[i]});
  BrV.now={c,up:B.up[n-1],lo:B.lo[n-1],rsi:r[n-1]};
  if(BrV.drawn===id){ const i=n-1; s.c.update(bar(i)); for(const [k,a] of [['up',B.up],['lo',B.lo],['mid',B.mid],['rsi',r]]) if(fin(a[i])) s[k].update({time:b.t[i],value:a[i]}); return; }
  const ts=BrV.chart.timeScale(), keep=BrV.view===view&&BrV.drawn?ts.getVisibleLogicalRange():null, old=BrV.n;
  Object.values(s).forEach(x=>x.setData([])); s.c.setMarkers([]);
  const dec=st?st.dec:2, f={type:'price',precision:dec,minMove:Math.pow(10,-dec)}, pts=a=>{ const o=[]; for(let i=0;i<n;i++) if(fin(a[i])) o.push({time:b.t[i],value:a[i]}); return o; };
  s.c.applyOptions({priceFormat:f}); s.c.setData(b.t.map((_,i)=>bar(i))); ['up','lo','mid'].forEach(k=>{ s[k].applyOptions({priceFormat:f}); s[k].setData(pts(B[k])); }); s.rsi.setData(pts(r));
  BrV.lines.forEach(x=>s.rsi.removePriceLine(x)); BrV.lines=[...new Set([p.buy,p.sell])].map(v=>s.rsi.createPriceLine({price:v,color:rgba(css('--muted'),.7),lineWidth:1,lineStyle:2,axisLabelVisible:true,title:''}));
  const mk=[]; for(let i=0;i<n;i++) if(c.sg[i]) mk.push(c.sg[i]>0?{time:b.t[i],position:'belowBar',color:css('--up'),shape:'arrowUp',text:'L?'}:{time:b.t[i],position:'aboveBar',color:css('--down'),shape:'arrowDown',text:'S?'}); s.c.setMarkers(mk);
  if(keep) ts.setVisibleLogicalRange({from:keep.from+(n-old),to:keep.to+(n-old)}); else ts.setVisibleLogicalRange({from:n-Math.max(60,Math.min(170,$('brChart').clientWidth/7)),to:n+5});
  BrV.drawn=id; BrV.view=view; BrV.n=n;
}

/* ---- what the numbers say now ---- */
function brRenderNow(){
  const sym=S.symbol, tf=S.br.tf, sec=BR.SEC[tf], st=cur(), v=BrV.now, c=v&&v.c&&brCell(sym,tf)===v.c?v.c:null, dec=st?st.dec:2, set=(i,a,b,d)=>{ const e=$(i); e.querySelector('.val').textContent=a; e.querySelector('.sub').textContent=b||'\u00a0'; if(d) e.querySelector('.val').dataset.d=d; else delete e.querySelector('.val').dataset.d; };
  $('brTitle').textContent=`${prettySym(sym)} · ${tf}`;
  if(!c){ ['brK1','brK2','brK3','brK4','brK5'].forEach(k=>set(k,'—','')); return; }
  const {b,p,A,n,last}=c, px=b.c[n-1], a=A[n-2], cost=brCost(sym), share=cost*px/(p.sl*a), now=S.mode==='live'?nowS():st.T[st.T.length-1];
  if(last) set('brK1',`${last.g>0?'شراء':'بيع'} ${brTag(last.g)}`,last.ago===0?'على آخر شمعة أغلقت':`قبل ${fmtInt(last.ago)} شمعة · ${brTime(b.t[last.i]+sec)}`,last.g>0?'up':'down'); else set('brK1','—',c.enough?'لا توجد إشارة في الشموع المحمّلة':'الشموع لا تكفي لهذا الطول');
  set('brK2',brLeft(Math.max(0,b.t[n-1]+sec-now)),'العلامة لا تظهر قبل الإغلاق');
  set('brK3',fin(v.rsi)?v.rsi.toFixed(1):'—',`السعر بين الحدين: \u2066${fin(v.up)?pct((px-v.lo)/(v.up-v.lo),0):'—'}\u2069`);
  const g=last?last.g:1; set('brK4',fin(a)?`${fmt(px-g*p.sl*a,dec)} | ${p.tp?fmt(px+g*p.tp*a,dec):'—'}`:'—',`لو دخلت ${g>0?'شراء':'بيع'} الآن: ${p.tp?`${p.sl} و${p.tp} ATR`:`وقف متحرك ${p.sl} ATR، بلا هدف`}`);
  set('brK5',pct(share,share<.01?2:1),`$${(share*100).toFixed(share<.01?2:1)} من كل $100 خطر`,share>.1?'down':share<.02?'up':'');
}
function brVerdict(){
  const pre=S.br.pre, tf=S.br.tf, p=brPar(tf), el=$('brSay'); $('brDesc').textContent=brText(p);
  if(pre==='custom'){ el.innerHTML='<b>قيمك الخاصة لم تُختبر.</b> علاماتها للمشاهدة فقط. لا تحكم عليها من شكل الشارت، فالعين تختار الأمثلة الناجحة.'; return; }
  const r=BRD.res[pre][tf], i=BRD.sy.indexOf(S.symbol), q=i<0?null:BRD.cell[pre][tf][i], days=r[6], how=pre==='cell'||pre==='uni'?`اختيرت القيم من الأشهر الماضية واختُبرت على الشهر التالي، ${days} يوماً متتالية`:`على ${days} يوماً`, m=v=>`<span class="num ${v>0?'pos':'neg'}">${brUsd(v)}</span>`;
  el.innerHTML=`<b>${how}:</b> ${q?`${esc(prettySym(S.symbol))} وحده ${fmtInt(q[0])} صفقة بصافي ${m(q[1])}، و`:''}المؤشرات العشرة ${fmtInt(r[1])} صفقة بصافي ${m(r[2])} بعد العمولة عند خطر $100، معامل ربح <span class="num">${r[3].toFixed(2)}</span>. ${r[2]>0?(r[5]>=2?'يستحق المتابعة، ولم يُثبت بعد.':'هذا الربح لا يختلف عن الصدفة.'):'خاسر.'}`;
}
/* ---- ten by ten ---- */
function brBuildMap(){ $('brMap').tHead.innerHTML=`<tr><th>المؤشر</th>${BR.KEYS.map(k=>`<th>${k}</th>`).join('')}</tr>`; $('brMap').tBodies[0].innerHTML=S.symbols.map(s=>`<tr><th scope="row">${esc(prettySym(s))}</th>${BR.KEYS.map(k=>`<td><button type="button" data-br="${esc(s)}" data-tf="${k}"></button></td>`).join('')}</tr>`).join(''); BrV.map=''; }
function brRenderMap(){
  const val=S.br.map==='val', set=S.br.map==='set', pre=S.br.pre, B=$('brMap').tBodies[0]; if(BrV.map!==S.symbols.join()){ brBuildMap(); BrV.map=S.symbols.join(); } let fresh=0;
  B.querySelectorAll('button').forEach(e=>{ const sym=e.dataset.br, tf=e.dataset.tf; let t='·', d='', o=.25, tip='';
    if(val){ const i=BRD.sy.indexOf(sym), r=pre==='custom'||i<0?null:BRD.cell[pre][tf][i]; if(r){ t=r[0]?brUsd(r[1]):'0'; d=r[1]>0?'up':r[1]<0?'down':''; o=r[0]?Math.min(1,.35+Math.abs(r[1])/2500):.3; tip=`${prettySym(sym)} ${tf}\n${fmtInt(r[0])} صفقة على أشهر الاختبار\n${brUsd(r[1])} عند خطر $100`; } else t='—'; }
    else if(set){ const q=brPar(tf,sym); t=`${q.rsi}·${q.bb}·${q.type===2?'—':q.sd}`; d='set'; tip=`${prettySym(sym)} ${tf}\n${brText(q).split(' · ').join('\n')}`; }
    else { const c=brCell(sym,tf); if(!c) t='…'; else if(c.last&&c.last.ago<=9){ const a=c.last.ago; t=a?`${brMark(c.last.g)} ${a}`:brMark(c.last.g); d=c.last.g>0?'up':'down'; o=1-a*.075; if(!a) fresh++; tip=`${prettySym(sym)} ${tf}\n${brTag(c.last.g)} ${a?`قبل ${a} شموع`:'على آخر شمعة أغلقت'}\n${brTime(c.b.t[c.last.i]+BR.SEC[tf])}`; } }
    if(e.textContent!==t) e.textContent=t; e.dataset.d=d; e.style.setProperty('--o',o.toFixed(2)); if(tip) e.dataset.tip=tip; else delete e.dataset.tip; e.dataset.f=!val&&!set&&t.length===2&&d?'1':''; e.setAttribute('aria-pressed',sym===S.symbol&&tf===S.br.tf); });
  const total=S.symbols.length*Object.keys({60:1,300:1,900:1,3600:1,7200:1,14400:1}).length, left=S.mode==='live'?total-BR.Q.done.size:0;
  $('brMapNote').textContent=val?(pre==='custom'?'قيمك الخاصة لم تُختبر. اختر إعداداً آخر لترى نتائجه.':`صافي كل خانة بعد العمولة على أشهر الاختبار عند خطر $100. ${pre==='cell'||pre==='uni'?'اللونان موزّعان بلا نمط: مؤشر رابح في فريم يخسر في الفريم المجاور.':'الفريمات الصغيرة خاسرة لأن العمولة تأكلها، وفي الكبيرة يتوزّع اللونان بلا نمط ثابت.'}`):set?'كل خانة: طول RSI · طول بولينجر · الانحراف المعياري. اضغط الخانة لترى باقي قيمها على الشارت.':left>0?`جارٍ تحميل الشموع: ${total-left} من ${total}…`:`الرقم = عدد الشموع منذ الإشارة. الآن ${fresh} إشارة على آخر شمعة أغلقت.`;
}
/* ---- research table of the chosen setting ---- */
function brRenderRes(){
  const pre=S.br.pre==='custom'?'cell':S.br.pre, B=$('brRes').tBodies[0]; $('brResName').textContent=BR_NAMES[pre];
  B.innerHTML=BR.KEYS.map(tf=>{ const r=BRD.res[pre][tf], c=v=>v>0?'pos':'neg'; return `<tr class="${tf===S.br.tf?'on':''}"><td><button type="button" class="linkish" data-brtf="${tf}">${tf}</button></td><td class="n">${r[0]}%</td><td class="n brsep">${fmtInt(r[1])}</td><td class="n ${c(r[2])}">${brUsd(r[2])}</td><td class="n">${r[3].toFixed(2)}</td><td class="n">${brUsd(-r[4])}</td><td class="n brsep">${r[7]==null?'—':fmtInt(r[7])}</td><td class="n ${r[7]==null?'':c(r[8])}">${r[7]==null?'—':brUsd(r[8])}</td></tr>`; }).join('');
}
/* ---- forward test: only candles after the freeze date, after commission ---- */
async function brForward(){
  if(BrV.fwdBusy||S.mode!=='live') return; BrV.fwdBusy=true;
  try{ for(const w of BRD.watch){ const syms=w.sym?[w.sym]:S.symbols, all=[]; let ready=0, open=0;
      for(const sym of syms){ const b=await BR.since(sym,w.tf,w.from-BR.WARM*BR.SEC[w.tf]); if(!b) continue; ready++; const p=w.p||brPar(w.tf,sym,w.pre), sg=BR.signals(b,p,dirOf(sym)).sg; sg[b.t.length-1]=0; const r=BR.trades(b,sg,BR.atr(b,14),p,brCost(sym),w.from); r.o.forEach(x=>all.push(x)); if(r.open) open++; }
      all.sort((x,y)=>x.xt-y.xt); BrV.fwd[w.id]={ready,of:syms.length,open,st:BR.stats(all)}; brRenderFwd(); } }
  catch(e){} finally{ BrV.fwdBusy=false; }
}
function brRenderFwd(){
  $('brFwd').tBodies[0].innerHTML=BRD.watch.map(w=>{ const f=BrV.fwd[w.id], s=f&&f.st; let say='—', cls='';
    if(S.mode==='demo') say='يحتاج اتصالاً بـ Deriv'; else if(!f||f.ready<f.of) say=`جارٍ التحميل${f?` ${f.ready}/${f.of}`:''}`; else if(nowS()<w.from) say=`يبدأ ${new Date(w.from*1e3).getUTCDate()} ديسمبر 2026`; else if(!s.n) say=`${f.open?`${f.open} مفتوحة`:'بدأ العدّ'} · الحكم بعد ${fmtInt(w.need)} صفقة، نحو ${w.mon} ${w.mon>10?'شهراً':'أشهر'}`;
    else if(s.n<w.need) say=`لم يُحسم: ${fmtInt(s.n)} من ${fmtInt(w.need)} صفقة`; else if(s.net>0&&s.t>=2){ say='نجح في الاختبار'; cls='pos'; } else { say='لم ينجح'; cls='neg'; }
    return `<tr><td><button type="button" class="linkish" data-brw="${w.id}">${esc(w.name)}</button></td><td class="n">${s&&f.ready===f.of?fmtInt(s.n):'—'}</td><td class="n ${s&&s.n?(s.net>0?'pos':'neg'):''}">${s&&s.n?brUsd(s.net*100):'—'}</td><td class="n">${s&&fin(s.pf)?s.pf.toFixed(2):'—'}</td><td class="n">${s&&s.n?brUsd(-s.dd*100):'—'}</td><td class="${cls}">${say}</td></tr>`; }).join('');
}

/* ---- wiring ---- */
function brControls(){
  const o=S.br, p=brPar(o.tf); document.querySelectorAll('#brTf button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tf===o.tf)); document.querySelectorAll('#brMapSeg button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.m===o.map));
  $('brPre').value=o.pre; $('brAlert').checked=o.alert; for(const k in BR_FIELDS) if(document.activeElement!==$('brF_'+k)) $('brF_'+k).value=p[k]; $('brF_tp').disabled=!p.tp; $('brF_trail').checked=!p.tp; $('brF_flt').value=p.flt; $('brF_type').value=p.type; $('brF_side').value=p.side; $('brF_inv').checked=p.inv;
}
function brAll(){ brControls(); brVerdict(); brRenderRes(); dirty.br=true; dirty.brMap=true; schedule(); }
function brSet(o){ Object.assign(S.br,o); save(); brAll(); }
function brFlush(){
  if(dirty.br){ dirty.br=false; brDraw(); brRenderNow(); } if(dirty.brMap){ dirty.brMap=false; brRenderMap(); }
}
function brOnTick(st,t,p){ BR.tick(st.sym,t,p); if(S.view==='bands'&&st.sym===S.symbol) dirty.br=true; }
BR.onClose=(sym,tf)=>{ dirty.brMap=true; if(sym===S.symbol&&tf===S.br.tf) dirty.br=true; const st=stores.get(sym);
  if(BRD.watch.some(w=>w.tf===tf&&(!w.sym||w.sym===sym))) BrV.stale=true;
  if(!S.br.alert||tf!==S.br.tf||!st) return; const c=brCell(sym,tf); if(!c||!c.last||c.last.ago||nowS()-c.b.t[c.n-1]>60||BrV.seen===sym+tf+c.b.t[c.last.i]) return; BrV.seen=sym+tf+c.b.t[c.last.i];
  S.alerts.br=true; fireAlert(st,'br',`${brTag(c.last.g)} ${c.last.g>0?'شراء':'بيع'} محتمل على ${tf} عند ${fmt(c.b.c[c.last.i],st.dec)}. مرشّح لا توصية.`,true); };
/* one place decides when candles are needed: the page is open or its alerts are on */
function brPump(){
  const on=S.view==='bands'; if(!on&&!S.br.alert) return;
  if(S.mode==='demo'){ for(const s of S.symbols){ const st=stores.get(s); if(st&&st.P.length&&!BR.D[s]) BR.fake(s,st.P[st.P.length-1],st.T[st.T.length-1]); } if(on&&BrV.boot!=='demo'){ BrV.boot='demo'; brRenderFwd(); brAll(); } return; }
  if(S.mode!=='live') return; if(BrV.boot!=='live'){ BrV.boot='live'; BR.reset(); BrV.fwd={}; BrV.stale=true; }
  if(BR.next(S.symbol,S.br.tf)) BR.load(()=>[S.symbol,S.br.tf],sym=>{ if(sym===S.symbol) dirty.br=true; dirty.brMap=true; schedule(); }); else if(on&&BrV.stale&&!BR.Q.busy){ BrV.stale=false; brForward(); }
}
setInterval(()=>{ brPump(); if(S.view==='bands'&&BrV.now&&S.mode!=='connecting') brRenderNow(); },1000);
