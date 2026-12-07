import type {RequestHandler} from "express";
import {findActiveSubscriptionPlans} from "./subscription.repository";
import {
  AnnualQuoteError,quoteAnnualSubscription
} from "./annual-subscription-quote.policy";

/**
 * Explicit development-only PRICE PREVIEW (not a payable product).
 * Annual activation is blocked by the current monthly-only settlement path.
 */
export const getAnnualSubscriptionPreview:RequestHandler=async(req,res,next)=>{
  res.set("Cache-Control","no-store");
  if(process.env.NODE_ENV!=="development"||
     process.env.NOTETO_ANNUAL_PRICING_PREVIEW_ENABLED!=="true"){
    res.status(503).json({success:false,code:"ANNUAL_PRICING_PREVIEW_DISABLED"});
    return;
  }
  const code=req.query.plan_code;
  if(typeof code!=="string"||
     !/^[A-Z0-9_]{1,50}$/.test(code)){
    res.status(400).json({success:false,code:"ANNUAL_PRICING_BAD_PLAN_CODE"});
    return;
  }
  try{
    const plans=await findActiveSubscriptionPlans();
    const plan=plans.find(p=>p.code===code);
    if(!plan){
      res.status(404).json({success:false,code:"ANNUAL_PRICING_PLAN_NOT_FOUND"});
      return;
    }
    const quote=quoteAnnualSubscription({
      code:plan.code,name:plan.name,priceLkr:String(plan.price_lkr),
      billingInterval:plan.billing_interval,
      invoiceLimit:Number(plan.invoice_limit),
      trialDays:Number(plan.trial_days),isActive:true,
    });
    res.status(200).json({success:true,data:quote});
  }catch(error){
    if(error instanceof AnnualQuoteError){
      res.status(422).json({success:false,code:error.code});
      return;
    }
    next(error);
  }
};
