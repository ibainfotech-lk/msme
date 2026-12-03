import assert from "node:assert/strict";
import {test} from "node:test";
import {
  calculateDayBook,DayBookPreviewError,
  type DayBookInputLine,
} from "../../client/src/domain/daily-book";

function line(
  id:string,operation:DayBookInputLine["operation"],
  amountLkr:string,
  treatment:DayBookInputLine["treatment"]="OPERATING_CANDIDATE"
):DayBookInputLine{
  return {id,occurredOn:"2026-12-01",details:"Synthetic demo item",
    voucherRef:"",operation,amountLkr,treatment};
}
function err(code:string){
  return (e:unknown):boolean=>{
    assert.ok(e instanceof DayBookPreviewError);
    assert.equal(e.code,code);
    return true;
  };
}
test("cash and bank receipt/payment columns have separate exact balances",()=>{
  const r=calculateDayBook({
    openingCashLkr:"15000.00",openingBankLkr:"8000.00",
    lines:[
      line("one","CASH_PAYMENT","15000.00"),
      line("two","BANK_RECEIPT","15000.00"),
      line("three","CASH_RECEIPT","5000.50"),
      line("four","BANK_PAYMENT","5000.25"),
    ]
  });
  assert.equal(r.rows[0].cashBalanceLkr,"0.00");
  assert.equal(r.rows[0].bankBalanceLkr,"8000.00");
  assert.equal(r.totals.closingCashLkr,"5000.50");
  assert.equal(r.totals.closingBankLkr,"17999.75");
  assert.equal(r.totals.cashReceivedLkr,"5000.50");
  assert.equal(r.totals.bankReceivedLkr,"15000.00");
});
test("one cash-to-bank transfer posts BOTH sides but no external income/expense",()=>{
  const r=calculateDayBook({
    openingCashLkr:"15000.00",openingBankLkr:"8000.00",
    lines:[line("x","CASH_TO_BANK","15000.00","NON_PNL_PROVISIONAL")]
  });
  const a=r.rows[0];
  assert.equal(a.cashPaidLkr,"15000.00");
  assert.equal(a.bankReceivedLkr,"15000.00");
  assert.equal(a.cashBalanceLkr,"0.00");
  assert.equal(a.bankBalanceLkr,"23000.00");
  assert.equal(a.treatmentForDisplay,"TRANSFER");
  assert.equal(r.totals.transferAmountLkr,"15000.00");
  assert.equal(r.totals.externalReceivedLkr,"0.00");
  assert.equal(r.totals.externalPaidLkr,"0.00");
  assert.equal(r.totals.operatingReceiptsCandidateLkr,"0.00");
});
test("bank-to-cash transfer is also zero-sum and non-operating",()=>{
  const r=calculateDayBook({
    openingCashLkr:"0.00",openingBankLkr:"1000.00",
    lines:[line("x","BANK_TO_CASH","700.00","NON_PNL_PROVISIONAL")],
  });
  assert.equal(r.totals.closingCashLkr,"700.00");
  assert.equal(r.totals.closingBankLkr,"300.00");
  assert.equal(r.totals.externalReceivedLkr,"0.00");
  assert.equal(r.totals.externalPaidLkr,"0.00");
});
test("non P&L and review amounts are not silently treated as operating profit",()=>{
  const r=calculateDayBook({
    openingCashLkr:"1000.00",openingBankLkr:"0.00",
    lines:[
      line("a","CASH_RECEIPT","350.00","OPERATING_CANDIDATE"),
      line("b","BANK_RECEIPT","10000.00","NON_PNL_PROVISIONAL"),
      line("c","CASH_PAYMENT","100.00","REVIEW_REQUIRED"),
    ],
  });
  assert.equal(r.totals.externalReceivedLkr,"10350.00");
  assert.equal(r.totals.operatingReceiptsCandidateLkr,"350.00");
  assert.equal(r.totals.operatingPaymentsCandidateLkr,"0.00");
  assert.equal(r.totals.unclassifiedAmountLkr,"100.00");
  assert.equal(r.totals.isProfitAndLossStatement,false);
  assert.equal(r.totals.isBankReconciled,false);
});
test("missing opening balances suppress invented closing balances",()=>{
  const r=calculateDayBook({
    openingCashLkr:null,openingBankLkr:null,
    lines:[line("a","CASH_RECEIPT","100.00")],
  });
  assert.equal(r.totals.closingCashLkr,null);
  assert.equal(r.totals.closingBankLkr,null);
  assert.equal(r.rows[0].cashBalanceLkr,null);
  assert.equal(r.totals.balancesAreVerified,false);
});
test("opening zeros are explicit and valid; negative cash is flagged",()=>{
  const r=calculateDayBook({
    openingCashLkr:"0.00",openingBankLkr:"0.00",
    lines:[line("a","CASH_PAYMENT","10.00")]
  });
  assert.equal(r.rows[0].cashBalanceLkr,"-10.00");
  assert.equal(r.rows[0].negativeCashWarning,true);
  assert.equal(r.totals.balancesAreVerified,false);
});
test("reference numbers PR/PV and transaction order are preserved",()=>{
  const r=calculateDayBook({
    openingCashLkr:"0.00",openingBankLkr:"0.00",
    lines:[
      {...line("b","BANK_RECEIPT","20.00"),occurredOn:"2026-12-02",
        voucherRef:"pr-002"},
      {...line("a","CASH_RECEIPT","10.00"),occurredOn:"2026-12-01",
        voucherRef:"PV001"},
    ],
  });
  assert.deepEqual(r.rows.map(x=>x.id),["a","b"]);
  assert.deepEqual(r.rows.map(x=>x.voucherRef),["PV001","PR-002"]);
});
test("duplicate voucher references or entry IDs fail closed",()=>{
  assert.throws(()=>calculateDayBook({
    openingCashLkr:"0.00",openingBankLkr:"0.00",
    lines:[
      {...line("a","CASH_RECEIPT","10.00"),voucherRef:"PR001"},
      {...line("b","BANK_RECEIPT","10.00"),voucherRef:"pr001"},
    ]
  }),err("DUPLICATE_DAYBOOK_VOUCHER"));
  assert.throws(()=>calculateDayBook({
    openingCashLkr:"0.00",openingBankLkr:"0.00",
    lines:[line("a","CASH_RECEIPT","10.00"),line("a","CASH_PAYMENT","10.00")]
  }),err("DUPLICATE_DAYBOOK_ENTRY"));
});
test("invalid dates and future-looking impossible calendar values are rejected",()=>{
  for(const date of ["2026-02-30","2026-13-01","2026-12-40","1999-12-31"]){
    assert.throws(()=>calculateDayBook({
      openingCashLkr:"0.00",openingBankLkr:"0.00",
      lines:[{...line("a","CASH_RECEIPT","10.00"),occurredOn:date}]
    }),err("INVALID_DAYBOOK_ENTRY"));
  }
});
test("money is strict, positive, exact cents; no double floating arithmetic",()=>{
  for(const amount of ["0.00","-1.00","1.1","01.00","1e4","1,000.00"]){
    assert.throws(()=>calculateDayBook({
      openingCashLkr:"0.00",openingBankLkr:"0.00",
      lines:[line("x","CASH_RECEIPT",amount)]
    }),err(amount==="0.00"?"DAYBOOK_AMOUNT_REQUIRED":"INVALID_DAYBOOK_AMOUNT"));
  }
  const n=calculateDayBook({
    openingCashLkr:"0.00",openingBankLkr:"0.00",
    lines:[
      line("x","CASH_RECEIPT","0.10"),
      line("y","CASH_RECEIPT","0.20")
    ]
  });
  assert.equal(n.totals.closingCashLkr,"0.30");
});
test("transfer cannot be classified as operating or counted as P&L",()=>{
  assert.throws(()=>calculateDayBook({
    openingCashLkr:"0.00",openingBankLkr:"10.00",
    lines:[line("x","BANK_TO_CASH","5.00","OPERATING_CANDIDATE")]
  }),err("TRANSFER_MUST_BE_NON_PNL"));
});
test("never saves records or marks financial outputs as verified",()=>{
  const r=calculateDayBook({
    openingCashLkr:"0.00",openingBankLkr:"0.00",lines:[],
  });
  assert.equal(r.previewOnly,true);
  assert.equal(r.savedToDatabase,false);
  assert.equal(r.realCustomerTransactionsCreated,false);
  assert.equal(r.totals.isProfitAndLossStatement,false);
  assert.equal(r.totals.balancesAreVerified,false);
});

