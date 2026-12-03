import assert from "node:assert/strict";
import {test} from "node:test";
import {
  buildCashBasisManagementReport,
  recommendedTreatment,
  type ClassifiedDayBookLine,
  type AccountingCode,
} from "../../client/src/domain/daily-book-reports";
import {DayBookPreviewError} from "../../client/src/domain/daily-book";

let id=0;
function make(
  day:string,amountLkr:string,
  operation:ClassifiedDayBookLine["operation"],
  reportCode:AccountingCode,
  confirmed=true
):ClassifiedDayBookLine{
  return {
    id:"preview-"+(++id),
    occurredOn:day,details:"Synthetic reviewed example",
    voucherRef:"",operation,amountLkr,
    reportCode,classificationConfirmed:confirmed,
    treatment:operation.includes("_TO_")?"NON_PNL_PROVISIONAL":
      recommendedTreatment(reportCode),
  };
}
function report(lines:ClassifiedDayBookLine[],period:"DAILY"|"WEEKLY"|"MONTHLY"|"YEARLY"="DAILY",key="2026-12-01"){
  return buildCashBasisManagementReport({
    lines,period,periodKey:key,today:"2026-12-03",
  });
}
function reviewError(){
  return (err:unknown)=>{
    assert.ok(err instanceof DayBookPreviewError);
    assert.equal(err.code,"DAYBOOK_REPORT_REVIEW_REQUIRED");
    return true;
  };
}
test("reviewed sales and operating cash expenses contribute to DRAFT management net",()=>{
  const r=report([
    make("2026-12-01","3200.00","CASH_RECEIPT","SALES_INCOME"),
    make("2026-12-01","500.00","BANK_RECEIPT","SERVICE_INCOME"),
    make("2026-12-01","1200.00","CASH_PAYMENT","WAGES_EXPENSE"),
    make("2026-12-01","300.00","BANK_PAYMENT","UTILITIES_EXPENSE"),
  ]);
  assert.equal(r.operatingIncomeIncludedLkr,"3700.00");
  assert.equal(r.operatingExpenseIncludedLkr,"1500.00");
  assert.equal(r.managementNetCandidateLkr,"2200.00");
  assert.equal(r.externalReceiptsLkr,"3700.00");
  assert.equal(r.externalPaymentsLkr,"1500.00");
  assert.equal(r.unresolvedEntryCount,0);
  assert.equal(r.isCompleteForManagementCashBasis,true);
  assert.equal(r.status,"MANAGEMENT_CASH_BASIS_DRAFT");
  assert.equal(r.isStatutoryProfitAndLoss,false);
});
test("transfers affect both cash and bank, never P&L or external flows",()=>{
  const l=make("2026-12-01","15000.00","CASH_TO_BANK","TRANSFER",false);
  const r=report([l]);
  assert.equal(r.cashPaidLkr,"15000.00");
  assert.equal(r.bankReceivedLkr,"15000.00");
  assert.equal(r.transfersLkr,"15000.00");
  assert.equal(r.externalReceiptsLkr,"0.00");
  assert.equal(r.externalPaymentsLkr,"0.00");
  assert.equal(r.managementNetCandidateLkr,"0.00");
  assert.equal(r.unresolvedEntryCount,0);
});
test("loan and owner capital are excluded even when reviewed",()=>{
  const r=report([
    make("2026-12-01","10000.00","BANK_RECEIPT","LOAN_RECEIPT"),
    make("2026-12-01","3000.00","CASH_RECEIPT","OWNER_CAPITAL"),
    make("2026-12-01","1000.00","BANK_PAYMENT","LOAN_PRINCIPAL_REPAYMENT"),
    make("2026-12-01","700.00","CASH_PAYMENT","OWNER_DRAWING"),
  ]);
  assert.equal(r.externalReceiptsLkr,"13000.00");
  assert.equal(r.externalPaymentsLkr,"1700.00");
  assert.equal(r.operatingIncomeIncludedLkr,"0.00");
  assert.equal(r.operatingExpenseIncludedLkr,"0.00");
  assert.equal(r.nonPnlMovementsLkr,"14700.00");
  assert.equal(r.isCompleteForManagementCashBasis,true);
});
test("machine acquisition is not automatically expensed",()=>{
  const r=report([make("2026-12-01","25000.00","CASH_PAYMENT","ASSET_PURCHASE")]);
  assert.equal(r.externalPaymentsLkr,"25000.00");
  assert.equal(r.operatingExpenseIncludedLkr,"0.00");
  assert.equal(r.nonPnlMovementsLkr,"25000.00");
});
test("grants remain unresolved even when operator selects GRANT_NEEDS_REVIEW",()=>{
  const r=report([make("2026-12-01","20000.00","BANK_RECEIPT","GRANT_NEEDS_REVIEW")]);
  assert.equal(r.operatingIncomeIncludedLkr,"0.00");
  assert.equal(r.unresolvedMovementsLkr,"20000.00");
  assert.equal(r.unresolvedEntryCount,1);
  assert.equal(r.status,"REVIEW_REQUIRED");
});
test("unreviewed operating and unreviewed non-P&L entries cannot create complete P&L",()=>{
  const r=report([
    make("2026-12-01","900.00","CASH_RECEIPT","SALES_INCOME",false),
    make("2026-12-01","100.00","BANK_PAYMENT","ASSET_PURCHASE",false),
    make("2026-12-01","500.00","CASH_PAYMENT","UNCLASSIFIED",false),
  ]);
  assert.equal(r.operatingIncomeIncludedLkr,"0.00");
  assert.equal(r.operatingExpenseIncludedLkr,"0.00");
  assert.equal(r.unresolvedMovementsLkr,"1500.00");
  assert.equal(r.unresolvedEntryCount,3);
  assert.equal(r.isCompleteForManagementCashBasis,false);
});
test("salary voucher with an advance remains review pending, not a guessed net expense",()=>{
  const r=report([
    make("2026-12-01","5000.00","CASH_PAYMENT","STAFF_ADVANCE_PAYMENT"),
    make("2026-12-01","25000.00","BANK_PAYMENT","UNCLASSIFIED",false),
  ]);
  assert.equal(r.operatingExpenseIncludedLkr,"0.00");
  assert.equal(r.nonPnlMovementsLkr,"5000.00");
  assert.equal(r.unresolvedMovementsLkr,"25000.00");
  assert.equal(r.status,"REVIEW_REQUIRED");
});
test("wrong classification direction fails closed",()=>{
  assert.throws(
    ()=>report([make("2026-12-01","500.00","BANK_PAYMENT","SALES_INCOME")]),
    reviewError()
  );
  assert.throws(
    ()=>report([make("2026-12-01","500.00","BANK_RECEIPT","WAGES_EXPENSE")]),
    reviewError()
  );
});
test("contradictory treatment/transfer classification fails closed",()=>{
  const line=make("2026-12-01","500.00","CASH_TO_BANK","SALES_INCOME");
  assert.throws(()=>report([line]),reviewError());
  const other={...make("2026-12-01","400.00","CASH_PAYMENT","ASSET_PURCHASE"),
    treatment:"OPERATING_CANDIDATE" as const};
  assert.throws(()=>report([other]),reviewError());
});
test("daily/weekly/monthly/yearly boundaries follow Colombo calendar date labels",()=>{
  const items=[
    make("2026-11-30","100.00","CASH_RECEIPT","SALES_INCOME"),
    make("2026-12-01","200.00","BANK_RECEIPT","SALES_INCOME"),
    make("2026-12-02","300.00","CASH_PAYMENT","RENT_EXPENSE"),
  ];
  assert.equal(report(items,"DAILY","2026-12-01").managementNetCandidateLkr,"200.00");
  assert.equal(report(items,"WEEKLY","2026-11-30").managementNetCandidateLkr,"0.00");
  assert.equal(report(items,"MONTHLY","2026-12").managementNetCandidateLkr,"-100.00");
  assert.equal(report(items,"YEARLY","2026").managementNetCandidateLkr,"0.00");
  assert.equal(report(items,"YEARLY","2026").breakdown.length,12);
  assert.equal(report(items,"MONTHLY","2026-12").breakdown.length,31);
  assert.equal(report(items,"WEEKLY","2026-11-30").breakdown.length,7);
});
test("invalid weekly starts, future report dates and invalid month fail closed",()=>{
  assert.throws(()=>report([],"WEEKLY","2026-12-01"),reviewError());
  assert.throws(()=>report([],"MONTHLY","2027-01"),reviewError());
  assert.throws(()=>report([],"MONTHLY","2026-13"),reviewError());
  assert.throws(()=>report([],"DAILY","2026-12-04"),reviewError());
});
test("exact decimal fractions never use floating-point accounting",()=>{
  const r=report([
    make("2026-12-01","0.10","CASH_RECEIPT","SALES_INCOME"),
    make("2026-12-01","0.20","CASH_RECEIPT","SALES_INCOME"),
    make("2026-12-01","0.05","CASH_PAYMENT","RENT_EXPENSE"),
  ]);
  assert.equal(r.operatingIncomeIncludedLkr,"0.30");
  assert.equal(r.managementNetCandidateLkr,"0.25");
});
test("a complete report is still not statutory P&L, tax, bank reconciliation or persisted",()=>{
  const r=report([make("2026-12-01","1000.00","CASH_RECEIPT","SERVICE_INCOME")]);
  assert.equal(r.isCompleteForManagementCashBasis,true);
  assert.equal(r.isStatutoryProfitAndLoss,false);
  assert.equal(r.isTaxCalculation,false);
  assert.equal(r.isBankReconciled,false);
  assert.equal(r.persisted,false);
  assert.equal(r.reportBasis,"CASH_BASIS_MANAGEMENT_PREVIEW");
});
