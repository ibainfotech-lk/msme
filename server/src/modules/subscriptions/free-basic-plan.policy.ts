/**
 * F.17.7e — Free Basic Package 1.0 contract and entitlement review.
 * Central policy for UI previews and future server-side quota enforcement.
 * THIS POLICY DOES NOT activate a free subscription or authorize database writes.
 *
 * DAILY income/expense limits are based on Asia/Colombo transaction date and
 * total ALL matching canonical cash_transactions across account/entry routes.
 * Issued invoice quota is by Sri Lankan calendar month, across all invoices.
 * Access to other modules must be denied server-side regardless of UI visibility.
 */
export const FREE_BASIC_CODE="NOTETO_FREE_BASIC" as const;
export const FREE_BASIC_PLAN={
  code:FREE_BASIC_CODE,
  name:"Noteto Free Basic",
  currency:"LKR",
  priceLkr:"0.00",
  billingInterval:"MONTHLY",
  renewalType:"FREE_NO_PAYMENT",
  dailyIncomeEntries:5,
  dailyExpenseEntries:5,
  invoicesPerCalendarMonth:5,
  reports:["MONTHLY"] as const,
  access:"PERMANENT_WHILE_ELIGIBLE" as const,
  annualSubscription:false,
  paidAddonsIncluded:false,
} as const;
export type FreeBasicFeature =
 "INCOME_ENTRY"|"EXPENSE_ENTRY"|"INVOICE_ISSUE"|
 "REPORT_MONTHLY"|"REPORT_DAILY"|"REPORT_WEEKLY"|"REPORT_YEARLY"|
 "STOCK_MANAGEMENT"|"LOAN_CALCULATOR"|"TAX_ESTIMATE"|
 "AUTOMATED_REMINDERS"|"MULTI_USER"|"EXPORT_ADVANCED"|
 "ADVANCED_ANALYTICS"|"ANNUAL_SUBSCRIPTION";
export type FreeBasicDecisionCode="ALLOWED"|"DAILY_INCOME_LIMIT"|"DAILY_EXPENSE_LIMIT"|
 "MONTHLY_INVOICE_LIMIT"|"UPGRADE_REQUIRED"|"INVALID_USAGE_CONTEXT";
export interface FreeBasicDecision {
  allowed:boolean;
  code:FreeBasicDecisionCode;
  limit:number|null;
  used:number|null;
  remaining:number|null;
  upgradeRequired:boolean;
  /** Displaying a preview is not permission to call a restricted API. */
  visibleInCatalogue:true;
}
const limited=new Set<FreeBasicFeature>([
 "INCOME_ENTRY","EXPENSE_ENTRY","INVOICE_ISSUE"
]);
function decision(code:FreeBasicDecisionCode,limit:number|null=null,used:number|null=null):FreeBasicDecision{
  return {allowed:code==="ALLOWED",code,limit,used,
    remaining:limit===null||used===null?null:Math.max(0,limit-used),
    upgradeRequired:code==="UPGRADE_REQUIRED" || code==="DAILY_INCOME_LIMIT" ||
      code==="DAILY_EXPENSE_LIMIT"||code==="MONTHLY_INVOICE_LIMIT",
    visibleInCatalogue:true};
}
/**
 * used = authoritative tenant-scoped number of already persisted entries
 * for THIS date/type (or issued invoices in THIS billing month).
 * Must be recomputed inside the business row lock before every write.
 * Edits changing date/type, backdated entries, transfers and invoice-linked
 * entries must use the same lock and central count, avoiding route bypasses.
 */
export function reviewFreeBasicAccess(
  feature:FreeBasicFeature,
  used?:number
):FreeBasicDecision{
  if(feature==="REPORT_MONTHLY")return decision("ALLOWED");
  if(!limited.has(feature))return decision("UPGRADE_REQUIRED");
  if(!Number.isSafeInteger(used)||used===undefined||used<0)
    return decision("INVALID_USAGE_CONTEXT");
  const limit=feature==="INVOICE_ISSUE"?5:5;
  if(used>=limit)
    return decision(feature==="INCOME_ENTRY"?"DAILY_INCOME_LIMIT":
      feature==="EXPENSE_ENTRY"?"DAILY_EXPENSE_LIMIT":"MONTHLY_INVOICE_LIMIT",limit,used);
  return decision("ALLOWED",limit,used);
}
/** Requires exact Sri Lanka calendar keys, rejects invalid dates/months. */
export function freeBasicPeriodKey(date:Date,period:"DAY"|"MONTH"):string {
  if(!(date instanceof Date)||!Number.isFinite(date.getTime()))
    throw new RangeError("INVALID_PERIOD_DATE");
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Colombo",
    year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
  const val=(k:string)=>parts.find(p=>p.type===k)?.value;
  const yyyy=val("year"),mm=val("month"),dd=val("day");
  if(!yyyy||!mm||!dd)throw new RangeError("INVALID_PERIOD_DATE");
  return period==="DAY"?`${yyyy}-${mm}-${dd}`:`${yyyy}-${mm}-01`;
}
export const FREE_BASIC_FEATURE_CATALOGUE:ReadonlyArray<{
 feature:FreeBasicFeature; label:string; free:boolean; note:string;
}>=Object.freeze([
 {feature:"INCOME_ENTRY",label:"Daily Income",free:true,note:"5 records per Sri Lankan day"},
 {feature:"EXPENSE_ENTRY",label:"Daily Expenses",free:true,note:"5 records per Sri Lankan day"},
 {feature:"INVOICE_ISSUE",label:"Invoices",free:true,note:"5 issued invoices per calendar month"},
 {feature:"REPORT_MONTHLY",label:"Monthly Reports",free:true,note:"View monthly income and expenses"},
 {feature:"REPORT_DAILY",label:"Daily Reports",free:false,note:"Upgrade to access"},
 {feature:"REPORT_WEEKLY",label:"Weekly Reports",free:false,note:"Upgrade to access"},
 {feature:"REPORT_YEARLY",label:"Yearly Reports",free:false,note:"Upgrade to access"},
 {feature:"STOCK_MANAGEMENT",label:"Stock Management",free:false,note:"Optional paid add-on"},
 {feature:"LOAN_CALCULATOR",label:"Loan Calculator",free:false,note:"Optional paid add-on"},
 {feature:"TAX_ESTIMATE",label:"Tax Estimate",free:false,note:"Requires professional review"},
 {feature:"AUTOMATED_REMINDERS",label:"Automated Reminders",free:false,note:"Upgrade to access"},
 {feature:"MULTI_USER",label:"Additional Users",free:false,note:"Upgrade to access"},
 {feature:"EXPORT_ADVANCED",label:"Advanced Export",free:false,note:"Upgrade to access"},
 {feature:"ADVANCED_ANALYTICS",label:"Advanced Analytics",free:false,note:"Upgrade to access"},
 {feature:"ANNUAL_SUBSCRIPTION",label:"Annual Subscription",free:false,note:"Paid subscription only"},
]);
