import {useMemo,useState} from "react";
import type {FormEvent} from "react";
import type {Language} from "../locales";
import {
  calculateDayBook,DayBookPreviewError,
  type DayBookInputLine,type DayBookOperation,type DayBookTreatment,
} from "../domain/daily-book";
import {calculateDraftBookReports} from "../domain/daily-book-reports";
import DraftCashbookReportsPanel from "./DraftCashbookReportsPanel";
import DailyBookDraftStorageControls from "./DailyBookDraftStorageControls";
import "./DailyBookPreviewPanel.css";

interface Props { language:Language;businessId:string }
const draftStorageEnabled=import.meta.env.DEV &&
  import.meta.env.VITE_NOTETO_F17_DAILY_BOOK_DRAFTS_UI_ENABLED==="true";
const options:DayBookOperation[]=[
  "CASH_RECEIPT","CASH_PAYMENT","BANK_RECEIPT",
  "BANK_PAYMENT","CASH_TO_BANK","BANK_TO_CASH",
];
const treatments:DayBookTreatment[]=[
  "OPERATING_CANDIDATE","NON_PNL_PROVISIONAL","REVIEW_REQUIRED",
];
const dictionary={
  en:{
    title:"Daily Cash & Bank Book",notice:"Private test preview only — these entries are not saved.",
    intro:"Based on the separate cash/bank receipt, payment, balance and PR/PV columns in the handwritten book.",
    openingCash:"Opening cash (LKR)",openingBank:"Opening bank (LKR)",
    openingHelp:"Enter both opening balances yourself. Blank means unknown; no closing balance is shown.",
    date:"Date",details:"Description",reference:"PR / PV / voucher no.",
    operation:"Money movement",amount:"Amount (LKR)",treatment:"Accounting classification",
    add:"Add to unsaved preview",clear:"Clear preview",remove:"Remove",
    empty:"No preview entries. Add an entry above to see the cash and bank columns.",
    cash:"Cash",bank:"Bank",received:"Received",paid:"Paid",balance:"Balance",
    action:"Action",accounting:"Classification",total:"Movements (not P&L)",
    closingCash:"Closing cash (unverified)",closingBank:"Closing bank (unverified)",
    externalIn:"External receipts",externalOut:"External payments",
    operating:"Operating receipt candidate",operatingOut:"Operating payment candidate",
    review:"Unclassified / review amount",transfer:"Internal transfer total",
    caveat:"Cash and bank totals are not bank-reconciled. These figures are not an approved Profit & Loss statement or tax estimate.",
    reviewHelp:"Equipment, grants, advances, owner drawings and unusual salary vouchers may require an accountant's review. Do not classify them automatically.",
    sourceHelp:"The handwritten scan is a design reference. Its unclear amounts have NOT been imported.",
    negative:"Cash balance below zero — check your entries and opening balance.",
    invalid:"Check the date, amount and voucher number. Every voucher number must be unique.",
    saved:"Added locally to preview — NOT saved to your account.",
    cashIn:"Cash received",cashOut:"Cash paid",bankIn:"Bank received",
    bankOut:"Bank paid",toBank:"Transfer cash → bank",toCash:"Transfer bank → cash",
    operatingCategory:"Operating (candidate)",nonPnl:"Not in operating P&L (provisional)",
    needsReview:"Accountant review required",transferCategory:"Internal transfer",
    unknown:"Unknown",
  },
  ta:{
    title:"தினசரி காசு மற்றும் வங்கிக் கணக்குப் புத்தகம்",
    notice:"தனிப்பட்ட சோதனை முன்னோட்டம் — இப்பதிவுகள் சேமிக்கப்படாது.",
    intro:"கையெழுத்துப் பதிவில் உள்ள காசு / வங்கி வரவு, செலவு, இருப்பு மற்றும் PR/PV எண்களை அடிப்படையாகக் கொண்டது.",
    openingCash:"ஆரம்ப காசு இருப்பு (LKR)",openingBank:"ஆரம்ப வங்கி இருப்பு (LKR)",
    openingHelp:"ஆரம்ப இருப்பை நீங்களே பதிவிடுங்கள். காலியாக விட்டால் இறுதி இருப்பு கணக்கிடப்படாது.",
    date:"தேதி",details:"விபரம்",reference:"PR / PV / வவுச்சர் இலக்கம்",
    operation:"பணப் பரிவர்த்தனை",amount:"தொகை (LKR)",treatment:"கணக்கியல் வகைப்படுத்தல்",
    add:"சேமிக்காத முன்னோட்டத்தில் சேர்",clear:"முன்னோட்டத்தை அழி",remove:"நீக்கு",
    empty:"முன்னோட்டப் பதிவுகள் இல்லை. மேலே புதிய பதிவைச் சேர்க்கவும்.",
    cash:"காசு",bank:"வங்கி",received:"வரவு",paid:"செலவு",balance:"இருப்பு",
    action:"வகை",accounting:"வகைப்படுத்தல்",total:"பண நகர்வு (இலாப–நட்டம் அல்ல)",
    closingCash:"இறுதிக் காசு இருப்பு (சரிபார்க்கப்படாதது)",
    closingBank:"இறுதி வங்கி இருப்பு (சரிபார்க்கப்படாதது)",
    externalIn:"வெளி வரவு",externalOut:"வெளி செலவு",
    operating:"வணிக வரவு (முன்கணிப்பு)",operatingOut:"வணிக செலவு (முன்கணிப்பு)",
    review:"மீளாய்வு தேவைப்படும் தொகை",transfer:"உள்ளக பணமாற்றம்",
    caveat:"இவை வங்கியுடன் ஒப்பாய்வு செய்யப்பட்ட இருப்புகள் அல்ல. அங்கீகரிக்கப்பட்ட இலாப–நட்ட அறிக்கையோ வரி மதிப்பீடோ அல்ல.",
    reviewHelp:"உபகரணங்கள், மானியங்கள், முன்பணம், உரிமையாளர் எடுத்த பணம், சம்பள வவுச்சர் போன்றவை கணக்காளரின் சரிபார்ப்புக்கு உட்படலாம்.",
    sourceHelp:"கையெழுத்துப் பக்கம் வடிவமைப்பு வழிகாட்டி மட்டுமே. தெளிவற்ற தொகைகள் தானாகச் சேர்க்கப்படவில்லை.",
    negative:"காசு இருப்பு எதிர்மறையாக உள்ளது — பதிவைச் சரிபார்க்கவும்.",
    invalid:"தேதி, தொகை மற்றும் வவுச்சர் இலக்கத்தைச் சரிபார்க்கவும். ஒரே வவுச்சர் இலக்கத்தை மீண்டும் பயன்படுத்த வேண்டாம்.",
    saved:"முன்னோட்டத்தில் மட்டும் சேர்க்கப்பட்டது — கணக்கில் சேமிக்கப்படவில்லை.",
    cashIn:"காசு வரவு",cashOut:"காசு செலவு",bankIn:"வங்கி வரவு",
    bankOut:"வங்கி செலவு",toBank:"காசிலிருந்து வங்கிக்கு",toCash:"வங்கியிலிருந்து காசுக்கு",
    operatingCategory:"வணிகச் செயற்பாடு (தற்காலிகம்)",
    nonPnl:"இலாப–நட்டத்தில் இல்லை (தற்காலிகம்)",
    needsReview:"கணக்காளர் மீளாய்வு தேவை",transferCategory:"உள்ளக பணமாற்றம்",
    unknown:"தெரியவில்லை",
  },
  si:{
    title:"දෛනික මුදල් සහ බැංකු පොත",
    notice:"පුද්ගලික පරීක්ෂණ පෙරදසුනක් පමණි — දත්ත සුරැකෙන්නේ නැත.",
    intro:"අතින් ලියූ පොතේ මුදල්/බැංකු ලැබීම්, ගෙවීම්, ශේෂ සහ PR/PV අංක අනුව.",
    openingCash:"ආරම්භක මුදල් ශේෂය (LKR)",openingBank:"ආරම්භක බැංකු ශේෂය (LKR)",
    openingHelp:"ආරම්භක ශේෂයන් ඔබම ඇතුළත් කරන්න. හිස් නම් අවසාන ශේෂය නොපෙන්වයි.",
    date:"දිනය",details:"විස්තරය",reference:"PR / PV / වවුචර අංකය",
    operation:"මුදල් ගමනාගමනය",amount:"මුදල (LKR)",treatment:"ගිණුම් වර්ගීකරණය",
    add:"පෙරදසුනට එක් කරන්න",clear:"පෙරදසුන හිස් කරන්න",remove:"ඉවත් කරන්න",
    empty:"පෙරදසුන් සටහන් නොමැත.",
    cash:"මුදල්",bank:"බැංකු",received:"ලැබීම්",paid:"ගෙවීම්",balance:"ශේෂය",
    action:"ක්‍රියාව",accounting:"වර්ගීකරණය",total:"මුදල් ගමනාගමනය (ලාභ/අලාභ නොවේ)",
    closingCash:"අවසන් මුදල් ශේෂය (තහවුරු නොකළ)",
    closingBank:"අවසන් බැංකු ශේෂය (තහවුරු නොකළ)",
    externalIn:"බාහිර ලැබීම්",externalOut:"බාහිර ගෙවීම්",
    operating:"ව්‍යාපාර ලැබීම් (තාවකාලික)",operatingOut:"ව්‍යාපාර ගෙවීම් (තාවකාලික)",
    review:"සමාලෝචනය අවශ්‍ය මුදල",transfer:"අභ්‍යන්තර මාරු",
    caveat:"බැංකු ශේෂය සමඟ සැසඳී නැත. මෙය අනුමත ලාභ අලාභ හෝ බදු වාර්තාවක් නොවේ.",
    reviewHelp:"උපකරණ, ප්‍රදාන, අත්තිකාරම්, හිමිකරු ලබාගත් මුදල් සහ වැටුප් වවුචර ගණකාධිකාරී පරීක්ෂාවට යොමු කරන්න.",
    sourceHelp:"අතින් ලියූ පිටුව සැලසුමට පමණයි. අපැහැදිලි අගයන් ඇතුළත් කර නැත.",
    negative:"මුදල් ශේෂය ඍණ වේ — සටහන් පරීක්ෂා කරන්න.",
    invalid:"දිනය, මුදල සහ වවුචර අංකය පරීක්ෂා කරන්න.",
    saved:"පෙරදසුනට පමණක් එක් විය; සුරැකී නැත.",
    cashIn:"මුදල් ලැබීම්",cashOut:"මුදල් ගෙවීම්",bankIn:"බැංකු ලැබීම්",
    bankOut:"බැංකු ගෙවීම්",toBank:"මුදල් → බැංකුව",toCash:"බැංකුව → මුදල්",
    operatingCategory:"ව්‍යාපාර ගනුදෙනු (තාවකාලික)",
    nonPnl:"ලාභ/අලාභ නොවේ (තාවකාලික)",
    needsReview:"ගණකාධිකාරී සමාලෝචනය",transferCategory:"අභ්‍යන්තර මාරුව",
    unknown:"නොදනී",
  },
} as const;

