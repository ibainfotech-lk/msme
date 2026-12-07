import {Router} from "express";
import {z} from "zod";
import {requireAuth} from "../../middleware/auth.middleware";
import {requireCheckoutOrigin} from "../../middleware/checkout-origin.middleware";
import {CoreCashbookError} from "./core-cashbook.service";
import {
  recordInvoiceCollection,getMonthlyInvoiceCollections
} from "../invoices/invoice-cash-link.service";
import {
  configureDayBookOpenings,createDayBookPosting,getDayBookDailyReport,listDayBookEntries
} from "./canonical-daybook.service";

/**
 * Private-development-only daily book. Never publicly enabled by the UI,
 * default flags are both OFF, all writes require session and trusted Origin.
 */
const router=Router();
router.use((_req,res,next)=>{
  if(process.env.NODE_ENV!=="development"||
     process.env.NOTETO_F17_BOOKKEEPING_ENABLED!=="true"||
     process.env.NOTETO_F17_DAYBOOK_PERSIST_ENABLED!=="true"){
    res.status(503).json({success:false,code:"DAYBOOK_PERSIST_DISABLED"});
    return;
  }
  next();
});
router.use(requireAuth);
const params=z.strictObject({businessId:z.uuid()});
const opening=z.strictObject({
  openingOn:z.string(),
  cashLkr:z.string(),
  bankLkr:z.string(),
});
const entry=z.strictObject({
  occurredOn:z.string(),
  operation:z.enum([
    "CASH_RECEIPT","CASH_PAYMENT","BANK_RECEIPT","BANK_PAYMENT",
    "CASH_TO_BANK","BANK_TO_CASH",
  ]),
  amountLkr:z.string(),description:z.string(),category:z.string(),
  voucherReference:z.string().nullable().optional(),
  classification:z.enum(["UNREVIEWED","OPERATING_CANDIDATE","NON_PNL_PROVISIONAL"]),
  classificationReviewed:z.boolean(),
  cashConfirmed:z.literal(true),
  idempotencyKey:z.string(),
});
const query=z.strictObject({from:z.string(),through:z.string()});
const invoiceCollection=z.strictObject({
  invoiceId:z.uuid(),occurredOn:z.string(),
  account:z.enum(["CASH","BANK"]),amountLkr:z.string(),
  voucherReference:z.string().nullable().optional(),
  idempotencyKey:z.string(),cashConfirmed:z.literal(true),
});
const invoiceMonth=z.strictObject({month:z.string()});
function invoiceFeatureEnabled():boolean{
  return process.env.NODE_ENV==="development"&&
    process.env.NOTETO_F17_INVOICING_ENABLED==="true"&&
    process.env.NOTETO_F17_INVOICE_COLLECTION_LINK_ENABLED==="true";
}

function fail(error:unknown,res:import("express").Response,
              next:import("express").NextFunction):void{
  if(error instanceof CoreCashbookError){
    res.status(error.statusCode).json({success:false,code:error.code});
    return;
  }
  next(error);
}
router.post("/businesses/:businessId/openings",requireCheckoutOrigin,
  async(req,res,next)=>{
    const p=params.safeParse(req.params),b=opening.safeParse(req.body);
    if(!p.success||!b.success){
      res.status(400).json({success:false,code:"DAYBOOK_BAD_OPENING"});
      return;
    }
    try{
      const result=await configureDayBookOpenings({
        businessId:p.data.businessId,userId:req.session.userId!,
        ...b.data
      });
      res.set("Cache-Control","private, no-store");
      res.status(result.created?201:200).json({success:true,...result});
    }catch(e){fail(e,res,next);}
  }
);
router.post("/businesses/:businessId/entries",requireCheckoutOrigin,
  async(req,res,next)=>{
    const p=params.safeParse(req.params),b=entry.safeParse(req.body);
    if(!p.success||!b.success){
      res.status(400).json({success:false,code:"DAYBOOK_BAD_POSTING"});
      return;
    }
    try{
      const result=await createDayBookPosting({
        businessId:p.data.businessId,userId:req.session.userId!,...b.data
      });
      res.set("Cache-Control","private, no-store");
      res.status(result.created?201:200).json({success:true,...result});
    }catch(e){fail(e,res,next);}
  }
);
router.post("/businesses/:businessId/invoice-collections",requireCheckoutOrigin,
  async(req,res,next)=>{
    if(!invoiceFeatureEnabled()){
      res.status(503).json({success:false,code:"INVOICE_CASH_LINK_DISABLED"});return;
    }
    const p=params.safeParse(req.params),b=invoiceCollection.safeParse(req.body);
    if(!p.success||!b.success){
      res.status(400).json({success:false,code:"INVOICE_CASH_BAD_REQUEST"});return;
    }
    try{
      const result=await recordInvoiceCollection({
        businessId:p.data.businessId,userId:req.session.userId!,...b.data
      });
      res.set("Cache-Control","private, no-store");
      res.status(result.created?201:200).json({success:true,...result});
    }catch(e){fail(e,res,next);}
  });
router.get("/businesses/:businessId/invoice-collections",async(req,res,next)=>{
  if(!invoiceFeatureEnabled()){
    res.status(503).json({success:false,code:"INVOICE_CASH_LINK_DISABLED"});return;
  }
  const p=params.safeParse(req.params),q=invoiceMonth.safeParse(req.query);
  if(!p.success||!q.success){
    res.status(400).json({success:false,code:"INVOICE_CASH_BAD_MONTH"});return;
  }
  try{
    const result=await getMonthlyInvoiceCollections({
      businessId:p.data.businessId,userId:req.session.userId!,month:q.data.month
    });
    res.set("Cache-Control","private, no-store");
    res.status(200).json({success:true,...result});
  }catch(e){fail(e,res,next);}
});
router.get("/businesses/:businessId/entries",async(req,res,next)=>{
  const p=params.safeParse(req.params),q=query.safeParse(req.query);
  if(!p.success||!q.success){
    res.status(400).json({success:false,code:"DAYBOOK_BAD_RANGE"});
    return;
  }
  try{
    const result=await listDayBookEntries({
      businessId:p.data.businessId,userId:req.session.userId!,...q.data,
    });
    res.set("Cache-Control","private, no-store");
    res.status(200).json({success:true,...result});
  }catch(e){fail(e,res,next);}
});
router.get("/businesses/:businessId/daily",async(req,res,next)=>{
  const p=params.safeParse(req.params),q=query.safeParse(req.query);
  if(!p.success||!q.success){
    res.status(400).json({success:false,code:"DAYBOOK_BAD_RANGE"});
    return;
  }
  try{
    const report=await getDayBookDailyReport({
      businessId:p.data.businessId,userId:req.session.userId!,...q.data,
    });
    res.set("Cache-Control","private, no-store");
    res.status(200).json({success:true,...report});
  }catch(e){fail(e,res,next);}
});
router.use((_req,res)=>{
  res.status(405).json({success:false,code:"DAYBOOK_ACTION_DISABLED"});
});
export default router;
