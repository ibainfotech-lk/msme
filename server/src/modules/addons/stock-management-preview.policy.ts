/** F.17.7d — inventory ADD-ON read-only weighted-average stock preview.
 * Never creates income, expense, purchases, invoices, or journal entries.
 * Monetary amounts are integer LKR cents; quantities are whole units (v1).
 * Real postings need tenant-scoped DB transactions, RBAC, audit, and matching
 * invoice/COGS recognition rules, reviewed before enabling.
 */
export interface StockMovement {
  reference:string;
  type:"OPENING"|"PURCHASE"|"SALE"|"ADJUST_IN"|"ADJUST_OUT";
  quantity:number; // positive whole units
  unitCostLkr?:string; // required for OPENING/PURCHASE/ADJUST_IN
}
export interface StockPreview {
  unitsOnHand:number;
  stockValueLkr:string;
  averageUnitCostLkr:string;
  costOfGoodsSoldLkr:string;
  salesUnits:number;
  inventoryWriteAuthorized:false;
  cashbookWriteAuthorized:false;
}
export class StockReviewError extends Error {
  constructor(public readonly code:string){super(code);this.name="StockReviewError";}
}
const money=/^(?:0|[1-9]\d{0,9})\.\d{2}$/;
const MAX=999999999999n;
function cents(s:string):bigint{
  if(typeof s!=="string"||!money.test(s))throw new StockReviewError("INVALID_COST");
  const [major,minor]=s.split(".");
  const v=BigInt(major)*100n+BigInt(minor);
  if(v>MAX)throw new StockReviewError("AMOUNT_LIMIT_EXCEEDED");
  return v;
}
function lkr(v:bigint):string{return String(v/100n)+"."+String(v%100n).padStart(2,"0");}
function roundedDivide(n:bigint,d:bigint):bigint{return (n+d/2n)/d;}
export function previewWeightedAverageStock(movements:readonly StockMovement[]):StockPreview{
  if(!Array.isArray(movements)||movements.length>10000)
    throw new StockReviewError("INVALID_MOVEMENTS");
  const seen=new Set<string>();
  let units=0, value=0n, cogs=0n, salesUnits=0;
  let openingSeen=false;
  for(const m of movements){
    if(!m||typeof m.reference!=="string"||!m.reference.trim()||
       seen.has(m.reference)||!Number.isSafeInteger(m.quantity)||m.quantity<1 ||
       !["OPENING","PURCHASE","SALE","ADJUST_IN","ADJUST_OUT"].includes(m.type))
      throw new StockReviewError("INVALID_MOVEMENT");
    seen.add(m.reference);
    if(m.type==="OPENING"){
      if(openingSeen||seen.size!==1)throw new StockReviewError("OPENING_ORDER_INVALID");
      openingSeen=true;
    }
    if(m.type==="OPENING"||m.type==="PURCHASE"||m.type==="ADJUST_IN"){
      const unitCost=cents(m.unitCostLkr as string);
      if(!Number.isSafeInteger(units+m.quantity))throw new StockReviewError("QUANTITY_LIMIT_EXCEEDED");
      units+=m.quantity;
      value+=unitCost*BigInt(m.quantity);
      if(value>MAX)throw new StockReviewError("AMOUNT_LIMIT_EXCEEDED");
    }else{
      if(m.unitCostLkr!==undefined)throw new StockReviewError("UNIT_COST_NOT_ALLOWED_ON_OUTFLOW");
      if(m.quantity>units)throw new StockReviewError("INSUFFICIENT_STOCK");
      const consumed=m.quantity===units?value:roundedDivide(value*BigInt(m.quantity),BigInt(units));
      units-=m.quantity;
      value-=consumed;
      if(m.type==="SALE"){cogs+=consumed;salesUnits+=m.quantity;}
    }
  }
  const average=units>0?roundedDivide(value,BigInt(units)):0n;
  if(cogs>MAX)throw new StockReviewError("AMOUNT_LIMIT_EXCEEDED");
  return {unitsOnHand:units,stockValueLkr:lkr(value),
    averageUnitCostLkr:lkr(average),costOfGoodsSoldLkr:lkr(cogs),salesUnits,
    inventoryWriteAuthorized:false,cashbookWriteAuthorized:false};
}
