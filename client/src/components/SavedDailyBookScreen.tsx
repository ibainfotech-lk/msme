import {Fragment,useCallback,useEffect,useState} from "react";
import type {FormEvent} from "react";
import type {Language} from "../locales";
import {accountingCodeLabel} from "../domain/accounting-code-labels";
import SavedDailyBookPeriodReports from "./SavedDailyBookPeriodReports";
import SavedInvoiceCollectionsPanel from "./SavedInvoiceCollectionsPanel";
import {isValidAccountingCode} from "../domain/daily-book-reports";
import {
  allowedCategories,DayBookApiError,isBookTransfer,normalizeLkr,
  savedDailyBookApi,
  type BookClassification,type BookOperation,type BookEntry,type DailyReport
} from "../domain/saved-daybook-api";
import "./SavedDailyBookScreen.css";

const invoiceCollectionUiEnabled=import.meta.env.DEV &&
  import.meta.env.VITE_NOTETO_F17_INVOICE_COLLECTION_LINK_UI_ENABLED==="true";

interface Props{
  businessId:string;businessName:string;language:Language;
  onLogout:()=>void;
}
type Status="loading"|"ready"|"openings"|"blocked";
const movements:BookOperation[]=[
  "CASH_RECEIPT","CASH_PAYMENT","BANK_RECEIPT",
  "BANK_PAYMENT","CASH_TO_BANK","BANK_TO_CASH"
];
const words={
  en:{
    heading:"Saved daily cash & bank book — PRIVATE DEVELOPMENT",
    caution:"These controls write real entries to the selected development business database. Never enter copied demo figures as actual transactions.",
    noProduction:"Not production-ready. No tax, statutory P&L, bank reconciliation, payment or SMS sending.",
    loading:"Checking protected daily-book access…",
    unavailable:"This private feature is not enabled or authorized. No entry was saved.",
    access:"Access response",logOut:"Log out",
    business:"Business",openingTitle:"Enter confirmed opening cash and bank balances",
    openingWarning:"Openings can be set only once for a new business with no existing cashbook history. Do not guess or copy the handwritten sample.",
    date:"Date",openingCash:"Opening cash (LKR)",openingBank:"Opening bank (LKR)",
    openingConfirm:"I verified these starting balances for this development business. They are not from the example document.",
    initialize:"Create development opening balances",
    saveTitle:"Record one confirmed cash/bank movement",
    invoiceAdvice:"For a payment against an issued invoice, use the linked invoice-collection form below instead. Do not enter that payment twice.",
    operation:"Movement",amount:"Amount (LKR)",description:"Description",
    reference:"Optional PR/PV reference (no voucher created)",
    classification:"Accounting treatment",category:"Category",
    categoryConfirm:"I checked this accounting category for a management draft (not professional tax approval).",
    moneyConfirm:"I confirm this money actually moved in this development business. Save exactly one entry.",
    save:"Save confirmed entry",saving:"Saving…",
    saved:"Entry saved to the canonical development ledger. No invoice, tax or payment action was triggered.",
    replay:"The previous saved request was safely replayed; no duplicate entry was created.",
    openingSaved:"Opening balances saved to the development ledger.",
    readFailed:"Saved, but refreshed balances could not be loaded. Review the ledger before submitting another entry.",
    refresh:"Refresh saved entries and balances",filter:"Display date",
    current:"Stored cash and bank daily summary",none:"No entries for this date.",
    cash:"Cash",bank:"Bank",start:"Opening",received:"Received",paid:"Paid",end:"Closing",
    transfer:"Internal transfers",candidate:"Partial management cash-basis net — NOT final profit",
    operatingIn:"Reviewed operating receipts",operatingOut:"Reviewed operating payments",
    unresolved:"Entries not yet classified",history:"Persisted entries",id:"Entry ID",invoiceLink:"Invoice",
    invalid:"Please check the date, description, category, amount and confirmation.",
    single:"This screen saves entries individually. It does not bulk-import sample rows or manage separate salary vouchers.",
    unreconciled:"Balances are not bank-reconciled. Transfers are excluded from operating profit.",
  },
  ta:{
    heading:"சேமிக்கப்படும் தினசரிக் காசு / வங்கிப் பதிவு — தனிப்பட்ட சோதனை",
    caution:"இங்கே பதிவு செய்தால் சோதனை வணிகத்தின் தரவுத்தளத்தில் சேமிக்கப்படும். கையெழுத்து மாதிரித் தொகைகளை உண்மைப் பதிவுகளாக இட வேண்டாம்.",
    noProduction:"இது உற்பத்திப் பயன்பாடு அல்ல. வரி, சட்டபூர்வ இலாபம், வங்கி ஒப்பாய்வு, கட்டணம் அல்லது SMS இல்லை.",
    loading:"அனுமதி சரிபார்க்கப்படுகிறது…",unavailable:"இந்தச் சோதனை அம்சத்திற்கு அனுமதி இல்லை. எதுவும் சேமிக்கப்படவில்லை.",
    access:"அனுமதி பதில்",logOut:"வெளியேறு",business:"வணிகம்",
    openingTitle:"உறுதிப்படுத்திய ஆரம்பக் காசு மற்றும் வங்கி இருப்பை உள்ளிடவும்",
    openingWarning:"முன்பதிவு இல்லாத புதிய வணிகத்திற்கு மட்டுமே ஆரம்ப இருப்பு ஒருமுறை அமைக்கலாம். மாதிரித் தொகையை நகலெடுக்க வேண்டாம்.",
    date:"தேதி",openingCash:"ஆரம்பக் காசு (LKR)",openingBank:"ஆரம்ப வங்கி இருப்பு (LKR)",
    openingConfirm:"இந்தச் சோதனை வணிகத்தின் ஆரம்ப இருப்பைச் சரிபார்த்தேன்; மாதிரிக் கணக்கிலிருந்து எடுக்கவில்லை.",
    initialize:"ஆரம்ப இருப்பைப் பதிவு செய்",
    saveTitle:"உறுதியான ஒரு காசு/வங்கி பரிவர்த்தனையைப் பதிவு செய்",
    invoiceAdvice:"விலைப்பட்டியல் கட்டணத்திற்கு கீழுள்ள பட்டியல் இணைந்த வரவுப் படிவத்தைப் பயன்படுத்தவும். ஒரே வரவை இருமுறை சேர்க்க வேண்டாம்.",
    operation:"பண நகர்வு",amount:"தொகை (LKR)",description:"விபரம்",
    reference:"PR/PV இலக்கம் (விருப்பம்; வவுச்சர் உருவாக்காது)",
    classification:"கணக்கியல் நிலை",category:"வகை",
    categoryConfirm:"நிர்வாக அறிக்கை வகையைச் சரிபார்த்தேன் (தொழில்முறை வரி அங்கீகாரம் அல்ல).",
    moneyConfirm:"இந்தச் சோதனை வணிகத்தில் உண்மையில் பணம் நகர்ந்ததை உறுதிப்படுத்துகிறேன். ஒரு பதிவைச் சேமி.",
    save:"ஒரு பதிவைச் சேமி",saving:"சேமிக்கப்படுகிறது…",
    saved:"சோதனைப் பேரேட்டில் பதிவு சேமிக்கப்பட்டது; வரி, விலைப்பட்டியல் அல்லது கட்டணம் நிகழவில்லை.",
    replay:"முந்தைய கோரிக்கை மீண்டும் பெறப்பட்டது; இரட்டைப் பதிவு இல்லை.",
    openingSaved:"சோதனைப் பேரேட்டில் ஆரம்ப இருப்பு சேமிக்கப்பட்டது.",
    readFailed:"பதிவு சேமிக்கப்பட்டது; இருப்பை மீண்டும் ஏற்ற முடியவில்லை. மறுபடியும் சேர்ப்பதற்கு முன் சரிபார்க்கவும்.",
    refresh:"பதிவுகளையும் இருப்புகளையும் புதுப்பி",filter:"காணும் தேதி",
    current:"தினசரி காசு / வங்கி சுருக்கம்",none:"இந்தத் தேதிக்கு பதிவுகள் இல்லை.",
    cash:"காசு",bank:"வங்கி",start:"ஆரம்பம்",received:"வரவு",paid:"செலவு",end:"இறுதி",
    transfer:"உள்ளகப் பணமாற்றம்",candidate:"பகுதி நிர்வாக நிகரம் — இறுதி இலாபம் அல்ல",
    operatingIn:"சரிபார்த்த வணிக வரவு",operatingOut:"சரிபார்த்த வணிக செலவு",
    unresolved:"வகைப்படுத்தப்படாத பதிவுகள்",history:"சேமித்த பதிவுகள்",id:"பதிவு ID",invoiceLink:"விலைப்பட்டியல்",
    invalid:"தேதி, தொகை, வகை, விபரம் மற்றும் உறுதிப்படுத்தலைச் சரிபார்க்கவும்.",
    single:"ஒவ்வொரு பதிவும் தனியாகச் சேமிக்கப்படும். மாதிரிப் பதிவுகள் அல்லது தனியான சம்பள வவுச்சர்கள் இறக்குமதி செய்யப்படாது.",
    unreconciled:"இது வங்கி ஒப்பாய்வு அல்ல. உள்ளக மாற்றங்கள் வணிக இலாபத்தில் சேராது.",
  },
  si:{
    heading:"සුරකින දෛනික මුදල් / බැංකු පොත — පෞද්ගලික පරීක්ෂාව",
    caution:"මෙහි ඇතුළත් කරන දත්ත සංවර්ධන ව්‍යාපාරයේ දත්ත ගබඩාවේ සුරැකේ. උදාහරණ ගණන් සැබෑ ගනුදෙනු ලෙස ඇතුළත් නොකරන්න.",
    noProduction:"නිෂ්පාදන භාවිතය නොවේ. බදු, නීතිමය ලාභ, බැංකු සැසඳුම, ගෙවීම් හෝ SMS නැත.",
    loading:"අවසර පරීක්ෂා කෙරේ…",unavailable:"මෙම පරීක්ෂණ සේවාව අක්‍රියයි හෝ අවසර නැත. කිසිවක් සුරැකී නැත.",
    access:"අවසර ප්‍රතිචාර",logOut:"ඉවත් වන්න",business:"ව්‍යාපාරය",
    openingTitle:"තහවුරු කළ ආරම්භක මුදල් සහ බැංකු ශේෂ ඇතුළත් කරන්න",
    openingWarning:"පෙර පොත් සටහන් නැති නව ව්‍යාපාරයකට පමණක් එක්වරක් ආරම්භක ශේෂ යෙදිය හැක. උදාහරණ ගණන් පිටපත් නොකරන්න.",
    date:"දිනය",openingCash:"ආරම්භක මුදල් (LKR)",openingBank:"ආරම්භක බැංකු ශේෂය (LKR)",
    openingConfirm:"මෙම සංවර්ධන ව්‍යාපාරයේ ශේෂ මම තහවුරු කළෙමි. උදාහරණයෙන් ගත්තේ නැත.",
    initialize:"ආරම්භක ශේෂ සුරකින්න",
    saveTitle:"තහවුරු කළ එක් මුදල්/බැංකු ගනුදෙනුවක් සටහන් කරන්න",
    invoiceAdvice:"නිකුත් කළ ඉන්වොයිසි ගෙවීම සඳහා පහත සම්බන්ධිත පෝරමය භාවිතා කරන්න. එකම මුදල දෙවරක් සටහන් නොකරන්න.",
    operation:"ගනුදෙනු වර්ගය",amount:"මුදල (LKR)",description:"විස්තරය",
    reference:"PR/PV අංකය (විකල්පයි; වවුචරයක් නිපදවන්නේ නැත)",
    classification:"ගිණුම් තත්ත්වය",category:"වර්ගය",
    categoryConfirm:"කළමනාකරණ වාර්තා වර්ගය පරීක්ෂා කළෙමි (බදු අනුමැතියක් නොවේ).",
    moneyConfirm:"මෙම සංවර්ධන ව්‍යාපාරයේ මුදල් ගනුදෙනුව සිදුවූ බව තහවුරු කරමි.",
    save:"එක් සටහනක් සුරකින්න",saving:"සුරකිමින්…",
    saved:"සටහන සංවර්ධන පොතට සුරකින ලදි. ගෙවීම්, බදු හෝ ඉන්වොයිස් සිදු නොවේ.",
    replay:"පෙර සටහන නැවත පිළිගත්තා. අනුපිටපත් සටහනක් නැත.",
    openingSaved:"ආරම්භක ශේෂ සංවර්ධන පොතට සුරකින ලදි.",
    readFailed:"සටහන සුරකින ලදි; ශේෂ නැවත පෙන්විය නොහැක. තවත් සටහනකට පෙර පරීක්ෂා කරන්න.",
    refresh:"ශේෂ සහ සටහන් නැවත පූරණය",filter:"පෙන්වන දිනය",
    current:"සුරකින දෛනික මුදල් / බැංකු සාරාංශය",none:"මෙම දිනයට සටහන් නැත.",
    cash:"මුදල්",bank:"බැංකු",start:"ආරම්භය",received:"ලැබීම්",paid:"ගෙවීම්",end:"අවසානය",
    transfer:"අභ්‍යන්තර මාරු",candidate:"තාවකාලික කළමනාකරණ ශුද්ධය — අවසන් ලාභය නොවේ",
    operatingIn:"පරීක්ෂා කළ ව්‍යාපාර ලැබීම්",operatingOut:"පරීක්ෂා කළ ව්‍යාපාර ගෙවීම්",
    unresolved:"වර්ගීකරණය නොකළ සටහන්",history:"සුරැකි සටහන්",id:"සටහන් ID",invoiceLink:"ඉන්වොයිසිය",
    invalid:"දිනය, මුදල, වර්ගය, විස්තරය හා තහවුරු කිරීම පරීක්ෂා කරන්න.",
    single:"එක්වරක් එක් සටහනක් පමණයි. උදාහරණ හෝ වෙනම වැටුප් වවුචර් ඇතුළත් නොවේ.",
    unreconciled:"බැංකු සැසඳුමක් නොවේ. අභ්‍යන්තර මාරු ව්‍යාපාර ලාභයට අයත් නොවේ.",
  },
} as const;
function colomboToday():string{
  const parts=new Intl.DateTimeFormat("en-US",{
    timeZone:"Asia/Colombo",year:"numeric",month:"2-digit",day:"2-digit"
  }).formatToParts(new Date());
  const at=(name:string)=>parts.find(p=>p.type===name)?.value??"";
  return at("year")+"-"+at("month")+"-"+at("day");
}
function money(amount:string):string{
  return "LKR "+amount;
}
function newDraft(){
  return {occurredOn:colomboToday(),
    operation:"CASH_RECEIPT" as BookOperation,amountLkr:"",
    description:"",voucherReference:"",
    classification:"UNREVIEWED" as BookClassification,
    category:"UNCLASSIFIED",classificationReviewed:false,
    cashConfirmed:false};
}
function operationText(op:BookOperation,language:Language):string{
  const x:Record<BookOperation,Record<Language,string>>={
    CASH_RECEIPT:{en:"Cash receipt",ta:"காசு வரவு",si:"මුදල් ලැබීම"},
    CASH_PAYMENT:{en:"Cash payment",ta:"காசு செலவு",si:"මුදල් ගෙවීම"},
    BANK_RECEIPT:{en:"Bank receipt",ta:"வங்கி வரவு",si:"බැංකු ලැබීම"},
    BANK_PAYMENT:{en:"Bank payment",ta:"வங்கி செலவு",si:"බැංකු ගෙවීම"},
    CASH_TO_BANK:{en:"Cash → Bank",ta:"காசு → வங்கி",si:"මුදල් → බැංකුව"},
    BANK_TO_CASH:{en:"Bank → Cash",ta:"வங்கி → காசு",si:"බැංකුව → මුදල්"}
  };
  return x[op][language];
}
export default function SavedDailyBookScreen({
  businessId,businessName,language,onLogout
}:Props){
  const t=words[language];
  const [status,setStatus]=useState<Status>("loading");
  const [date,setDate]=useState(colomboToday);
  const [opening,setOpening]=useState({
    openingOn:colomboToday(),cashLkr:"",bankLkr:"",confirm:false
  });
  const [draft,setDraft]=useState(newDraft);
  // Same key survives an ambiguous network failure. Rotate only on 2xx.
  const [postingKey,setPostingKey]=useState(()=> "daybook_ui_"+crypto.randomUUID());
  const [items,setItems]=useState<BookEntry[]>([]);
  const [report,setReport]=useState<DailyReport|null>(null);
  const [periodRefresh,setPeriodRefresh]=useState(0);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const fetchSaved=useCallback(async(day:string)=>{
    const [r,e]=await Promise.all([
      savedDailyBookApi.report(businessId,day),
      savedDailyBookApi.entries(businessId,day)
    ]);
    if(r.persistedTransactions!==true||r.isStatutoryProfitAndLoss!==false||
       e.mode!=="FULL"||e.complete!==true||
       !Array.isArray(r.days)||!Array.isArray(e.items)){
      throw new DayBookApiError("DAYBOOK_UNEXPECTED_RESPONSE",502);
    }
    setReport(r);setItems(e.items);setStatus("ready");
    setPeriodRefresh(prev=>prev+1);
  },[businessId]);
  useEffect(()=>{
    let active=true;
    setStatus("loading");setError("");setMessage("");
    // Read-only access; no automatic opening or posting.
    void Promise.all([
      savedDailyBookApi.report(businessId,date),
      savedDailyBookApi.entries(businessId,date)
    ]).then(([r,e])=>{
      if(!active)return;
      if(r.persistedTransactions!==true||e.mode!=="FULL"||
         e.complete!==true||!Array.isArray(r.days)||!Array.isArray(e.items)){
        throw new Error("DAYBOOK_UNEXPECTED_RESPONSE");
      }
      setReport(r);setItems(e.items);setStatus("ready");
    }).catch(err=>{
      if(!active)return;
      setReport(null);setItems([]);
      const code=err instanceof DayBookApiError?err.code:"DAYBOOK_REQUEST_FAILED";
      if(code==="DAYBOOK_OPENINGS_REQUIRED"){
        setStatus("openings");
      }else{
        setStatus("blocked");
        setError(code);
      }
    });
    return ()=>{active=false;};
  },[businessId,date]);
  const openingSubmit=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    if(busy||!opening.confirm)return;
    const cashLkr=normalizeLkr(opening.cashLkr,true);
    const bankLkr=normalizeLkr(opening.bankLkr,true);
    if(!cashLkr||!bankLkr||opening.openingOn>colomboToday()){
      setError(t.invalid);return;
    }
    setBusy(true);setError("");setMessage("");
    try{
      await savedDailyBookApi.open(businessId,{
        openingOn:opening.openingOn,cashLkr,bankLkr
      });
      setMessage(t.openingSaved);
      // A failed follow-up GET does not undo confirmed opening creation.
      try{await fetchSaved(date);}catch(err){
        setError(err instanceof DayBookApiError?err.code:t.readFailed);
      }
    }catch(err){
      setError(err instanceof DayBookApiError?err.code:"DAYBOOK_OPENING_FAILED");
    }finally{setBusy(false);}
  };
  const postSubmit=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(busy||!draft.cashConfirmed)return;
    const amountLkr=normalizeLkr(draft.amountLkr);
    const transfer=isBookTransfer(draft.operation);
    const allowed=allowedCategories(draft.operation,draft.classification);
    const category=transfer?"INTERNAL_TRANSFER":
      draft.classification==="UNREVIEWED"?"UNCLASSIFIED":draft.category;
    if(!amountLkr||!draft.description.trim()||
       draft.occurredOn>colomboToday()||!allowed.includes(category)||
       (!transfer&&draft.classification!=="UNREVIEWED"&&
         !draft.classificationReviewed)){
      setError(t.invalid);return;
    }
    setBusy(true);setError("");setMessage("");
    try{
      const response=await savedDailyBookApi.post(businessId,{
        occurredOn:draft.occurredOn,operation:draft.operation,
        amountLkr,description:draft.description.trim(),
        category,
        voucherReference:draft.voucherReference.trim()||null,
        classification:transfer?"NON_PNL_PROVISIONAL":draft.classification,
        classificationReviewed:transfer?false:
          draft.classification!=="UNREVIEWED"&&draft.classificationReviewed,
        cashConfirmed:true,idempotencyKey:postingKey
      });
      // Only now rotate the idempotency key / reset the draft.
      setPostingKey("daybook_ui_"+crypto.randomUUID());
      setDraft(newDraft());
      setMessage(response.replayed?t.replay:t.saved);
      try{await fetchSaved(date);}catch{
        setError(t.readFailed);
      }
    }catch(err){
      // Preserve the key and all fields. A request may already have committed.
      setError(err instanceof DayBookApiError?err.code:"DAYBOOK_REQUEST_FAILED");
    }finally{setBusy(false);}
  };
  const refresh=async()=>{
    if(busy)return;setBusy(true);setError("");
    try{await fetchSaved(date);}catch(err){
      setError(err instanceof DayBookApiError?err.code:"DAYBOOK_REQUEST_FAILED");
    }finally{setBusy(false);}
  };
  const transfer=isBookTransfer(draft.operation);
  const choices=allowedCategories(draft.operation,draft.classification);
  const category=choices.includes(draft.category)?draft.category:"";
  const displayCategory=(code:string)=>
    isValidAccountingCode(code)?accountingCodeLabel(code,language):code;
  return <section className="saved-daybook" aria-label={t.heading}>
    <header className="saved-daybook-heading">
      <h2>{t.heading}</h2>
      <p><strong>{t.business}:</strong> {businessName}</p>
      <p className="saved-daybook-warning">{t.caution}</p>
      <p>{t.noProduction}</p>
    </header>
    {status==="loading"&&<p role="status">{t.loading}</p>}
    {status==="blocked"&&<p role="alert" className="saved-daybook-error">
      {t.unavailable} {t.access}: {error}
    </p>}
    {status==="openings"&&
      <form className="saved-daybook-form" onSubmit={e=>void openingSubmit(e)}>
        <h3>{t.openingTitle}</h3>
        <p className="saved-daybook-warning">{t.openingWarning}</p>
        <label>{t.date}
          <input type="date" required max={colomboToday()}
            value={opening.openingOn}
            onChange={e=>setOpening({...opening,openingOn:e.target.value,confirm:false})}/>
        </label>
        <label>{t.openingCash}
          <input required inputMode="decimal" placeholder="0.00"
            value={opening.cashLkr}
            onChange={e=>setOpening({...opening,cashLkr:e.target.value,confirm:false})}/>
        </label>
        <label>{t.openingBank}
          <input required inputMode="decimal" placeholder="0.00"
            value={opening.bankLkr}
            onChange={e=>setOpening({...opening,bankLkr:e.target.value,confirm:false})}/>
        </label>
        <label className="saved-daybook-check">
          <input type="checkbox" checked={opening.confirm}
            onChange={e=>setOpening({...opening,confirm:e.target.checked})}/>
          <span>{t.openingConfirm}</span>
        </label>
        <button type="submit" className="primary-button"
          disabled={busy||!opening.confirm}>{busy?t.saving:t.initialize}</button>
      </form>}
    {status==="ready"&&<>
      <div className="saved-daybook-toolbar">
        <label>{t.filter}
          <input type="date" value={date} min={report?.openingDate}
            max={colomboToday()}
            onChange={e=>{if(e.target.value)setDate(e.target.value);}}/>
        </label>
        <button type="button" className="secondary-button" disabled={busy}
          onClick={()=>void refresh()}>{t.refresh}</button>
      </div>
      <section className="saved-daybook-summary">
        <h3>{t.current}</h3>
        <div className="saved-daybook-table">
          <table>
            <thead><tr>
              <th>{t.date}</th><th>{t.business}</th><th>{t.start}</th>
              <th>{t.received}</th><th>{t.paid}</th><th>{t.end}</th>
            </tr></thead>
            <tbody>{report?.days.map(day=><Fragment key={day.date}>
              <tr key={day.date+"cash"}>
                <td>{day.date}</td><td>{t.cash}</td>
                <td>{money(day.cashOpeningLkr)}</td>
                <td>{money(day.cashReceivedLkr)}</td>
                <td>{money(day.cashPaidLkr)}</td>
                <td>{money(day.cashClosingLkr)}</td>
              </tr>
              <tr key={day.date+"bank"}>
                <td>{day.date}</td><td>{t.bank}</td>
                <td>{money(day.bankOpeningLkr)}</td>
                <td>{money(day.bankReceivedLkr)}</td>
                <td>{money(day.bankPaidLkr)}</td>
                <td>{money(day.bankClosingLkr)}</td>
              </tr>
            </Fragment>)}</tbody>
          </table>
        </div>
        <p><strong>{t.transfer}:</strong> {report?.days.map(d=>money(d.transferLkr)).join(", ")}</p>
        <p><strong>{t.operatingIn}:</strong> {report&&money(report.includedOperatingReceiptsLkr)}</p>
        <p><strong>{t.operatingOut}:</strong> {report&&money(report.includedOperatingPaymentsLkr)}</p>
        <p><strong>{t.candidate}:</strong> {report&&money(report.draftManagementNetLkr)}</p>
        <p><strong>{t.unresolved}:</strong> {report?.incompleteEntryCount??0}</p>
        <p className="saved-daybook-warning">{t.unreconciled}</p>
      </section>
      <form className="saved-daybook-form" onSubmit={e=>void postSubmit(e)}>
        <h3>{t.saveTitle}</h3>
        <p>{t.single}</p>
        <p className="saved-daybook-warning">{t.invoiceAdvice}</p>
        <label>{t.date}
          <input type="date" required min={report?.openingDate}
            max={colomboToday()} value={draft.occurredOn}
            onChange={e=>setDraft({...draft,occurredOn:e.target.value,cashConfirmed:false})}/>
        </label>
        <label>{t.operation}
          <select value={draft.operation} onChange={e=>
            setDraft({...draft,operation:e.target.value as BookOperation,
              classification:"UNREVIEWED",category:"UNCLASSIFIED",
              classificationReviewed:false,cashConfirmed:false})}>
            {movements.map(op=><option key={op} value={op}>{operationText(op,language)}</option>)}
          </select>
        </label>
        <label>{t.amount}
          <input required inputMode="decimal" placeholder="0.00"
            value={draft.amountLkr}
            onChange={e=>setDraft({...draft,amountLkr:e.target.value,cashConfirmed:false})}/>
        </label>
        <label>{t.description}
          <input required maxLength={500} value={draft.description}
            onChange={e=>setDraft({...draft,description:e.target.value,cashConfirmed:false})}/>
        </label>
        <label>{t.reference}
          <input maxLength={40} value={draft.voucherReference}
            onChange={e=>setDraft({...draft,voucherReference:e.target.value,cashConfirmed:false})}/>
        </label>
        {!transfer&&<>
          <label>{t.classification}
            <select value={draft.classification} onChange={e=>
              setDraft({...draft,classification:e.target.value as BookClassification,
                category:"",classificationReviewed:false,cashConfirmed:false})}>
              <option value="UNREVIEWED">UNREVIEWED</option>
              <option value="OPERATING_CANDIDATE">OPERATING_CANDIDATE</option>
              <option value="NON_PNL_PROVISIONAL">NON_PNL_PROVISIONAL</option>
            </select>
          </label>
          {draft.classification!=="UNREVIEWED"&&
            <label>{t.category}
              <select required value={category} onChange={e=>
                setDraft({...draft,category:e.target.value,
                  classificationReviewed:false,cashConfirmed:false})}>
                <option value="">--</option>
                {choices.map(c=><option value={c} key={c}>
                  {displayCategory(c)}
                </option>)}
              </select>
            </label>}
          {draft.classification!=="UNREVIEWED"&&
            <label className="saved-daybook-check">
              <input type="checkbox" checked={draft.classificationReviewed}
                onChange={e=>setDraft({...draft,classificationReviewed:e.target.checked,
                  cashConfirmed:false})}/>
              <span>{t.categoryConfirm}</span>
            </label>}
        </>}
        <label className="saved-daybook-check">
          <input type="checkbox" checked={draft.cashConfirmed}
            onChange={e=>setDraft({...draft,cashConfirmed:e.target.checked})}/>
          <span>{t.moneyConfirm}</span>
        </label>
        <button className="primary-button" type="submit"
          disabled={busy||!draft.cashConfirmed}>{busy?t.saving:t.save}</button>
      </form>
      <section className="saved-daybook-history">
        <h3>{t.history} — {date}</h3>
        {items.length===0?<p>{t.none}</p>:<div className="saved-daybook-table">
          <table><thead><tr>
            <th>{t.date}</th><th>{t.operation}</th><th>{t.amount}</th>
            <th>{t.reference}</th><th>{t.description}</th><th>{t.category}</th><th>{t.invoiceLink}</th>
          </tr></thead><tbody>{items.map(item=><tr key={item.id}>
            <td>{item.occurredOn}</td>
            <td>{item.account} / {item.direction}</td>
            <td>{money(item.amountLkr)}</td>
            <td>{item.voucherReference??"—"}</td>
            <td>{item.description}</td>
            <td>{displayCategory(item.category)} · {item.kind}</td>
            <td>{item.invoiceNumber??"—"}</td>
          </tr>)}</tbody></table>
        </div>}
      </section>
      {report&&invoiceCollectionUiEnabled&&
        <SavedInvoiceCollectionsPanel
          businessId={businessId}
          language={language}
          openingDate={report.openingDate}
          refreshToken={periodRefresh}
          onSaved={async(occurredOn)=>{
            setDate(occurredOn);
            await fetchSaved(occurredOn);
          }}
        />}
      {report&&
        <SavedDailyBookPeriodReports
          businessId={businessId} language={language}
          openingDate={report.openingDate}
          defaultDate={date} refreshToken={periodRefresh}
        />}
    </>}
    {error&&status!=="blocked"&&
      <p role="alert" className="saved-daybook-error">{error}</p>}
    {message&&<p role="status" className="saved-daybook-success">{message}</p>}
    <button type="button" className="secondary-button"
      onClick={onLogout}>{t.logOut}</button>
  </section>;
}
