import assert from "node:assert/strict";
import {test} from "node:test";
import {
  allowedCategories,isBookTransfer,normalizeLkr
} from "../../client/src/domain/saved-daybook-api";

test("exact LKR amounts accepted without relying on float arithmetic",()=>{
  assert.equal(normalizeLkr("15"),"15.00");
  assert.equal(normalizeLkr("0.05"),"0.05");
  assert.equal(normalizeLkr("1000.7"),"1000.70");
  assert.equal(normalizeLkr("0",true),"0.00");
  assert.equal(normalizeLkr("0",false),null);
  assert.equal(normalizeLkr("1000.789"),null);
  assert.equal(normalizeLkr("1e3"),null);
  assert.equal(normalizeLkr("-5.00"),null);
  assert.equal(normalizeLkr("10,000"),null);
});
test("only cash-to-bank and bank-to-cash are internal transfers",()=>{
  for(const direction of ["CASH_TO_BANK","BANK_TO_CASH"] as const){
    assert.equal(isBookTransfer(direction),true);
    assert.deepEqual(allowedCategories(direction,"UNREVIEWED"),["INTERNAL_TRANSFER"]);
    assert.deepEqual(allowedCategories(direction,"OPERATING_CANDIDATE"),["INTERNAL_TRANSFER"]);
  }
  for(const direction of ["CASH_RECEIPT","CASH_PAYMENT","BANK_RECEIPT","BANK_PAYMENT"] as const){
    assert.equal(isBookTransfer(direction),false);
  }
});
test("cash and bank operating receipt classification has income categories only",()=>{
  const expected=["SALES_INCOME","SERVICE_INCOME","OTHER_OPERATING_INCOME"];
  for(const operation of ["CASH_RECEIPT","BANK_RECEIPT"] as const){
    assert.deepEqual(allowedCategories(operation,"OPERATING_CANDIDATE"),expected);
    assert.deepEqual(allowedCategories(operation,"UNREVIEWED"),["UNCLASSIFIED"]);
    assert.deepEqual(allowedCategories(operation,"NON_PNL_PROVISIONAL"),
      ["OWNER_CAPITAL","LOAN_RECEIPT","STAFF_ADVANCE_RECOVERY"]);
  }
});
test("cash and bank operating payment classification has expense categories only",()=>{
  const expected=[
    "WAGES_EXPENSE","RENT_EXPENSE","UTILITIES_EXPENSE",
    "OPERATING_SUPPLIES_EXPENSE","OTHER_OPERATING_EXPENSE",
  ];
  for(const operation of ["CASH_PAYMENT","BANK_PAYMENT"] as const){
    assert.deepEqual(allowedCategories(operation,"OPERATING_CANDIDATE"),expected);
    assert.deepEqual(allowedCategories(operation,"UNREVIEWED"),["UNCLASSIFIED"]);
    assert.deepEqual(allowedCategories(operation,"NON_PNL_PROVISIONAL"),
      ["OWNER_DRAWING","LOAN_PRINCIPAL_REPAYMENT",
       "ASSET_PURCHASE","STAFF_ADVANCE_PAYMENT"]);
  }
});
test("grant category cannot be auto-approved as ordinary operating income",()=>{
  assert.equal(allowedCategories("BANK_RECEIPT","OPERATING_CANDIDATE")
    .includes("GRANT_NEEDS_REVIEW"),false);
  assert.equal(allowedCategories("CASH_RECEIPT","NON_PNL_PROVISIONAL")
    .includes("GRANT_NEEDS_REVIEW"),false);
});
