(()=>{"use strict";
const DB="pennywise-db",VER=1,stores=["transactions","categories","goals","loans","settings"];
let db,folder=null,currency="৳",categories=[],settings={};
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
const titles={dashboard:"Home",transactions:"Activity",loans:"Loans",budgets:"Goals",more:"More",categories:"Categories",backup:"Backup & settings",reports:"Reports"};
// bottom-tab / sidebar buttons stay highlighted for every page in their group
const groups={more:["more","categories","backup","reports"]};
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
  const [tx,goals,loans]=await Promise.all([all("transactions"),all("goals"),all("loans")]);
  renderDashboard(tx);renderTransactions(tx);renderCategories();renderGoals(goals,tx);renderLoans(loans);renderHome(tx,loans);renderReports(tx);fillCategorySelects();updateStorage();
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
  $("goalCategory").innerHTML='<option value="">Not linked</option>'+categories.filter(c=>c.type==="expense"||c.type==="saving").map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join("");
  $("goalCategory").value=g;
}
function syncSeg(){document.querySelectorAll("#typeSeg button").forEach(b=>b.classList.toggle("active",b.dataset.type===$("txnType").value))}
document.querySelectorAll("#typeSeg button").forEach(b=>b.onclick=()=>{$("txnType").value=b.dataset.type;syncSeg();$("txnCategory").value="";fillCategorySelects()});
function showTxn(){$("txnForm").classList.remove("hidden");$("txnFormEl").reset();$("txnId").value="";$("txnDate").value=today();$("txnType").value="expense";syncSeg();fillCategorySelects();$("txnFormTitle").textContent="Add transaction";$("txnAmount").focus()}
$("showTxnForm").onclick=()=>{try{navigator.vibrate?.(8)}catch{}showTxn()};
$("cancelTxn").onclick=()=>$("txnForm").classList.add("hidden");
$("txnType").onchange=()=>{$("txnCategory").value="";fillCategorySelects()};
$("filterMonth").onchange=renderAll;$("filterType").onchange=renderAll;$("txnSearch").oninput=renderAll;
async function editTxn(id){
  const t=(await all("transactions")).find(x=>x.id===id);if(!t)return;
  $("txnForm").classList.remove("hidden");$("txnId").value=t.id;$("txnType").value=t.type;syncSeg();$("txnCategory").value="";fillCategorySelects();
  $("txnAmount").value=t.amount;$("txnDate").value=t.date;$("txnCategory").value=t.category;$("txnParty").value=t.party||"";$("txnMethod").value=t.method||"";$("txnNote").value=t.note||"";
  $("txnFormTitle").textContent="Edit transaction";
}
$("txnFormEl").onsubmit=async e=>{
  e.preventDefault();
  const id=$("txnId").value||uid(),type=$("txnType").value,cat=categories.find(c=>c.id===$("txnCategory").value);
  if(!cat){toast("Please choose a category for this transaction.");return}
  const amount=Number($("txnAmount").value);
  if(!(amount>0)){toast("Enter an amount greater than zero.");return}
  const old=(await all("transactions")).find(t=>t.id===id);
  await put("transactions",{id,type,amount,date:$("txnDate").value,category:cat.id,categoryName:cat.name,party:$("txnParty").value.trim(),method:$("txnMethod").value,note:$("txnNote").value.trim(),created:old?.created||Date.now(),updated:Date.now()});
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
function renderGoals(goals,tx){
  const cardOf=g=>{
    const isBudget=g.type==="budget";
    const linked=categories.find(c=>c.id===g.category),spendTarget=!isBudget&&linked?.type==="expense";
    const current=isBudget?sum(monthTx(tx,monthNow()).filter(t=>t.type==="expense"&&(!g.category||t.category===g.category))):sum(tx.filter(t=>t.type===(spendTarget?"expense":"saving")&&(!g.category||t.category===g.category)));
    const pct=Math.min(100,current/g.amount*100),rawPct=current/g.amount*100;
    const cls=isBudget?(rawPct>100?"over":rawPct>=80?"warn":""):"";
    let hint="";
    if(isBudget){const left=g.amount-current;hint=left>=0?`${money(left)} left this month`:`Over budget by ${money(-left)}`}
    else{const left=g.amount-current;if(left<=0)hint="Target reached";else if(g.date){const now=new Date(),end=new Date(g.date+"T12:00:00");const months=Math.max(1,(end.getFullYear()-now.getFullYear())*12+end.getMonth()-now.getMonth());hint=end<now?`${money(left)} still to go (target date passed)`:`Save about ${money(left/months)} a month to reach it`}else hint=`${money(left)} still to go`}
    return `<article class="card"><div class="cardtop"><h3>${esc(g.name)}</h3><span class="tag">${g.group?esc(g.group):isBudget?"Monthly budget":"Target"}${g.group?" · "+(isBudget?"Monthly budget":"Target"):""}${g.category?" · "+esc(catName(g.category)):""}</span></div><div class="metric">${money(current)} <span class="muted small">/ ${money(g.amount)}</span></div><div class="progress"><i class="${cls}" style="width:${pct}%"></i></div><div class="muted small">${isBudget?"Used":spendTarget?"Spent":"Saved"} ${rawPct.toFixed(0)}% · ${esc(hint)}</div>${g.date?`<div class="muted small">Target date: ${dateLabel(g.date)}</div>`:""}<div class="actions" style="margin-top:10px"><button class="btn sm" data-edit-goal="${g.id}">Edit</button><button class="btn sm danger" data-del-goal="${g.id}">Delete</button></div></article>`;
  };
  const secs={};goals.forEach(g=>{const k=g.type==="budget"?"Monthly budgets":(g.group||"Other targets");(secs[k]=secs[k]||[]).push(g)});
  const order=["Monthly budgets","Shopping","Savings — liquid","Savings — investment","Trips — domestic","Trips — international","Other targets"];
  $("goalList").innerHTML=goals.length?order.filter(k=>secs[k]).map(k=>`<div class="sechead"><h3>${esc(k)}</h3><span class="muted small">${secs[k].length}</span></div><div class="grid">${secs[k].map(cardOf).join("")}</div>`).join(""):'<div class="empty">No goals yet. Tap a shortcut above, such as Shopping or Trip, to add your first one.</div>';
  document.querySelectorAll("[data-edit-goal]").forEach(b=>b.onclick=()=>{const g=goals.find(x=>x.id===b.dataset.editGoal);if(!g)return;$("goalFormBox").classList.remove("hidden");fillCategorySelects();$("goalId").value=g.id;$("goalName").value=g.name;$("goalType").value=g.type;$("goalAmount").value=g.amount;$("goalCategory").value=g.category||"";$("goalGroup").value=g.group||"";$("goalDate").value=g.date||"";$("goalTitle").textContent="Edit budget or target";window.scrollTo({top:0,behavior:"smooth"})});
  document.querySelectorAll("[data-del-goal]").forEach(b=>b.onclick=async()=>{if(confirm("Delete this goal?")){await del("goals",b.dataset.delGoal);renderAll()}});
}
$("addGoalBtn").onclick=()=>{$("goalFormBox").classList.remove("hidden");$("goalForm").reset();$("goalId").value="";$("goalTitle").textContent="New budget or target";fillCategorySelects();$("goalName").focus()};
document.querySelectorAll("#goalChips .chip").forEach(c=>c.onclick=()=>{
  $("goalFormBox").classList.remove("hidden");$("goalForm").reset();$("goalId").value="";fillCategorySelects();
  const a=c.dataset.area;
  if(a==="__budget"){$("goalType").value="budget";$("goalTitle").textContent="New monthly budget"}
  else{$("goalType").value="target";$("goalGroup").value=a;$("goalName").value=a.replace(" — "," ");$("goalTitle").textContent="New target: "+a}
  $("goalAmount").focus();
});
$("cancelGoal").onclick=()=>$("goalFormBox").classList.add("hidden");
$("goalForm").onsubmit=async e=>{e.preventDefault();const id=$("goalId").value||uid();await put("goals",{id,name:$("goalName").value.trim(),type:$("goalType").value,amount:Number($("goalAmount").value),category:$("goalCategory").value||"",group:$("goalGroup").value,date:$("goalDate").value});$("goalFormBox").classList.add("hidden");renderAll();toast("Goal saved.")};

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
  $("loanList").innerHTML=sorted.length?sorted.map(l=>`<div class="row" style="flex-wrap:wrap"><div style="flex:1 1 200px;min-width:0"><b>${esc(l.person)}</b> ${rem(l)===0?'<span class="tag">Settled</span>':""}<div class="muted small">${l.direction==="given"?"Lent to":"Borrowed from"} · ${dateLabel(l.date)}${l.note?" · "+esc(l.note):""}</div><div class="muted small">Principal ${money(l.amount)} · Repaid ${money(l.repaid||0)} · Remaining <b>${money(rem(l))}</b></div>${(l.payments||[]).length?`<div class="note" style="margin-top:8px">${[...l.payments].sort((a,b)=>b.date.localeCompare(a.date)).map(p=>`<div class="row" style="padding:5px 0"><span>${dateLabel(p.date)}</span><span><b>${money(p.amount)}</b> <button class="btn sm danger" data-del-pay="${l.id}|${p.id}" aria-label="Delete repayment">×</button></span></div>`).join("")}</div>`:(l.repaid?`<div class="muted small">Earlier repayments: ${money(l.repaid)} (no dates recorded)</div>`:"")}</div><div class="actions" style="flex:1 1 100%"><button class="btn sm" data-repay="${l.id}" ${rem(l)===0?"disabled":""}>Record repayment</button><button class="btn sm" data-edit-loan="${l.id}">Edit</button><button class="btn sm danger" data-del-loan="${l.id}" aria-label="Delete loan">×</button></div></div>`).join(""):'<div class="empty">No loan records yet.</div>';
  document.querySelectorAll("[data-repay]").forEach(b=>b.onclick=()=>{const l=loans.find(x=>x.id===b.dataset.repay);$("repayFormBox").classList.remove("hidden");$("repayLoan").value=l.id;$("repayAmount").value=rem(l);$("repayAmount").max=rem(l);$("repayDate").value=today();$("repayTitle").textContent=`Repayment · ${l.person} (remaining ${money(rem(l))})`;window.scrollTo({top:0,behavior:"smooth"});$("repayAmount").focus()});
  document.querySelectorAll("[data-del-pay]").forEach(b=>b.onclick=async()=>{const [lid,pid]=b.dataset.delPay.split("|"),l=loans.find(x=>x.id===lid);if(!l||!confirm("Delete this repayment?"))return;l.payments=l.payments.filter(p=>p.id!==pid);l.repaid=sum(l.payments);await put("loans",l);renderAll()});
  document.querySelectorAll("[data-edit-loan]").forEach(b=>b.onclick=()=>{const l=loans.find(x=>x.id===b.dataset.editLoan);if(!l)return;$("loanFormBox").classList.remove("hidden");$("loanId").value=l.id;$("loanDirection").value=l.direction;$("loanPerson").value=l.person;$("loanAmount").value=l.amount;$("loanDate").value=l.date;$("loanNote").value=l.note||"";$("loanTitle").textContent="Edit loan";window.scrollTo({top:0,behavior:"smooth"})});
  document.querySelectorAll("[data-del-loan]").forEach(b=>b.onclick=async()=>{if(confirm("Delete this loan record?")){await del("loans",b.dataset.delLoan);renderAll()}});
}
const openLoan=dir=>{$("loanFormBox").classList.remove("hidden");$("loanForm").reset();$("loanId").value="";$("loanDirection").value=dir;$("loanDate").value=today();$("loanTitle").textContent=dir==="given"?"I gave a loan":"I borrowed money";$("loanPerson").focus()};
$("addLoanGiven").onclick=()=>openLoan("given");$("addLoanTaken").onclick=()=>openLoan("taken");
$("cancelLoan").onclick=()=>$("loanFormBox").classList.add("hidden");
$("loanForm").onsubmit=async e=>{
  e.preventDefault();
  const id=$("loanId").value||uid(),old=(await all("loans")).find(l=>l.id===id),amount=Number($("loanAmount").value);
  if(old&&amount<(old.repaid||0)){toast(`Principal cannot be less than the ${money(old.repaid)} already repaid.`);return}
  await put("loans",{id,direction:$("loanDirection").value,person:$("loanPerson").value.trim(),amount,repaid:old?.repaid||0,payments:old?.payments,date:$("loanDate").value,note:$("loanNote").value.trim()});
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
    if(p.app!=="Pennywise Money Tracker"||p.formatVersion!==1||!p.data||!stores.every(s=>Array.isArray(p.data[s])))throw 0;
    for(const s of stores)for(const r of p.data[s])if(!r||typeof r.id!=="string")throw 0;
    if(!confirm("Restore this backup? Current tracker data will be replaced."))return;
    for(const s of stores){await clearStore(s);for(const r of p.data[s])await put(s,r)}
    settings=(await all("settings")).find(x=>x.id==="main")||{};currency=settings.currency||"৳";$("currency").value=currency;themeSet(settings.theme||"light");
    await initDefaults();await renderAll();toast("Backup restored.");
  }catch{toast("Invalid or unsupported backup file.")}
};
$("folderBtn").onclick=async()=>{if(!window.showDirectoryPicker){toast("Folder access is not supported here. Download a backup instead.");return}try{folder=await showDirectoryPicker({mode:"readwrite"});$("folderInfo").textContent="Selected: "+folder.name}catch(e){if(e.name!=="AbortError")toast("Folder permission not granted.")}};
$("folderSaveBtn").onclick=async()=>{if(!folder){toast("Choose a folder first.");return}try{const f=await folder.getFileHandle(`pennywise-backup-${today()}-${Date.now()}.json`,{create:true}),w=await f.createWritable();await w.write(JSON.stringify(await payload(),null,2));await w.close();await saveSettings({lastBackup:new Date().toISOString()});renderAll();toast("Backup saved to folder.")}catch{toast("Could not write to that folder.")}};
$("saveCurrency").onclick=async()=>{currency=$("currency").value;await saveSettings({currency});renderAll();toast("Currency updated.")};
function syncBar(){const bg=getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();document.querySelector('meta[name="theme-color"]')?.setAttribute("content",bg)}
function themeSet(t){const a=t==="system"?(matchMedia("(prefers-color-scheme:dark)").matches?"dark":"light"):t;document.documentElement.dataset.theme=a;$("theme").value=t;syncBar()}
$("saveTheme").onclick=async()=>{await saveSettings({theme:$("theme").value});themeSet($("theme").value);toast("Theme saved.")};
$("themeBtnTop").onclick=$("themeBtn").onclick=async()=>{const next=document.documentElement.dataset.theme==="dark"?"light":"dark";themeSet(next);await saveSettings({theme:next})};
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
    currency=settings.currency||"৳";$("currency").value=currency;themeSet(settings.theme||"light");
    $("txnDate").value=today();$("loanDate").value=today();
    $("net").textContent=navigator.onLine?"Online · local storage":"Offline · local storage";
    const h=location.hash.slice(1);nav(titles[h]?h:"dashboard");
  }catch(e){toast("Could not open local database. Try a current browser.")}
})();
})();
