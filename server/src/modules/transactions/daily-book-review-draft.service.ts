/**
 * F.17.6c — private-development, UNPOSTED cash/bank book review drafts.
 * These are source transcriptions, NOT cash_transactions, accounting journal
 * postings, invoices, bank settlement, tax calculations or certified P&L.
 */
import {createHash,randomUUID} from "node:crypto";
import type {PoolConnection,RowDataPacket,ResultSetHeader} from "mysql2/promise";
import {z} from "zod";
import pool from "../../config/database";
import {authorize,CoreCashbookError} from "./core-cashbook.service";

export class DailyBookDraftError extends Error{
  constructor(public readonly code:string,public readonly statusCode=400){
    super(code);this.name="DailyBookDraftError";
  }
}
const money=/^(?:0|[1-9][0-9]{0,9})\.[0-9]{2}$/;
const ref=/^(?:|[A-Za-z0-9][A-Za-z0-9/_-]{0,39})$/;
const key=/^[A-Za-z0-9_-]{8,100}$/;
const op=z.enum([
  "CASH_RECEIPT","CASH_PAYMENT","BANK_RECEIPT",
  "BANK_PAYMENT","CASH_TO_BANK","BANK_TO_CASH"
]);
const treatment=z.enum([
  "OPERATING_CANDIDATE","NON_PNL_PROVISIONAL","REVIEW_REQUIRED"
]);
const rowSchema=z.strictObject({
  id:z.uuid(),
  occurredOn:z.iso.date(),
  details:z.string().trim().min(1).max(250),
  voucherRef:z.string().max(40).regex(ref),
  operation:op,
  amountLkr:z.string().regex(money),
  treatment,
});
const draftSchema=z.strictObject({
  sourceLabel:z.string().trim().min(1).max(100),
  openingCashLkr:z.string().regex(money).nullable(),
  openingBankLkr:z.string().regex(money).nullable(),
  lines:z.array(rowSchema).max(200),
  reviewNotes:z.string().max(2000),
});
export type DailyBookDraftContent=z.infer<typeof draftSchema>;
export interface DailyBookDraftSnapshot extends DailyBookDraftContent{
  draftId:string;
  version:number;
  status:"DRAFT";
  replayed:boolean;
  officialLedgerPosted:false;
  approvedProfitAndLoss:false;
}
interface DraftRow extends RowDataPacket{
  id:string;
  request_sha256:string;
  source_label:string;
  opening_cash_lkr:string|null;
  opening_bank_lkr:string|null;
  entries_json:unknown;
  review_notes:string;
  version:number;
  status:"DRAFT";
}
type ConnectionFactory=()=>Promise<PoolConnection>;
function enabled(){
  if(process.env.NODE_ENV!=="development" ||
     process.env.NOTETO_F17_BOOKKEEPING_ENABLED!=="true"||
     process.env.NOTETO_F17_DAILY_BOOK_DRAFTS_ENABLED!=="true"){
    throw new DailyBookDraftError("DAILY_BOOK_DRAFTS_DISABLED",503);
  }
}
function fail(code:string,status=400):never{
  throw new DailyBookDraftError(code,status);
}
function colomboToday():string {
  const p=new Intl.DateTimeFormat("en-US",{
    timeZone:"Asia/Colombo",year:"numeric",month:"2-digit",day:"2-digit"
  }).formatToParts(new Date());
  const get=(k:string)=>p.find(x=>x.type===k)?.value??"";
  return get("year")+"-"+get("month")+"-"+get("day");
}
function validAmount(value:string|null,positive:boolean):boolean{
  if(value===null)return true;
  if(!money.test(value))return false;
  const [major,minor]=value.split(".");
  const cents=BigInt(major)*100n+BigInt(minor);
  return !positive||cents>0n;
}
/** Same canonical constraints as the pure React daybook preview. */
export function validateDraftContent(value:unknown):DailyBookDraftContent {
  const parse=draftSchema.safeParse(value);
  if(!parse.success)fail("INVALID_DAILY_BOOK_DRAFT");
  const content=parse.data;
  const today=colomboToday();
  if(!validAmount(content.openingCashLkr,false)||
     !validAmount(content.openingBankLkr,false)){
    fail("INVALID_DAILY_BOOK_OPENING");
  }
  const ids=new Set<string>(),refs=new Set<string>();
  for(const line of content.lines){
    const realDate=new Date(line.occurredOn+"T00:00:00.000Z");
    if(!Number.isFinite(realDate.getTime())||
       realDate.toISOString().slice(0,10)!==line.occurredOn||
       line.occurredOn<"2000-01-01"||line.occurredOn>today||
       !validAmount(line.amountLkr,true))fail("INVALID_DAILY_BOOK_ROW");
    if(ids.has(line.id))fail("DUPLICATE_DAILY_BOOK_ROW");
    ids.add(line.id);
    const normalized=line.voucherRef.toUpperCase();
    if(normalized){
      if(refs.has(normalized))fail("DUPLICATE_DAILY_BOOK_VOUCHER");
      refs.add(normalized);
    }
    if((line.operation==="CASH_TO_BANK"||
        line.operation==="BANK_TO_CASH") &&
       line.treatment!=="NON_PNL_PROVISIONAL"){
      fail("DAILY_BOOK_TRANSFER_NOT_OPERATING");
    }
  }
  if(Buffer.byteLength(JSON.stringify(content),"utf8")>16000)
    fail("DAILY_BOOK_DRAFT_TOO_LARGE",413);
  return content;
}
function digest(content:DailyBookDraftContent):string {
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}
function decodeJson(value:unknown):unknown{
  if(typeof value==="string"){
    try{return JSON.parse(value) as unknown;}
    catch{fail("CORRUPT_DAILY_BOOK_DRAFT",409);}
  }
  return value;
}
function toSnapshot(row:DraftRow,replayed:boolean):DailyBookDraftSnapshot {
  const raw={
    sourceLabel:row.source_label,
    openingCashLkr:row.opening_cash_lkr===null?null:String(row.opening_cash_lkr),
    openingBankLkr:row.opening_bank_lkr===null?null:String(row.opening_bank_lkr),
    lines:decodeJson(row.entries_json),reviewNotes:row.review_notes
  };
  const data=validateDraftContent(raw);
  return {
    ...data,draftId:row.id,version:Number(row.version),
    status:"DRAFT",replayed,
    officialLedgerPosted:false,approvedProfitAndLoss:false,
  };
}
async function transaction<T>(
  work:(con:PoolConnection,now:Date)=>Promise<T>,
  getConnection:ConnectionFactory
):Promise<T>{
  const con=await getConnection();
  let began=false;
  try{
    await con.beginTransaction();began=true;
    const result=await work(con,new Date());
    await con.commit();began=false;
    return result;
  }catch(e){
    if(began)try{await con.rollback();}catch{/* preserve original error */}
    throw e;
  }finally{con.release();}
}
function authInput(input:{businessId:string;userId:string}){
  if(!z.uuid().safeParse(input.businessId).success||
     !z.uuid().safeParse(input.userId).success)
    fail("INVALID_DAILY_BOOK_REFERENCE");
}
const selectSql=[
  "SELECT id,request_sha256,source_label,opening_cash_lkr,",
  "opening_bank_lkr,entries_json,review_notes,version,status",
  "FROM daily_book_review_drafts"
].join(" ");
const selectForUpdate=selectSql+" WHERE id=? AND business_id=? FOR UPDATE";

