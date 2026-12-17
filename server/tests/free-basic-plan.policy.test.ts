import assert from "node:assert/strict";
import {test} from "node:test";
import {FREE_BASIC_PLAN,FREE_BASIC_FEATURE_CATALOGUE,reviewFreeBasicAccess,freeBasicPeriodKey} from "../src/modules/subscriptions/free-basic-plan.policy";

test("free plan is permanently free with the exact approved limits",()=>{
 assert.equal(FREE_BASIC_PLAN.priceLkr,"0.00");
 assert.equal(FREE_BASIC_PLAN.dailyIncomeEntries,5);
 assert.equal(FREE_BASIC_PLAN.dailyExpenseEntries,5);
 assert.equal(FREE_BASIC_PLAN.invoicesPerCalendarMonth,5);
 assert.deepEqual(FREE_BASIC_PLAN.reports,["MONTHLY"]);
});
test("income and expenses each allow first five and reject sixth independently",()=>{
 for(const f of ["INCOME_ENTRY","EXPENSE_ENTRY"] as const){
  for(let n=0;n<5;n++)assert.equal(reviewFreeBasicAccess(f,n).allowed,true);
  const denied=reviewFreeBasicAccess(f,5);
  assert.equal(denied.allowed,false);assert.equal(denied.remaining,0);
  assert.equal(denied.upgradeRequired,true);
 }
});
test("invoice limit is five per Sri Lanka month",()=>{
 assert.equal(reviewFreeBasicAccess("INVOICE_ISSUE",4).allowed,true);
 assert.equal(reviewFreeBasicAccess("INVOICE_ISSUE",5).code,"MONTHLY_INVOICE_LIMIT");
});
test("monthly report allowed and all other reporting locked",()=>{
 assert.equal(reviewFreeBasicAccess("REPORT_MONTHLY").allowed,true);
 for(const f of ["REPORT_DAILY","REPORT_WEEKLY","REPORT_YEARLY"] as const)
  assert.equal(reviewFreeBasicAccess(f).code,"UPGRADE_REQUIRED");
});
test("paid addons and premium features are visible but never authorized",()=>{
 for(const entry of FREE_BASIC_FEATURE_CATALOGUE){
  const decision=reviewFreeBasicAccess(entry.feature,0);
  assert.equal(decision.visibleInCatalogue,true);
  if(!entry.free)assert.equal(decision.allowed,false);
 }
 assert.equal(reviewFreeBasicAccess("STOCK_MANAGEMENT").allowed,false);
 assert.equal(reviewFreeBasicAccess("LOAN_CALCULATOR").allowed,false);
});
test("missing or malformed authoritative usage count fails closed",()=>{
 assert.equal(reviewFreeBasicAccess("INCOME_ENTRY").code,"INVALID_USAGE_CONTEXT");
 assert.equal(reviewFreeBasicAccess("EXPENSE_ENTRY",-1).code,"INVALID_USAGE_CONTEXT");
 assert.equal(reviewFreeBasicAccess("INVOICE_ISSUE",1.5).code,"INVALID_USAGE_CONTEXT");
});
test("Sri Lanka midnight and month boundaries are independent from UTC",()=>{
 const before=new Date("2027-01-31T18:29:59Z");
 const after=new Date("2027-01-31T18:30:00Z");
 assert.equal(freeBasicPeriodKey(before,"DAY"),"2027-01-31");
 assert.equal(freeBasicPeriodKey(after,"DAY"),"2027-02-01");
 assert.equal(freeBasicPeriodKey(before,"MONTH"),"2027-01-01");
 assert.equal(freeBasicPeriodKey(after,"MONTH"),"2027-02-01");
});
