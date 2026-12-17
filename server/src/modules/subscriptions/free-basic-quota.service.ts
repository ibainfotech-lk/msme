/**
 * F.17.7f — tenant-scoped Free Basic quota enforcement for NEW manual cash
 * entries. Caller MUST hold the business row lock for the whole transaction.
 * Not a standalone authorization; caller must separately authenticate user,
 * verify membership, active subscription, permission and idempotency.
 *
 * Count ALL non-transfer income/expense entries for the same Sri Lankan DATE,
 * irrespective of legacy/canonical route, cash/bank account or journal label.
 * Never trust browser-supplied counts or exempt backdated writes.
 * Other mutation paths (historical edits and linked collections) need this
 * guard before the Free Basic registration/activation gate can be enabled.
 */
import type {PoolConnection,RowDataPacket} from "mysql2/promise";
import {FREE_BASIC_CODE,reviewFreeBasicAccess} from "./free-basic-plan.policy";

type Direction="INCOME"|"EXPENSE";
interface PlanRow extends RowDataPacket {code:string}
interface CountRow extends RowDataPacket {used:number|string}
const DATE=/^\d{4}-\d{2}-\d{2}$/;
export class FreeBasicQuotaError extends Error {
  constructor(public readonly code:string){super(code);this.name="FreeBasicQuotaError";}
}
export async function enforceFreeBasicManualEntryQuota(
  connection:PoolConnection,
  input:{businessId:string;transactionType:Direction;occurredOn:string}
):Promise<void>{
  if(!input||!input.businessId||!["INCOME","EXPENSE"].includes(input.transactionType)||
     !DATE.test(input.occurredOn)||
     !Number.isFinite(new Date(input.occurredOn+"T00:00:00Z").getTime())||
     new Date(input.occurredOn+"T00:00:00Z").toISOString().slice(0,10)!==input.occurredOn)
    throw new FreeBasicQuotaError("INVALID_FREE_QUOTA_CONTEXT");
  const [plan]=await connection.execute<PlanRow[]>([
    "SELECT sp.code FROM businesses b",
    "JOIN business_subscriptions bs ON bs.id=b.current_subscription_id",
    "AND bs.business_id=b.id",
    "JOIN subscription_plans sp ON sp.id=bs.plan_id",
    "WHERE b.id=? LIMIT 1",
  ].join(" "),[input.businessId]);
  if(plan.length!==1)throw new FreeBasicQuotaError("FREE_QUOTA_SUBSCRIPTION_MISSING");
  if(plan[0].code!==FREE_BASIC_CODE)return;
  const [rows]=await connection.execute<CountRow[]>([
    "SELECT COUNT(*) AS used FROM cash_transactions",
    "WHERE business_id=? AND occurred_on=? AND transaction_type=?",
    "AND entry_kind NOT IN ('TRANSFER_IN','TRANSFER_OUT')",
  ].join(" "),[input.businessId,input.occurredOn,input.transactionType]);
  const used=Number(rows[0]?.used);
  const outcome=reviewFreeBasicAccess(
    input.transactionType==="INCOME"?"INCOME_ENTRY":"EXPENSE_ENTRY",used
  );
  if(!outcome.allowed)throw new FreeBasicQuotaError(outcome.code);
}
