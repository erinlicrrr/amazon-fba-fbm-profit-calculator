"use strict";
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {runInNewContext}=require("node:vm");
const html=readFileSync(join(__dirname,"../index.html"),"utf8");
const sandbox={module:{exports:{}}};
runInNewContext(html.match(/<script id="engine">([\s\S]*?)<\/script>/)[1],sandbox);
const E=sandbox.module.exports;
function near(actual,expected,tolerance=1e-8){
  assert.equal(typeof actual,"number");
  assert.ok(Math.abs(actual-expected)<=tolerance,actual+" ≠ "+expected);
}
function baseline(){
  const p=E.defaults();
  p.price=24.99;
  p.costs[0].value=12;
  p.costs[7].value=5;
  p.routes[0].basis="manual";
  p.routes[0].manual=200;
  return p;
}
test("验收基准：FBM 包邮及采购上限",()=>{
  const p=baseline(),r=E.calculate(p);
  near(r.revenue,166.6833);
  near(r.referral,25.002495);
  near(r.transportation,46.6);
  near(r.before,78.080805);
  near(r.cpa,8.6);
  near(r.adCost,57.362);
  near(r.contribution,20.718805);
  near(E.targetCPC(p,r,0),.58531338,1e-5);
  near(E.purchaseCap(p,20),12.718805);
});
test("FBA：头程分摊、配送费、首批到岸投入、模式切换",()=>{
  const p=baseline();p.mode="FBA";
  Object.assign(p.fba,{batchQty:100,fixed:1000,initial:40,inventory:12,daily:2,kg:25,lead:3});
  p.fba.fees[0].value=3;
  let r=E.calculate(p);
  near(r.freight.unit,10);near(r.fulfillment,20.01);near(r.initial,1080);near(r.cover,6);near(r.reorder,3);
  near(r.before,94.670805);
  Object.assign(p.fba,{allocation:"weight",portion:.5});
  near(E.calculate(p).freight.unit,20);
  Object.assign(p.fba,{allocation:"volume",cbm:2,portion:.05});
  near(E.calculate(p).freight.unit,25);
  p.mode="FBM";r=E.calculate(p);
  near(r.transportation,46.6);near(r.fulfillment,0);assert.equal(r.initial,null);
});
test("100%、0% 广告订单与流量换算",()=>{
  const p=baseline();
  near(E.calculate(p).adCost,57.362);
  p.ad.share=0;near(E.calculate(p).adCost,0);assert.equal(E.targetCPC(p,E.calculate(p),0),null);
  Object.assign(p.ad,{mode:"traffic",traffic:60,cvr:10,organicCVR:2});
  const r=E.calculate(p);
  near(r.share,.06/.068);
  near(r.adCost,(.43/.10)*6.67*(.06/.068));
});
test("CPC、CVR 和月订单边界",()=>{
  const p=baseline();
  p.ad.cvr=0;assert.equal(E.calculate(p).contribution,null);
  delete p.ad.cvr;assert.equal(E.calculate(p).contribution,null);
  p.ad.cvr=0;const month=E.calculate(p).month;
  near(month,-39.99*6.67);
  p.ad.cpc=0;assert.equal(E.calculate(p).adCost,null);
  p.ad.cvr=5;near(E.calculate(p).adCost,0);
  p.ad.cvr=0;
  p.ad.cpc=.5;p.ad.share=0;near(E.calculate(p).adCost,0);
});
test("正常、退款、补发、取消情景以及无重复扣除的广告",()=>{
  const p=baseline();p.after.mode="detailed";
  near(E.calculate(p).afterCost,0);
  Object.assign(p.after,{returnRate:10,refundRate:5,reshipRate:10,lostRate:5,cancelRate:5,feeCredit:2,admin:1,
    resell:50,residual:4,returnShip:8,reshipCost:30,lostCredit:5});
  const r=E.calculate(p);
  near(r.afterCost,.1*(r.revenue-6.67+8-2)+.05*(r.revenue-6.67)+.1*30+.05*25+.05*r.eventLoss[5]);
  near(r.adCost,57.362);
  p.after.returnRate=99;assert.equal(E.calculate(p).afterCost,null);
});
test("多件共用包装、固定运费，采购批次与月费用分摊",()=>{
  const p=baseline();p.qty=2;p.routes[0].basis="actual";p.routes[0].net=95;p.routes[0].package=10;
  Object.assign(p.costs[7],{unit:"order"});
  p.costs[10]=E.cost("批次费用",60,"包装","batch");
  p.costs[10].batch=30;
  p.monthOrders=50;p.fixedShare=25;
  const r=E.calculate(p);near(r.shipping.actual,200);near(r.transportation,46.6);
  near(r.procurement,24);near(r.packaging,9);near(r.monthlyFixed,39.99*6.67*.25);
  near(r.month,r.contribution*50-r.monthlyFixed);
});
test("物流：体积重、进位、首续重、阶梯、手填和按件",()=>{
  const q=E.newRoute();
  Object.assign(q,{net:201,length:30,width:20,height:10,divisor:5000,step:"500"});
  let r=E.logistics(q,1,6.67);
  near(r.volume,1200);near(r.grams,1500);near(r.total,226);
  Object.assign(q,{kind:"first",firstWeight:100,firstFee:20,nextWeight:100,nextFee:5,step:"0",basis:"actual"});
  near(E.logistics(q,1,6.67).total,30);
  q.kind="tier";near(E.logistics(q,1,6.67).total,88);
  q.net=1200;assert.equal(E.logistics(q,1,6.67).total,null);
  q.kind="manual";q.final=15;near(E.logistics(q,3,6.67).total,15);
  q.kind="item";q.perItem=8;near(E.logistics(q,3,6.67).total,24);
});
test("零采购、负利润、负上限、汇率和可行价格",()=>{
  const p=baseline();p.costs[0].value=0;p.ad.cpc=1.2;
  assert.ok(E.calculate(p).contribution<0);assert.ok(E.purchaseCap(p,20)<0);
  assert.equal(E.monthlyGoal(p,E.calculate(p)).orders,null);
  p.fx=7;near(E.calculate(p).revenue,174.93);
  const next=E.solvePrice(p,20);
  p.price=next;assert.ok(E.calculate(p).contribution>=20);
  p.price=next-.01;assert.ok(E.calculate(p).contribution<20);
});
test("折扣互斥、实际费用基数、包邮状态及优惠券费用",()=>{
  const p=baseline();
  Object.assign(p,{price:20,qty:2,buyerShip:5,free:false,discountType:"percent",pct:10,fixedDiscount:5,coupon:4,
    couponFee:.3,minReferral:3,otherRevenue:2});
  let r=E.calculate(p);
  near(r.merchandise,36);near(r.usd,43);near(r.referral,6.15*6.67);
  p.stackCoupon=true;r=E.calculate(p);
  near(r.merchandise,32);near(r.referral,6*6.67);near(r.platform,6.3*6.67);
});
test("月目标按整单向上取整，反向物流保持进位约束",()=>{
  const p=baseline(),r=E.calculate(p),g=E.monthlyGoal(p,r);
  assert.equal(g.orders,399);
  near(g.clicks,7980);
  p.routes[0].step="50";
  assert.equal(E.weightCap(p,46.6),200);
  p.routes[0].step="0";
  assert.equal(E.weightCap(p,46.6+1),207);
});
