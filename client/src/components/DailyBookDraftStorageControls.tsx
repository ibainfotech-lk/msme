import {useState} from "react";
import type {Language} from "../locales";
import {calculateDayBook,type DayBookInputLine} from "../domain/daily-book";

interface Props{
  businessId:string;
  language:Language;
  lines:DayBookInputLine[];
  openingCashLkr:string|null;
  openingBankLkr:string|null;
  validPreview:boolean;
  onLoad:(value:{
    openingCashLkr:string|null;
    openingBankLkr:string|null;
    lines:DayBookInputLine[];
  })=>void;
}
interface SavedDraft{
  draftId:string;version:number;status:"DRAFT";
  sourceLabel:string;reviewNotes:string;
  openingCashLkr:string|null;openingBankLkr:string|null;
  lines:DayBookInputLine[];
  officialLedgerPosted:false;approvedProfitAndLoss:false;
}
const words={
  en:{
    heading:"Save an unposted review draft",
    caution:"Development only. Saving here does NOT add entries to your cashbook or approve a Profit & Loss report.",
    source:"Source label",notes:"Unclear source rows / accountant review notes",
    reason:"Reason for correction",save:"Save draft",load:"Load latest saved draft",
    saving:"Processing...",success:"Draft saved to development database (not posted).",
    loaded:"Draft loaded for editing; still unverified.",
    failed:"Draft could not be saved or loaded. Verify permissions and development flags.",
    none:"No saved draft exists for this business.",
    replaced:"Replace current unsaved preview with the last saved draft?",
  },
  ta:{
    heading:"கணக்கில் சேர்க்காத வரைவைச் சேமி",
    caution:"மேம்பாட்டுச் சோதனை மட்டும். இதைச் சேமிப்பதால் அதிகாரப்பூர்வ பணப்பதிவு அல்லது இலாப–நட்ட அறிக்கை உருவாகாது.",
    source:"ஆதாரத்தின் பெயர்",notes:"தெளிவற்ற பதிவுகள் / கணக்காளர் மீளாய்வுக் குறிப்புகள்",
    reason:"திருத்தத்திற்கான காரணம்",save:"வரைவைச் சேமி",
    load:"கடைசியாகச் சேமித்த வரைவைத் திற",saving:"செயலாக்கப்படுகிறது...",
    success:"மேம்பாட்டுத் தரவுத்தளத்தில் வரைவு சேமிக்கப்பட்டது; கணக்கில் பதிவிடப்படவில்லை.",
    loaded:"மீளாய்வுக்கான வரைவு திறக்கப்பட்டது; இன்னும் சரிபார்க்கப்படவில்லை.",
    failed:"வரைவைச் சேமிக்க / திறக்க முடியவில்லை. அனுமதி மற்றும் சோதனை அமைப்புகளைச் சரிபார்க்கவும்.",
    none:"இந்த வணிகத்திற்குச் சேமிக்கப்பட்ட வரைவு இல்லை.",
    replaced:"தற்போதுள்ள சேமிக்காத முன்னோட்டத்திற்குப் பதிலாகச் சேமிக்கப்பட்ட வரைவைத் திறக்கவா?",
  },
  si:{
    heading:"ගිණුමට නොයැවූ සමාලෝචන කෙටුම්පත",
    caution:"සංවර්ධන පරීක්ෂණයට පමණි. මෙය මුදල් පොතට හෝ අනුමත ලාභ අලාභ වාර්තාවට එක් නොවේ.",
    source:"මූලාශ්‍ර නම",notes:"අපැහැදිලි සටහන් / ගණකාධිකාරී සමාලෝචනය",
    reason:"සංශෝධනයේ හේතුව",save:"කෙටුම්පත සුරකින්න",
    load:"අවසන් කෙටුම්පත ලබාගන්න",saving:"සැකසෙමින්...",
    success:"සංවර්ධන දත්තගබඩාවේ කෙටුම්පත සුරැකිණි; ගිණුමට යවා නැත.",
    loaded:"කෙටුම්පත ලබාගන්නා ලදී; තවම තහවුරු කර නැත.",
    failed:"සුරැකීමට හෝ ලබාගැනීමට නොහැක. අවසර පරීක්ෂා කරන්න.",
    none:"සුරකින ලද කෙටුම්පතක් නැත.",
    replaced:"දැනට ඇති නොසුරැකි සටහන් වෙනුවට පෙර කෙටුම්පත ගන්නද?",
  }
} as const;
async function fetchJson(url:string,init:RequestInit={}):Promise<Record<string,unknown>>{
  const res=await fetch(url,{
    credentials:"include",cache:"no-store",
    ...init
  });
  const raw:unknown=await res.json().catch(()=>null);
  if(!raw||typeof raw!=="object")throw Error("INVALID_DRAFT_RESPONSE");
  const parsed=raw as Record<string,unknown>;
  if(!res.ok||parsed.success!==true)
    throw Error(typeof parsed.code==="string"?parsed.code:"DRAFT_REQUEST_FAILED");
  return parsed;
}
function isValidSnapshot(raw:unknown):raw is SavedDraft {
  if(!raw||typeof raw!=="object")return false;
  const x=raw as Record<string,unknown>;
  if(typeof x.draftId!=="string"||
     !Number.isSafeInteger(x.version)||Number(x.version)<1||
     x.status!=="DRAFT"||x.officialLedgerPosted!==false||
     x.approvedProfitAndLoss!==false||
     typeof x.sourceLabel!=="string"||
     typeof x.reviewNotes!=="string"||
     !Array.isArray(x.lines))return false;
  try{
    calculateDayBook({
      openingCashLkr:x.openingCashLkr as string|null,
      openingBankLkr:x.openingBankLkr as string|null,
      lines:x.lines as DayBookInputLine[]
    });
    return true;
  }catch{return false;}
}
export default function DailyBookDraftStorageControls({
  businessId,language,lines,openingCashLkr,openingBankLkr,
  validPreview,onLoad
}:Props){
  const t=words[language];
  const [sourceLabel,setSourceLabel]=useState("Manual cash/bank review");
  const [notes,setNotes]=useState("");
  const [reason,setReason]=useState("");
  const [key,setKey]=useState(()=>crypto.randomUUID());
  const [draftId,setDraftId]=useState<string|null>(null);
  const [version,setVersion]=useState<number|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const root="/api/daily-book-drafts/businesses/"+encodeURIComponent(businessId);
  const save=async()=>{
    if(busy||!validPreview||!sourceLabel.trim()||
       (draftId!==null&&reason.trim().length<3))return;
    setBusy(true);setError("");setNotice("");
    try{
      const content={sourceLabel:sourceLabel.trim(),openingCashLkr,
        openingBankLkr,lines,reviewNotes:notes};
      const editing=draftId!==null;
      const res=await fetchJson(editing?
        root+"/"+encodeURIComponent(draftId):root,{
        method:editing?"PATCH":"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify(editing?
          {expectedVersion:version,reason:reason.trim(),content}:
          {idempotencyKey:key,content})
      });
      if(!isValidSnapshot(res.draft))throw Error("INVALID_DRAFT_RESPONSE");
      setDraftId(res.draft.draftId);
      setVersion(res.draft.version);
      setReason("");
      if(!editing)setKey(crypto.randomUUID());
      setNotice(t.success);
    }catch(e){setError(e instanceof Error?e.message:t.failed);}
    finally{setBusy(false);}
  };
  const load=async()=>{
    if(busy)return;
    if((lines.length||sourceLabel!=="Manual cash/bank review")&&
       !window.confirm(t.replaced))return;
    setBusy(true);setError("");setNotice("");
    try{
      const response=await fetchJson(root+"/latest");
      if(response.draft===null){setNotice(t.none);return;}
      if(!isValidSnapshot(response.draft))throw Error("INVALID_DRAFT_RESPONSE");
      const d=response.draft;
      onLoad({lines:d.lines,openingCashLkr:d.openingCashLkr,
        openingBankLkr:d.openingBankLkr});
      setSourceLabel(d.sourceLabel);
      setNotes(d.reviewNotes);
      setDraftId(d.draftId);
      setVersion(d.version);
      setReason("");
      setKey(crypto.randomUUID());
      setNotice(t.loaded);
    }catch(e){setError(e instanceof Error?e.message:t.failed);}
    finally{setBusy(false);}
  };
  return <section className="noteto-draft-storage" aria-label={t.heading}>
    <h3>{t.heading}</h3>
    <p className="noteto-daybook-warning">{t.caution}</p>
    <label>{t.source}
      <input maxLength={100} value={sourceLabel}
        onChange={e=>setSourceLabel(e.target.value)}/>
    </label>
    <label>{t.notes}
      <textarea maxLength={2000} rows={3} value={notes}
        onChange={e=>setNotes(e.target.value)}/>
    </label>
    {draftId&&<label>{t.reason}
      <input minLength={3} maxLength={500} value={reason}
        onChange={e=>setReason(e.target.value)}/>
    </label>}
    <div className="noteto-daybook-actions">
      <button type="button" className="primary-button"
        disabled={busy||!validPreview||!sourceLabel.trim()||
          (draftId!==null&&reason.trim().length<3)}
        onClick={()=>void save()}>{busy?t.saving:t.save}</button>
      <button type="button" className="secondary-button"
        disabled={busy} onClick={()=>void load()}>{t.load}</button>
    </div>
    {notice&&<p role="status" className="noteto-daybook-message">{notice}</p>}
    {error&&<p role="alert" className="noteto-daybook-error">{error}</p>}
  </section>;
}
