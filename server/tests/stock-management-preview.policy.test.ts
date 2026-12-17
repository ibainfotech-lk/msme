import assert from "node:assert/strict";
import {test} from "node:test";
import {previewWeightedAverageStock,StockReviewError,type StockMovement} from "../src/modules/addons/stock-management-preview.policy";
const base:StockMovement[]=[
 {reference:"p1",type:"PURCHASE",quantity:10,unitCostLkr:"100.00"},
 {reference:"p2",type:"PURCHASE",quantity:10,unitCostLkr:"200.00"},
 {reference:"s1",type:"SALE",quantity:5}
];
test("weighted average stock and COGS are rounded in cents",()=>{
 const p=previewWeightedAverageStock(base);
 assert.deepEqual([p.unitsOnHand,p.stockValueLkr,p.costOfGoodsSoldLkr,p.averageUnitCostLkr],
 [15,"2250.00","750.00","150.00"]);
 assert.equal(p.inventoryWriteAuthorized,false);assert.equal(p.cashbookWriteAuthorized,false);
});
test("full sale resets value and unit cost",()=>{
 const p=previewWeightedAverageStock([...base,{reference:"s2",type:"SALE",quantity:15}]);
 assert.equal(p.stockValueLkr,"0.00");assert.equal(p.unitsOnHand,0);
});
test("insufficient stock, duplicate movement, invalid cost are rejected",()=>{
 assert.throws(()=>previewWeightedAverageStock([{reference:"s",type:"SALE",quantity:1}]),StockReviewError);
 assert.throws(()=>previewWeightedAverageStock([...base,base[0]]),StockReviewError);
 assert.throws(()=>previewWeightedAverageStock([{reference:"a",type:"PURCHASE",quantity:1,unitCostLkr:"-1.00"}]),StockReviewError);
});
test("opening stock only first and adjustments never create cash entries",()=>{
 assert.throws(()=>previewWeightedAverageStock([...base,{reference:"open",type:"OPENING",quantity:1,unitCostLkr:"1.00"}]),StockReviewError);
 const p=previewWeightedAverageStock([{reference:"open",type:"OPENING",quantity:3,unitCostLkr:"25.00"},{reference:"out",type:"ADJUST_OUT",quantity:1}]);
 assert.equal(p.stockValueLkr,"50.00");assert.equal(p.costOfGoodsSoldLkr,"0.00");
});