"use strict";
const {chromium,devices}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {join}=require("node:path");
const {pathToFileURL}=require("node:url");
const project=join(__dirname,"..");
const file=pathToFileURL(join(project,"index.html")).href;

async function run(){
  const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
  try{
    const desktop=await browser.newContext({viewport:{width:1440,height:1050},offline:true,acceptDownloads:true});
    const page=await desktop.newPage();
    const faults=[], requests=[];
    page.on("pageerror", e=>faults.push(e.message));
    page.on("request", request=>{if(/^https?:/.test(request.url()))requests.push(request.url());});
    page.on("dialog",dialog=>dialog.accept());
    await page.goto(file);
    assert.equal(await page.locator("h1").textContent(),"经营总览");
    await page.locator('[data-path="price"]').fill("24.99");
    await page.locator('[data-path="costs.0.value"]').fill("12");
    await page.locator('[data-section="shipping"]').click();
    await page.locator('[data-path="routes.0.basis"]').selectOption("manual");
    await page.locator('[data-path="routes.0.manual"]').fill("200");
    await page.locator('[data-section="fbm"]').click();
    await page.getByText("采购、加工、包装及国内物流",{exact:true}).click();
    await page.locator('[data-path="costs.7.value"]').fill("5");
    assert.match(await page.locator("#live").textContent(),/¥20\.72/);

    await page.reload();
    assert.equal(await page.locator('[data-path="price"]').inputValue(),"24.99");
    assert.match(await page.locator("#live").textContent(),/¥20\.72/);

    await page.locator('[data-section="ads"]').click();
    await page.locator('[data-path="ad.cpc"][type=number]').fill("5.75");
    assert.equal(await page.locator('[data-path="ad.cpc"][type=range]').inputValue(),"5.75");
    await page.locator('[data-path="ad.cpc"][type=number]').fill("0.43");
    await page.locator('[data-path="ad.mode"]').selectOption("traffic");
    await page.locator('[data-path="ad.cvr"][type=number]').fill("10");
    await page.locator('[data-path="ad.organicCVR"][type=number]').fill("2");
    assert.match(await page.locator("#live").textContent(),/88\.24%/);
    await page.locator('[data-path="ad.mode"]').selectOption("orders");
    await page.locator('[data-path="ad.cvr"][type=number]').fill("5");

    for(const section of ["price","heat","monthly","compare","data","help","products","fba"]){
      await page.locator('[data-section="'+section+'"]').click();
      assert.ok((await page.locator("#page").textContent()).trim().length>20,section);
    }
    await page.locator('[data-action="create-mode"]').click();
    assert.match(await page.locator("#live").textContent(),/首批库存资金/);
    await page.locator('[data-section="products"]').click();
    await page.locator('[data-action="duplicate-product"]').click();
    const identities=await page.evaluate(()=>{
      const all=JSON.parse(localStorage.getItem("amazon-us-profit-v1")).products.flatMap(p=>p.scenarios.map(s=>s.id));
      return [all.length,(new Set(all)).size];
    });
    assert.equal(identities[0],identities[1]);

    await page.locator('[data-section="heat"]').click();
    await page.locator('[data-action="heat-kind"]').selectOption("7");
    await page.locator('[data-action="heat-cell"]').nth(8).click();
    await page.locator('[data-action="apply-heat"]').click();
    await page.locator('[data-section="monthly"]').click();
    assert.equal(await page.locator('[data-path="goalOverride"]').isChecked(),true);

    await page.locator('[data-section="data"]').click();
    const [backup]=await Promise.all([page.waitForEvent("download"),page.locator('[data-action="backup"]').click()]);
    const backupData=JSON.parse(fs.readFileSync(await backup.path(),"utf8"));
    assert.equal(backupData.version,1);
    const [csv]=await Promise.all([page.waitForEvent("download"),page.locator('[data-action="csv"]').click()]);
    assert.match(fs.readFileSync(await csv.path(),"utf8"),/PVC防水条纹化妆包/);
    await page.locator('[data-action="delete-samples"]').click();
    assert.equal(await page.locator('[data-action="pick-product"] option').count(),2);
    for(const invalid of [true,false]){
      const [chooser]=await Promise.all([page.waitForEvent("filechooser"),page.locator('[data-action="import"]').click()]);
      await chooser.setFiles({name:"backup.json",mimeType:"application/json",
        buffer:Buffer.from(JSON.stringify(invalid?{...backupData,version:99}:backupData))});
      await page.waitForFunction(expect=>document.querySelector("#status").textContent.includes(expect),invalid?"导入失败":"备份已恢复");
      assert.equal(await page.locator('[data-action="pick-product"] option').count(),invalid?2:12);
    }
    assert.deepEqual(faults,[]);
    assert.deepEqual(requests,[]);

    await page.locator('[data-action="pick-product"]').selectOption({label:"PVC防水条纹化妆包 · 示例"});
    await page.locator('[data-section="dashboard"]').click();
    await page.locator('[data-path="monthOrders"]').fill("100");
    await page.screenshot({path:join(project,"previews/desktop-preview.png")});

    const mobile=await browser.newContext({...devices["iPhone 13"],offline:true});
    const mp=await mobile.newPage();
    mp.on("pageerror",e=>faults.push(e.message));
    await mp.goto(file);
    await mp.locator('[data-action="pick-product"]').selectOption({label:"PVC防水条纹化妆包 · 示例"});
    await mp.locator('[data-path="monthOrders"]').fill("100");
    assert.equal(await mp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await mp.screenshot({path:join(project,"previews/mobile-preview.png")});
    await mp.locator('[data-action="theme"]').click();
    assert.equal(await mp.locator("html").getAttribute("data-theme"),"dark");
    for(const section of ["fbm","heat","shipping","products"]){
      await mp.locator('[data-section="'+section+'"]').click();
      assert.equal(await mp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,section);
    }
    const android=await browser.newContext({...devices["Pixel 7"],offline:true});
    const ap=await android.newPage();
    await ap.goto(file);
    assert.equal(await ap.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(faults,[]);
    console.log("通过：断网打开本地 HTML，零 HTTP(S) 请求；12 页导航、基准回归、滑块与输入同步、模式与方案复制、热力图应用、刷新恢复、JSON 校验/导入/导出及 CSV 导出。");
    console.log("通过：桌面 1440px；Chromium iPhone 13 和 Pixel 7 视口模拟，无整页横向溢出；手机深色模式。");
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
