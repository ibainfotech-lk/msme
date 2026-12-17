import assert from "node:assert/strict";
import {test} from "node:test";
import {decideFreeBasicReportAccess} from "../src/modules/subscriptions/free-basic-report-access.policy";
test("Free Basic can view monthly reports only",()=>{
 const r=decideFreeBasicReportAccess("NOTETO_FREE_BASIC","MONTHLY","VIEW");
 assert.equal(r.allowed,true);assert.equal(r.upgradeRequired,false);
});
test("Free Basic cannot access other periods or formats even via URL",()=>{
 for(const period of ["DAILY","WEEKLY","YEARLY"] as const)
  for(const format of ["VIEW","PDF","ARCHIVE","DOWNLOAD","CSV"] as const)
   assert.equal(decideFreeBasicReportAccess("NOTETO_FREE_BASIC",period,format).code,"UPGRADE_REQUIRED");
 for(const format of ["PDF","CSV","ARCHIVE","DOWNLOAD"] as const)
   assert.equal(decideFreeBasicReportAccess("NOTETO_FREE_BASIC","MONTHLY",format).allowed,false);
});
test("paid plans aren't accidentally restricted by Free Basic rules",()=>{
 assert.equal(decideFreeBasicReportAccess("NOTETO_MONTHLY","YEARLY","PDF").allowed,true);
});
test("malformed input fails closed",()=>{
 assert.equal(decideFreeBasicReportAccess("NOTETO_FREE_BASIC","QUARTERLY" as never,"VIEW").code,"INVALID_REPORT_REQUEST");
});
