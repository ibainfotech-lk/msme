import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {
  annualSriLankaServiceWindow,assessAnnualActivationPreflight,
  type AnnualActivationPreflightInput
} from "../src/modules/subscriptions/annual-activation-preflight.policy";

const originalNodeEnv=process.env.NODE_ENV;
const originalFlag=process.env.NOTETO_ANNUAL_ACTIVATION_PREFLIGHT_ENABLED;
before(()=>{
  process.env.NODE_ENV="development";
  process.env.NOTETO_ANNUAL_ACTIVATION_PREFLIGHT_ENABLED="true";
});
after(()=>{
  if(originalNodeEnv===undefined)delete process.env.NODE_ENV;
  else process.env.NODE_ENV=originalNodeEnv;
  if(originalFlag===undefined)
    delete process.env.NOTETO_ANNUAL_ACTIVATION_PREFLIGHT_ENABLED;
  else process.env.NOTETO_ANNUAL_ACTIVATION_PREFLIGHT_ENABLED=originalFlag;
});

function candidate():AnnualActivationPreflightInput{
  return {
    sourcePlan:{
      code:"NOTETO_MONTHLY",name:"Noteto Package 1.0",
      priceLkr:"499.00",billingInterval:"MONTHLY",
      invoiceLimit:30,trialDays:0,isActive:true
    },
    businessId:"business_a",
    existingSubscriptionId:null,
    outstandingPaymentAttempts:1,
    trialReservationExists:false,
    promotionReservationExists:false,
    checkout:{
      id:"order_a",businessId:"business_a",
      sourceMonthlyPlanCode:"NOTETO_MONTHLY",
      billingChoice:"ANNUAL_PROPOSED",
      status:"PROCESSING",
      amountLkr:"4990.00",
      providerOrderId:"mock_order_a"
    },
    payment:{
      checkoutOrderId:"order_a",businessId:"business_a",
      status:"PENDING",initiationStatus:"INITIATED",
      amountLkr:"4990.00",
      provider:"MOCK",providerOrderId:"mock_order_a"
    },
    verification:{
      evidenceOrigin:"SERVER_SIDE_MOCK_VERIFICATION",
      provider:"MOCK",
      providerOrderId:"mock_order_a",
      transactionId:"mock_txn_demo_not_real",
      status:"SUCCEEDED",currency:"LKR",
      amountLkr:"4990.00",
      verifiedAt:new Date("2027-01-01T04:00:00.000Z")
    },
    proposedSriLankaStartDate:"2027-01-01",
    reviewedAt:new Date("2027-01-01T04:01:00.000Z")
  };
}
function expectReject(input:AnnualActivationPreflightInput,code:string){
  const r=assessAnnualActivationPreflight(input);
  assert.equal(r.reviewPassed,false);
  assert.equal(r.activationAuthorized,false);
  assert.equal(r.customerPaymentEnabled,false);
  if(!r.reviewPassed)assert.equal(r.code,code);
}
test("Sri Lanka calendar service end is exact 12-month anniversary not 365 days",()=>{
  const w=annualSriLankaServiceWindow("2027-01-01");
  assert.equal(w.fromDate,"2027-01-01");
  assert.equal(w.throughExclusiveDate,"2028-01-01");
  assert.equal(w.invoiceLimitPerCalendarMonth,30);
  assert.equal(w.invoiceResetBoundary,
    "FIRST_DAY_OF_EACH_SRI_LANKA_CALENDAR_MONTH");
});
test("leap day and month-end use anchored civil-date anniversary",()=>{
  assert.equal(annualSriLankaServiceWindow("2028-02-29").throughExclusiveDate,
    "2029-02-28");
  assert.equal(annualSriLankaServiceWindow("2027-01-31").throughExclusiveDate,
    "2028-01-31");
  assert.equal(annualSriLankaServiceWindow("2027-12-31").throughExclusiveDate,
    "2028-12-31");
});
test("an annual service term can intersect 13 calendar invoice months",()=>{
  const w=annualSriLankaServiceWindow("2027-01-15");
  assert.equal(w.throughExclusiveDate,"2028-01-15");
  // Monthly limit continues resetting by CALENDAR month, not by annual term.
  // A mid-month annual interval touches January in both years.
  const first=w.fromDate.slice(0,7),last=w.throughExclusiveDate.slice(0,7);
  assert.equal(first,"2027-01");
  assert.equal(last,"2028-01");
  assert.equal(w.invoiceLimitPerCalendarMonth,30);
});
test("invalid dates never create coverage",()=>{
  for(const date of ["2027-02-29","2027-13-01","2027-00-01",
    "2027-01-00","2027-04-31","01/01/2027","2030-1-1","9999-12-31"]){
    assert.throws(()=>annualSriLankaServiceWindow(date),RangeError);
  }
});
test("review passes only a coherent hypothetical server-side mock payment, but cannot activate",()=>{
  const r=assessAnnualActivationPreflight(candidate());
  assert.equal(r.reviewPassed,true);
  assert.equal(r.activationAuthorized,false);
  assert.equal(r.customerPaymentEnabled,false);
  if(r.reviewPassed){
    assert.equal(r.quote.proposedAnnualPriceLkr,"4990.00");
    assert.equal(r.quote.annualSavingLkr,"998.00");
    assert.equal(r.quote.invoiceLimitPerCalendarMonth,30);
    assert.equal(r.coverage.throughExclusiveDate,"2028-01-01");
    assert.equal(r.nextStep,"INDEPENDENT_ANNUAL_SETTLEMENT_AND_ARREARS_REVIEW");
  }
});
test("preflight disabled for production and when flag missing",()=>{
  try{
    process.env.NOTETO_ANNUAL_ACTIVATION_PREFLIGHT_ENABLED="false";
    expectReject(candidate(),"ANNUAL_PREFLIGHT_DISABLED");
    process.env.NOTETO_ANNUAL_ACTIVATION_PREFLIGHT_ENABLED="true";
    process.env.NODE_ENV="production";
    expectReject(candidate(),"ANNUAL_PREFLIGHT_DISABLED");
  }finally{
    process.env.NODE_ENV="development";
    process.env.NOTETO_ANNUAL_ACTIVATION_PREFLIGHT_ENABLED="true";
  }
});
test("no quote for invalid plan or bad calendar start",()=>{
  const x=candidate();
  expectReject({...x,sourcePlan:{...x.sourcePlan,invoiceLimit:360}},
    "ANNUAL_PREFLIGHT_INVALID_PLAN");
  expectReject({...x,sourcePlan:{...x.sourcePlan,billingInterval:"YEARLY"}},
    "ANNUAL_PREFLIGHT_INVALID_PLAN");
  expectReject({...x,proposedSriLankaStartDate:"2027-02-29"},
    "ANNUAL_PREFLIGHT_INVALID_DATE");
});
test("tenant isolation and checkout context must agree",()=>{
  const x=candidate();
  expectReject({...x,payment:{...x.payment,businessId:"business_b"}},
    "ANNUAL_PREFLIGHT_BUSINESS_CONTEXT_MISMATCH");
  expectReject({...x,payment:{...x.payment,checkoutOrderId:"different_order"}},
    "ANNUAL_PREFLIGHT_BUSINESS_CONTEXT_MISMATCH");
  expectReject({...x,checkout:{...x.checkout,businessId:"business_b"}},
    "ANNUAL_PREFLIGHT_BUSINESS_CONTEXT_MISMATCH");
});
test("existing subscription, pending free offers and multiple attempts fail closed",()=>{
  const x=candidate();
  expectReject({...x,existingSubscriptionId:"existing"},
    "ANNUAL_PREFLIGHT_EXISTING_SUBSCRIPTION");
  expectReject({...x,trialReservationExists:true},
    "ANNUAL_PREFLIGHT_PENDING_FREE_OFFER");
  expectReject({...x,promotionReservationExists:true},
    "ANNUAL_PREFLIGHT_PENDING_FREE_OFFER");
  expectReject({...x,outstandingPaymentAttempts:0},
    "ANNUAL_PREFLIGHT_PAYMENT_ATTEMPTS_REQUIRE_REVIEW");
  expectReject({...x,outstandingPaymentAttempts:2},
    "ANNUAL_PREFLIGHT_PAYMENT_ATTEMPTS_REQUIRE_REVIEW");
});
test("mismatched proposed annual checkout or uninitiated payment fails",()=>{
  const x=candidate();
  expectReject({...x,checkout:{...x.checkout,status:"PENDING"}},
    "ANNUAL_PREFLIGHT_CHECKOUT_INVALID");
  expectReject({...x,checkout:{...x.checkout,sourceMonthlyPlanCode:"ANOTHER"}},
    "ANNUAL_PREFLIGHT_CHECKOUT_INVALID");
  expectReject({...x,payment:{...x.payment,status:"SUCCEEDED"}},
    "ANNUAL_PREFLIGHT_PAYMENT_INVALID");
  expectReject({...x,payment:{...x.payment,initiationStatus:"UNKNOWN"}},
    "ANNUAL_PREFLIGHT_PAYMENT_INVALID");
});
test("browser callbacks and missing verification never prove annual payment",()=>{
  const x=candidate();
  expectReject({...x,verification:null},
    "ANNUAL_PREFLIGHT_VERIFICATION_REQUIRED");
  expectReject({...x,verification:{...x.verification!,
    evidenceOrigin:"BROWSER_CALLBACK"}},
    "ANNUAL_PREFLIGHT_UNTRUSTED_VERIFICATION");
  expectReject({...x,verification:{...x.verification!,
    providerOrderId:"different_order"}},
    "ANNUAL_PREFLIGHT_UNTRUSTED_VERIFICATION");
  expectReject({...x,verification:{...x.verification!,status:"PENDING"}},
    "ANNUAL_PREFLIGHT_NOT_PAID");
});
test("the annual LKR 4990 amount must match checkout, payment and verification exactly",()=>{
  const x=candidate();
  expectReject({...x,checkout:{...x.checkout,amountLkr:"5988.00"}},
    "ANNUAL_PREFLIGHT_PRICE_MISMATCH");
  expectReject({...x,payment:{...x.payment,amountLkr:"499.00"}},
    "ANNUAL_PREFLIGHT_PRICE_MISMATCH");
  expectReject({...x,verification:{...x.verification!,amountLkr:"0.00"}},
    "ANNUAL_PREFLIGHT_PRICE_MISMATCH");
  expectReject({...x,verification:{...x.verification!,currency:"USD"}},
    "ANNUAL_PREFLIGHT_NOT_PAID");
});
test("future verification timestamps are not accepted",()=>{
  const x=candidate();
  expectReject({...x,verification:{...x.verification!,
    verifiedAt:new Date("2027-01-01T04:02:00Z")}},
    "ANNUAL_PREFLIGHT_VERIFICATION_TIME_INVALID");
  expectReject({...x,verification:{...x.verification!,verifiedAt:new Date("x")}},
    "ANNUAL_PREFLIGHT_VERIFICATION_TIME_INVALID");
});
