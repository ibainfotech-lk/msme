import assert from "node:assert/strict";
import {test} from "node:test";
import {
  persistedReportRange,summarizePersistedPeriod
} from "../../client/src/domain/saved-daybook-periods";
import type {DailyReport,DaySummary} from "../../client/src/domain/saved-daybook-api";

const old="2026-12-01",today="2026-12-04";
test("weeks use Colombo calendar date with Monday-Sunday boundary and opening clamp",()=>{
  const p=persistedReportRange({
    period:"WEEKLY",anchor:"2026-12-03",openingDate:old,today
  });
  assert.deepEqual(p,{
    period:"WEEKLY",requestedFrom:"2026-11-30",
    requestedThrough:"2026-12-06",from:"2026-12-01",through:"2026-12-04",
    clippedAtOpening:true,clippedAtToday:true
  });
});
test("month and year do not silently include pre-opening or future dates",()=>{
  const month=persistedReportRange({
    period:"MONTHLY",anchor:"2026-12-04",openingDate:old,today
  });
  assert.equal(month.from,"2026-12-01");
  assert.equal(month.through,"2026-12-04");
  assert.equal(month.requestedThrough,"2026-12-31");
  assert.equal(month.clippedAtOpening,false);
  assert.equal(month.clippedAtToday,true);
  const year=persistedReportRange({
    period:"YEARLY",anchor:"2026-12-02",openingDate:old,today
  });
  assert.equal(year.requestedFrom,"2026-01-01");
  assert.equal(year.from,"2026-12-01");
  assert.equal(year.through,"2026-12-04");
  assert.equal(year.clippedAtOpening,true);
  assert.throws(()=>persistedReportRange({
    period:"DAILY",anchor:"2026-11-30",openingDate:old,today
  }),/PERIOD_OUT_OF_BOUNDS/);
  assert.throws(()=>persistedReportRange({
    period:"DAILY",anchor:"2026-12-05",openingDate:old,today
  }),/PERIOD_OUT_OF_BOUNDS/);
});
test("February leap-year and year boundary are correct",()=>{
  const p=persistedReportRange({
    period:"MONTHLY",anchor:"2028-02-20",
    openingDate:"2027-01-01",today:"2028-12-04"
  });
  assert.equal(p.requestedThrough,"2028-02-29");
  const w=persistedReportRange({
    period:"WEEKLY",anchor:"2026-01-01",
    openingDate:"2025-01-01",today:"2026-01-06"
  });
  assert.equal(w.from,"2025-12-29");
  assert.equal(w.through,"2026-01-04");
  assert.throws(()=>persistedReportRange({
    period:"MONTHLY",anchor:"2026-02-30",openingDate:old,today
  }),/PERIOD_BAD_DATE/);
});
function day(input:Partial<DaySummary>&{date:string}):DaySummary{
  return {
    cashOpeningLkr:"0.00",cashReceivedLkr:"0.00",cashPaidLkr:"0.00",
    cashClosingLkr:"0.00",
    bankOpeningLkr:"0.00",bankReceivedLkr:"0.00",
    bankPaidLkr:"0.00",bankClosingLkr:"0.00",
    transferLkr:"0.00",unreviewedCount:0,...input
  };
}
function report(days:DaySummary[],other:Partial<DailyReport>={}):DailyReport{
  return {
    openingDate:old,days,includedOperatingReceiptsLkr:"2000.00",
    includedOperatingPaymentsLkr:"900.00",
    draftManagementNetLkr:"1100.00",
    incompleteEntryCount:1,
    isStatutoryProfitAndLoss:false,isBankReconciled:false,taxCalculated:false,
    persistedTransactions:true,...other,
  };
}
test("multi-day cash/bank rollup excludes both internal-transfer legs from external totals and operating net",()=>{
  const dates=[
    day({date:"2026-12-01",
      cashOpeningLkr:"15000.00",cashReceivedLkr:"2000.00",
      cashPaidLkr:"2000.00",cashClosingLkr:"15000.00",
      bankOpeningLkr:"8000.00",bankReceivedLkr:"1500.00",
      bankClosingLkr:"9500.00",transferLkr:"1500.00",unreviewedCount:1}),
    day({date:"2026-12-03",
      cashOpeningLkr:"15000.00",cashReceivedLkr:"200.00",
      cashClosingLkr:"15200.00",
      bankOpeningLkr:"9500.00",bankPaidLkr:"600.00",
      bankClosingLkr:"8900.00",transferLkr:"200.00"}),
  ];
  const range=persistedReportRange({
    period:"WEEKLY",anchor:"2026-12-03",openingDate:old,today
  });
  const totals=summarizePersistedPeriod(range,report(dates));
  assert.equal(totals.cashOpeningLkr,"15000.00");
  assert.equal(totals.cashReceivedLkr,"2200.00");
  assert.equal(totals.cashPaidLkr,"2000.00");
  assert.equal(totals.cashClosingLkr,"15200.00");
  assert.equal(totals.bankOpeningLkr,"8000.00");
  assert.equal(totals.bankReceivedLkr,"1500.00");
  assert.equal(totals.bankPaidLkr,"600.00");
  assert.equal(totals.bankClosingLkr,"8900.00");
  assert.equal(totals.internalTransferLkr,"1700.00");
  assert.equal(totals.externalReceiptsLkr,"2000.00");
  assert.equal(totals.externalPaymentsLkr,"900.00");
  assert.equal(totals.partialManagementNetLkr,"1100.00");
  assert.equal(totals.incompleteEntryCount,1);
  assert.equal(totals.status,"REVIEW_REQUIRED");
  assert.equal(totals.statutorilyApproved,false);
  assert.deepEqual(totals.entryDates,["2026-12-01","2026-12-03"]);
});
test("period with no movements keeps opening and closing identical and remains draft",()=>{
  const range=persistedReportRange({
    period:"DAILY",anchor:"2026-12-04",openingDate:old,today
  });
  const totals=summarizePersistedPeriod(range,report([
    day({date:"2026-12-04",
      cashOpeningLkr:"9700.00",cashClosingLkr:"9700.00",
      bankOpeningLkr:"13000.00",bankClosingLkr:"13000.00"})
  ],{includedOperatingReceiptsLkr:"0.00",
    includedOperatingPaymentsLkr:"0.00",
    draftManagementNetLkr:"0.00",incompleteEntryCount:0}));
  assert.equal(totals.externalReceiptsLkr,"0.00");
  assert.equal(totals.cashClosingLkr,"9700.00");
  assert.equal(totals.bankClosingLkr,"13000.00");
  assert.equal(totals.status,"OPERATOR_CLASSIFIED_DRAFT");
  assert.equal(totals.statutorilyApproved,false);
});
test("missing or mismatched canonical movement cannot be silently reported",()=>{
  const range=persistedReportRange({
    period:"DAILY",anchor:"2026-12-01",openingDate:old,today
  });
  const base=day({date:"2026-12-01",cashOpeningLkr:"10.00",
    cashClosingLkr:"11.00"});
  assert.throws(()=>summarizePersistedPeriod(range,report([base])),
    /PERIOD_BALANCE_MISMATCH/);
  assert.throws(()=>summarizePersistedPeriod(range,report([])),
    /PERIOD_INVALID_SOURCE/);
  assert.throws(()=>summarizePersistedPeriod(range,report([
    day({date:"2026-12-05"})
  ])),/PERIOD_INVALID_SOURCE/);
  assert.throws(()=>summarizePersistedPeriod(range,report([
    day({date:"2026-12-01",cashReceivedLkr:"0.00",
      cashPaidLkr:"3.00",cashClosingLkr:"-3.00",
      bankReceivedLkr:"0.00",bankPaidLkr:"0.00",
      bankClosingLkr:"0.00",transferLkr:"4.00"})
  ])),/PERIOD_BROKEN_TRANSFER/);
});
