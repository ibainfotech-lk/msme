import assert from "node:assert/strict";
import {test} from "node:test";
import {reviewAnnualPrepaidMonthlyDues, type AnnualDueReviewRecord} from "../src/modules/subscriptions/annual-prepaid-arrears-review.policy";
function records(): AnnualDueReviewRecord[] {
  return Array.from({length:12}, (_,i) => ({
    billingMonth: `2027-${String(i+1).padStart(2,"0")}-01`,
    status:"VOID" as const, chargeLkr:"0.00", waivedLkr:"0.00", allocatedLkr:"0.00"
  }));
}
test("explicit zero-charge monthly records never authorize charging or activation",()=>{
  const r=reviewAnnualPrepaidMonthlyDues("2027-01-01",records());
  assert.equal(r.reviewPassed,true);
  assert.equal(r.coveredMonths.length,12);
  assert.equal(r.monthlyChargeAuthorized,false);
  assert.equal(r.activationAuthorized,false);
  assert.equal(r.paymentActionAllowed,false);
});
test("missing, duplicate and charged prepaid months fail closed",()=>{
  const a=records();
  assert.equal(reviewAnnualPrepaidMonthlyDues("2027-01-01",a.slice(1)).code,"MISSING_BILLING_HISTORY");
  assert.equal(reviewAnnualPrepaidMonthlyDues("2027-01-01",[...a,a[0]]).code,"DUPLICATE_BILLING_MONTH");
  assert.equal(reviewAnnualPrepaidMonthlyDues("2027-01-01",a.map((r,i)=>i===4?{...r,status:"OPEN",chargeLkr:"499.00"}:r)).code,"MONTHLY_CHARGE_DURING_PREPAID_COVERAGE");
});
test("prepaid month cannot silently accept an existing monthly payment allocation",()=>{
  const a=records();
  a[0]={...a[0],allocatedLkr:"499.00"};
  assert.equal(reviewAnnualPrepaidMonthlyDues("2027-01-01",a).code,"UNRECONCILED_MONTHLY_PAYMENT");
});
test("mid-month starts are blocked pending explicit partial-month policy",()=>{
  assert.equal(reviewAnnualPrepaidMonthlyDues("2027-01-15",records()).code,"PARTIAL_MONTH_POLICY_REQUIRED");
});
test("invalid money, status, and date fail closed",()=>{
  const a=records();
  a[0]={...a[0],chargeLkr:"-1.00"};
  assert.equal(reviewAnnualPrepaidMonthlyDues("2027-01-01",a).code,"INVALID_DUE_RECORD");
  assert.equal(reviewAnnualPrepaidMonthlyDues("2027-02-29",records()).code,"INVALID_ANNUAL_WINDOW");
});