test("daily summary carries prior closing to next entered date, even after a gap",()=>{
  const r=calculateDayBook({
    openingCashLkr:"15000.00",openingBankLkr:"8000.00",
    lines:[
      {...line("b","CASH_PAYMENT","100.00"),occurredOn:"2026-12-03"},
      {...line("a","CASH_RECEIPT","600.00"),occurredOn:"2026-12-01"},
      {...line("c","BANK_RECEIPT","250.00"),occurredOn:"2026-12-03"},
    ],
  });
  assert.deepEqual(r.dailySummaries.map(x=>x.date),
    ["2026-12-01","2026-12-03"]);
  assert.equal(r.dailySummaries[0]?.openingCashLkr,"15000.00");
  assert.equal(r.dailySummaries[0]?.closingCashLkr,"15600.00");
  assert.equal(r.dailySummaries[0]?.closingBankLkr,"8000.00");
  assert.equal(r.dailySummaries[1]?.openingCashLkr,"15600.00");
  assert.equal(r.dailySummaries[1]?.openingBankLkr,"8000.00");
  assert.equal(r.dailySummaries[1]?.closingCashLkr,"15500.00");
  assert.equal(r.dailySummaries[1]?.closingBankLkr,"8250.00");
  assert.equal(r.dailySummaries[1]?.cashPaidLkr,"100.00");
  assert.equal(r.dailySummaries[1]?.bankReceivedLkr,"250.00");
});
test("missing cash opening cannot generate a next-day cash opening or closing",()=>{
  const r=calculateDayBook({
    openingCashLkr:null,openingBankLkr:"8000.00",
    lines:[
      {...line("one","CASH_RECEIPT","300.00"),occurredOn:"2026-12-01"},
      {...line("two","CASH_PAYMENT","50.00"),occurredOn:"2026-12-02"},
    ]
  });
  assert.equal(r.dailySummaries[0]?.openingCashLkr,null);
  assert.equal(r.dailySummaries[0]?.closingCashLkr,null);
  assert.equal(r.dailySummaries[1]?.openingCashLkr,null);
  assert.equal(r.dailySummaries[1]?.closingCashLkr,null);
  assert.equal(r.dailySummaries[1]?.openingBankLkr,"8000.00");
  assert.equal(r.dailySummaries[1]?.closingBankLkr,"8000.00");
});
test("daily internal transfers post two sides once, and do not create income",()=>{
  const r=calculateDayBook({
    openingCashLkr:"1000.00",openingBankLkr:"500.00",
    lines:[
      {...line("one","CASH_TO_BANK","300.00","NON_PNL_PROVISIONAL"),
        occurredOn:"2026-12-01"},
      {...line("two","BANK_TO_CASH","100.00","NON_PNL_PROVISIONAL"),
        occurredOn:"2026-12-02"},
    ]
  });
  assert.equal(r.dailySummaries[0]?.closingCashLkr,"700.00");
  assert.equal(r.dailySummaries[0]?.closingBankLkr,"800.00");
  assert.equal(r.dailySummaries[1]?.openingCashLkr,"700.00");
  assert.equal(r.dailySummaries[1]?.openingBankLkr,"800.00");
  assert.equal(r.dailySummaries[1]?.closingCashLkr,"800.00");
  assert.equal(r.dailySummaries[1]?.closingBankLkr,"700.00");
  assert.equal(r.dailySummaries[0]?.transferAmountLkr,"300.00");
  assert.equal(r.dailySummaries[1]?.transferAmountLkr,"100.00");
  assert.equal(r.totals.externalReceivedLkr,"0.00");
  assert.equal(r.totals.externalPaidLkr,"0.00");
});
