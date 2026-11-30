(()=>{"use strict";
const DB="pennywise-db",VER=2,stores=["transactions","categories","goals","loans","bills","settings"];
let txCache=[],db,folder=null,currency="৳",categories=[],settings={};
const $=id=>document.getElementById(id);
const pad=n=>String(n).padStart(2,"0");
// Local-time dates (toISOString is UTC and shifts the day for users ahead of UTC, e.g. Bangladesh).
const ymd=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const today=()=>ymd(new Date());
const monthNow=()=>today().slice(0,7);
const uid=()=>crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);
const money=n=>currency+Number(n||0).toLocaleString(undefined,{minimumFractionDigits:0,maximumFractionDigits:2});
let toastTimer;
const toast=m=>{const t=$("toast");t.textContent=m;t.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove("show"),3200)};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

/* ---------- storage ---------- */
function openDB(){return new Promise((res,rej)=>{const r=indexedDB.open(DB,VER);r.onupgradeneeded=()=>{for(const s of stores)if(!r.result.objectStoreNames.contains(s))r.result.createObjectStore(s,{keyPath:"id"})};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
const all=s=>new Promise((res,rej)=>{const r=db.transaction(s).objectStore(s).getAll();r.onsuccess=()=>res(r.result||[]);r.onerror=()=>rej(r.error)});
const put=(s,v)=>new Promise((res,rej)=>{const t=db.transaction(s,"readwrite");t.objectStore(s).put(v);t.oncomplete=res;t.onerror=()=>rej(t.error)});
const del=(s,id)=>new Promise((res,rej)=>{const t=db.transaction(s,"readwrite");t.objectStore(s).delete(id);t.oncomplete=res;t.onerror=()=>rej(t.error)});
const clearStore=s=>new Promise((res,rej)=>{const t=db.transaction(s,"readwrite");t.objectStore(s).clear();t.oncomplete=res;t.onerror=()=>rej(t.error)});
async function saveSettings(patch){settings={...settings,...patch,id:"main"};await put("settings",settings)}

const defaults=[
["Rent (room & other)","expense"],["Breakfast","expense"],["Lunch","expense"],["Dinner","expense"],["Snacks","expense"],["Shopping","expense"],["Utilities","expense"],["Funds / contributions","expense"],["Gifts for others","expense"],["Pocket money","expense"],["Travelling","expense"],["Other expenses","expense"],
["Salary","income"],["Additional income","income"],["Commission","income"],["Gifts received","income"],["Other income","income"],
["Insurance","saving"],["FDR","saving"],["Savings account","saving"],["Emergency fund","saving"],["Investments","saving"],["Other savings","saving"]];
async function initDefaults(){
  const c=await all("categories");
  const seeded=(await all("settings")).find(x=>x.id==="main")?.seedVersion>=2;
  if(seeded&&c.length)return;
  // first run, or an older install: add any missing default categories without touching existing ones
  for(const [name,type] of defaults)if(!c.some(x=>x.name.toLowerCase()===name.toLowerCase()&&x.type===type))await put("categories",{id:uid(),name,type,system:true});
  const cur=(await all("settings")).find(x=>x.id==="main")||{id:"main"};
  await put("settings",{...cur,seedVersion:2});
}

/* ---------- helpers ---------- */
const titles={dashboard:"Home",transactions:"Activity",loans:"Loans",budgets:"Goals",more:"More",categories:"Categories",backup:"Backup & settings",reports:"Reports",reminders:"Bills & reminders"};
// bottom-tab / sidebar buttons stay highlighted for every page in their group
const groups={more:["more","categories","backup","reports","reminders"]};
function closeForms(){document.querySelectorAll(".formbox").forEach(f=>f.classList.add("hidden"))}
function nav(v){
  if(!titles[v])v="dashboard";
  closeForms();
  document.querySelectorAll(".view").forEach(x=>x.classList.toggle("active",x.id===v));
  document.querySelectorAll("[data-view]").forEach(x=>{const k=x.dataset.view;x.classList.toggle("active",x.closest("#mobileNav,#sideNav")?(groups[k]||[k]).includes(v):false)});
  $("viewTitle").textContent=titles[v];
  if(location.hash.slice(1)!==v)history.replaceState(null,"","#"+v);
  window.scrollTo({top:0});
  renderAll();
}
document.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>nav(b.dataset.view));
// Esc or a tap outside closes any open popup form
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeForms()});
document.addEventListener("click",e=>{if(e.target===document.body&&document.querySelector(".formbox:not(.hidden)"))closeForms()});