export async function createDailyBookReviewDraft(
  input:{businessId:string;userId:string;idempotencyKey:string;content:unknown},
  getConnection:ConnectionFactory=()=>pool.getConnection()
):Promise<DailyBookDraftSnapshot>{
  enabled();authInput(input);
  if(!key.test(input.idempotencyKey))fail("INVALID_DAILY_BOOK_KEY");
  const content=validateDraftContent(input.content),hash=digest(content);
  return transaction(async(con,now)=>{
    await authorize(con,input,"transactions.create","CREATE_INCOME",now);
    const [existing]=await con.execute<DraftRow[]>(
      selectSql+" WHERE business_id=? AND idempotency_key=? FOR UPDATE",
      [input.businessId,input.idempotencyKey]
    );
    if(existing[0]){
      if(existing[0].request_sha256!==hash)
        fail("DAILY_BOOK_DRAFT_KEY_CONFLICT",409);
      return toSnapshot(existing[0],true);
    }
    const id=randomUUID();
    await con.execute(
      "INSERT INTO daily_book_review_drafts "+
      "(id,business_id,created_by_user_id,idempotency_key,request_sha256,"+
      "source_label,opening_cash_lkr,opening_bank_lkr,entries_json,review_notes,"+
      "status,version,created_at,updated_at) "+
      "VALUES (?,?,?,?,?,?,?,?,?,?,'DRAFT',1,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
      [id,input.businessId,input.userId,input.idempotencyKey,hash,
       content.sourceLabel,content.openingCashLkr,content.openingBankLkr,
       JSON.stringify(content.lines),content.reviewNotes]
    );
    return {
      ...content,draftId:id,version:1,status:"DRAFT",replayed:false,
      officialLedgerPosted:false,approvedProfitAndLoss:false,
    };
  },getConnection);
}
export async function getLatestDailyBookReviewDraft(
  input:{businessId:string;userId:string},
  getConnection:ConnectionFactory=()=>pool.getConnection()
):Promise<DailyBookDraftSnapshot|null>{
  enabled();authInput(input);
  return transaction(async(con,now)=>{
    await authorize(con,input,"transactions.read","VIEW_PREVIOUS_ENTRIES",now);
    const [rows]=await con.execute<DraftRow[]>(
      selectSql+" WHERE business_id=? ORDER BY updated_at DESC,id DESC LIMIT 1",
      [input.businessId]
    );
    return rows[0]?toSnapshot(rows[0],false):null;
  },getConnection);
}
export async function updateDailyBookReviewDraft(
  input:{
    businessId:string;userId:string;draftId:string;expectedVersion:number;
    reason:string;content:unknown
  },
  getConnection:ConnectionFactory=()=>pool.getConnection()
):Promise<DailyBookDraftSnapshot>{
  enabled();authInput(input);
  if(!z.uuid().safeParse(input.draftId).success||
     !Number.isSafeInteger(input.expectedVersion)||
     input.expectedVersion<1||input.expectedVersion>4294967294 ||
     typeof input.reason!=="string"||
     input.reason.trim().length<3||input.reason.trim().length>500)
    fail("INVALID_DAILY_BOOK_REVISION");
  const content=validateDraftContent(input.content),hash=digest(content);
  return transaction(async(con,now)=>{
    await authorize(con,input,"transactions.update","EDIT_PREVIOUS_ENTRY",now);
    const [rows]=await con.execute<DraftRow[]>(
      selectForUpdate,[input.draftId,input.businessId]
    );
    const before=rows[0];
    if(!before)fail("DAILY_BOOK_DRAFT_NOT_FOUND",404);
    if(Number(before.version)!==input.expectedVersion)
      fail("DAILY_BOOK_VERSION_CONFLICT",409);
    if(before.request_sha256===hash)
      fail("NO_DAILY_BOOK_DRAFT_CHANGES",400);
    const old=toSnapshot(before,false);
    const next=input.expectedVersion+1;
    const [changed]=await con.execute<ResultSetHeader>(
      "UPDATE daily_book_review_drafts SET source_label=?,"+
      "opening_cash_lkr=?,opening_bank_lkr=?,entries_json=?,review_notes=?,"+
      "request_sha256=?,version=?,updated_at=UTC_TIMESTAMP(3) "+
      "WHERE id=? AND business_id=? AND version=?",
      [content.sourceLabel,content.openingCashLkr,content.openingBankLkr,
       JSON.stringify(content.lines),content.reviewNotes,hash,next,
       input.draftId,input.businessId,input.expectedVersion]
    );
    if(changed.affectedRows!==1)
      fail("DAILY_BOOK_VERSION_CONFLICT",409);
    await con.execute(
      "INSERT INTO daily_book_review_audits "+
      "(id,business_id,draft_id,edited_by_user_id,prior_version,new_version,"+
      "prior_entries_json,next_entries_json,reason,edited_at) "+
      "VALUES (?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3))",
      [randomUUID(),input.businessId,input.draftId,input.userId,
       input.expectedVersion,next,
       JSON.stringify({sourceLabel:old.sourceLabel,
         openingCashLkr:old.openingCashLkr,openingBankLkr:old.openingBankLkr,
         lines:old.lines,reviewNotes:old.reviewNotes}),
       JSON.stringify(content),input.reason.trim()]
    );
    return {
      ...content,draftId:input.draftId,version:next,status:"DRAFT",
      replayed:false,officialLedgerPosted:false,approvedProfitAndLoss:false,
    };
  },getConnection);
}
