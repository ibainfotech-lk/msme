import {useEffect,useState} from "react";
import type {FormEvent} from "react";
import type {Language} from "../locales";
import {
  DayBookApiError,normalizeLkr,savedDailyBookApi,
  type InvoiceCashOverview
} from "../domain/saved-daybook-api";
import "./SavedInvoiceCollectionsPanel.css";

interface Props{
  businessId:string;language:Language;
  openingDate:string;refreshToken:number;
  onSaved:(occurredOn:string)=>Promise<void>;
}
const words={
  en:{
    title:"Monthly invoices linked to the daily cash & bank book",
    note:"The 30-invoice allowance limits invoice issuance, NOT the number of payments. Issuing an invoice never adds cash. Only a separately confirmed customer collection updates daily cash/bank balances.",
    month:"Invoice issue month",used:"Invoices issued",remaining:"Available invoice slots",
    warning:"28 or more invoices used this month",
    invoiced:"Total invoiced",received:"Collected",outstanding:"Outstanding",
    invoice:"Invoice",customer:"Customer",total:"Total",paid:"Paid",
    due:"Due",status:"Payment state",none:"No invoices issued in this month.",
    select:"Record customer collection",selected:"Selected invoice",
    date:"Date money was received",account:"Received into",cash:"Cash",bank:"Bank",
    amount:"Amount received (LKR)",reference:"Optional PR/PV reference",
    confirmation:"I confirm this customer actually paid this amount to the selected cash/bank account. This receipt was NOT already entered manually.",
    submit:"Save invoice-linked receipt",busy:"Saving…",
    saved:"Invoice receipt saved once and linked to daily bookkeeping.",
    replay:"Previous collection was replayed, without an extra cash entry.",
    refresh:"Reload invoice balances",loading:"Loading saved invoice balances…",
    invalid:"Check the selected invoice, payment date, available balance and confirmation.",
    failed:"Invoice data unavailable. The daily book has not been changed.",
    saveRefresh:"Collection saved, but the refreshed report failed. Inspect saved entries before entering anything again.",
    warningSeparate:"No payment gateway was charged. This is an operator-confirmed bookkeeping receipt, not bank reconciliation or professional tax approval."
  },
  ta:{
    title:"மாதாந்த 30 விலைப்பட்டியல்களும் தினசரி காசு/வங்கிக் கணக்கும்",
    note:"30 வரம்பு விலைப்பட்டியல் உருவாக்கத்திற்கே; பணப் பெறுதலுக்கு அல்ல. விலைப்பட்டியல் உருவாக்குவது காசு வரவு அல்ல. உறுதிப்படுத்திய வாடிக்கையாளர் கட்டணம் மட்டும் தினசரி இருப்பில் சேரும்.",
    month:"விலைப்பட்டியல் மாதம்",used:"உருவாக்கிய பட்டியல்",remaining:"மீதமுள்ள இடங்கள்",
    warning:"இந்த மாதம் 28 அல்லது அதிகமான பட்டியல்கள் பயன்படுத்தப்பட்டன",
    invoiced:"பட்டியல் மொத்தம்",received:"பெற்ற தொகை",outstanding:"பெற வேண்டியது",
    invoice:"விலைப்பட்டியல்",customer:"வாடிக்கையாளர்",total:"மொத்தம்",
    paid:"பெற்றது",due:"மீதம்",status:"கட்டண நிலை",
    none:"இந்த மாதம் பட்டியல்கள் இல்லை.",select:"வாடிக்கையாளர் கட்டணத்தைப் பதிவு செய்",
    selected:"தேர்ந்த பட்டியல்",date:"காசு பெற்ற தேதி",account:"பெற்ற கணக்கு",
    cash:"காசு",bank:"வங்கி",amount:"பெற்ற தொகை (LKR)",
    reference:"PR/PV குறிப்பு (விருப்பம்)",
    confirmation:"இந்த வாடிக்கையாளர் உண்மையில் பணம் செலுத்தியதை உறுதிப்படுத்துகிறேன். இதனை முன்பு சாதாரண வரவாகப் பதிவு செய்யவில்லை.",
    submit:"பட்டியல் இணைந்த வரவைச் சேமி",busy:"சேமிக்கிறது…",
    saved:"விலைப்பட்டியலுடன் இணைந்த வரவு ஒருமுறை சேமிக்கப்பட்டது.",
    replay:"முந்தைய வரவு மீண்டும் பெறப்பட்டது; புதிய வரவு சேர்க்கப்படவில்லை.",
    refresh:"நிலுவையைப் புதுப்பி",loading:"விலைப்பட்டியல் நிலுவை ஏற்றப்படுகிறது…",
    invalid:"விலைப்பட்டியல், தேதி, மீதித் தொகை மற்றும் உறுதிப்படுத்தலைச் சரிபார்.",
    failed:"விலைப்பட்டியல் தரவு இல்லை. தினசரி கணக்கு மாறவில்லை.",
    saveRefresh:"வரவு சேமிக்கப்பட்டது; புதுப்பிப்பு தோல்வியடைந்தது. மீண்டும் பதிவு செய்யும் முன் சரிபார்.",
    warningSeparate:"வங்கி வாயில் கட்டணம் வசூலிக்கப்படவில்லை. இது பயனர் உறுதிப்படுத்திய பதிவு; வங்கி ஒப்பாய்வு அல்லது வரி அங்கீகாரம் அல்ல."
  },
  si:{
    title:"මාසික ඉන්වොයිසි 30 හා දෛනික මුදල්/බැංකු පොත",
    note:"ඉන්වොයිසි 30 සීමාව නිකුත් කිරීමට පමණයි. ඉන්වොයිසියක් නිකුත් කිරීම මුදල් ලැබීමක් නොවේ. තහවුරු කළ ලැබීම් පමණක් දිනපතා ශේෂයට එකතු වේ.",
    month:"ඉන්වොයිසි මාසය",used:"නිකුත් කළ ඉන්වොයිසි",
    remaining:"ඉතිරි ඉන්වොයිසි අවසර",warning:"මාසයේ ඉන්වොයිසි 28ක් හෝ වැඩි ප්‍රමාණයක් නිකුත් කර ඇත",
    invoiced:"මුළු ඉන්වොයිසි",received:"ලැබුණු මුදල",outstanding:"ලැබිය යුතු මුදල",
    invoice:"ඉන්වොයිසිය",customer:"පාරිභෝගිකයා",total:"එකතුව",
    paid:"ලැබුණු",due:"ඉතිරි",status:"ගෙවීමේ තත්ත්වය",none:"මෙම මාසයේ ඉන්වොයිසි නැත.",
    select:"පාරිභෝගික ගෙවීම සටහන් කරන්න",selected:"තෝරාගත් ඉන්වොයිසිය",
    date:"මුදල් ලැබුණු දිනය",account:"ලැබුණු ගිණුම",cash:"මුදල්",bank:"බැංකු",
    amount:"ලැබුණු මුදල (LKR)",reference:"PR/PV අංකය (විකල්ප)",
    confirmation:"මෙම මුදල ලැබුණු බව තහවුරු කරමි. මෙය වෙනම මුදල් ලැබීමක් ලෙස කලින් සටහන් කර නැත.",
    submit:"ඉන්වොයිසි ලැබීම සුරකින්න",busy:"සුරකිමින්…",
    saved:"ඉන්වොයිසි ලැබීම එක් වරක් දෛනික පොතට සුරකින ලදී.",
    replay:"පෙර ලැබීම නැවත පිළිගත්තා. අමතර සටහනක් නැත.",
    refresh:"ඉන්වොයිසි ශේෂ නැවත පූරණය",loading:"ඉන්වොයිසි ශේෂ කියවයි…",
    invalid:"ඉන්වොයිසිය, දිනය, ඉතිරිය සහ තහවුරු කිරීම පරීක්ෂා කරන්න.",
    failed:"ඉන්වොයිසි දත්ත නැත. දෛනික පොත වෙනස් වී නැත.",
    saveRefresh:"ලැබීම සුරැකි නමුත් අලුත් වාර්තාව නැත. නැවත සටහනකට පෙර පරීක්ෂා කරන්න.",
    warningSeparate:"බැංකු ගෙවීමක් සිදු කර නැත. මෙය පරිශීලකයා තහවුරු කළ සටහනක්; බදු අනුමැතියක් නොවේ."
  }
} as const;
function todayColombo():string{
  const p=new Intl.DateTimeFormat("en-US",{
    timeZone:"Asia/Colombo",year:"numeric",month:"2-digit",day:"2-digit"
  }).formatToParts(new Date());
  const v=(name:string)=>p.find(x=>x.type===name)?.value??"";
  return v("year")+"-"+v("month")+"-"+v("day");
}
function asCents(s:string):bigint{
  const [a,b]=s.split(".");
  return BigInt(a)*100n+BigInt(b);
}
export default function SavedInvoiceCollectionsPanel({
  businessId,language,openingDate,refreshToken,onSaved
}:Props){
  const t=words[language],today=todayColombo();
  const [month,setMonth]=useState(()=>today.slice(0,7));
  const [data,setData]=useState<InvoiceCashOverview|null>(null);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [requestSeq,setRequestSeq]=useState(0);
  const [selectedId,setSelectedId]=useState("");
  const [date,setDate]=useState(today);
  const [account,setAccount]=useState<"CASH"|"BANK">("CASH");
  const [amount,setAmount]=useState("");
  const [reference,setReference]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  // Network ambiguity: keep the same idempotency key until server acknowledges.
  const [key,setKey]=useState(()=>"invoice-cash-ui-"+crypto.randomUUID());
  useEffect(()=>{
    let active=true;
    setLoading(true);setData(null);setError("");
    void savedDailyBookApi.invoiceCollections(businessId,month)
      .then(v=>{
        if(!active)return;
        if(v.source!=="CANONICAL_LEDGER_ALLOCATIONS"||
           v.cashPostingFromIssuance!==false||
           !Array.isArray(v.invoices))throw new Error("INVOICE_CASH_BAD_RESPONSE");
        setData(v);
      }).catch(err=>{
        if(active)setError(err instanceof DayBookApiError?err.code:t.failed);
      }).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[businessId,month,refreshToken,requestSeq,t.failed]);
  const selected=data?.invoices.find(inv=>inv.invoiceId===selectedId);
  const submit=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    const normalized=normalizeLkr(amount);
    if(saving||!confirmed||!selected||!normalized||
       date<openingDate||date<selected.issuedOn||date>today||
       asCents(normalized)>asCents(selected.remainingLkr)){
      setError(t.invalid);return;
    }
    setSaving(true);setError("");setMessage("");
    try{
      const result=await savedDailyBookApi.recordInvoiceCollection(businessId,{
        invoiceId:selected.invoiceId,occurredOn:date,account,amountLkr:normalized,
        voucherReference:reference.trim()||null,
        idempotencyKey:key,cashConfirmed:true
      });
      setKey("invoice-cash-ui-"+crypto.randomUUID());
      setAmount("");setReference("");setConfirmed(false);setSelectedId("");
      setMessage(result.replayed?t.replay:t.saved);
      setRequestSeq(v=>v+1);
      try{await onSaved(date);}catch{setError(t.saveRefresh);}
    }catch(err){
      // Preserve key+draft because request may have committed before network error.
      setError(err instanceof DayBookApiError?err.code:"INVOICE_CASH_REQUEST_FAILED");
    }finally{setSaving(false);}
  };
  return <section className="invoice-cash-panel">
    <h3>{t.title}</h3>
    <p className="invoice-cash-notice">{t.note}</p>
    <div className="invoice-cash-toolbar">
      <label>{t.month}
        <input type="month" value={month} max={today.slice(0,7)}
          onChange={e=>{if(e.target.value){
            setMonth(e.target.value);setSelectedId("");setConfirmed(false);
          }}}/>
      </label>
      <button type="button" className="secondary-button" disabled={loading||saving}
        onClick={()=>setRequestSeq(v=>v+1)}>{t.refresh}</button>
    </div>
    {loading&&<p role="status">{t.loading}</p>}
    {data&&<>
      <div className="invoice-cash-summary">
        <p><strong>{t.used}:</strong> {data.used} / {data.limit}</p>
        <p><strong>{t.remaining}:</strong> {data.remainingSlots}</p>
        <p><strong>{t.invoiced}:</strong> LKR {data.totalInvoicedLkr}</p>
        <p><strong>{t.received}:</strong> LKR {data.totalCollectedLkr}</p>
        <p><strong>{t.outstanding}:</strong> LKR {data.totalOutstandingLkr}</p>
      </div>
      {data.warningAt28&&<p className="invoice-cash-notice">{t.warning}</p>}
      {data.invoices.length===0?<p>{t.none}</p>:
        <div className="invoice-cash-scroll"><table>
          <thead><tr><th>{t.invoice}</th><th>{t.customer}</th>
            <th>{t.total}</th><th>{t.paid}</th><th>{t.due}</th>
            <th>{t.status}</th><th>{t.select}</th></tr></thead>
          <tbody>{data.invoices.map(inv=><tr key={inv.invoiceId}>
            <td>{inv.invoiceNumber}</td><td>{inv.customerName}</td>
            <td>{inv.totalLkr}</td><td>{inv.paidLkr}</td>
            <td>{inv.remainingLkr}</td><td>{inv.collectionStatus}</td>
            <td><button type="button" className="secondary-button"
              disabled={saving||inv.collectionStatus==="PAID"}
              onClick={()=>{
                setSelectedId(inv.invoiceId);setAmount("");
                setConfirmed(false);setReference("");setDate(today);
              }}>{t.select}</button></td>
          </tr>)}</tbody>
        </table></div>}
      {selected&&<form className="invoice-cash-form" onSubmit={e=>void submit(e)}>
        <h4>{t.selected}: {selected.invoiceNumber} · LKR {selected.remainingLkr}</h4>
        <label>{t.date}<input type="date" value={date} required
          min={selected.issuedOn>openingDate?selected.issuedOn:openingDate}
          max={today}
          onChange={e=>{setDate(e.target.value);setConfirmed(false);}}/></label>
        <label>{t.account}<select value={account} onChange={e=>{
          setAccount(e.target.value as "CASH"|"BANK");setConfirmed(false);
        }}><option value="CASH">{t.cash}</option><option value="BANK">{t.bank}</option></select></label>
        <label>{t.amount}<input required inputMode="decimal"
          placeholder="0.00" value={amount} onChange={e=>{
            setAmount(e.target.value);setConfirmed(false);
          }}/></label>
        <label>{t.reference}<input maxLength={40} value={reference}
          onChange={e=>{setReference(e.target.value);setConfirmed(false);}}/></label>
        <label className="invoice-cash-check"><input type="checkbox"
          checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
          <span>{t.confirmation}</span></label>
        <button type="submit" className="primary-button"
          disabled={saving||!confirmed}>{saving?t.busy:t.submit}</button>
      </form>}
    </>}
    {error&&<p role="alert" className="invoice-cash-error">{error}</p>}
    {message&&<p role="status" className="invoice-cash-success">{message}</p>}
    <p className="invoice-cash-notice">{t.warningSeparate}</p>
  </section>;
}