function monthList(n=18){const out=[];const d=new Date();d.setDate(1);for(let i=0;i<n;i++){out.push(`${d.getFullYear()}-${pad(d.getMonth()+1)}`);d.setMonth(d.getMonth()-1)}return out}
function monthLabel(m){const [y,mo]=m.split("-");return new Date(+y,+mo-1,1).toLocaleDateString(undefined,{month:"short",year:"numeric"})}
function monthOptions(sel,withAll=true){let o=withAll?[["all","All time"]]:[];monthList().forEach(m=>o.push([m,monthLabel(m)]));return o.map(([v,l])=>`<option value="${v}" ${v===sel?"selected":""}>${l}</option>`).join("")}
function dateLabel(d){try{return new Date(d+"T12:00:00").toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"})}catch{return d}}
const sum=a=>a.reduce((n,x)=>n+Number(x.amount||0),0);
const monthTx=(tx,m)=>tx.filter(t=>t.date?.startsWith(m));
const catName=id=>categories.find(c=>c.id===id)?.name||"Deleted category";
const txCat=t=>t.categoryName||catName(t.category);
const sign=t=>t.type==="income"?"+":t.type==="expense"?"−":"↗";
const tone=t=>t.type==="income"?"green":t.type==="expense"?"red":"yellow";
function breakdown(list){const by={};list.filter(t=>t.type==="expense").forEach(t=>{const n=txCat(t);by[n]=(by[n]||0)+Number(t.amount)});return Object.entries(by).sort((a,b)=>b[1]-a[1])}
function bars(sorted,total,limit){return sorted.slice(0,limit||99).map(([n,v])=>`<div class="barrow"><span>${esc(n)}</span><div class="bar"><i style="width:${total?Math.max(2,v/total*100):0}%"></i></div><b>${money(v)}</b></div>`).join("")}

function trendHTML(tx){
  const months=monthList(6).reverse();
  const data=months.map(m=>{const l=monthTx(tx,m);return {m,inc:sum(l.filter(t=>t.type==="income")),exp:sum(l.filter(t=>t.type==="expense"))}});
  const max=Math.max(1,...data.map(d=>Math.max(d.inc,d.exp)));
  if(!tx.length)return '<div class="empty" style="margin-top:12px">Your monthly trend appears here once you add transactions.</div>';
  return `<div class="trend" role="img" aria-label="Income and expenses for the last six months">${data.map(d=>`<div class="tcol" title="${monthLabel(d.m)}: income ${money(d.inc)}, expenses ${money(d.exp)}"><div class="tbars"><i class="ti" style="height:${d.inc/max*100}%"></i><i class="te" style="height:${d.exp/max*100}%"></i></div><small>${monthLabel(d.m).split(" ")[0]}</small></div>`).join("")}</div><div class="legend"><span><b style="background:var(--green)"></b>Income</span><span><b style="background:var(--red)"></b>Expenses</span></div>`;
}

/* ---------- render ---------- */
async function renderAll(){
  if(!db)return;
  categories=await all("categories");
  const ord=n=>{const i=defaults.findIndex(d=>d[0].toLowerCase()===n.toLowerCase());return i<0?999:i};
  categories.sort((x,y)=>ord(x.name)-ord(y.name)||x.name.localeCompare(y.name));
  const [tx,goals,loans,bills]=await Promise.all([all("transactions"),all("goals"),all("loans"),all("bills")]);
  txCache=tx;
  renderDashboard(tx);renderTransactions(tx);renderCategories();renderGoals(goals,tx);renderLoans(loans);renderHome(tx,loans);renderReminders(bills,loans);renderRecents(tx);renderReports(tx);fillCategorySelects();updateStorage();
}
function backupBanner(tx){
  const box=$("backupBanner");
  if(!tx.length){box.classList.add("hidden");return}
  const last=settings.lastBackup?new Date(settings.lastBackup):null;
  const days=last?Math.floor((Date.now()-last)/864e5):null;
  if(days===null||days>=7){box.classList.remove("hidden");$("backupMsg").textContent=days===null?"You have not downloaded a backup yet. Browser data can be lost if you clear site data or change phones.":`Your last backup was ${days} days ago.`}
  else box.classList.add("hidden");
}
function renderDashboard(tx){
  const m=monthTx(tx,monthNow()),inc=sum(m.filter(x=>x.type==="income")),exp=sum(m.filter(x=>x.type==="expense")),sav=sum(m.filter(x=>x.type==="saving"));
  $("mIncome").textContent=money(inc);$("mExpense").textContent=money(exp);$("mNet").textContent=money(inc-exp);
  $("mNet").className="big "+(inc-exp>=0?"green":"red");$("mSavings").textContent=money(sav);
  const sorted=breakdown(m);
  $("dashBreakdown").innerHTML=sorted.length?bars(sorted,exp,6):"No expenses recorded yet.";
  const recent=[...tx].sort((a,b)=>b.date.localeCompare(a.date)||(b.created||0)-(a.created||0)).slice(0,5);
  $("recent").innerHTML=recent.length?recent.map(t=>`<div class="row"><div><b>${esc(t.note||txCat(t))}</b><div class="muted small">${dateLabel(t.date)} · ${esc(txCat(t))}</div></div><b class="amount ${tone(t)}">${sign(t)}${money(t.amount)}</b></div>`).join(""):'<div class="empty">No transactions yet. Add your first entry.</div>';
  $("dashTrend").innerHTML=trendHTML(tx);
  const tips=[];
  if(!m.length)tips.push("Start by recording income and expenses. A few accurate entries will make the reports useful.");
  else{
    if(exp>inc&&inc>0)tips.push("Your recorded expenses are higher than your income this month. Review the category breakdown before making changes.");
    if(sorted.length)tips.push(`${sorted[0][0]} is your largest recorded expense category this month (${money(sorted[0][1])}).`);
    if(inc>0)tips.push(`You have ${money(Math.max(0,inc-exp-sav))} left this month after expenses and savings.`);
    if(!m.some(x=>x.type==="saving"))tips.push("If you save or invest money, record it as a Saving / investment transfer so it stays separate from day-to-day spending.");
  }
  $("insightBox").innerHTML=tips.map(t=>`<div class="row"><span>✦</span><span style="flex:1">${esc(t)}</span></div>`).join("");
  backupBanner(tx);
}

function renderTransactions(tx){
  const m=$("filterMonth").value||"all",type=$("filterType").value||"all",q=($("txnSearch").value||"").trim().toLowerCase();
  $("filterMonth").innerHTML=monthOptions(m);$("filterMonth").value=m;
  const list=tx.filter(t=>(m==="all"||t.date.startsWith(m))&&(type==="all"||t.type===type)&&(!q||[t.note,t.party,t.method,txCat(t)].join(" ").toLowerCase().includes(q))).sort((a,b)=>b.date.localeCompare(a.date)||(b.created||0)-(a.created||0));
  let html="",last="";
  for(const t of list){
    if(t.date!==last){last=t.date;html+=`<div class="daylabel">${dateLabel(t.date)}</div>`}
    html+=`<div class="row"><div class="grow"><b>${esc(t.note||txCat(t))}</b><div class="muted small">${esc([txCat(t),t.party,t.method].filter(Boolean).join(" · "))}</div></div><div class="right"><b class="amount ${tone(t)}">${sign(t)}${money(t.amount)}</b><div class="actions"><button class="btn sm" data-edit-txn="${t.id}">Edit</button><button class="btn sm danger" data-del-txn="${t.id}" aria-label="Delete transaction">Delete</button></div></div></div>`;
  }
  const totals=list.length?`<div class="muted small" style="margin:6px 0 4px">${list.length} entries · Income ${money(sum(list.filter(t=>t.type==="income")))} · Spent ${money(sum(list.filter(t=>t.type==="expense")))} · Saved ${money(sum(list.filter(t=>t.type==="saving")))}</div>`:"";
  $("txnTable").innerHTML=list.length?`<div class="card">${totals}${html}</div>`:'<div class="empty">No transactions here yet. Tap + to add one.</div>';
  document.querySelectorAll("[data-edit-txn]").forEach(b=>b.onclick=()=>editTxn(b.dataset.editTxn));
  document.querySelectorAll("[data-del-txn]").forEach(b=>b.onclick=async()=>{if(confirm("Delete this transaction?")){await del("transactions",b.dataset.delTxn);renderAll();toast("Transaction deleted.")}});
}
function fillCategorySelects(){
  const cur=$("txnCategory").value,type=$("txnType").value||"expense";
  $("txnCategory").innerHTML=categories.filter(c=>c.type===type).map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join("");
  if(cur&&[...$("txnCategory").options].some(o=>o.value===cur))$("txnCategory").value=cur;
  const g=$("goalCategory").value;
  $("goalCategory").innerHTML=`<option value="">${$("goalType").value==="budget"?"All expenses (overall budget)":"Not linked (counts all savings)"}</option>`+categories.filter(c=>c.type==="expense"||c.type==="saving").map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join("");
  $("goalCategory").value=g;
  const bc=$("billCategory").value;$("billCategory").innerHTML=categories.filter(c=>c.type==="expense").map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join("");if(bc)$("billCategory").value=bc;
}
function syncSeg(){document.querySelectorAll("#typeSeg button").forEach(b=>b.classList.toggle("active",b.dataset.type===$("txnType").value))}
document.querySelectorAll("#typeSeg button").forEach(b=>b.onclick=()=>{$("txnType").value=b.dataset.type;syncSeg();$("txnCategory").value="";fillCategorySelects()});
function showTxn(){setTimeout(()=>renderRecents(txCache),0);$("txnForm").classList.remove("hidden");$("txnFormEl").reset();$("txnId").value="";$("txnDate").value=today();$("txnType").value="expense";syncSeg();fillCategorySelects();$("txnFormTitle").textContent="Add transaction";$("txnAmount").focus()}
$("showTxnForm").onclick=()=>{try{navigator.vibrate?.(8)}catch{}showTxn()};
$("cancelTxn").onclick=()=>{keepOpen=false;$("txnForm").classList.add("hidden")};
$("txnType").onchange=()=>{$("txnCategory").value="";fillCategorySelects()};
$("filterMonth").onchange=renderAll;$("filterType").onchange=renderAll;$("txnSearch").oninput=renderAll;
async function editTxn(id){
  const t=(await all("transactions")).find(x=>x.id===id);if(!t)return;
  $("txnForm").classList.remove("hidden");$("txnId").value=t.id;$("txnType").value=t.type;syncSeg();$("txnCategory").value="";fillCategorySelects();
  $("txnAmount").value=t.amount;$("txnDate").value=t.date;$("txnCategory").value=t.category;$("txnParty").value=t.party||"";$("txnMethod").value=t.method||"";$("txnNote").value=t.note||"";
  $("recentChips").classList.add("hidden");$("txnFormTitle").textContent="Edit transaction";
}
let keepOpen=false;
function applyTemplate(t){
  $("txnType").value=t.type;syncSeg();$("txnCategory").value="";fillCategorySelects();
  if([...$("txnCategory").options].some(o=>o.value===t.category))$("txnCategory").value=t.category;
  $("txnAmount").value=t.amount;$("txnNote").value=t.note||"";$("txnParty").value=t.party||"";$("txnMethod").value=t.method||"";
}
function renderRecents(tx){
  const seen=new Set(),out=[];
  for(const t of [...tx].sort((a,b)=>(b.created||0)-(a.created||0))){const k=(t.note||"").trim().toLowerCase()+"|"+t.category;if(!t.note||seen.has(k))continue;seen.add(k);out.push(t);if(out.length>=40)break}
  $("noteList").innerHTML=[...new Set(out.map(t=>t.note))].map(n=>`<option value="${esc(n)}">`).join("");
  const chips=out.slice(0,6);
  $("recentChips").innerHTML=chips.map((t,i)=>`<button type="button" class="chip" data-r="${i}">${esc(t.note.length>16?t.note.slice(0,15)+"…":t.note)} · ${money(t.amount)}</button>`).join("");
  $("recentChips").classList.toggle("hidden",!chips.length||!!$("txnId").value);
  document.querySelectorAll("#recentChips [data-r]").forEach(b=>b.onclick=()=>{applyTemplate(chips[+b.dataset.r]);$("txnAmount").focus();$("txnAmount").select()});
}
// typing a note you used before fills in its amount and category
$("txnNote").onchange=()=>{
  if($("txnId").value||$("txnAmount").value)return;
  const n=$("txnNote").value.trim().toLowerCase();if(!n)return;
  const m=[...txCache].sort((a,b)=>(b.created||0)-(a.created||0)).find(t=>(t.note||"").trim().toLowerCase()===n);
  if(m){applyTemplate(m);$("txnAmount").focus();$("txnAmount").select()}
};
document.querySelectorAll(".datechips .chip").forEach(b=>b.onclick=()=>{const d=new Date();d.setDate(d.getDate()+Number(b.dataset.d));$("txnDate").value=ymd(d)});
$("txnFormEl").querySelector("button[type=submit]").onclick=()=>{keepOpen=false};
$("saveMore").onclick=()=>{keepOpen=true;$("txnFormEl").requestSubmit()};
$("txnFormEl").onsubmit=async e=>{
  e.preventDefault();
  const id=$("txnId").value||uid(),type=$("txnType").value,cat=categories.find(c=>c.id===$("txnCategory").value);
  if(!cat){toast("Please choose a category for this transaction.");keepOpen=false;return}
  const amount=Number($("txnAmount").value);
  if(!(amount>0)){toast("Enter an amount greater than zero.");return}
  const old=(await all("transactions")).find(t=>t.id===id);
  await put("transactions",{id,type,amount,date:$("txnDate").value,category:cat.id,categoryName:cat.name,party:$("txnParty").value.trim(),method:$("txnMethod").value,note:$("txnNote").value.trim(),created:old?.created||Date.now(),updated:Date.now()});
  const again=keepOpen&&!$("txnId").value;keepOpen=false;
  if(again){$("txnAmount").value="";$("txnNote").value="";$("txnParty").value="";await renderAll();$("txnAmount").focus();toast("Saved. Add the next one.");return}
  $("txnForm").classList.add("hidden");renderAll();toast("Transaction saved.");
};
$("csvBtn").onclick=async()=>{
  const tx=(await all("transactions")).sort((a,b)=>a.date.localeCompare(b.date));
  if(!tx.length){toast("No transactions to export yet.");return}
  const q=v=>`"${String(v??"").replace(/"/g,'""')}"`;
  const rows=[["Date","Type","Category","Amount","Person / source","Method","Note"],...tx.map(t=>[t.date,t.type,txCat(t),t.amount,t.party||"",t.method||"",t.note||""])];
  downloadBlob("﻿"+rows.map(r=>r.map(q).join(",")).join("\r\n"),`pennywise-transactions-${today()}.csv`,"text/csv;charset=utf-8");
  toast("CSV downloaded.");
};

/* ---------- categories ---------- */
function renderCategories(){
  const types=[["income","Income"],["expense","Expenses"],["saving","Savings & investments"]];
  $("categoryLists").innerHTML=types.map(([type,title])=>`<article class="card"><h3>${title}</h3><div style="margin-top:9px">${categories.filter(c=>c.type===type).map(c=>`<div class="row"><span>${esc(c.name)}</span><span class="actions"><button class="btn sm" data-edit-cat="${c.id}">Edit</button><button class="btn sm danger" data-del-cat="${c.id}" aria-label="Delete category">×</button></span></div>`).join("")||'<div class="muted small">No categories yet.</div>'}</div></article>`).join("");
  document.querySelectorAll("[data-edit-cat]").forEach(b=>b.onclick=()=>editCat(b.dataset.editCat));
  document.querySelectorAll("[data-del-cat]").forEach(b=>b.onclick=async()=>{const c=categories.find(x=>x.id===b.dataset.delCat);if(!c)return;if(confirm(`Delete category "${c.name}"? Existing transaction history will be kept.`)){await del("categories",c.id);renderAll();toast("Category deleted.")}});
}
$("addCatBtn").onclick=()=>{$("catFormBox").classList.remove("hidden");$("catForm").reset();$("catId").value="";$("catTitle").textContent="New category";$("catName").focus()};
$("cancelCat").onclick=()=>$("catFormBox").classList.add("hidden");
function editCat(id){const c=categories.find(x=>x.id===id);if(!c)return;$("catFormBox").classList.remove("hidden");$("catId").value=id;$("catName").value=c.name;$("catType").value=c.type;$("catTitle").textContent="Edit category"}
$("catForm").onsubmit=async e=>{
  e.preventDefault();
  const id=$("catId").value||uid(),name=$("catName").value.trim(),type=$("catType").value;
  if(!name)return;
  if(categories.some(c=>c.name.toLowerCase()===name.toLowerCase()&&c.type===type&&c.id!==id)){toast("That category already exists.");return}
  const old=categories.find(c=>c.id===id);
  await put("categories",{id,name,type,system:old?.system||false});
  // keep old transactions in step when a category is renamed
  if(old&&old.name!==name){for(const t of await all("transactions"))if(t.category===id)await put("transactions",{...t,categoryName:name})}
  $("catFormBox").classList.add("hidden");renderAll();toast("Category saved.");
};

/* ---------- budgets & goals ---------- */
let goalAlerts=[];
function levelOf(p){return p>=100?100:p>=80?80:p>=50?50:0}
function alertText(g,isBudget,spend,lv,pct){
  if(isBudget||spend)return lv>=100?`${g.name}: limit reached or passed (${pct.toFixed(0)}%)`:`${g.name}: ${lv}% of the limit used`;
  return lv>=100?`${g.name}: target reached`:`${g.name}: ${lv}% of the target saved`;
}
function renderGoals(goals,tx){
  goalAlerts=[];
  const cardOf=g=>{
    const isBudget=g.type==="budget";
    const linked=categories.find(c=>c.id===g.category),spendTarget=!isBudget&&linked?.type==="expense";
    const current=isBudget?sum(monthTx(tx,monthNow()).filter(t=>t.type==="expense"&&(!g.category||t.category===g.category))):sum(tx.filter(t=>t.type===(spendTarget?"expense":"saving")&&(!g.category||t.category===g.category)));
    const pct=Math.min(100,current/g.amount*100),rawPct=current/g.amount*100;
    const cls=isBudget||spendTarget?(rawPct>100?"over":rawPct>=80?"warn":""):"";
    const lv=levelOf(rawPct);
    if(lv)goalAlerts.push({g,isBudget,spend:spendTarget,lv,pct:rawPct,key:g.id+"|"+(isBudget?monthNow():"all")});
    const unlinked=!g.category&&(g.group||!isBudget);
    let hint="";
    if(isBudget){const left=g.amount-current;hint=left>=0?`${money(left)} left this month`:`Over budget by ${money(-left)}`}
    else{const left=g.amount-current;if(left<=0)hint="Target reached";else if(g.date){const now=new Date(),end=new Date(g.date+"T12:00:00");const months=Math.max(1,(end.getFullYear()-now.getFullYear())*12+end.getMonth()-now.getMonth());hint=end<now?`${money(left)} still to go (target date passed)`:`Save about ${money(left/months)} a month to reach it`}else hint=`${money(left)} still to go`}
    return `<article class="card"><div class="cardtop"><h3>${esc(g.name)}</h3><span class="tag">${isBudget?"Monthly budget":"Target"}${g.category?" · "+esc(catName(g.category)):""}</span></div><div class="metric">${money(current)} <span class="muted small">/ ${money(g.amount)}</span></div><div class="progress"><i class="${cls}" style="width:${pct}%"></i></div><div class="muted small">${isBudget?"Used":spendTarget?"Spent":"Saved"} ${rawPct.toFixed(0)}% · ${esc(hint)}</div>${unlinked?`<div class="note" style="margin:8px 0 0">Not linked to a category, so this counts all ${isBudget?"expenses":"savings"}. Tap Edit and choose a category.</div>`:""}${g.date?`<div class="muted small">Target date: ${dateLabel(g.date)}</div>`:""}<div class="actions" style="margin-top:10px"><button class="btn sm" data-edit-goal="${g.id}">Edit</button><button class="btn sm danger" data-del-goal="${g.id}">Delete</button></div></article>`;
  };
  const secs={};goals.forEach(g=>{const k=g.type==="budget"?"Monthly budgets":(g.group||"Other targets");(secs[k]=secs[k]||[]).push(g)});
  const order=["Monthly budgets","Shopping","Savings — liquid","Savings — investment","Trips — domestic","Trips — international","Other targets"];
  $("goalList").innerHTML=goals.length?order.filter(k=>secs[k]).map(k=>`<div class="sechead"><h3>${esc(k)}</h3><span class="muted small">${secs[k].length}</span></div><div class="grid">${secs[k].map(cardOf).join("")}</div>`).join(""):'<div class="empty">No goals yet. Tap a shortcut above, such as Shopping or Trip, to add your first one.</div>';
  fireGoalAlerts(goals);
  document.querySelectorAll("[data-edit-goal]").forEach(b=>b.onclick=()=>{const g=goals.find(x=>x.id===b.dataset.editGoal);if(!g)return;$("goalFormBox").classList.remove("hidden");fillCategorySelects();$("goalId").value=g.id;$("goalName").value=g.name;$("goalType").value=g.type;$("goalAmount").value=g.amount;$("goalCategory").value=g.category||"";$("goalGroup").value=g.group||"";$("goalDate").value=g.date||"";syncGoalDate();$("goalTitle").textContent="Edit budget or target";window.scrollTo({top:0,behavior:"smooth"})});
  document.querySelectorAll("[data-del-goal]").forEach(b=>b.onclick=async()=>{if(confirm("Delete this goal?")){await del("goals",b.dataset.delGoal);renderAll()}});
}
function fireGoalAlerts(goals){
  const ids=new Set(goals.map(g=>g.id)),levels={...(settings.goalLevels||{})};let changed=false;
  const fresh=[];
  for(const a of goalAlerts){const prev=levels[a.key]||0;if(a.lv>prev)fresh.push(a)}
  // levels that dropped (edits, new month) are reset silently so they can alert again
  for(const k of Object.keys(levels)){const [gid]=k.split("|");const now=goalAlerts.find(a=>a.key===k);if(!ids.has(gid)||(!now&&levels[k])||(now&&now.lv<levels[k])){levels[k]=now?now.lv:0;changed=true}}
  const locked=!$("lock").classList.contains("hidden");
  $("goalAlertCard").classList.toggle("hidden",!goalAlerts.length);
  $("goalAlertList").innerHTML=[...goalAlerts].sort((a,b)=>b.lv-a.lv).slice(0,3).map(a=>`<div class="row"><span class="grow">${esc(alertText(a.g,a.isBudget,a.spend,a.lv,a.pct))}<div class="progress" style="margin:6px 0 0"><i class="${(a.isBudget||a.spend)?(a.lv>=100?"over":a.lv>=80?"warn":""):""}" style="width:${Math.min(100,a.pct)}%"></i></div></span></div>`).join("");
  if(fresh.length&&!locked&&settings.goalAlertsOn!==false){
    for(const a of fresh)levels[a.key]=a.lv;changed=true;
    const top=[...fresh].sort((x,y)=>y.lv-x.lv).slice(0,2).map(a=>alertText(a.g,a.isBudget,a.spend,a.lv,a.pct));
    setTimeout(()=>toast(top.join("  ·  ")+(fresh.length>2?`  ·  +${fresh.length-2} more`:"")),400);
  }
  if(changed)saveSettings({goalLevels:levels});
}
function syncGoalDate(){const b=$("goalType").value==="budget";$("goalDateWrap").classList.toggle("hidden",b);if(b)$("goalDate").value=""}
$("clearGoalDate").onclick=()=>{$("goalDate").value=""};
const GROUP_CAT={"Shopping":/^shopping/i,"Trips — domestic":/travel|trip/i,"Trips — international":/travel|trip/i,"Savings — investment":/invest/i,"Savings — liquid":/savings account|emergency/i};
function autoLink(){
  if($("goalCategory").value)return;
  const rx=GROUP_CAT[$("goalGroup").value];if(!rx)return;
  const c=categories.find(x=>rx.test(x.name)&&(x.type==="expense"||x.type==="saving"));if(c)$("goalCategory").value=c.id;
}
$("goalGroup").onchange=autoLink;$("goalType").onchange=()=>{const v=$("goalCategory").value;fillCategorySelects();$("goalCategory").value=v;syncGoalDate()};
$("addGoalBtn").onclick=()=>{$("goalFormBox").classList.remove("hidden");$("goalForm").reset();$("goalId").value="";$("goalTitle").textContent="New budget or target";fillCategorySelects();$("goalName").focus();syncGoalDate()};
document.querySelectorAll("#goalChips .chip").forEach(c=>c.onclick=()=>{
  $("goalFormBox").classList.remove("hidden");$("goalForm").reset();$("goalId").value="";fillCategorySelects();
  const a=c.dataset.area;
  if(a==="__budget"){$("goalType").value="budget";$("goalTitle").textContent="New monthly budget"}
  else{$("goalType").value="target";$("goalGroup").value=a;$("goalName").value=a.replace(" — "," ");autoLink();$("goalTitle").textContent="New target: "+a}
  $("goalAmount").focus();syncGoalDate();
});
$("cancelGoal").onclick=()=>$("goalFormBox").classList.add("hidden");
$("goalForm").onsubmit=async e=>{e.preventDefault();autoLink();const id=$("goalId").value||uid();await put("goals",{id,name:$("goalName").value.trim(),type:$("goalType").value,amount:Number($("goalAmount").value),category:$("goalCategory").value||"",group:$("goalGroup").value,date:$("goalDate").value});$("goalFormBox").classList.add("hidden");renderAll();toast("Goal saved.")};

/* ---------- loans ---------- */
function renderLoans(loans){
  const paidOf=l=>l.payments?.length?sum(l.payments):(l.repaid||0);
  loans.forEach(l=>l.repaid=paidOf(l));
  const rem=l=>Math.max(0,l.amount-(l.repaid||0));
  $("owedToMe").textContent=money(loans.filter(x=>x.direction==="given").reduce((n,l)=>n+rem(l),0));
  $("iOwe").textContent=money(loans.filter(x=>x.direction==="taken").reduce((n,l)=>n+rem(l),0));
  const people={};
  loans.forEach(l=>{const k=l.direction+"|"+l.person.trim().toLowerCase();(people[k]=people[k]||{name:l.person.trim(),dir:l.direction,amt:0,paid:0});people[k].amt+=l.amount;people[k].paid+=(l.repaid||0)});
  const section=(dir,title,sub,cls)=>{
    const pl=Object.values(people).filter(p=>p.dir===dir).sort((a,b)=>(b.amt-b.paid)-(a.amt-a.paid));
    return `<div class="card"><div class="cardtop"><h3>${title}</h3><span class="tag">${pl.length} ${pl.length===1?"person":"people"}</span></div>`+(pl.length?pl.map(p=>`<div class="row"><div class="grow"><b>${esc(p.name)}</b><div class="muted small">Total ${money(p.amt)} · Repaid ${money(p.paid)}</div></div><div class="right"><div class="muted small">Remaining</div><b class="amount ${p.amt-p.paid>0?cls:""}">${money(p.amt-p.paid)}</b></div></div>`).join(""):`<div class="empty" style="margin-top:10px">${sub}</div>`)+`</div>`;
  };
  $("loanByPerson").innerHTML=section("given","Loans I gave, by person","Nobody owes you yet. Tap “I gave a loan” to add one.","green")+section("taken","Loans I took, my debts","You have no debts recorded. Tap “I borrowed” if you owe someone.","red");
  const sorted=[...loans].sort((a,b)=>(rem(b)>0)-(rem(a)>0)||b.date.localeCompare(a.date));
  $("loanList").innerHTML=sorted.length?sorted.map(l=>`<div class="row" style="flex-wrap:wrap"><div style="flex:1 1 200px;min-width:0"><b>${esc(l.person)}</b> ${rem(l)===0?'<span class="tag">Settled</span>':""}<div class="muted small">${l.direction==="given"?"Lent to":"Borrowed from"} · ${dateLabel(l.date)}${l.due&&rem(l)>0?" · Due "+dateLabel(l.due):""}${l.note?" · "+esc(l.note):""}</div><div class="muted small">Principal ${money(l.amount)} · Repaid ${money(l.repaid||0)} · Remaining <b>${money(rem(l))}</b></div>${(l.payments||[]).length?`<div class="note" style="margin-top:8px">${[...l.payments].sort((a,b)=>b.date.localeCompare(a.date)).map(p=>`<div class="row" style="padding:5px 0"><span>${dateLabel(p.date)}</span><span><b>${money(p.amount)}</b> <button class="btn sm danger" data-del-pay="${l.id}|${p.id}" aria-label="Delete repayment">×</button></span></div>`).join("")}</div>`:(l.repaid?`<div class="muted small">Earlier repayments: ${money(l.repaid)} (no dates recorded)</div>`:"")}</div><div class="actions" style="flex:1 1 100%"><button class="btn sm" data-repay="${l.id}" ${rem(l)===0?"disabled":""}>Record repayment</button><button class="btn sm" data-edit-loan="${l.id}">Edit</button><button class="btn sm danger" data-del-loan="${l.id}" aria-label="Delete loan">×</button></div></div>`).join(""):'<div class="empty">No loan records yet.</div>';
  document.querySelectorAll("[data-repay]").forEach(b=>b.onclick=()=>{const l=loans.find(x=>x.id===b.dataset.repay);$("repayFormBox").classList.remove("hidden");$("repayLoan").value=l.id;$("repayAmount").value=rem(l);$("repayAmount").max=rem(l);$("repayDate").value=today();$("repayTitle").textContent=`Repayment · ${l.person} (remaining ${money(rem(l))})`;window.scrollTo({top:0,behavior:"smooth"});$("repayAmount").focus()});
  document.querySelectorAll("[data-del-pay]").forEach(b=>b.onclick=async()=>{const [lid,pid]=b.dataset.delPay.split("|"),l=loans.find(x=>x.id===lid);if(!l||!confirm("Delete this repayment?"))return;l.payments=l.payments.filter(p=>p.id!==pid);l.repaid=sum(l.payments);await put("loans",l);renderAll()});
  document.querySelectorAll("[data-edit-loan]").forEach(b=>b.onclick=()=>{const l=loans.find(x=>x.id===b.dataset.editLoan);if(!l)return;$("loanFormBox").classList.remove("hidden");$("loanId").value=l.id;$("loanDirection").value=l.direction;$("loanPerson").value=l.person;$("loanAmount").value=l.amount;$("loanDate").value=l.date;$("loanDue").value=l.due||"";$("loanNote").value=l.note||"";$("loanTitle").textContent="Edit loan";window.scrollTo({top:0,behavior:"smooth"})});
  document.querySelectorAll("[data-del-loan]").forEach(b=>b.onclick=async()=>{if(confirm("Delete this loan record?")){await del("loans",b.dataset.delLoan);renderAll()}});
}
const openLoan=dir=>{$("loanFormBox").classList.remove("hidden");$("loanForm").reset();$("loanId").value="";$("loanDirection").value=dir;$("loanDate").value=today();$("loanTitle").textContent=dir==="given"?"I gave a loan":"I borrowed money";$("loanPerson").focus()};
$("addLoanGiven").onclick=()=>openLoan("given");$("addLoanTaken").onclick=()=>openLoan("taken");
$("cancelLoan").onclick=()=>$("loanFormBox").classList.add("hidden");
$("loanForm").onsubmit=async e=>{
  e.preventDefault();
  const id=$("loanId").value||uid(),old=(await all("loans")).find(l=>l.id===id),amount=Number($("loanAmount").value);
  if(old&&amount<(old.repaid||0)){toast(`Principal cannot be less than the ${money(old.repaid)} already repaid.`);return}
  await put("loans",{id,direction:$("loanDirection").value,person:$("loanPerson").value.trim(),amount,repaid:old?.repaid||0,payments:old?.payments,date:$("loanDate").value,due:$("loanDue").value,note:$("loanNote").value.trim()});
  $("loanFormBox").classList.add("hidden");renderAll();toast("Loan saved.");
};

$("cancelRepay").onclick=()=>$("repayFormBox").classList.add("hidden");
$("repayForm").onsubmit=async e=>{
  e.preventDefault();
  const l=(await all("loans")).find(x=>x.id===$("repayLoan").value);if(!l)return;
  if(!l.payments&&l.repaid)l.payments=[{id:uid(),date:l.date,amount:l.repaid}]; // keep older repaid total as a first entry
  l.payments=l.payments||[];
  const n=Number($("repayAmount").value),remain=l.amount-sum(l.payments);
  if(!(n>0)||n>remain+1e-9){toast(`Enter an amount up to the remaining ${money(remain)}.`);return}
  l.payments.push({id:uid(),date:$("repayDate").value,amount:n});l.repaid=sum(l.payments);
  await put("loans",l);$("repayFormBox").classList.add("hidden");renderAll();toast("Repayment recorded.");
};

/* ---------- reports ---------- */
function renderReports(tx){
  const m=$("reportMonth").value||monthNow();
  $("reportMonth").innerHTML=monthOptions(m,false);$("reportMonth").value=m;
  const list=monthTx(tx,m),inc=sum(list.filter(t=>t.type==="income")),exp=sum(list.filter(t=>t.type==="expense")),sav=sum(list.filter(t=>t.type==="saving"));
  $("rIncome").textContent=money(inc);$("rExpense").textContent=money(exp);$("rNet").textContent=money(inc-exp);$("rRate").textContent=inc?`${(sav/inc*100).toFixed(1)}%`:"—";
  const sorted=breakdown(list);
  $("reportBreakdown").innerHTML=sorted.length?bars(sorted,exp):"No expense data for this period.";
  $("reportTrend").innerHTML=trendHTML(tx);renderPeriods(tx);
  const tips=[];
  if(!list.length)tips.push("No transactions recorded for this period yet.");
  else{
    if(inc===0)tips.push("No income has been recorded for this period, so a savings rate cannot be calculated.");
    if(exp>inc&&inc>0)tips.push("Expenses exceed recorded income. Check whether all income entries have been added and review your largest expense categories.");
    if(sorted[0])tips.push(`Your largest expense category is ${sorted[0][0]} at ${money(sorted[0][1])} (${(sorted[0][1]/exp*100).toFixed(0)}% of spending).`);
    const [y,mo]=m.split("-"),prev=new Date(+y,+mo-2,1),pm=`${prev.getFullYear()}-${pad(prev.getMonth()+1)}`,pe=sum(monthTx(tx,pm).filter(t=>t.type==="expense"));
    if(pe>0)tips.push(`Compared with ${monthLabel(pm)}, spending is ${exp>=pe?"up":"down"} ${money(Math.abs(exp-pe))} (${Math.abs((exp-pe)/pe*100).toFixed(0)}%).`);
    if(sav>0)tips.push(`You recorded ${money(sav)} moved into savings or investments. This is tracked separately from spending.`);
    if(inc>exp&&sav===0)tips.push("There is positive cash flow after expenses. If you moved money into savings, record that transfer to track it.");
    tips.push("For accurate results, record small cash purchases, fees and irregular income too.");
  }
  $("tips").innerHTML=tips.map(t=>`<div class="row"><span>✦</span><span style="flex:1">${esc(t)}</span></div>`).join("");
}
$("reportMonth").onchange=renderAll;
$("periodCat").onchange=()=>{saveSettings({periodCat:$("periodCat").value});renderAll()};
/* ---------- bills & reminders ---------- */
const dayDiff=ds=>Math.round((new Date(ds+"T12:00:00")-new Date(today()+"T12:00:00"))/864e5);
function nextDue(b){
  if(b.repeat==="once")return b.paidOn?null:b.date;
  const day=+b.date.slice(8,10);let y=+b.date.slice(0,4),m=+b.date.slice(5,7)-1;
  for(let i=0;i<1200;i++){const dim=new Date(y,m+1,0).getDate(),ds=`${y}-${pad(m+1)}-${pad(Math.min(day,dim))}`;if(!b.paidThrough||ds>b.paidThrough)return ds;m++;if(m>11){m=0;y++}}
}
function dueBadge(ds){const d=dayDiff(ds);return d<0?`<span class="pill red">Overdue ${-d} ${-d===1?"day":"days"}</span>`:d===0?'<span class="pill red">Due today</span>':d<=7?`<span class="pill yellow">In ${d} ${d===1?"day":"days"}</span>`:`<span class="pill">${dateLabel(ds)}</span>`}
function dueItems(bills,loans){
  const items=[];
  for(const b of bills){const d=nextDue(b);if(d)items.push({kind:"bill",id:b.id,due:d,title:b.name,sub:`${money(b.amount)} · ${b.repeat==="once"?"One-time":"Monthly"}`,b})}
  for(const l of loans){const r=l.amount-(l.payments?.length?sum(l.payments):(l.repaid||0));if(l.due&&r>0)items.push({kind:"loan",id:l.id,due:l.due,title:l.direction==="given"?`${l.person} should pay you`:`You should pay ${l.person}`,sub:`${money(r)} remaining`,l})}
  return items.sort((a,b)=>a.due.localeCompare(b.due));
}
function renderReminders(bills,loans){
  const items=dueItems(bills,loans),paidOnce=bills.filter(b=>b.repeat==="once"&&b.paidOn);
  $("dueList").innerHTML=(items.length?items.map(it=>`<div class="row" style="flex-wrap:wrap"><div style="flex:1 1 180px;min-width:0"><b>${esc(it.title)}</b> <span class="tag">${it.kind==="bill"?"Bill":"Loan"}</span><div class="muted small">${esc(it.sub)}</div></div><div class="right">${dueBadge(it.due)}</div><div class="actions" style="flex:1 1 100%">${it.kind==="bill"?`<button class="btn sm primary" data-pay-bill="${it.id}">Mark paid</button><button class="btn sm" data-edit-bill="${it.id}">Edit</button><button class="btn sm danger" data-del-bill="${it.id}" aria-label="Delete bill">×</button>`:`<button class="btn sm" data-open-loans="1">Open loan</button>`}</div></div>`).join(""):'<div class="empty">Nothing due. Tap “Add bill” for rent or utilities, or add a due date to a loan.</div>')
   +paidOnce.map(b=>`<div class="row"><div class="grow"><b>${esc(b.name)}</b> <span class="tag">Paid</span><div class="muted small">${money(b.amount)} · paid ${dateLabel(b.paidOn)}</div></div><button class="btn sm danger" data-del-bill="${b.id}" aria-label="Delete bill">×</button></div>`).join("");
  document.querySelectorAll("[data-open-loans]").forEach(b=>b.onclick=()=>nav("loans"));
  document.querySelectorAll("[data-edit-bill]").forEach(b=>b.onclick=()=>{const x=bills.find(y=>y.id===b.dataset.editBill);$("billFormBox").classList.remove("hidden");fillCategorySelects();$("billId").value=x.id;$("billName").value=x.name;$("billAmount").value=x.amount;$("billRepeat").value=x.repeat;$("billDate").value=nextDue(x)||x.date;if(x.category)$("billCategory").value=x.category;$("billTitle").textContent="Edit bill"});
  document.querySelectorAll("[data-del-bill]").forEach(b=>b.onclick=async()=>{if(confirm("Delete this bill?")){await del("bills",b.dataset.delBill);renderAll()}});
  document.querySelectorAll("[data-pay-bill]").forEach(b=>b.onclick=async()=>{
    const x=bills.find(y=>y.id===b.dataset.payBill),due=nextDue(x);if(!x||!due)return;
    const cat=categories.find(c=>c.id===x.category)||categories.find(c=>c.type==="expense");
    if(cat)await put("transactions",{id:uid(),type:"expense",amount:x.amount,date:today(),category:cat.id,categoryName:cat.name,party:"",method:"",note:x.name,created:Date.now(),updated:Date.now()});
    if(x.repeat==="once")x.paidOn=today();else x.paidThrough=due;
    await put("bills",x);renderAll();toast(x.repeat==="once"?"Marked as paid and recorded.":"Paid. Next one is due next month.");
  });
  // home card + more hub
  const soon=items.filter(it=>dayDiff(it.due)<=7);
  $("dueCard").classList.toggle("hidden",!soon.length);
  $("dueTitle").textContent=`Due soon (${soon.length})`;
  $("dueHome").innerHTML=soon.slice(0,3).map(it=>`<div class="row"><span class="grow">${esc(it.title)}<div class="muted small">${esc(it.sub)}</div></span>${dueBadge(it.due)}</div>`).join("")+(soon.length>3?`<div class="muted small" style="padding-top:8px">and ${soon.length-3} more</div>`:"");
  $("moreDue").textContent=soon.length?`${soon.length} due soon`:"Bills and loan due dates";
}
$("addBillBtn").onclick=()=>{$("billFormBox").classList.remove("hidden");$("billForm").reset();$("billId").value="";$("billDate").value=today();$("billTitle").textContent="New bill";fillCategorySelects();$("billName").focus()};
$("cancelBill").onclick=()=>$("billFormBox").classList.add("hidden");
$("billForm").onsubmit=async e=>{
  e.preventDefault();
  const id=$("billId").value||uid(),old=(await all("bills")).find(b=>b.id===id);
  const bill={id,name:$("billName").value.trim(),amount:Number($("billAmount").value),repeat:$("billRepeat").value,date:$("billDate").value,category:$("billCategory").value};
  // keep payment history only if the schedule is unchanged
  if(old&&old.repeat===bill.repeat&&old.date===bill.date){bill.paidThrough=old.paidThrough;bill.paidOn=old.paidOn}
  await put("bills",bill);$("billFormBox").classList.add("hidden");renderAll();toast("Bill saved.");
};

function periodRows(tx,catId){
  const now=new Date(),wk=ymd(new Date(now.getFullYear(),now.getMonth(),now.getDate()-6)),mo=monthNow(),yr=String(now.getFullYear());
  const l=tx.filter(t=>t.type==="expense"&&t.category===catId);
  return [["Last 7 days",sum(l.filter(t=>t.date>=wk&&t.date<=today()))],["This month",sum(l.filter(t=>t.date.startsWith(mo)))],["This year",sum(l.filter(t=>t.date.startsWith(yr)))]];
}
function renderHome(tx,loans){
  const rem=l=>Math.max(0,l.amount-(l.payments?.length?sum(l.payments):(l.repaid||0)));
  for(const [dir,a,b,none] of [["given","homeGiven","homeGivenSub","No loans given"],["taken","homeOwe","homeOweSub","No debts"]]){
    const l=loans.filter(x=>x.direction===dir&&rem(x)>0);
    $(a).textContent=money(l.reduce((n,x)=>n+rem(x),0));
    $(b).textContent=l.length?`${new Set(l.map(x=>x.person.trim().toLowerCase())).size} ${l.length===1?"person":"people"} · tap to open`:none;
  }
  const pk=categories.find(c=>c.type==="expense"&&/pocket/i.test(c.name));
  $("pocketHome").innerHTML=pk?periodRows(tx,pk.id).map(([n,v])=>`<div class="row"><span class="muted">${n}</span><b class="amount">${money(v)}</b></div>`).join(""):'<div class="empty">Add a “Pocket money” expense category to see totals here.</div>';
  $("moreCats").textContent=`${categories.length} categories · income, expenses, savings`;
}
function renderPeriods(tx){
  const exp=categories.filter(c=>c.type==="expense");
  const want=$("periodCat").value||settings.periodCat||exp.find(c=>c.name==="Pocket money")?.id||exp[0]?.id||"";
  $("periodCat").innerHTML=exp.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join("");$("periodCat").value=want;
  const now=new Date(),wk=ymd(new Date(now.getFullYear(),now.getMonth(),now.getDate()-6)),mo=monthNow(),yr=String(now.getFullYear());
  const l=tx.filter(t=>t.type==="expense"&&t.category===$("periodCat").value);
  const rows=[["Last 7 days",sum(l.filter(t=>t.date>=wk&&t.date<=today()))],["This month",sum(l.filter(t=>t.date.startsWith(mo)))],["This year",sum(l.filter(t=>t.date.startsWith(yr)))]];
  $("periodBox").innerHTML=rows.map(([n,v])=>`<div class="row"><span class="muted">${n}</span><b class="amount">${money(v)}</b></div>`).join("");
}

/* ---------- backup / settings ---------- */
const payload=()=>Promise.all(stores.map(async s=>[s,await all(s)])).then(entries=>({app:"Pennywise Money Tracker",formatVersion:1,createdAt:new Date().toISOString(),data:Object.fromEntries(entries)}));
function downloadBlob(text,name,type){const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function doBackup(){downloadBlob(JSON.stringify(await payload(),null,2),`pennywise-backup-${today()}.json`,"application/json");await saveSettings({lastBackup:new Date().toISOString()});renderAll();toast("Backup downloaded.")}
$("exportBtn").onclick=doBackup;$("bannerBackup").onclick=doBackup;
$("importBtn").onclick=()=>$("importFile").click();
$("importFile").onchange=async e=>{
  const f=e.target.files[0];e.target.value="";if(!f)return;
  try{
    const p=JSON.parse(await f.text());
    if(p.app!=="Pennywise Money Tracker"||p.formatVersion!==1||!p.data||stores.some(s=>p.data[s]!==undefined&&!Array.isArray(p.data[s])))throw 0;
    for(const s of stores)for(const r of (p.data[s]||[]))if(!r||typeof r.id!=="string")throw 0;
    if(!confirm("Restore this backup? Current tracker data will be replaced."))return;
    for(const s of stores){await clearStore(s);for(const r of (p.data[s]||[]))await put(s,r)}
    settings=(await all("settings")).find(x=>x.id==="main")||{};currency=settings.currency||"৳";$("currency").value=currency;applyLook();lockFlag(!!settings.pinHash);
    await initDefaults();await renderAll();toast("Backup restored.");
  }catch{toast("Invalid or unsupported backup file.")}
};
$("folderBtn").onclick=async()=>{if(!window.showDirectoryPicker){toast("Folder access is not supported here. Download a backup instead.");return}try{folder=await showDirectoryPicker({mode:"readwrite"});$("folderInfo").textContent="Selected: "+folder.name}catch(e){if(e.name!=="AbortError")toast("Folder permission not granted.")}};
$("folderSaveBtn").onclick=async()=>{if(!folder){toast("Choose a folder first.");return}try{const f=await folder.getFileHandle(`pennywise-backup-${today()}-${Date.now()}.json`,{create:true}),w=await f.createWritable();await w.write(JSON.stringify(await payload(),null,2));await w.close();await saveSettings({lastBackup:new Date().toISOString()});renderAll();toast("Backup saved to folder.")}catch{toast("Could not write to that folder.")}};
$("saveCurrency").onclick=async()=>{currency=$("currency").value;await saveSettings({currency});renderAll();toast("Currency updated.")};
function syncBar(){const bg=getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();document.querySelector('meta[name="theme-color"]')?.setAttribute("content",bg)}
/* ---------- app lock ---------- */
const hashPin=async(pin,salt)=>{const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(salt+":"+pin));return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,"0")).join("")};
let lockBuf="",fails=0,lockedUntil=0,hiddenAt=0,pinMode="set";
function drawDots(){const n=settings.pinLen||4;$("lockDots").innerHTML=Array.from({length:n},(_,i)=>`<i class="${i<lockBuf.length?"f":""}"></i>`).join("")}
function showLock(){if(!settings.pinHash)return;lockBuf="";$("lockMsg").textContent="Your records are locked.";drawDots();$("lock").classList.remove("hidden");document.documentElement.classList.add("locked");document.body.style.overflow="hidden"}
function hideLock(){$("lock").classList.add("hidden");document.documentElement.classList.remove("locked");renderAll();document.body.style.overflow="";lockBuf="";fails=0}
async function pressKey(k){
  if(Date.now()<lockedUntil){$("lockMsg").textContent=`Too many tries. Wait ${Math.ceil((lockedUntil-Date.now())/1000)}s.`;return}
  if(k==="del")lockBuf=lockBuf.slice(0,-1);else if(lockBuf.length<(settings.pinLen||4))lockBuf+=k;
  drawDots();
  if(lockBuf.length===(settings.pinLen||4)){
    if(await hashPin(lockBuf,settings.pinSalt)===settings.pinHash){hideLock();return}
    fails++;lockBuf="";drawDots();$("lockDots").classList.remove("shake");void $("lockDots").offsetWidth;$("lockDots").classList.add("shake");
    if(fails>=5){lockedUntil=Date.now()+30000;fails=0;$("lockMsg").textContent="Too many tries. Wait 30 seconds."}else $("lockMsg").textContent="Wrong PIN. Try again.";
  }
}
$("lockKeys").innerHTML=[1,2,3,4,5,6,7,8,9].map(n=>`<button data-k="${n}">${n}</button>`).join("")+'<span></span><button data-k="0">0</button><button class="ghost" data-k="del" aria-label="Delete">⌫</button>';
$("lockKeys").onclick=e=>{const b=e.target.closest("[data-k]");if(b)pressKey(b.dataset.k)};
document.addEventListener("keydown",e=>{if($("lock").classList.contains("hidden"))return;if(/^[0-9]$/.test(e.key))pressKey(e.key);else if(e.key==="Backspace")pressKey("del")});
document.addEventListener("visibilitychange",()=>{if(document.hidden)hiddenAt=Date.now();else if(settings.pinHash&&hiddenAt&&Date.now()-hiddenAt>60000)showLock()});
$("forgotPin").onclick=async()=>{
  if(!confirm("Erase ALL data in this app and remove the PIN? You can restore a backup file afterwards. This cannot be undone."))return;
  for(const st of stores)await clearStore(st);settings={};lockFlag(false);currency="৳";await initDefaults();hideLock();applyLook();await renderAll();updatePinUI();toast("App data erased. You can restore a backup now.");
};
function updatePinUI(){const on=!!settings.pinHash;$("pinStatus").textContent=on?"PIN is on. The app locks when you open it or return after a minute away.":"Ask for a PIN when the app opens.";$("pinSetBtn").textContent=on?"Change PIN":"Set PIN";$("pinOffBtn").classList.toggle("hidden",!on)}
function openPin(mode){
  if(!crypto?.subtle){toast("PIN lock needs a secure page (https). Use your installed app link.");return}
  pinMode=mode;$("pinForm").reset();$("pinFormBox").classList.remove("hidden");
  const has=!!settings.pinHash;
  $("pinCurWrap").classList.toggle("hidden",!has);$("pinCur").required=has;
  $("pinNewWrap").classList.toggle("hidden",mode==="off");$("pinNew2Wrap").classList.toggle("hidden",mode==="off");
  $("pinNew").required=$("pinNew2").required=mode!=="off";
  $("pinTitle").textContent=mode==="off"?"Turn off PIN":has?"Change PIN":"Set a PIN";
  ($(has?"pinCur":"pinNew")).focus();
}
$("pinSetBtn").onclick=()=>openPin("set");$("pinOffBtn").onclick=()=>openPin("off");$("cancelPin").onclick=()=>$("pinFormBox").classList.add("hidden");
$("pinForm").onsubmit=async e=>{
  e.preventDefault();
  if(settings.pinHash&&await hashPin($("pinCur").value,settings.pinSalt)!==settings.pinHash){toast("Current PIN is wrong.");return}
  if(pinMode==="off"){await saveSettings({pinHash:"",pinSalt:"",pinLen:0});lockFlag(false);toast("PIN turned off.")}
  else{
    const a=$("pinNew").value,b=$("pinNew2").value;
    if(!/^[0-9]{4,6}$/.test(a)){toast("Use 4 to 6 digits.");return}
    if(a!==b){toast("The two PINs do not match.");return}
    const salt=uid();await saveSettings({pinSalt:salt,pinHash:await hashPin(a,salt),pinLen:a.length});lockFlag(true);toast("PIN saved.");
  }
  $("pinFormBox").classList.add("hidden");updatePinUI();
};

