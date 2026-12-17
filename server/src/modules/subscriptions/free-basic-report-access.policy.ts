/**
 * F.17.7g — Free Basic report feature authorization contract.
 * Decision must be applied by EVERY report route BEFORE report generation,
 * archive retrieval, download, or export. A locked UI is not authorization.
 * Current report routes are NOT all wired; do not enable free registrations.
 */
import {FREE_BASIC_CODE} from "./free-basic-plan.policy";
export type ReportPeriod="DAILY"|"WEEKLY"|"MONTHLY"|"YEARLY";
export type ReportFormat="VIEW"|"PDF"|"CSV"|"ARCHIVE"|"DOWNLOAD";
export type ReportDecision={
 allowed:boolean;code:"ALLOWED"|"UPGRADE_REQUIRED"|"INVALID_REPORT_REQUEST";
 upgradeRequired:boolean;
};
export function decideFreeBasicReportAccess(
 planCode:string,
 period:ReportPeriod,
 format:ReportFormat
):ReportDecision{
 if(!["DAILY","WEEKLY","MONTHLY","YEARLY"].includes(period)||
    !["VIEW","PDF","CSV","ARCHIVE","DOWNLOAD"].includes(format))
   return {allowed:false,code:"INVALID_REPORT_REQUEST",upgradeRequired:false};
 if(planCode!==FREE_BASIC_CODE)
   return {allowed:true,code:"ALLOWED",upgradeRequired:false};
 if(period==="MONTHLY"&&format==="VIEW")
   return {allowed:true,code:"ALLOWED",upgradeRequired:false};
 return {allowed:false,code:"UPGRADE_REQUIRED",upgradeRequired:true};
}
