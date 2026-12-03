import assert from "node:assert/strict";
import {test} from "node:test";
import {calculateDraftBookReports} from "../../client/src/domain/daily-book-reports";
import {
  type DayBookInput,type DayBookInputLine,DayBookPreviewError,
  calculateDayBook
} from "../../client/src/domain/daily-book";
function line(
  id:string,date:string,
  op:DayBookInputLine["operation"],value:string,
  treatment:DayBookInputLine["treatment"]="REVIEW_REQUIRED",
  reference=""
):DayBookInputLine {
  return {id,occurredOn:date,operation:op,amountLkr:value,
    details:"Unverified synthetic example",voucherRef:reference,treatment};
}
const day="2026-12-01";
/**
 * The numeric cross-check structure is drawn from the scan, but all row
 * descriptions remain unverified. These tests never create customer data.
 */
function reviewedExample():DayBookInput {
  return {
    openingCashLkr:"15000.00",openingBankLkr:"8000.00",
    lines:[
      line("a",day,"CASH_TO_BANK","15000.00","NON_PNL_PROVISIONAL"),
      line("b",day,"BANK_TO_CASH","5000.00","NON_PNL_PROVISIONAL"),
      line("c",day,"CASH_RECEIPT","3200.00","REVIEW_REQUIRED","PR001"),
      line("d",day,"CASH_PAYMENT","6000.00","REVIEW_REQUIRED","PV001"),
      line("e",day,"CASH_RECEIPT","5000.00","REVIEW_REQUIRED","PR002"),
      line("f",day,"BANK_PAYMENT","5000.00","REVIEW_REQUIRED","PV002"),
      line("g",day,"CASH_RECEIPT","8000.00","REVIEW_REQUIRED","PR003"),
      line("h",day,"CASH_PAYMENT","5500.00","REVIEW_REQUIRED","PV003"),
      line("i",day,"CASH_PAYMENT","5000.00","REVIEW_REQUIRED","PV004"),
      line("j",day,"CASH_RECEIPT","5000.00","REVIEW_REQUIRED","PR004"),
    ]
  };
}
test("reconstructed 01 Dec 2026 reconciles cash 9700 and bank 13000, not profit",()=>{
  const input=reviewedExample();
  const book=calculateDayBook(input);
  assert.equal(book.totals.closingCashLkr,"9700.00");
  assert.equal(book.totals.closingBankLkr,"13000.00");
  const report=calculateDraftBookReports(input);
  assert.equal(report.daily.length,1);
  const row=report.daily[0];
  assert.equal(row.periodKey,"2026-12-01");
  assert.equal(row.cashReceivedLkr,"26200.00");
  assert.equal(row.cashPaidLkr,"31500.00");
  assert.equal(row.bankReceivedLkr,"15000.00");
  assert.equal(row.bankPaidLkr,"10000.00");
  assert.equal(row.externalReceivedLkr,"21200.00");
  assert.equal(row.externalPaidLkr,"21500.00");
  assert.equal(row.netExternalMovementLkr,"-300.00");
  assert.equal(row.internalTransferLkr,"20000.00");
  assert.equal(row.pendingReviewCount,8);
  assert.equal(row.needsClassificationLkr,"42700.00");
  assert.equal(row.candidateOperatingSurplusLkr,"0.00");
  assert.equal(row.pnlStatementReady,false);
  assert.equal(report.reportStatus,"DRAFT_INCOMPLETE");
});
test("candidate operating surplus is not a certified profit or loss",()=>{
  const value:DayBookInput={
    openingCashLkr:null,openingBankLkr:null,
    lines:[
      line("one",day,"CASH_RECEIPT","4000.00","OPERATING_CANDIDATE"),
      line("two",day,"BANK_PAYMENT","3200.00","OPERATING_CANDIDATE"),
      line("three",day,"BANK_RECEIPT","9000.00","NON_PNL_PROVISIONAL"),
      line("four",day,"CASH_PAYMENT","1000.00","REVIEW_REQUIRED"),
    ],
  };
  const report=calculateDraftBookReports(value);
  assert.equal(report.grandTotal.externalReceivedLkr,"13000.00");
  assert.equal(report.grandTotal.candidateOperatingIncomeLkr,"4000.00");
  assert.equal(report.grandTotal.candidateOperatingExpenseLkr,"3200.00");
  assert.equal(report.grandTotal.candidateOperatingSurplusLkr,"800.00");
  assert.equal(report.grandTotal.provisionalNonOperatingLkr,"9000.00");
  assert.equal(report.grandTotal.needsClassificationLkr,"1000.00");
  assert.equal(report.profitAndLossStatementGenerated,false);
  assert.equal(report.taxCalculated,false);
  assert.equal(report.sourceDataVerified,false);
});
test("daily weekly monthly yearly rollups stay calendar correct across year boundary",()=>{
  const value:DayBookInput={
    openingCashLkr:null,openingBankLkr:null,
    lines:[
      line("a","2026-12-31","CASH_RECEIPT","100.10","OPERATING_CANDIDATE"),
      line("b","2027-01-01","CASH_PAYMENT","20.20","OPERATING_CANDIDATE"),
      line("c","2027-01-04","BANK_RECEIPT","30.30","REVIEW_REQUIRED"),
    ],
  };
  const r=calculateDraftBookReports(value);
  assert.deepEqual(r.daily.map(x=>x.periodKey),["2026-12-31","2027-01-01","2027-01-04"]);
  assert.deepEqual(r.weekly.map(x=>x.periodKey),["2026-12-28","2027-01-04"]);
  assert.deepEqual(r.monthly.map(x=>x.periodKey),["2026-12","2027-01"]);
  assert.deepEqual(r.yearly.map(x=>x.periodKey),["2026","2027"]);
  assert.equal(r.weekly[0].netExternalMovementLkr,"79.90");
  assert.equal(r.weekly[1].netExternalMovementLkr,"30.30");
  assert.equal(r.grandTotal.netExternalMovementLkr,"110.20");
});
test("separate transfers count in cash and bank columns but never external income",()=>{
  const input:DayBookInput={
    openingCashLkr:"100.00",openingBankLkr:"100.00",
    lines:[
      line("a",day,"CASH_TO_BANK","40.00","NON_PNL_PROVISIONAL"),
      line("b",day,"BANK_TO_CASH","10.00","NON_PNL_PROVISIONAL"),
    ],
  };
  const r=calculateDraftBookReports(input);
  assert.equal(r.grandTotal.cashReceivedLkr,"10.00");
  assert.equal(r.grandTotal.cashPaidLkr,"40.00");
  assert.equal(r.grandTotal.bankReceivedLkr,"40.00");
  assert.equal(r.grandTotal.bankPaidLkr,"10.00");
  assert.equal(r.grandTotal.internalTransferLkr,"50.00");
  assert.equal(r.grandTotal.externalReceivedLkr,"0.00");
  assert.equal(r.grandTotal.externalPaidLkr,"0.00");
  assert.equal(r.grandTotal.candidateOperatingSurplusLkr,"0.00");
});
test("unverified opening amounts do not masquerade as a period closing balance",()=>{
  const r=calculateDraftBookReports({openingCashLkr:null,
    openingBankLkr:null,lines:[line("a",day,"BANK_RECEIPT","100.00")]});
  assert.equal(r.noPeriodOpeningBalanceClaims,true);
  assert.equal(r.daily[0].pnlStatementReady,false);
  assert.equal(Object.hasOwn(r.daily[0],"closingCashLkr"),false);
  assert.equal(Object.hasOwn(r.daily[0],"closingBankLkr"),false);
});
test("synthetic source entries that lack currency-valid values fail before reports",()=>{
  assert.throws(()=>calculateDraftBookReports({
    openingCashLkr:"0.00",openingBankLkr:"0.00",
    lines:[line("a",day,"BANK_RECEIPT","12.345")]
  }),err=>err instanceof DayBookPreviewError&&
    err.code==="INVALID_DAYBOOK_AMOUNT");
});
test("empty preview is explicitly draft with no ready P&L",()=>{
  const r=calculateDraftBookReports({openingCashLkr:null,
    openingBankLkr:null,lines:[]});
  assert.equal(r.daily.length,0);
  assert.equal(r.weekly.length,0);
  assert.equal(r.monthly.length,0);
  assert.equal(r.yearly.length,0);
  assert.equal(r.grandTotal.externalReceivedLkr,"0.00");
  assert.equal(r.reportStatus,"DRAFT_INCOMPLETE");
  assert.equal(r.profitAndLossStatementGenerated,false);
});