const APP_VERSION="v11 - clean themes";
const PALETTES=[["green","Classic","std","#1d7a58","#e3f1ea"],["blue","Ocean","boys","#2563eb","#e3ecfd"],["slate","Graphite","boys","#3f4a59","#e6e9ed"],["navy","Navy","boys","#1f3a6b","#e2e8f4"],["pink","Blossom","girls","#c2467a","#fbe3ec"],["lilac","Lilac","girls","#7a5cc7","#ece6fa"],["peach","Peach","girls","#d2693f","#fbe6da"]];
const OLD_PALETTE={sport:"blue",exec:"navy",tech:"slate",funny:"blue",dreamy:"lilac",rosegold:"pink",bubbly:"pink",botanical:"peach"};
function themeSet(t){const a=t==="system"?(matchMedia("(prefers-color-scheme:dark)").matches?"dark":"light"):t;document.documentElement.dataset.theme=a;$("theme").value=t;syncBar();themeIcons()}
function paletteSet(p){p=OLD_PALETTE[p]||p;if(!PALETTES.some(x=>x[0]===p))p="green";document.documentElement.dataset.palette=p;renderSwatches(p);syncBar()}
function applyLook(){const pal=OLD_PALETTE[settings.palette]||settings.palette||"green";themeSet(settings.theme||"light");paletteSet(pal);try{localStorage.setItem("pw_theme",settings.theme||"light");localStorage.setItem("pw_palette",pal)}catch{}}
const lockFlag=on=>{try{on?localStorage.setItem("pw_lock","1"):localStorage.removeItem("pw_lock")}catch{}};
// toggle icon follows the mode: moon in light mode (tap for dark), sun in dark mode (tap for light)
function themeIcons(){const dark=document.documentElement.dataset.theme==="dark";$("themeBtnTop").textContent=dark?"☀":"☾";$("themeBtnTop").setAttribute("aria-label",dark?"Switch to light mode":"Switch to dark mode");$("themeBtn").textContent=dark?"☀ Light mode":"☾ Dark mode"}
function renderSwatches(cur){for(const [box,g] of [["swStd","std"],["swBoys","boys"],["swGirls","girls"]])if($(box))$(box).innerHTML=PALETTES.filter(p=>p[2]===g).map(p=>`<button class="sw ${p[0]===cur?"on":""}" data-p="${p[0]}" aria-label="${p[1]} theme"><i style="background:linear-gradient(135deg,${p[3]} 55%,${p[4]} 55%)"></i>${p[1]}</button>`).join("");{const g=$("swGirls");if(g&&!$("verTag")){const v=document.createElement("div");v.id="verTag";v.className="muted small";v.style.marginTop="10px";g.after(v)}if($("verTag"))$("verTag").textContent="App version: "+APP_VERSION}document.querySelectorAll(".sw").forEach(b=>b.onclick=async()=>{paletteSet(b.dataset.p);try{localStorage.setItem("pw_palette",b.dataset.p)}catch{};await saveSettings({palette:b.dataset.p})})}
$("theme").onchange=async()=>{themeSet($("theme").value);try{localStorage.setItem("pw_theme",$("theme").value)}catch{};await saveSettings({theme:$("theme").value})};
$("themeBtnTop").onclick=$("themeBtn").onclick=async()=>{const next=document.documentElement.dataset.theme==="dark"?"light":"dark";themeSet(next);try{localStorage.setItem("pw_theme",next)}catch{};await saveSettings({theme:next})};
async function updateStorage(){if(navigator.storage?.estimate){try{const e=await navigator.storage.estimate();$("storageEstimate").textContent=`${(e.usage/1048576).toFixed(2)} MB / ${(e.quota/1048576).toFixed(0)} MB`}catch{}}}
$("persistBtn").onclick=async()=>{if(navigator.storage?.persist){const ok=await navigator.storage.persist();toast(ok?"Persistent storage granted.":"Browser did not grant persistent storage.")}else toast("Not supported by this browser.")};
$("clearBtn").onclick=async()=>{if(confirm("Delete ALL Pennywise data from this browser? This cannot be undone. Export a backup first if needed.")){for(const s of stores)await clearStore(s);settings={};currency="৳";$("currency").value=currency;await initDefaults();renderAll();toast("App data cleared.")}};
window.addEventListener("online",()=>$("net").textContent="Online · local storage");
window.addEventListener("offline",()=>$("net").textContent="Offline · local storage");
window.addEventListener("hashchange",()=>{const h=location.hash.slice(1);if(titles[h])nav(h)});
if("serviceWorker"in navigator&&location.protocol!=="file:")navigator.serviceWorker.register("./sw.js").catch(()=>{});

(async()=>{
  try{
    db=await openDB();await initDefaults();
    settings=(await all("settings")).find(x=>x.id==="main")||{};
    currency=settings.currency||"৳";$("currency").value=currency;applyLook();updatePinUI();lockFlag(!!settings.pinHash);if(settings.pinHash)showLock();else document.documentElement.classList.remove("locked");
    $("txnDate").value=today();$("loanDate").value=today();
    $("net").textContent=navigator.onLine?"Online · local storage":"Offline · local storage";
    const h=location.hash.slice(1);nav(titles[h]?h:"dashboard");
  }catch(e){document.documentElement.classList.remove("locked");toast("Could not open local database. Try a current browser.")}
})();
})();
