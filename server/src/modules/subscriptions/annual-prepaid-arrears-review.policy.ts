/**
 * F.17.7c — NON-AUTHORIZING review of annual prepaid months vs monthly dues.
 * This file makes NO database changes, charges, waivers, payment calls, or
 * entitlement updates. A caller's assertion of prepayment is NOT proof of it.
 */
import { annualSriLankaServiceWindow } from "./annual-activation-preflight.policy";

export type AnnualDueReviewCode =
  | "MISSING_BILLING_HISTORY"
  | "DUPLICATE_BILLING_MONTH"
  | "MONTHLY_CHARGE_DURING_PREPAID_COVERAGE"
  | "UNRECONCILED_MONTHLY_PAYMENT"
  | "PARTIAL_MONTH_POLICY_REQUIRED"
  | "INVALID_ANNUAL_WINDOW"
  | "INVALID_DUE_RECORD";

export interface AnnualDueReviewRecord {
  billingMonth: string; // YYYY-MM-01, Asia/Colombo
  status: "VOID" | "WAIVED" | "OPEN" | "SETTLED";
  chargeLkr: string;
  waivedLkr: string;
  allocatedLkr: string;
}
export interface AnnualPrepaidDueReview {
  reviewPassed: boolean;
  code: AnnualDueReviewCode | "REVIEW_ONLY_NO_ACTIVATION";
  coveredMonths: string[];
  requiresHumanReview: boolean;
  monthlyChargeAuthorized: false;
  activationAuthorized: false;
  paymentActionAllowed: false;
}
const money = /^(?:0|[1-9]\d{0,9})\.\d{2}$/;
const month = /^(\d{4})-(0[1-9]|1[0-2])-01$/;
function result(code: AnnualPrepaidDueReview["code"], months: string[] = []): AnnualPrepaidDueReview {
  return { reviewPassed: code === "REVIEW_ONLY_NO_ACTIVATION", code,
    coveredMonths: months, requiresHumanReview: code !== "REVIEW_ONLY_NO_ACTIVATION",
    monthlyChargeAuthorized: false, activationAuthorized: false, paymentActionAllowed: false };
}
function nextMonth(key: string): string {
  const [y,m] = key.split("-").map(Number);
  const year = m === 12 ? y+1 : y, mo = m === 12 ? 1 : m+1;
  return String(year).padStart(4,"0") + "-" + String(mo).padStart(2,"0") + "-01";
}
/**
 * Annual start must be a first-of-month boundary for this strict preview.
 * Partial first/end months MUST go through a separately approved policy.
 * All full prepaid calendar months require an explicit zero-charge VOID row.
 * This is evidence consistency review, not verification of prepaid payment.
 */
export function reviewAnnualPrepaidMonthlyDues(
  annualStartSriLankaDate: string,
  records: readonly AnnualDueReviewRecord[]
): AnnualPrepaidDueReview {
  let end: string;
  try { end = annualSriLankaServiceWindow(annualStartSriLankaDate).throughExclusiveDate; }
  catch { return result("INVALID_ANNUAL_WINDOW"); }
  if (!Array.isArray(records)) return result("INVALID_DUE_RECORD");
  if (!annualStartSriLankaDate.endsWith("-01"))
    return result("PARTIAL_MONTH_POLICY_REQUIRED");
  const expected: string[] = [];
  for (let key = annualStartSriLankaDate; key < end; key = nextMonth(key)) {
    expected.push(key);
    if (expected.length > 12) return result("INVALID_ANNUAL_WINDOW");
  }
  if (expected.length !== 12) return result("INVALID_ANNUAL_WINDOW");
  const byMonth = new Map<string, AnnualDueReviewRecord>();
  for (const record of records) {
    if (!record || typeof record.billingMonth !== "string" ||
        !month.test(record.billingMonth) ||
        !["VOID","WAIVED","OPEN","SETTLED"].includes(record.status) ||
        !money.test(record.chargeLkr) || !money.test(record.waivedLkr) ||
        !money.test(record.allocatedLkr))
      return result("INVALID_DUE_RECORD", expected);
    if (byMonth.has(record.billingMonth))
      return result("DUPLICATE_BILLING_MONTH", expected);
    byMonth.set(record.billingMonth, record);
  }
  for (const key of expected) {
    const record = byMonth.get(key);
    if (!record) return result("MISSING_BILLING_HISTORY", expected);
    if (record.allocatedLkr !== "0.00")
      return result("UNRECONCILED_MONTHLY_PAYMENT", expected);
    if (record.status !== "VOID" || record.chargeLkr !== "0.00" ||
        record.waivedLkr !== "0.00")
      return result("MONTHLY_CHARGE_DURING_PREPAID_COVERAGE", expected);
  }
  return result("REVIEW_ONLY_NO_ACTIVATION", expected);
}
