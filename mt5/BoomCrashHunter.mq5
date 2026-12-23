//+------------------------------------------------------------------+
//| BoomCrashHunter: hunter indicator for Deriv Boom and Crash (M1)  |
//| Enters after every spike, waits for the next one, with a stop    |
//| set so that the next spike comes first with the chosen chance.   |
//| It does not know when a spike comes and is not a profit edge.    |
//+------------------------------------------------------------------+
#property copyright "Boom Crash Radar"
#property link      "https://zyadixx-oss.github.io/boom-crash-radar/"
#property version   "1.00"
#property description "مؤشر الصياد لمؤشرات Boom و Crash على فريم الدقيقة"
#property description "يدخل بعد كل انفجار وينتظر التالي، والوقف محسوب بنسبة الصيد المختارة"
#property description "لا يعرف موعد الانفجار، والمتوقع للصفقة سالب بقدر السبريد"
#property indicator_chart_window
#property indicator_buffers 5
#property indicator_plots   5
#property indicator_label1  "دخول"
#property indicator_type1   DRAW_ARROW
#property indicator_color1  clrOrange
#property indicator_width1  2
#property indicator_label2  "صيد"
#property indicator_type2   DRAW_ARROW
#property indicator_color2  clrLimeGreen
#property indicator_width2  2
#property indicator_label3  "وقف"
#property indicator_type3   DRAW_ARROW
#property indicator_color3  clrTomato
#property indicator_width3  2
#property indicator_label4  "سعر الدخول"
#property indicator_type4   DRAW_LINE
#property indicator_color4  clrOrange
#property indicator_style4  STYLE_DOT
#property indicator_label5  "سعر الوقف"
#property indicator_type5   DRAW_LINE
#property indicator_color5  clrTomato
#property indicator_style5  STYLE_DOT

input double InpCatch  = 95.0;   // نسبة الصيد المطلوبة % (50 إلى 99)
input int    InpN      = 0;      // رقم المؤشر (0 = تلقائي من الاسم)
input double InpRisk   = 10.0;   // أقصى خسارة للصفقة بعملة الحساب
input bool   InpAlert  = true;   // تنبيه على الشاشة
input bool   InpPush   = false;  // إشعار على الجوال
input bool   InpPanel  = true;   // لوحة المعلومات

#define QUIET 500                // quiet bars used to measure the bleed
#define QUIET_MIN 100            // quiet bars needed before the first signal

double BufIn[], BufHit[], BufStop[], BufLineIn[], BufLineStop[];
double qDrop[QUIET], qTicks[QUIET];
double sumDrop, sumTicks;
int    qCount, qPos, nextBar;
int    dir;                      // +1 Boom, -1 Crash
double nIndex, depth;            // average ticks between spikes; stop depth in average spikes
bool   inTrade;
double entry, stopPrice, unitJ, entrySpread;
datetime entryTime;
int    nSignals, nHit, nWin;
double sumNet;                   // result after spread, in average spikes

//+------------------------------------------------------------------+
double IndexNumber(string name)
  {
   double v=0; bool on=false;
   for(int i=0; i<StringLen(name); i++)
     {
      int c=(int)StringGetCharacter(name,i);
      if(c>='0' && c<='9') { v=v*10+(c-'0'); on=true; }
      else if(on) break;
     }
   return(v);
  }
//+------------------------------------------------------------------+
void ResetState()
  {
   sumDrop=0; sumTicks=0; qCount=0; qPos=0; nextBar=1;
   inTrade=false; entry=0; stopPrice=0; unitJ=0; entrySpread=0; entryTime=0;
   nSignals=0; nHit=0; nWin=0; sumNet=0;
   for(int k=0; k<QUIET; k++) { qDrop[k]=0; qTicks[k]=0; }
  }
