import assert from "node:assert/strict";
import {test} from "node:test";
import {calculateLoanPreview,LoanReviewError} from "../src/modules/addons/loan-calculator-preview.policy";
test("zero interest splits principal and closes exactly",()=>{
 const x=calculateLoanPreview({principalLkr:"1000.00",annualRatePercent:"0",months:3,method:"REDUCING_BALANCE"});
 assert.equal(x.totalPrincipalLkr,"1000.00");assert.equal(x.totalInterestLkr,"0.00");
 assert.equal(x.totalPaymentLkr,"1000.00");assert.equal(x.schedule.at(-1)?.remainingLkr,"0.00");
 assert.equal(x.accountingEntryAuthorized,false);assert.equal(x.lenderPaymentAuthorized,false);
});
test("flat method estimate of 12000 at 12% for 12 months is 1440 interest",()=>{
 const x=calculateLoanPreview({principalLkr:"12000.00",annualRatePercent:"12.00",months:12,method:"FLAT_RATE"});
 assert.equal(x.totalInterestLkr,"1440.00");assert.equal(x.totalPaymentLkr,"13440.00");
 assert.equal(x.schedule.at(-1)?.remainingLkr,"0.00");
});
test("reducing balance charges less interest than flat rate at same terms",()=>{
 const a={principalLkr:"12000.00",annualRatePercent:"12.00",months:12} as const;
 const flat=calculateLoanPreview({...a,method:"FLAT_RATE"});
 const reducing=calculateLoanPreview({...a,method:"REDUCING_BALANCE"});
 assert.ok(Number(reducing.totalInterestLkr)<Number(flat.totalInterestLkr));
 assert.equal(reducing.schedule.at(-1)?.remainingLkr,"0.00");
});
test("invalid rate, duration, or principal fail closed",()=>{
 assert.throws(()=>calculateLoanPreview({principalLkr:"1000.00",annualRatePercent:"200",months:12,method:"FLAT_RATE"}),LoanReviewError);
 assert.throws(()=>calculateLoanPreview({principalLkr:"-1.00",annualRatePercent:"10",months:12,method:"FLAT_RATE"}),LoanReviewError);
 assert.throws(()=>calculateLoanPreview({principalLkr:"1000.00",annualRatePercent:"10",months:361,method:"FLAT_RATE"}),LoanReviewError);
});