import {useEffect,useMemo,useState} from "react";
import type {Language} from "../locales";
import {savedDailyBookApi} from "../domain/saved-daybook-api";
import {
  persistedReportRange,summarizePersistedPeriod,
  type SavedReportPeriod,type PersistedPeriodTotals
} from "../domain/saved-daybook-periods";
import "./SavedDailyBookPeriodReports.css";

interface Props{
  businessId:string;language:Language;openingDate:string;
  defaultDate:string;refreshToken:number;
}
const periods:SavedReportPeriod[]=["DAILY","WEEKLY","MONTHLY","YEARLY"];
const texts={
  en:{
    title:"Saved management reports (cash basis — DRAFT)",
    note:"Read-only summaries from the canonical saved ledger; not the unsaved example. Internal cash/bank transfers are excluded from external receipts and payments.",
    period:"Period",anchor:"Reference date",load:"Refresh period",
    periodNames:["Daily","Weekly (Mon–Sun)","Monthly","Yearly"],
    dateRange:"Covered dates",partial:"Partial period",
    openingCut:"Starts on the first recorded opening date",
    todayCut:"Ends today because the calendar period is not complete",
    opening:"Opening",cash:"Cash",bank:"Bank",received:"Received",
    paid:"Paid",closing:"Closing",transfers:"Internal transfers",
    externalIn:"External receipts",externalOut:"External payments",
    operatingIn:"Reviewed operating receipts",operatingOut:"Reviewed operating payments",
    net:"Partial management net (not final profit)",
    count:"Unresolved classifications",review:"INCOMPLETE — financial classifications need review",
    draft:"Operator-classified cash-basis draft; not statutory Profit & Loss",
    caveat:"This is not tax payable, audited profit or bank reconciliation. Accounting periods before the recorded opening are excluded.",
    invalid:"Choose a date on or after the ledger opening and no later than today.",
    failure:"Period data could not be verified from the stored ledger. No partial totals are displayed.",
    empty:"No period data available.",loading:"Reading saved period entries…",
    movementDates:"Dates with recorded movements"
  },
  ta:{
    title:"சேமித்த நிர்வாக அறிக்கைகள் (பண அடிப்படை — வரைவு)",
    note:"உண்மையில் சேமித்த பேரேட்டிலிருந்து பெறும் வாசிப்பு அறிக்கைகள். காசு/வங்கி உள்ளக மாற்றம் வெளி வரவு செலவில் சேராது.",
    period:"காலம்",anchor:"குறிப்புத் தேதி",load:"கால அறிக்கையைப் புதுப்பி",
    periodNames:["தினசரி","வாராந்த (திங்கள்–ஞாயிறு)","மாதாந்த","வருடாந்த"],
    dateRange:"கணக்கிட்ட தேதிகள்",partial:"பகுதிக் காலம்",
    openingCut:"பதிவான ஆரம்ப இருப்புத் தேதியிலிருந்து மட்டும்",
    todayCut:"காலம் முடியாததால் இன்றுவரை மட்டும்",
    opening:"ஆரம்பம்",cash:"காசு",bank:"வங்கி",received:"வரவு",
    paid:"செலவு",closing:"இறுதி",transfers:"உள்ளக மாற்றம்",
    externalIn:"வெளி வரவு",externalOut:"வெளி செலவு",
    operatingIn:"சரிபார்த்த வணிக வரவு",operatingOut:"சரிபார்த்த வணிக செலவு",
    net:"தற்காலிக நிர்வாக நிகரம் (இறுதி இலாபம் அல்ல)",
    count:"மீளாய்வு பதிவுகள்",review:"முழுமையற்றது — வகைப்படுத்தல் மீளாய்வு தேவை",
    draft:"நிர்வாகப் பண அடிப்படை வரைவு; சட்டபூர்வ இலாப–நட்ட அறிக்கை அல்ல",
    caveat:"இது வரி, தணிக்கை இலாபம் அல்லது வங்கி ஒப்பாய்வு அல்ல. ஆரம்ப இருப்புக்கு முந்திய காலம் கணக்கில் இல்லை.",
    invalid:"ஆரம்ப இருப்புத் தேதிக்கும் இன்றைக்கும் இடையிலான தேதியைத் தேர்ந்தெடுக்கவும்.",
    failure:"சேமித்த பேரேட்டின் தரவை உறுதிப்படுத்த முடியவில்லை. முழுமையற்ற தொகைகள் காட்டப்படாது.",
    empty:"அறிக்கை இல்லை.",loading:"காலப் பதிவுகள் ஏற்றப்படுகின்றன…",
    movementDates:"பதிவுகள் உள்ள தேதிகள்"
  },
  si:{
    title:"සුරකින කළමනාකරණ වාර්තා (මුදල් පදනම — කෙටුම්පත)",
    note:"සුරකින මුදල්/බැංකු ගනුදෙනු මත පමණයි. අභ්‍යන්තර මාරු බාහිර ලැබීම් හෝ ගෙවීම් ලෙස නොගනී.",
    period:"කාලය",anchor:"යොමු දිනය",load:"වාර්තාව නැවත කියවන්න",
    periodNames:["දිනපතා","සතිපතා (සඳුදා–ඉරිදා)","මාසික","වාර්ෂික"],
    dateRange:"ආවරණය කළ දින",partial:"අර්ධ කාලයක්",
    openingCut:"ලේඛනයේ ආරම්භක දිනයෙන් පටන් ගනී",
    todayCut:"වත්මන් කාලය අවසන් නැති නිසා අදට සීමා වේ",
    opening:"ආරම්භය",cash:"මුදල්",bank:"බැංකු",received:"ලැබීම්",
    paid:"ගෙවීම්",closing:"අවසානය",transfers:"අභ්‍යන්තර මාරු",
    externalIn:"බාහිර ලැබීම්",externalOut:"බාහිර ගෙවීම්",
    operatingIn:"පරීක්ෂා කළ ව්‍යාපාර ලැබීම්",
    operatingOut:"පරීක්ෂා කළ ව්‍යාපාර ගෙවීම්",
    net:"තාවකාලික ශුද්ධය (අවසන් ලාභය නොවේ)",
    count:"සමාලෝචනයට ඉතිරි",review:"අසම්පූර්ණයි — ගනුදෙනු වර්ගීකරණය අවශ්‍යයි",
    draft:"පරීක්ෂා කළ මුදල් පදනමේ කෙටුම්පත; නීතිමය ලාභ අලාභ නොවේ",
    caveat:"බදු, විගණන ලාභ හෝ බැංකු සැසඳුම නොවේ. ආරම්භක දිනයට පෙර දත්ත ඇතුළත් නැත.",
    invalid:"ආරම්භක දිනයේ සිට අද දක්වා දිනයක් තෝරන්න.",
    failure:"සුරකින ලේඛනය තහවුරු කළ නොහැකි විය. අර්ධ එකතුවක් පෙන්වන්නේ නැත.",
    empty:"වාර්තාව නොමැත.",loading:"සුරකින දත්ත කියවයි…",
    movementDates:"ගනුදෙනු සහිත දින"
  }
} as const;
function todayColombo():string{
  const parts=new Intl.DateTimeFormat("en-US",{
    timeZone:"Asia/Colombo",year:"numeric",month:"2-digit",day:"2-digit"
  }).formatToParts(new Date());
  const f=(k:string)=>parts.find(x=>x.type===k)?.value??"";
  return f("year")+"-"+f("month")+"-"+f("day");
}
export default function SavedDailyBookPeriodReports({
  businessId,language,openingDate,defaultDate,refreshToken
}:Props){
  const t=texts[language];
  const [period,setPeriod]=useState<SavedReportPeriod>("WEEKLY");
  const [anchor,setAnchor]=useState(()=>defaultDate<openingDate?openingDate:defaultDate);
  // Keep reports aligned when the operator changes the main daily-book date.
  useEffect(()=>{
    setAnchor(defaultDate<openingDate?openingDate:defaultDate);
  },[defaultDate,openingDate]);
  const [data,setData]=useState<PersistedPeriodTotals|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [manualRefresh,setManualRefresh]=useState(0);
  const today=todayColombo();
  const range=useMemo(()=>{
    try{
      return persistedReportRange({period,anchor,openingDate,today});
    }catch{return null;}
  },[period,anchor,openingDate,today]);
  useEffect(()=>{
    if(!range){setData(null);setError(t.invalid);setBusy(false);return;}
    let active=true;
    setBusy(true);setError("");setData(null);
    void savedDailyBookApi.reportRange(businessId,range.from,range.through)
      .then(report=>{
        const summary=summarizePersistedPeriod(range,report);
        if(active)setData(summary);
      })
      .catch(error=>{
        if(active){
          setError(error instanceof Error?error.message:t.failure);
          setData(null);
        }
      })
      .finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;};
  },[businessId,range,refreshToken,manualRefresh,t.failure,t.invalid]);
  return <section className="saved-period" aria-label={t.title}>
    <h3>{t.title}</h3>
    <p>{t.note}</p>
    <div className="saved-period-filters">
      <label>{t.period}
        <select value={period}
          onChange={e=>setPeriod(e.target.value as SavedReportPeriod)}>
          {periods.map((p,i)=><option key={p} value={p}>{t.periodNames[i]}</option>)}
        </select>
      </label>
      <label>{t.anchor}
        <input type="date" value={anchor} min={openingDate} max={today}
          onChange={e=>{if(e.target.value)setAnchor(e.target.value);}}/>
      </label>
      <button className="secondary-button" type="button"
        onClick={()=>setManualRefresh(v=>v+1)} disabled={busy||!range}>
        {t.load}
      </button>
    </div>
    {busy&&<p role="status">{t.loading}</p>}
    {error&&<p className="saved-period-error" role="alert">{t.failure} ({error})</p>}
    {!busy&&!error&&!data&&<p>{t.empty}</p>}
    {data&&<>
      <p><strong>{t.dateRange}:</strong> {data.range.from} — {data.range.through}</p>
      {(data.range.clippedAtOpening||data.range.clippedAtToday)&&
        <p className="saved-period-note"><strong>{t.partial}</strong>
          {data.range.clippedAtOpening&&<> · {t.openingCut}</>}
          {data.range.clippedAtToday&&<> · {t.todayCut}</>}
        </p>}
      <div className="saved-period-scroll">
        <table>
          <thead><tr><th></th><th>{t.opening}</th><th>{t.received}</th>
            <th>{t.paid}</th><th>{t.closing}</th></tr></thead>
          <tbody>
            <tr><th>{t.cash}</th>
              <td>{data.cashOpeningLkr}</td><td>{data.cashReceivedLkr}</td>
              <td>{data.cashPaidLkr}</td><td>{data.cashClosingLkr}</td></tr>
            <tr><th>{t.bank}</th>
              <td>{data.bankOpeningLkr}</td><td>{data.bankReceivedLkr}</td>
              <td>{data.bankPaidLkr}</td><td>{data.bankClosingLkr}</td></tr>
          </tbody>
        </table>
      </div>
      <div className="saved-period-totals">
        <p><strong>{t.transfers}</strong> · {data.internalTransferLkr} LKR</p>
        <p><strong>{t.externalIn}</strong> · {data.externalReceiptsLkr} LKR</p>
        <p><strong>{t.externalOut}</strong> · {data.externalPaymentsLkr} LKR</p>
        <p><strong>{t.operatingIn}</strong> · {data.reviewedOperatingReceiptsLkr} LKR</p>
        <p><strong>{t.operatingOut}</strong> · {data.reviewedOperatingPaymentsLkr} LKR</p>
        <p><strong>{t.net}</strong> · {data.partialManagementNetLkr} LKR</p>
        <p><strong>{t.count}</strong> · {data.incompleteEntryCount}</p>
      </div>
      <p className={data.status==="REVIEW_REQUIRED"?
          "saved-period-error":"saved-period-note"}>
        {data.status==="REVIEW_REQUIRED"?t.review:t.draft}
      </p>
      <p><strong>{t.movementDates}:</strong> {data.entryDates.join(", ")}</p>
      <p className="saved-period-note">{t.caveat}</p>
    </>}
  </section>;
}
