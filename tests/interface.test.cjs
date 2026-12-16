"use strict";
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {runInNewContext}=require("node:vm");

const html=readFileSync(join(__dirname,"../index.html"),"utf8");
const source=["engine","interface"].map(id=>html.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)<\\/script>'))[1]).join("\n");

function session(storage=new Map()){
  const elements=new Map();
  const document={documentElement:{dataset:{}},getElementById(id){
    if(!elements.has(id))elements.set(id,{innerHTML:"",textContent:"",dataset:{},classList:{toggle(){}}});
    return elements.get(id);
  },addEventListener(){}};
  const localStorage={getItem:key=>storage.get(key)??null,setItem:(key,text)=>storage.set(key,text)};
  const context={document,localStorage,crypto:require("node:crypto").webcrypto};
  runInNewContext(source,context);
  return {evaluate:script=>runInNewContext(script,context),document,storage};
}

test("12 个界面入口能生成对应页面",()=>{
  const {evaluate,document}=session();
  for(const section of ["dashboard","fbm","fba","compare","ads","price","heat","monthly","products","shipping","data","help"]){
    evaluate("section="+JSON.stringify(section)+"; show()");
    assert.ok(document.getElementById("page").innerHTML.length>150,section);
  }
});

test("期望利润显示、序列化和重新载入",()=>{
  const {evaluate,storage,document}=session();
  evaluate('p.price=24.99;p.costs[0].value=12;p.costs[7].value=5;p.routes[0].basis="manual";p.routes[0].manual=200;save();show()');
  assert.match(document.getElementById("page").innerHTML,/¥20\.72/);
  const reload=session(storage);
  assert.equal(reload.evaluate("p.price"),24.99);
  assert.match(reload.document.getElementById("page").innerHTML,/¥20\.72/);
});

test("示例、方案副本、导入验证和恶意文本转义",()=>{
  const {evaluate}=session();
  assert.equal(evaluate("state.products.filter(p=>p.example).length"),10);
  assert.equal(evaluate("validate(JSON.parse(JSON.stringify(state))).products.length"),11);
  assert.equal(evaluate("const old=p.id; newScenario('FBA'); p.id!==old && p.mode==='FBA'"),true);
  assert.equal(evaluate("newProduct(true); validate(state).products.length"),12);
  assert.throws(()=>evaluate("validate({...state,version:99})"));
  assert.throws(()=>evaluate("const bad=E.copy(state);bad.products[0].scenarios[0].ad.cvr=180;validate(bad)"));
  assert.equal(evaluate('esc("<script>")'),"&lt;script&gt;");
});
