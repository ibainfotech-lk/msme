import {useState} from "react";
import type {Language} from "../locales";
import {
  type DraftBookReport,type DraftPeriod,type DraftReportGroup
} from "../domain/daily-book-reports";
import "./DraftCashbookReportsPanel.css";

interface Props {
  language:Language;
  report:DraftBookReport;
}
const texts={
  en:{
    heading:"Cashbook & Draft Operating Reports",
    caution:"Not a certified Profit & Loss statement. These are unsaved, unverified cash-basis figures from the preview rows only.",
    day:"Daily",week:"Weekly (Monday start)",month:"Monthly",year:"Yearly",
    period:"Period",received:"External money received",paid:"External money paid",
    movement:"Net cash movement",inTransfer:"Internal transfers",
    operatingIn:"Candidate operating receipts",
    operatingOut:"Candidate operating payments",
    operatingNet:"Draft operating cash surplus / (deficit)",
    pending:"Amount awaiting classification",
    notPnl:"Provisional non-operating amount",
    count:"Entries",reviews:"Entries needing review",
    empty:"No records in this preview period.",
    download:"Export draft report as CSV",
    caution2:"An actual P&L may differ because of inventory, credit sales, loans, owner funds, assets, depreciation, outstanding bills, advances, grants and tax treatment. No official report is generated.",
  },
  ta:{
    heading:"பணப்பதிவு மற்றும் தற்காலிக செயற்பாட்டு அறிக்கைகள்",
    caution:"இது உறுதிப்படுத்தப்பட்ட இலாப–நட்ட அறிக்கை அல்ல. சேமிக்கப்படாத முன்னோட்டப் பதிவுகளின் பண அடிப்படைக் கணக்கு மட்டுமே.",
    day:"தினசரி",week:"வாராந்த (திங்கள் தொடக்கம்)",month:"மாதாந்த",year:"வருடாந்த",
    period:"காலம்",received:"வெளி வரவு",paid:"வெளி செலவு",
    movement:"நிகர பண நகர்வு",inTransfer:"உள்ளக மாற்றங்கள்",
    operatingIn:"வணிக வரவு (தற்காலிகம்)",operatingOut:"வணிக செலவு (தற்காலிகம்)",
    operatingNet:"தற்காலிக வணிக பண உபரி / (பற்றாக்குறை)",
    pending:"வகைப்படுத்தப்படாத தொகை",notPnl:"வணிகச் செயற்பாட்டுக்கு வெளியான தொகை (தற்காலிகம்)",
    count:"பதிவுகள்",reviews:"மீளாய்வு தேவைப்படும் பதிவுகள்",
    empty:"இந்தக் காலத்தில் முன்னோட்டப் பதிவு இல்லை.",
    download:"தற்காலிக அறிக்கை CSV ஆகப் பெறுக",
    caution2:"பங்குச்சரக்கு, கடன் விற்பனை, கடன், மூலதனம், சொத்துகள், தேய்மானம், நிலுவைகள், முன்பணம், மானியங்கள், வரிகள் ஆகியவற்றால் உண்மையான இலாப–நட்டம் மாறுபடலாம். அதிகாரப்பூர்வ அறிக்கை உருவாக்கப்படவில்லை.",
  },
  si:{
    heading:"මුදල් පොත සහ තාවකාලික ව්‍යාපාර වාර්තා",
    caution:"මෙය අනුමත ලාභ අලාභ වාර්තාවක් නොවේ. නොසුරැකූ පෙරදසුන් ගනුදෙනු පමණක් මෙහි ඇතුළත් වේ.",
    day:"දිනපතා",week:"සතිපතා (සඳුදා)",month:"මාසික",year:"වාර්ෂික",
    period:"කාලය",received:"බාහිර ලැබීම්",paid:"බාහිර ගෙවීම්",
    movement:"ශුද්ධ මුදල් වෙනස",inTransfer:"අභ්‍යන්තර මාරු",
    operatingIn:"තාවකාලික ව්‍යාපාර ලැබීම්",
    operatingOut:"තාවකාලික ව්‍යාපාර ගෙවීම්",
    operatingNet:"තාවකාලික ව්‍යාපාර මුදල් අතිරික්තය",
    pending:"වර්ගීකරණය අවශ්‍ය මුදල",
    notPnl:"තාවකාලික ව්‍යාපාර නොවන මුදල",
    count:"සටහන්",reviews:"සමාලෝචනය අවශ්‍ය",
    empty:"මෙම කාලයට සටහන් නොමැත.",
    download:"තාවකාලික වාර්තාව CSV ලෙස ලබාගන්න",
    caution2:"තොග, ණය විකුණුම්, ණය, ප්‍රාග්ධනය, වත්කම්, ක්ෂයවීම්, ගෙවිය යුතු මුදල්, අත්තිකාරම් සහ බදු හේතුවෙන් සැබෑ ලාභ අලාභ වෙනස් විය හැක.",
  },
} as const;
const periods:DraftPeriod[]=["DAILY","WEEKLY","MONTHLY","YEARLY"];
function csvCell(s:string):string {
  // Protect spreadsheet viewers even though report labels are currently
  // validated period strings and exact money amounts.
  const text=/^[\s]*[=+@]/.test(s)?"'"+s:s;
  return '"'+text.replace(/"/g,'""')+'"';
}
function exportDraftReport(
  rows:DraftReportGroup[],period:DraftPeriod,
):void {
  const names=[
    "period","external_received_lkr","external_paid_lkr",
    "net_external_movement_lkr","cash_received_lkr","cash_paid_lkr",
    "bank_received_lkr","bank_paid_lkr","internal_transfers_lkr",
    "candidate_operating_receipts_lkr","candidate_operating_payments_lkr",
    "draft_operating_cash_surplus_lkr","pending_classification_lkr",
    "provisional_non_operating_lkr","entries","pending_review_entries",
    "certified_pnl"
  ];
  const values=rows.map(x=>[
    x.periodKey,x.externalReceivedLkr,x.externalPaidLkr,
    x.netExternalMovementLkr,x.cashReceivedLkr,x.cashPaidLkr,
    x.bankReceivedLkr,x.bankPaidLkr,x.internalTransferLkr,
    x.candidateOperatingIncomeLkr,x.candidateOperatingExpenseLkr,
    x.candidateOperatingSurplusLkr,x.needsClassificationLkr,
    x.provisionalNonOperatingLkr,String(x.count),
    String(x.pendingReviewCount),"NO"
  ]);
  const csv=[
    "# DRAFT / UNVERIFIED / NOT A P&L STATEMENT",
    names.map(csvCell).join(","),
    ...values.map(values=>values.map(csvCell).join(","))
  ].join("\r\n");
  const blob=new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  const el=document.createElement("a");
  el.href=url;el.download="noteto-draft-"+period.toLowerCase()+"-cashbook.csv";
  document.body.appendChild(el);el.click();el.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function DraftCashbookReportsPanel({language,report}:Props){
  const t=texts[language];
  const [period,setPeriod]=useState<DraftPeriod>("DAILY");
  const items=period==="DAILY"?report.daily:
    period==="WEEKLY"?report.weekly:
    period==="MONTHLY"?report.monthly:report.yearly;
  return <section className="noteto-draft-report" aria-label={t.heading}>
    <h3>{t.heading}</h3>
    <p className="noteto-draft-warning">{t.caution}</p>
    <div className="noteto-draft-periods" role="group" aria-label={t.period}>
      {periods.map(p=><button type="button" key={p}
        className={period===p?"selected":""}
        aria-pressed={period===p} onClick={()=>setPeriod(p)}>
        {p==="DAILY"?t.day:p==="WEEKLY"?t.week:p==="MONTHLY"?t.month:t.year}
      </button>)}
    </div>
    <div className="noteto-draft-scroll">
      <table>
        <thead><tr>
          <th>{t.period}</th><th>{t.received}</th><th>{t.paid}</th>
          <th>{t.movement}</th><th>{t.inTransfer}</th>
          <th>{t.operatingIn}</th><th>{t.operatingOut}</th>
          <th>{t.operatingNet}</th><th>{t.pending}</th>
          <th>{t.notPnl}</th><th>{t.count}</th><th>{t.reviews}</th>
        </tr></thead>
        <tbody>
          {items.length===0?<tr><td colSpan={12}>{t.empty}</td></tr>:
            items.map(item=><tr key={item.periodKey}>
              <th>{item.periodKey}</th>
              <td>{item.externalReceivedLkr}</td>
              <td>{item.externalPaidLkr}</td>
              <td>{item.netExternalMovementLkr}</td>
              <td>{item.internalTransferLkr}</td>
              <td>{item.candidateOperatingIncomeLkr}</td>
              <td>{item.candidateOperatingExpenseLkr}</td>
              <td>{item.candidateOperatingSurplusLkr}</td>
              <td>{item.needsClassificationLkr}</td>
              <td>{item.provisionalNonOperatingLkr}</td>
              <td>{item.count}</td><td>{item.pendingReviewCount}</td>
            </tr>)}
        </tbody>
        <tfoot><tr>
          <th>{t.period} — ALL</th>
          <td>{report.grandTotal.externalReceivedLkr}</td>
          <td>{report.grandTotal.externalPaidLkr}</td>
          <td>{report.grandTotal.netExternalMovementLkr}</td>
          <td>{report.grandTotal.internalTransferLkr}</td>
          <td>{report.grandTotal.candidateOperatingIncomeLkr}</td>
          <td>{report.grandTotal.candidateOperatingExpenseLkr}</td>
          <td>{report.grandTotal.candidateOperatingSurplusLkr}</td>
          <td>{report.grandTotal.needsClassificationLkr}</td>
          <td>{report.grandTotal.provisionalNonOperatingLkr}</td>
          <td>{report.grandTotal.count}</td>
          <td>{report.grandTotal.pendingReviewCount}</td>
        </tr></tfoot>
      </table>
    </div>
    <button type="button" className="secondary-button"
      onClick={()=>exportDraftReport(items,period)}>{t.download}</button>
    <p className="noteto-draft-warning">{t.caution2}</p>
  </section>;
}
