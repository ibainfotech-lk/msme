import {useMemo,useState} from "react";
import type {Language} from "../locales";
import {accountingCodeLabel} from "../domain/accounting-code-labels";
import {
  buildCashBasisManagementReport,
  type ClassifiedDayBookLine,type ReportPeriod,
} from "../domain/daily-book-reports";
import "./DailyBookReportsPanel.css";

interface Props{
  language:Language;
  lines:readonly ClassifiedDayBookLine[];
  pendingSourceRows?:readonly {occurredOn:string;reference:string}[];
}
const translations={
  en:{
    title:"Management reports (cash-basis DRAFT)",
    subtitle:"Only operator-reviewed operating items appear in the draft profit and loss calculation.",
    period:"Report period",date:"Report date",month:"Month (YYYY-MM)",year:"Year (YYYY)",
    day:"Daily",week:"Weekly (Monday–Sunday)",monthly:"Monthly",yearly:"Yearly",
    income:"Included operating receipts",expenses:"Included operating payments",
    net:"Partial management net (not final profit)",
    cashIn:"Cash received",cashOut:"Cash paid",bankIn:"Bank received",bankOut:"Bank paid",
    outsideIn:"External receipts",outsideOut:"External payments",
    excluded:"Reviewed non-P&L movements",transfers:"Internal transfers",
    unresolved:"Unresolved known-amount movements",count:"Entries needing review",
    missingSource:"Source entries with unreadable amounts",
    warning:"This report is INCOMPLETE. Unclassified, unclear or unreviewed receipts/payments have been omitted from the net candidate.",
    completed:"All included entries are classified by the operator. This is still a draft management cash-basis view, NOT audited Profit & Loss.",
    caveat:"Do not use this preview as statutory profit, taxable income or a bank-reconciled statement. Equipment, grants, loan principal and salary advances need separate accounting treatment.",
    category:"Operating category",amount:"Amount (LKR)",entries:"Entries",
    dateBucket:"Period",breakdown:"Cash movement and management report breakdown",
    noCategory:"No operating entries have been reviewed for this period.",
    export:"Download DRAFT CSV",invalid:"Choose a valid period/date before calculating.",
  },
  ta:{
    title:"நிர்வாக அறிக்கைகள் (பண அடிப்படை — வரைவு)",
    subtitle:"சரிபார்க்கப்பட்ட வணிக வரவு, செலவுகள் மட்டுமே தற்காலிக இலாப–நட்டக் கணக்கில் இடம்பெறும்.",
    period:"அறிக்கை காலம்",date:"அறிக்கை தேதி",month:"மாதம் (YYYY-MM)",year:"ஆண்டு (YYYY)",
    day:"தினசரி",week:"வாராந்த (திங்கள்–ஞாயிறு)",monthly:"மாதாந்த",yearly:"வருடாந்த",
    income:"சேர்க்கப்பட்ட வணிக வரவு",expenses:"சேர்க்கப்பட்ட வணிகச் செலவு",
    net:"தற்காலிக நிகரத் தொகை (இறுதி இலாபம் அல்ல)",
    cashIn:"காசு வரவு",cashOut:"காசு செலவு",bankIn:"வங்கி வரவு",bankOut:"வங்கி செலவு",
    outsideIn:"வெளிப்புற வரவு",outsideOut:"வெளிப்புற செலவு",
    excluded:"மீளாய்வான P&L-க்கு அப்பாற்பட்ட பரிவர்த்தனைகள்",
    transfers:"உள்ளக பணமாற்றங்கள்",
    unresolved:"மீளாய்வு தேவைப்படும் அறியப்பட்ட தொகை",count:"மீளாய்வு பதிவுகள்",
    missingSource:"தொகை தெளிவில்லாத மூலப் பதிவுகள்",
    warning:"இந்த அறிக்கை முழுமையற்றது. உறுதிப்படுத்தப்படாத பதிவுகள் இலாபக் கணக்கிலிருந்து நீக்கப்பட்டுள்ளன.",
    completed:"பதிவுகள் வணிகரால் வகைப்படுத்தப்பட்டுள்ளன. இது தணிக்கை செய்யப்பட்ட இலாப–நட்ட அறிக்கை அல்ல.",
    caveat:"இது சட்டபூர்வ இலாபம், வரிக்குரிய வருமானம் அல்லது வங்கி ஒப்பாய்வு அறிக்கை அல்ல. இயந்திரம், மானியம், கடன், சம்பள முன்பணம் தனித்த மதிப்பாய்வு தேவை.",
    category:"வணிக வகை",amount:"தொகை (LKR)",entries:"பதிவுகள்",
    dateBucket:"காலம்",breakdown:"பண நகர்வு மற்றும் அறிக்கை விவரம்",
    noCategory:"இந்தக் காலத்தில் உறுதிப்படுத்தப்பட்ட வணிகப் பதிவுகள் இல்லை.",
    export:"வரைவு CSV பதிவிறக்கு",invalid:"சரியான காலம் அல்லது தேதியைத் தேர்ந்தெடுக்கவும்.",
  },
  si:{
    title:"කළමනාකරණ වාර්තා (මුදල් පදනම — කෙටුම්පත)",
    subtitle:"පරීක්ෂා කර වර්ගීකරණය කළ ව්‍යාපාර ලැබීම් හා ගෙවීම් පමණක් ඇතුළත්ය.",
    period:"වාර්තා කාලය",date:"දිනය",month:"මාසය (YYYY-MM)",year:"වර්ෂය (YYYY)",
    day:"දෛනික",week:"සතිපතා (සඳුදා–ඉරිදා)",monthly:"මාසික",yearly:"වාර්ෂික",
    income:"ඇතුළත් ව්‍යාපාර ලැබීම්",expenses:"ඇතුළත් ව්‍යාපාර ගෙවීම්",
    net:"තාවකාලික ශුද්ධ අගය (අවසන් ලාභය නොවේ)",
    cashIn:"මුදල් ලැබීම්",cashOut:"මුදල් ගෙවීම්",
    bankIn:"බැංකු ලැබීම්",bankOut:"බැංකු ගෙවීම්",
    outsideIn:"බාහිර ලැබීම්",outsideOut:"බාහිර ගෙවීම්",
    excluded:"ලාභ/අලාභයට අයත් නොවන වර්ගීකරණය කළ මුදල්",
    transfers:"අභ්‍යන්තර මාරු",unresolved:"සමාලෝචනයට ඉතිරි මුදල",
    count:"සමාලෝචනය අවශ්‍ය සටහන්",
    missingSource:"මුදල අපැහැදිලි මූලාශ්‍ර සටහන්",
    warning:"වාර්තාව අසම්පූර්ණයි. තහවුරු නොකළ සටහන් ශුද්ධ අගයට ඇතුළත් කර නැත.",
    completed:"සටහන් වර්ගීකරණය කර ඇත. මෙය විගණනය කළ ලාභ අලාභ ප්‍රකාශයක් නොවේ.",
    caveat:"මෙය නීතිමය ලාභය, බදු වාර්තාව හෝ බැංකු සැසඳුමක් නොවේ. උපකරණ, ප්‍රදාන, ණය හා වැටුප් අත්තිකාරම් වෙනම සලකා බලන්න.",
    category:"වර්ගය",amount:"මුදල (LKR)",entries:"සටහන්",
    dateBucket:"කාලය",breakdown:"මුදල් සහ වාර්තා විස්තර",
    noCategory:"තහවුරු කළ ව්‍යාපාර සටහන් නැත.",
    export:"කෙටුම්පත CSV බාගන්න",invalid:"නිවැරදි කාල සීමාවක් තෝරන්න.",
  },
} as const;
function todayColombo():string{
  const p=new Intl.DateTimeFormat("en-US",{
    timeZone:"Asia/Colombo",year:"numeric",month:"2-digit",day:"2-digit",
  }).formatToParts(new Date());
  const f=(k:string)=>p.find(v=>v.type===k)?.value??"";
  return f("year")+"-"+f("month")+"-"+f("day");
}
function weekMonday(day:string):string{
  const d=new Date(day+"T00:00:00.000Z");
  d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  return d.toISOString().slice(0,10);
}
function csvField(value:string):string{
  const safe=/^[=+@\t\r\n]/.test(value)?"'"+value:value;
  return '"'+safe.replace(/"/g,'""')+'"';
}
export default function DailyBookReportsPanel({language,lines,pendingSourceRows=[]}:Props){
  const t=translations[language];
  const [period,setPeriod]=useState<ReportPeriod>("DAILY");
  const [key,setKey]=useState(()=>lines[0]?.occurredOn??todayColombo());
  const today=todayColombo();
  const result=useMemo(()=>{
    try{
      return buildCashBasisManagementReport({
        lines,period,periodKey:key,today,pendingSourceRows,
      });
    }catch{return null;}
  },[lines,period,key,today,pendingSourceRows]);
  const changePeriod=(value:ReportPeriod)=>{
    setPeriod(value);
    setKey(value==="MONTHLY"?today.slice(0,7):
      value==="YEARLY"?today.slice(0,4):
      value==="WEEKLY"?weekMonday(today):today);
  };
  const download=()=>{
    if(!result)return;
    const cols=["DRAFT CASH BASIS MANAGEMENT PREVIEW — NOT STATUTORY P&L",
      "Period",result.period,result.periodKey,
      "Status",result.status,
      "Operating income included",result.operatingIncomeIncludedLkr,
      "Operating expense included",result.operatingExpenseIncludedLkr,
      "PARTIAL net candidate",result.managementNetCandidateLkr,
      "Unresolved entries",String(result.unresolvedEntryCount),
      "Unresolved amount",result.unresolvedMovementsLkr,
      "Unreadable source amounts count",String(result.unknownAmountSourceCount),
      "External receipts",result.externalReceiptsLkr,
      "External payments",result.externalPaymentsLkr,
      "Internal transfers",result.transfersLkr,
    ];
    const rows:string[][]=[
      [cols[0]],
      ...Array.from({length:(cols.length-1)/2},(_,i)=>
        [cols[i*2+1],cols[i*2+2]]),
      [],
      ["Category","Amount LKR","Entries"],
      ...result.categoryTotals.map(v=>[v.code,v.amountLkr,String(v.entryCount)]),
      [],
      ["Period","External In","External Out","Included Operating In",
        "Included Operating Out","Internal Transfer","Needs Review Entries"],
      ...result.breakdown.map(v=>[
        v.period,v.externalInLkr,v.externalOutLkr,
        v.includedOperatingInLkr,v.includedOperatingOutLkr,
        v.transferLkr,String(v.needsReviewEntries),
      ]),
    ];
    const csv="\uFEFF"+rows.map(r=>r.map(csvField).join(",")).join("\r\n");
    const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");
    a.href=url;a.download="noteto-DRAFT-"+result.period.toLowerCase()+
      "-"+result.periodKey+".csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  return <section className="noteto-daybook-report" aria-label={t.title}>
    <h3>{t.title}</h3>
    <p>{t.subtitle}</p>
    <div className="noteto-report-filters">
      <label>{t.period}<select value={period}
        onChange={e=>changePeriod(e.target.value as ReportPeriod)}>
        <option value="DAILY">{t.day}</option>
        <option value="WEEKLY">{t.week}</option>
        <option value="MONTHLY">{t.monthly}</option>
        <option value="YEARLY">{t.yearly}</option>
      </select></label>
      <label>{period==="YEARLY"?t.year:period==="MONTHLY"?t.month:t.date}
        {period==="YEARLY"?
          <input inputMode="numeric" maxLength={4} value={key}
            onChange={e=>setKey(e.target.value)}/>:
          period==="MONTHLY"?
          <input type="month" max={today.slice(0,7)} value={key}
            onChange={e=>setKey(e.target.value)}/>:
          <input type="date" max={today} value={key}
            onChange={e=>setKey(period==="WEEKLY"
              ?e.target.value?weekMonday(e.target.value):"":e.target.value)}/>}
      </label>
    </div>
    {result?<div className="noteto-report-results">
      <p className={result.isCompleteForManagementCashBasis?
        "noteto-report-info":"noteto-report-review"} role="status">
        {result.isCompleteForManagementCashBasis?t.completed:t.warning}
      </p>
      <div className="noteto-report-stats">
        <p><strong>{t.income}:</strong> {result.operatingIncomeIncludedLkr} LKR</p>
        <p><strong>{t.expenses}:</strong> {result.operatingExpenseIncludedLkr} LKR</p>
        <p className="noteto-report-net"><strong>{t.net}:</strong> {result.managementNetCandidateLkr} LKR</p>
        <p><strong>{t.unresolved}:</strong> {result.unresolvedMovementsLkr} LKR</p>
        <p><strong>{t.count}:</strong> {result.unresolvedEntryCount}</p>
        <p><strong>{t.missingSource}:</strong> {result.unknownAmountSourceCount}</p>
        <p><strong>{t.excluded}:</strong> {result.nonPnlMovementsLkr} LKR</p>
        <p><strong>{t.transfers}:</strong> {result.transfersLkr} LKR</p>
        <p><strong>{t.outsideIn}:</strong> {result.externalReceiptsLkr} LKR</p>
        <p><strong>{t.outsideOut}:</strong> {result.externalPaymentsLkr} LKR</p>
        <p><strong>{t.cashIn}:</strong> {result.cashReceivedLkr} LKR</p>
        <p><strong>{t.cashOut}:</strong> {result.cashPaidLkr} LKR</p>
        <p><strong>{t.bankIn}:</strong> {result.bankReceivedLkr} LKR</p>
        <p><strong>{t.bankOut}:</strong> {result.bankPaidLkr} LKR</p>
      </div>
      <h4>{t.category}</h4>
      <div className="noteto-report-table-scroller">
        <table><thead><tr>
          <th>{t.category}</th><th>{t.amount}</th><th>{t.entries}</th>
        </tr></thead>
        <tbody>{result.categoryTotals.length?
          result.categoryTotals.map(v=><tr key={v.code}>
            <td>{accountingCodeLabel(v.code,language)}</td>
            <td>{v.amountLkr}</td><td>{v.entryCount}</td>
          </tr>):
          <tr><td colSpan={3}>{t.noCategory}</td></tr>}
        </tbody></table>
      </div>
      <h4>{t.breakdown}</h4>
      <div className="noteto-report-table-scroller">
        <table><thead><tr>
          <th>{t.dateBucket}</th><th>{t.outsideIn}</th><th>{t.outsideOut}</th>
          <th>{t.income}</th><th>{t.expenses}</th><th>{t.transfers}</th>
          <th>{t.count}</th>
        </tr></thead>
        <tbody>{result.breakdown.map(v=><tr key={v.period}>
          <td>{v.period}</td><td>{v.externalInLkr}</td>
          <td>{v.externalOutLkr}</td><td>{v.includedOperatingInLkr}</td>
          <td>{v.includedOperatingOutLkr}</td><td>{v.transferLkr}</td>
          <td>{v.needsReviewEntries}</td>
        </tr>)}</tbody></table>
      </div>
      <button type="button" className="secondary-button"
        onClick={download}>{t.export}</button>
    </div>:<p className="noteto-report-review" role="alert">{t.invalid}</p>}
    <p className="noteto-report-review">{t.caveat}</p>
  </section>;
}