//+------------------------------------------------------------------+
int OnInit()
  {
   string name=_Symbol; StringToLower(name);
   dir=0;
   if(StringFind(name,"boom")>=0)  dir=1;
   if(StringFind(name,"crash")>=0) dir=-1;
   nIndex=(InpN>0 ? (double)InpN : IndexNumber(name));
   if(dir==0 || nIndex<50)
     {
      Alert("مؤشر الصياد يعمل على Boom و Crash فقط");
      return(INIT_FAILED);
     }
   if(_Period!=PERIOD_M1)
     {
      Alert("افتح الشارت على فريم الدقيقة M1 ثم أضف المؤشر");
      return(INIT_FAILED);
     }
   double p=MathMin(99.0,MathMax(50.0,InpCatch))/100.0;
   depth=-MathLog(1.0-p);
   SetIndexBuffer(0,BufIn,INDICATOR_DATA);
   SetIndexBuffer(1,BufHit,INDICATOR_DATA);
   SetIndexBuffer(2,BufStop,INDICATOR_DATA);
   SetIndexBuffer(3,BufLineIn,INDICATOR_DATA);
   SetIndexBuffer(4,BufLineStop,INDICATOR_DATA);
   PlotIndexSetInteger(0,PLOT_ARROW,dir>0 ? 233 : 234);
   PlotIndexSetInteger(1,PLOT_ARROW,252);
   PlotIndexSetInteger(2,PLOT_ARROW,251);
   for(int b=0; b<5; b++) PlotIndexSetDouble(b,PLOT_EMPTY_VALUE,EMPTY_VALUE);
   IndicatorSetString(INDICATOR_SHORTNAME,"BoomCrashHunter");
   IndicatorSetInteger(INDICATOR_DIGITS,_Digits);
   ResetState();
   return(INIT_SUCCEEDED);
  }
//+------------------------------------------------------------------+
void OnDeinit(const int reason)
  {
   if(InpPanel) Comment("");
  }
//+------------------------------------------------------------------+
void Notify(string text)
  {
   string m=_Symbol+": "+text;
   if(InpAlert) Alert(m);
   if(InpPush)  SendNotification(m);
  }
//+------------------------------------------------------------------+
double LotForRisk(double distance)
  {
   double tv=SymbolInfoDouble(_Symbol,SYMBOL_TRADE_TICK_VALUE);
   double ts=SymbolInfoDouble(_Symbol,SYMBOL_TRADE_TICK_SIZE);
   double st=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_STEP);
   double mn=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_MIN);
   double mx=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_MAX);
   if(tv<=0 || ts<=0 || st<=0 || distance<=0) return(0);
   double lot=MathFloor(InpRisk/(distance/ts*tv)/st+1e-9)*st;
   if(lot<mn) return(0);
   return(MathMin(lot,mx));
  }
