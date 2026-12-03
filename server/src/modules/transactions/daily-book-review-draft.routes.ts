import {Router,type Response,type NextFunction} from "express";
import {z} from "zod";
import {requireAuth} from "../../middleware/auth.middleware";
import {requireCheckoutOrigin} from "../../middleware/checkout-origin.middleware";
import {CoreCashbookError} from "./core-cashbook.service";
import {
  DailyBookDraftError,
  createDailyBookReviewDraft,
  getLatestDailyBookReviewDraft,
  updateDailyBookReviewDraft
} from "./daily-book-review-draft.service";

const router=Router();
/**
 * No production registration of this router. Also guard the router itself
 * in case someone accidentally mounts it. Drafts are NOT official postings.
 */
router.use((_req,res,next)=>{
  if(process.env.NODE_ENV!=="development" ||
     process.env.NOTETO_F17_BOOKKEEPING_ENABLED!=="true" ||
     process.env.NOTETO_F17_DAILY_BOOK_DRAFTS_ENABLED!=="true"){
    res.status(503).json({success:false,code:"DAILY_BOOK_DRAFTS_DISABLED"});
    return;
  }
  next();
});
router.use(requireAuth);
const ref=z.strictObject({businessId:z.uuid()});
const draftRef=z.strictObject({businessId:z.uuid(),draftId:z.uuid()});
const createBody=z.strictObject({
  idempotencyKey:z.string().min(8).max(100),
  content:z.unknown(),
});
const updateBody=z.strictObject({
  expectedVersion:z.number().int().min(1),
  reason:z.string().min(3).max(500),
  content:z.unknown(),
});
function failed(err:unknown,res:Response,next:NextFunction){
  if(err instanceof DailyBookDraftError||err instanceof CoreCashbookError){
    res.set("Cache-Control","private, no-store");
    res.status(err.statusCode).json({success:false,code:err.code});
    return;
  }
  next(err);
}
router.get("/businesses/:businessId/latest",async(req,res,next)=>{
  const p=ref.safeParse(req.params);
  if(!p.success){
    res.status(400).json({success:false,code:"INVALID_DAILY_BOOK_REFERENCE"});return;
  }
  try{
    const draft=await getLatestDailyBookReviewDraft({
      businessId:p.data.businessId,userId:req.session.userId!
    });
    res.set("Cache-Control","private, no-store");
    res.json({success:true,draft});
  }catch(e){failed(e,res,next);}
});
router.post("/businesses/:businessId",requireCheckoutOrigin,
  async(req,res,next)=>{
    const p=ref.safeParse(req.params),body=createBody.safeParse(req.body);
    if(!p.success||!body.success){
      res.status(400).json({success:false,code:"INVALID_DAILY_BOOK_DRAFT"});return;
    }
    try{
      const draft=await createDailyBookReviewDraft({
        businessId:p.data.businessId,userId:req.session.userId!,
        idempotencyKey:body.data.idempotencyKey,content:body.data.content
      });
      res.set("Cache-Control","private, no-store");
      res.status(draft.replayed?200:201).json({success:true,draft});
    }catch(e){failed(e,res,next);}
  }
);
router.patch("/businesses/:businessId/:draftId",requireCheckoutOrigin,
  async(req,res,next)=>{
    const p=draftRef.safeParse(req.params),body=updateBody.safeParse(req.body);
    if(!p.success||!body.success){
      res.status(400).json({success:false,code:"INVALID_DAILY_BOOK_REVISION"});return;
    }
    try{
      const draft=await updateDailyBookReviewDraft({
        businessId:p.data.businessId,userId:req.session.userId!,
        draftId:p.data.draftId,expectedVersion:body.data.expectedVersion,
        reason:body.data.reason,content:body.data.content
      });
      res.set("Cache-Control","private, no-store");
      res.json({success:true,draft});
    }catch(e){failed(e,res,next);}
  }
);
router.use((_req,res)=>{
  res.status(405).json({success:false,code:"DAILY_BOOK_ACTION_DISABLED"});
});
export default router;