function colomboToday():string{
  const p=new Intl.DateTimeFormat("en-US",{
    timeZone:"Asia/Colombo",year:"numeric",month:"2-digit",day:"2-digit"
  }).formatToParts(new Date());
  const part=(k:string)=>p.find(x=>x.type===k)?.value??"";
  return part("year")+"-"+part("month")+"-"+part("day");
}
function normalize(value:string,zeroAllowed:boolean):string|null{
  const s=value.trim();
  if(!/^(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,2})?$/.test(s))return null;
  const [whole,dec=""]=s.split(".");
  if(!zeroAllowed&&BigInt(whole)===0n&&!Number(dec))return null;
  return whole+"."+dec.padEnd(2,"0");
}
const zero=(value:string)=>value==="0.00"?"–":value;
const isTransfer=(value:DayBookOperation)=>
  value==="CASH_TO_BANK"||value==="BANK_TO_CASH";
type Draft={
  date:string;description:string;reference:string;amount:string;
  operation:DayBookOperation;treatment:DayBookTreatment;
};
function blankDraft():Draft{
  return {date:colomboToday(),description:"",reference:"",amount:"",
    operation:"CASH_RECEIPT",treatment:"OPERATING_CANDIDATE"};
}
function operationLabel(op:DayBookOperation,t:typeof dictionary["en"]|typeof dictionary["ta"]|typeof dictionary["si"]){
  const names={
    CASH_RECEIPT:t.cashIn,CASH_PAYMENT:t.cashOut,
    BANK_RECEIPT:t.bankIn,BANK_PAYMENT:t.bankOut,
    CASH_TO_BANK:t.toBank,BANK_TO_CASH:t.toCash
  };
  return names[op];
}
function treatmentLabel(kind:DayBookInputLine["treatment"]|"TRANSFER",
  t:typeof dictionary["en"]|typeof dictionary["ta"]|typeof dictionary["si"]){
  return kind==="TRANSFER"?t.transferCategory:
    kind==="OPERATING_CANDIDATE"?t.operatingCategory:
    kind==="NON_PNL_PROVISIONAL"?t.nonPnl:t.needsReview;
}
export default function DailyBookPreviewPanel({language,businessId}:Props){
  const t=dictionary[language];
  const [cashOpening,setCashOpening]=useState("");
  const [bankOpening,setBankOpening]=useState("");
  const [draft,setDraft]=useState<Draft>(blankDraft);
  const [lines,setLines]=useState<DayBookInputLine[]>([]);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const result=useMemo(()=>{
    const cash=cashOpening.trim()===""?null:normalize(cashOpening,true);
    const bank=bankOpening.trim()===""?null:normalize(bankOpening,true);
    if((cashOpening.trim()!==""&&cash===null)||
       (bankOpening.trim()!==""&&bank===null)){
      return {preview:null,invalid:true};
    }
    try{
      return {preview:calculateDayBook({
        openingCashLkr:cash,openingBankLkr:bank,lines
      }),invalid:false};
    }catch{
      return {preview:null,invalid:true};
    }
  },[cashOpening,bankOpening,lines]);
  const report=useMemo(()=>{
    if(result.invalid||!result.preview)return null;
    return calculateDraftBookReports({
      openingCashLkr:cashOpening.trim()===""?null:normalize(cashOpening,true),
      openingBankLkr:bankOpening.trim()===""?null:normalize(bankOpening,true),
      lines
    });
  },[cashOpening,bankOpening,lines,result.invalid,result.preview]);
  const add=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();setError("");setNotice("");
    const amountLkr=normalize(draft.amount,false);
    if(!amountLkr||!draft.description.trim()||!draft.date||
       draft.date>colomboToday()){
      setError(t.invalid);return;
    }
    const newLine:DayBookInputLine={
      id:crypto.randomUUID(),occurredOn:draft.date,
      details:draft.description.trim(),
      voucherRef:draft.reference.trim(),
      operation:draft.operation,amountLkr,
      treatment:isTransfer(draft.operation)?"NON_PNL_PROVISIONAL":draft.treatment
    };
    try{
      calculateDayBook({
        openingCashLkr:cashOpening.trim()===""?null:normalize(cashOpening,true),
        openingBankLkr:bankOpening.trim()===""?null:normalize(bankOpening,true),
        lines:[...lines,newLine],
      });
      setLines(old=>[...old,newLine]);
      setDraft(blankDraft());
      setNotice(t.saved);
    }catch(err){
      setError(err instanceof DayBookPreviewError?t.invalid:t.invalid);
    }
  };
  const labels=[t.date,t.details,t.reference,t.cash+" "+t.received,
    t.cash+" "+t.paid,t.cash+" "+t.balance,
    t.bank+" "+t.received,t.bank+" "+t.paid,t.bank+" "+t.balance,
    t.accounting,t.action];
  const display=(v:string|null)=>v===null?t.unknown:zero(v);
  return <section className="noteto-daybook-preview" aria-label={t.title}>
    <div className="noteto-daybook-head">
      <h3>{t.title}</h3>
      <p className="noteto-daybook-warning">{t.notice}</p>
      <p>{t.intro}</p>
    </div>
    <div className="noteto-daybook-openings">
      <label>{t.openingCash}<input inputMode="decimal" placeholder="0.00"
        value={cashOpening} onChange={e=>setCashOpening(e.target.value)}/></label>
      <label>{t.openingBank}<input inputMode="decimal" placeholder="0.00"
        value={bankOpening} onChange={e=>setBankOpening(e.target.value)}/></label>
      <p>{t.openingHelp}</p>
    </div>
    <form className="noteto-daybook-entry" onSubmit={add}>
      <label>{t.date}<input type="date" required max={colomboToday()}
        value={draft.date} onChange={e=>setDraft({...draft,date:e.target.value})}/></label>
      <label>{t.operation}<select value={draft.operation}
        onChange={e=>{
          const next=e.target.value as DayBookOperation;
          setDraft({...draft,operation:next,treatment:isTransfer(next)
            ?"NON_PNL_PROVISIONAL":draft.treatment});
        }}>
        {options.map(op=><option key={op} value={op}>{operationLabel(op,t)}</option>)}
      </select></label>
      <label>{t.amount}<input required inputMode="decimal" placeholder="0.00"
        value={draft.amount} onChange={e=>setDraft({...draft,amount:e.target.value})}/></label>
      <label>{t.reference}<input maxLength={40} placeholder="PR001 / PV001"
        value={draft.reference} onChange={e=>setDraft({...draft,reference:e.target.value})}/></label>
      <label>{t.details}<input required maxLength={250} value={draft.description}
        onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
      <label>{t.treatment}<select
        value={isTransfer(draft.operation)?"NON_PNL_PROVISIONAL":draft.treatment}
        disabled={isTransfer(draft.operation)}
        onChange={e=>setDraft({...draft,treatment:e.target.value as DayBookTreatment})}>
        {treatments.map(k=><option key={k} value={k}>{treatmentLabel(k,t)}</option>)}
      </select></label>
      <div className="noteto-daybook-actions">
        <button type="submit" className="primary-button">{t.add}</button>
        <button type="button" className="secondary-button" onClick={()=>{
          setLines([]);setNotice("");setError("");
        }}>{t.clear}</button>
      </div>
    </form>
    {notice&&<p role="status" className="noteto-daybook-message">{notice}</p>}
    {(error||result.invalid)&&<p role="alert" className="noteto-daybook-error">
      {error||t.invalid}
    </p>}
    <div className="noteto-daybook-table-scroll">
      <table className="noteto-daybook-table">
        <thead>
          <tr>
            <th rowSpan={2}>{t.date}</th><th rowSpan={2}>{t.details}</th>
            <th rowSpan={2}>{t.reference}</th>
            <th colSpan={3}>{t.cash}</th><th colSpan={3}>{t.bank}</th>
            <th rowSpan={2}>{t.accounting}</th><th rowSpan={2}>{t.action}</th>
          </tr>
          <tr>{labels.slice(3,9).map((name,i)=><th key={i}>{name.split(" ").slice(1).join(" ")||name}</th>)}</tr>
        </thead>
        <tbody>
          {result.preview?.rows.map(row=><tr key={row.id}>
            <td>{row.occurredOn}</td><td>{row.details}</td>
            <td>{row.voucherRef||"–"}</td>
            <td className="number">{display(row.cashReceivedLkr)}</td>
            <td className="number">{display(row.cashPaidLkr)}</td>
            <td className="number">{display(row.cashBalanceLkr)}</td>
            <td className="number">{display(row.bankReceivedLkr)}</td>
            <td className="number">{display(row.bankPaidLkr)}</td>
            <td className="number">{display(row.bankBalanceLkr)}</td>
            <td>{treatmentLabel(row.treatmentForDisplay,t)}</td>
            <td><button type="button" onClick={()=>setLines(old=>old.filter(x=>x.id!==row.id))}>
              {t.remove}
            </button></td>
          </tr>)}
          {result.preview?.rows.length===0&&<tr><td colSpan={11}>{t.empty}</td></tr>}
        </tbody>
        {result.preview&&<tfoot>
          <tr><th colSpan={3}>{t.total}</th>
            <td className="number">{display(result.preview.totals.cashReceivedLkr)}</td>
            <td className="number">{display(result.preview.totals.cashPaidLkr)}</td>
            <td className="number">{display(result.preview.totals.closingCashLkr)}</td>
            <td className="number">{display(result.preview.totals.bankReceivedLkr)}</td>
            <td className="number">{display(result.preview.totals.bankPaidLkr)}</td>
            <td className="number">{display(result.preview.totals.closingBankLkr)}</td>
            <td colSpan={2}>—</td>
          </tr>
        </tfoot>}
      </table>
    </div>
    {result.preview&&<div className="noteto-daybook-summary">
      <p><strong>{t.closingCash}:</strong> {display(result.preview.totals.closingCashLkr)}</p>
      <p><strong>{t.closingBank}:</strong> {display(result.preview.totals.closingBankLkr)}</p>
      <p><strong>{t.externalIn}:</strong> {result.preview.totals.externalReceivedLkr} LKR</p>
      <p><strong>{t.externalOut}:</strong> {result.preview.totals.externalPaidLkr} LKR</p>
      <p><strong>{t.operating}:</strong> {result.preview.totals.operatingReceiptsCandidateLkr} LKR</p>
      <p><strong>{t.operatingOut}:</strong> {result.preview.totals.operatingPaymentsCandidateLkr} LKR</p>
      <p><strong>{t.review}:</strong> {result.preview.totals.unclassifiedAmountLkr} LKR</p>
      <p><strong>{t.transfer}:</strong> {result.preview.totals.transferAmountLkr} LKR</p>
      {result.preview.rows.some(r=>r.negativeCashWarning)&&<p className="noteto-daybook-error">
        {t.negative}
      </p>}
    </div>}
    {report&&<DraftCashbookReportsPanel language={language} report={report} />}
    {draftStorageEnabled&&<DailyBookDraftStorageControls
      businessId={businessId} language={language}
      openingCashLkr={cashOpening.trim()===""?null:normalize(cashOpening,true)}
      openingBankLkr={bankOpening.trim()===""?null:normalize(bankOpening,true)}
      lines={lines} validPreview={Boolean(result.preview)&&!result.invalid}
      onLoad={loaded=>{
        setLines(loaded.lines);
        setCashOpening(loaded.openingCashLkr??"");
        setBankOpening(loaded.openingBankLkr??"");
        setError("");setNotice("");
      }}
    />}
    <p className="noteto-daybook-warning">{t.caveat}</p>
    <p>{t.reviewHelp}</p>
    <p>{t.sourceHelp}</p>
  </section>;
}