//+------------------------------------------------------------------+
int OnCalculate(const int rates_total,
                const int prev_calculated,
                const datetime &time[],
                const double &open[],
                const double &high[],
                const double &low[],
                const double &close[],
                const long &tick_volume[],
                const long &volume[],
                const int &spread[])
  {
   ArraySetAsSeries(time,false);
   ArraySetAsSeries(open,false);
   ArraySetAsSeries(high,false);
   ArraySetAsSeries(low,false);
   ArraySetAsSeries(close,false);
   ArraySetAsSeries(tick_volume,false);
   ArraySetAsSeries(spread,false);
   if(rates_total<QUIET_MIN+10) return(0);
   int from=prev_calculated-1;
   if(prev_calculated<=0) { ResetState(); from=0; }
   if(from<0) from=0;
   for(int i=from; i<rates_total; i++)
     {
      if(prev_calculated>0 && i<prev_calculated) continue;   // values already set are never changed
      BufIn[i]=EMPTY_VALUE; BufHit[i]=EMPTY_VALUE; BufStop[i]=EMPTY_VALUE;
      BufLineIn[i]=EMPTY_VALUE; BufLineStop[i]=EMPTY_VALUE;
     }
   int last=rates_total-1;
   //--- closed bars only
   for(int i=nextBar; i<last; i++)
     {
      double s=(double)dir;
      double extreme=(dir>0 ? high[i] : low[i]);
      double jump=MathMax(s*(extreme-open[i]), s*(open[i]-close[i-1]));
      double perTick=(sumTicks>0 ? sumDrop/sumTicks : 0);    // bleed per tick, relative to price
      bool   gap=(time[i]-time[i-1]>600);
      bool   spike=(!gap && jump>MathMax(3*_Point, 8*perTick*close[i]));
      //--- open trade: the stop is checked first, the cautious order inside one bar
      if(inTrade)
        {
         double worst=(dir>0 ? low[i] : high[i]);
         BufLineIn[i]=entry; BufLineStop[i]=stopPrice;
         if(s*(worst-stopPrice)<=0)
           {
            BufStop[i]=stopPrice; nSignals++;
            sumNet+=-depth-entrySpread/unitJ; inTrade=false;
            if(prev_calculated>0 && i==last-1) Notify("وصل الوقف. انتظر الانفجار القادم");
           }
         else if(spike)
           {
            double g=s*(close[i]-entry)-entrySpread;
            BufHit[i]=extreme; nSignals++; nHit++; if(g>0) nWin++;
            sumNet+=g/unitJ; inTrade=false;
            if(prev_calculated>0 && i==last-1) Notify("صيد. النتيجة "+DoubleToString(g,_Digits)+" نقطة سعر");
           }
        }
      //--- learn the bleed from quiet bars
      if(!spike && !gap && tick_volume[i]>0)
        {
         double drop=s*(close[i-1]-close[i])/close[i], tk=(double)tick_volume[i];
         sumDrop+=drop-qDrop[qPos]; sumTicks+=tk-qTicks[qPos];
         qDrop[qPos]=drop; qTicks[qPos]=tk; qPos=(qPos+1)%QUIET; if(qCount<QUIET) qCount++;
        }
      //--- new signal at the open of the bar after a spike
      if(spike && !inTrade && qCount>=QUIET_MIN && sumDrop>0)
        {
         entry=open[i+1]; entryTime=time[i+1]; entrySpread=(double)spread[i+1]*_Point;
         unitJ=sumDrop/sumTicks*nIndex*entry; stopPrice=entry-s*depth*unitJ; inTrade=true;
         BufIn[i+1]=entry;
         if(prev_calculated>0 && i==last-1)
            Notify((dir>0 ? "إشارة شراء عند " : "إشارة بيع عند ")+DoubleToString(entry,_Digits)+" والوقف "+DoubleToString(stopPrice,_Digits));
        }
     }
   nextBar=MathMax(nextBar,last);
   if(inTrade) { BufLineIn[last]=entry; BufLineStop[last]=stopPrice; }
   if(InpPanel) Panel(close[last],time[last]);
   return(rates_total);
  }
//+------------------------------------------------------------------+
void Panel(double price,datetime now)
  {
   string t="مؤشر الصياد | "+_Symbol+" | صيد "+DoubleToString(MathMin(99.0,MathMax(50.0,InpCatch)),0)+"%\n";
   if(inTrade)
     {
      double left=MathMax(0.0,(double)dir*(price-stopPrice)/unitJ);
      double lot=LotForRisk(depth*unitJ);
      t+=(dir>0 ? "شراء مفتوح منذ " : "بيع مفتوح منذ ")+IntegerToString((int)((now-entryTime)/60))+" دقيقة\n";
      t+="الدخول "+DoubleToString(entry,_Digits)+"\n";
      t+="الوقف "+DoubleToString(stopPrice,_Digits)+"\n";
      t+="فرصة الصيد قبل الوقف الآن "+DoubleToString(100.0*(1.0-MathExp(-left)),0)+"%\n";
      if(lot>0) t+="حجم اللوت لخسارة قصوى "+DoubleToString(InpRisk,2)+": "+DoubleToString(lot,3)+"\n";
      else      t+="أقل لوت مسموح يتجاوز الخسارة القصوى المختارة\n";
     }
   else t+="انتظر: الدخول بعد الانفجار القادم\n";
   if(nSignals>0)
     {
      t+="على هذا الشارت: صاد "+IntegerToString(nHit)+" من "+IntegerToString(nSignals)+" ("+DoubleToString(100.0*nHit/nSignals,0)+"%)";
      t+="، ربحت "+DoubleToString(100.0*nWin/nSignals,0)+"%\n";
      t+="متوسط الصفقة بعد السبريد "+DoubleToString(100.0*sumNet/nSignals,1)+"% من متوسط الانفجار\n";
     }
   t+="لا يعرف موعد الانفجار، وليس ميزة ربحية";
   Comment(t);
  }
//+------------------------------------------------------------------+
