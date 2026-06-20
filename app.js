/* =====================================================================
   CrewMeet — app.js
   Dane: Supabase (auth + tabele profiles/schedules).
   UWAGA: w przeglądarce używamy WYŁĄCZNIE klucza publishable (anon).
          Klucza sekretnego (sb_secret_...) NIGDY nie wklejaj do front-endu!
   ===================================================================== */
"use strict";

/* ---------- KONFIG SUPABASE ---------- */
const SUPABASE_URL = "https://xtaggryzodtsghnivagg.supabase.co";
const SUPABASE_KEY = "sb_publishable_4aivY5UfLXTZxHcevAnqkQ_YrJv-gdI"; // publishable / anon
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
}

/* ---------- Lotniska -> miasta ---------- */
const AIRPORTS = {
  POZ:"Poznań", WRO:"Wrocław", WAW:"Warszawa", WMI:"Warszawa-Modlin", KTW:"Katowice",
  GDN:"Gdańsk", SZZ:"Szczecin", BZG:"Bydgoszcz", RZE:"Rzeszów", KRK:"Kraków",
  LUZ:"Lublin", IEG:"Zielona Góra", LCJ:"Łódź",
  AYT:"Antalya", NBE:"Enfidha", TIA:"Tirana", BOJ:"Burgas", LPA:"Gran Canaria",
  RHO:"Rodos", HRG:"Hurghada", PMI:"Palma de Mallorca", RMF:"Marsa Alam",
  ADB:"Izmir", PMO:"Palermo", FUE:"Fuerteventura", SSH:"Sharm el-Sheikh",
  TFS:"Teneryfa", ACE:"Lanzarote", CFU:"Korfu", HER:"Heraklion"
};
const cityOf = c => (c && AIRPORTS[c]) ? AIRPORTS[c] : (c||"");
const BASES = ["POZ","WRO","WAW","WMI","KTW","GDN","SZZ","BZG","RZE","KRK","LUZ","LCJ"];
const DOW_PL = ["niedz.","pon.","wt.","śr.","czw.","pt.","sob."];
const MIN=60000, HOUR=3600000, DAY=86400000;

/* ---------- Helpery czasu ---------- */
function ymd(s){ const [y,m,d]=s.split("-").map(Number); return {y,m,d}; }
function toMin(hm){ if(!hm) return 0; const p=hm.split(":"); return (+p[0])*60+(+p[1]); }
function mkDate(dateStr, hm, addDays=0){
  const {y,m,d}=ymd(dateStr); let hh=0,mm=0;
  if(hm){ const p=hm.split(":"); hh=+p[0]; mm=+p[1]; }
  return Date.UTC(y, m-1, d+addDays, hh, mm);
}
function monthBounds(monthStr){
  const [y,m]=monthStr.split("-").map(Number);
  return { start:Date.UTC(y,m-1,1,0,0), end:Date.UTC(y,m,1,0,0), y, m };
}
function fmtDT(ms){ const d=new Date(ms);
  return `${String(d.getUTCDate()).padStart(2,"0")}.${String(d.getUTCMonth()+1).padStart(2,"0")} ${String(d.getUTCHours()).padStart(2,"0")}:${String(d.getUTCMinutes()).padStart(2,"0")}`; }
function fmtDayMon(ms){ const d=new Date(ms); return `${String(d.getUTCDate()).padStart(2,"0")}.${String(d.getUTCMonth()+1).padStart(2,"0")}`; }
function fmtHM(ms){ const d=new Date(ms); return `${String(d.getUTCHours()).padStart(2,"0")}:${String(d.getUTCMinutes()).padStart(2,"0")}`; }
function fmtDur(ms){ const h=Math.floor(ms/HOUR), m=Math.round((ms%HOUR)/MIN); return h===0?`${m} min`:`${h}h ${String(m).padStart(2,"0")}m`; }

/* ---------- Silnik: wiersze -> pobyty w miastach ---------- */
function isMove(r){ return (r[1]==="flight"||r[1]==="bus") && r[3] && r[5] && r[3]!==r[5] && r[4] && r[6]; }
function buildStays(rows, base, monthStr){
  const {start,end}=monthBounds(monthStr);
  const moves=[];
  for(const r of (rows||[])){
    if(!isMove(r)) continue;
    const depMs=mkDate(r[0], r[4]);
    const addDay = toMin(r[6])<toMin(r[4]) ? 1 : 0;
    const arrMs=mkDate(r[0], r[6], addDay);
    moves.push({dep:r[3], arr:r[5], depMs, arrMs});
  }
  moves.sort((a,b)=>a.depMs-b.depMs);
  const stays=[];
  if(moves.length===0){
    stays.push({city:base, start, end});
  } else {
    stays.push({city:moves[0].dep, start, end:Math.min(moves[0].depMs,end)});
    for(let i=0;i<moves.length;i++){
      const s=moves[i].arrMs, e=(i+1<moves.length)?moves[i+1].depMs:end;
      if(e>s) stays.push({city:moves[i].arr, start:s, end:e});
    }
  }
  stays.sort((a,b)=>a.start-b.start);
  const merged=[];
  for(const s of stays){
    const last=merged[merged.length-1];
    if(last && last.city===s.city && s.start<=last.end+1) last.end=Math.max(last.end,s.end);
    else merged.push({...s});
  }
  for(const s of merged){ s.start=Math.max(s.start,start); s.end=Math.min(s.end,end); }
  return merged.filter(s=>s.end>s.start);
}
function findMeetings(staysA, staysB, thresholdMs){
  const meetings=[], near=[];
  for(const a of staysA) for(const b of staysB){
    if(a.city!==b.city) continue;
    const s=Math.max(a.start,b.start), e=Math.min(a.end,b.end), ov=e-s;
    if(ov<=0) continue;
    const rec={city:a.city, start:s, end:e, dur:ov};
    if(ov>=thresholdMs) meetings.push(rec); else near.push(rec);
  }
  meetings.sort((a,b)=>a.start-b.start); near.sort((a,b)=>a.start-b.start);
  return {meetings, near};
}
function cityAt(stays, ms){ for(const s of stays) if(ms>=s.start && ms<s.end) return s.city; return null; }

/* ---------- DANE DEMO (z dwóch PDF, lipiec 2026) ---------- */
const DEMO_PASS = "crewmeet123";
const DEMO = [
  { email:"jessica.demo@crewmeet.app", name:"Stargecka Jessica", base:"POZ", month:"2026-07", rows:[
    ["2026-07-01","flight","ENT7043","POZ","09:00","AYT","12:00"],
    ["2026-07-01","flight","ENT1206","AYT","12:45","GDN","16:05"],
    ["2026-07-02","flight","ENT4089","GDN","07:35","NBE","10:50"],
    ["2026-07-02","flight","ENT1034","NBE","11:35","GDN","14:40"],
    ["2026-07-02","bus","FARE (BUS)","GDN","16:10","POZ","19:40"],
    ["2026-07-03","reserve","Rezerwa","POZ","02:00","POZ","22:00"],
    ["2026-07-04","off","Dzień wolny","POZ","","POZ",""],
    ["2026-07-05","flight","ENT7557","POZ","16:10","AYT","19:10"],
    ["2026-07-05","flight","ENT1054","AYT","20:05","GDN","23:25"],
    ["2026-07-05","bus","FARE (BUS)","GDN","23:55","BZG","01:55"],
    ["2026-07-06","flight","ENT4005","BZG","17:05","AYT","20:20"],
    ["2026-07-06","flight","ENT4614","AYT","21:05","KTW","23:55"],
    ["2026-07-07","rest","Odpoczynek (nocleg KTW)","KTW","","KTW",""],
    ["2026-07-08","flight","ENT7927","KTW","02:15","AYT","04:55"],
    ["2026-07-08","flight","ENT7056","AYT","05:55","WAW","08:50"],
    ["2026-07-08","bus","FARE (BUS)","WAW","09:20","POZ","12:50"],
    ["2026-07-09","flight","ENT5217","POZ","09:00","TIA","11:00"],
    ["2026-07-09","flight","ENT5216","TIA","12:00","WRO","14:00"],
    ["2026-07-10","flight","ENT4985","WRO","02:40","BOJ","04:45"],
    ["2026-07-10","flight","ENT4984","BOJ","05:45","POZ","07:50"],
    ["2026-07-11","off","Dzień wolny","POZ","","POZ",""],
    ["2026-07-12","reserve","Rezerwa","POZ","02:00","POZ","22:00"],
    ["2026-07-13","reserve","Rezerwa","POZ","02:00","POZ","22:00"],
    ["2026-07-14","flight","ENT5009","POZ","05:00","LPA","10:25"],
    ["2026-07-14","flight","ENT5010","LPA","11:10","POZ","16:15"],
    ["2026-07-15","reserve","Rezerwa","POZ","02:00","POZ","22:00"],
    ["2026-07-16","flight","ENT4501","POZ","00:05","NBE","03:00"],
    ["2026-07-16","flight","ENT4090","NBE","03:45","GDN","06:50"],
    ["2026-07-17","flight","ENT7115","GDN","08:10","RHO","11:15"],
    ["2026-07-17","flight","ENT7050","RHO","12:15","POZ","15:20"],
    ["2026-07-18","off","Dzień wolny","POZ","","POZ",""],
    ["2026-07-19","off","Dzień wolny","POZ","","POZ",""],
    ["2026-07-20","flight","ENT7333","POZ","16:05","HRG","20:30"],
    ["2026-07-20","flight","ENT7332","HRG","21:30","KTW","02:00"],
    ["2026-07-21","bus","FARE (BUS)","KTW","02:30","WRO","04:30"],
    ["2026-07-22","flight","ENT5165","WRO","04:25","AYT","07:20"],
    ["2026-07-22","flight","ENT7502","AYT","08:15","SZZ","11:45"],
    ["2026-07-22","bus","FARE (BUS)","SZZ","12:15","POZ","15:15"],
    ["2026-07-23","off","OFF on request","POZ","","POZ",""],
    ["2026-07-24","off","OFF on request","POZ","","POZ",""],
    ["2026-07-25","off","OFF on request","POZ","","POZ",""],
    ["2026-07-26","off","OFF on request","POZ","","POZ",""],
    ["2026-07-27","reserve","Rezerwa","POZ","02:00","POZ","22:00"],
    ["2026-07-28","reserve","Rezerwa","POZ","02:00","POZ","22:00"],
    ["2026-07-29","flight","ENT4101","POZ","00:30","AYT","03:30"],
    ["2026-07-29","flight","ENT4164","AYT","04:15","BZG","07:40"],
    ["2026-07-29","bus","FARE (BUS)","BZG","08:10","WRO","11:30"],
    ["2026-07-30","flight","ENT5215","WRO","03:00","TIA","05:00"],
    ["2026-07-30","flight","ENT5218","TIA","05:50","POZ","08:05"],
    ["2026-07-31","reserve","Rezerwa","POZ","02:00","POZ","22:00"]
  ]},
  { email:"julia.demo@crewmeet.app", name:"Sołtysik Julia", base:"WRO", month:"2026-07", rows:[
    ["2026-07-01","off","Dzień wolny","WRO","","WRO",""],
    ["2026-07-02","off","Dzień wolny","WRO","","WRO",""],
    ["2026-07-03","reserve","Rezerwa","WRO","02:00","WRO","22:00"],
    ["2026-07-04","reserve","Rezerwa","WRO","02:00","WRO","22:00"],
    ["2026-07-05","off","Wolna niedziela","WRO","","WRO",""],
    ["2026-07-06","off","Dzień wolny","WRO","","WRO",""],
    ["2026-07-07","reserve","Rezerwa","WRO","02:00","WRO","22:00"],
    ["2026-07-08","flight","ENT7071","WRO","04:10","PMI","06:50"],
    ["2026-07-08","flight","ENT7072","PMI","07:55","WRO","10:35"],
    ["2026-07-09","flight","ENT4103","WRO","01:50","HRG","06:00"],
    ["2026-07-09","flight","ENT4442","HRG","07:00","KTW","11:25"],
    ["2026-07-09","bus","FARE (BUS)","KTW","11:55","RZE","14:55"],
    ["2026-07-10","flight","ENT5547","RZE","11:30","RHO","14:05"],
    ["2026-07-10","flight","ENT7274","RHO","15:05","WRO","17:55"],
    ["2026-07-11","flight","ENT5747","WRO","07:45","RMF","12:15"],
    ["2026-07-11","flight","ENT5744","RMF","13:15","POZ","18:10"],
    ["2026-07-11","bus","FARE (BUS)","POZ","18:40","IEG","20:10"],
    ["2026-07-12","flight","ENT4179","IEG","11:45","RMF","16:20"],
    ["2026-07-12","flight","ENT4178","RMF","17:20","KTW","21:55"],
    ["2026-07-12","bus","FARE (BUS)","KTW","22:25","WRO","00:25"],
    ["2026-07-13","reserve","Rezerwa","WRO","02:00","WRO","22:00"],
    ["2026-07-14","off","Dzień wolny","WRO","","WRO",""],
    ["2026-07-15","off","Dzień wolny","WRO","","WRO",""],
    ["2026-07-16","off","Dzień wolny","WRO","","WRO",""],
    ["2026-07-17","off","Dzień wolny","WRO","","WRO",""],
    ["2026-07-18","flight","ENT5747","WRO","07:45","RMF","12:15"],
    ["2026-07-18","flight","ENT5744","RMF","13:15","POZ","18:10"],
    ["2026-07-18","bus","FARE (BUS)","POZ","18:40","IEG","20:10"],
    ["2026-07-19","flight","ENT4179","IEG","11:45","RMF","16:20"],
    ["2026-07-19","flight","ENT4178","RMF","17:20","KTW","21:55"],
    ["2026-07-19","bus","FARE (BUS)","KTW","22:25","WRO","00:25"],
    ["2026-07-20","reserve","Rezerwa","WRO","02:00","WRO","22:00"],
    ["2026-07-21","flight","ENT4337","WRO","00:05","ADB","02:35"],
    ["2026-07-21","flight","ENT4106","ADB","03:25","RZE","06:05"],
    ["2026-07-21","flight","ENT4105","RZE","17:40","ADB","20:10"],
    ["2026-07-21","flight","ENT4338","ADB","20:55","WRO","23:45"],
    ["2026-07-22","reserve","Rezerwa","WRO","02:00","WRO","22:00"],
    ["2026-07-23","off","Dzień wolny","WRO","","WRO",""],
    ["2026-07-24","off","Dzień wolny","WRO","","WRO",""],
    ["2026-07-25","standby","Tel. standby","WRO","10:00","WRO","22:00"],
    ["2026-07-26","flight","ENT5237","WRO","16:35","PMO","18:55"],
    ["2026-07-26","flight","ENT5238","PMO","20:05","WRO","22:25"],
    ["2026-07-27","flight","ENT5333","WRO","13:50","FUE","19:00"],
    ["2026-07-27","flight","ENT5334","FUE","19:50","WRO","00:40"],
    ["2026-07-28","reserve","Rezerwa","WRO","02:00","WRO","22:00"],
    ["2026-07-29","reserve","Rezerwa","WRO","02:00","WRO","22:00"],
    ["2026-07-30","flight","ENT4103","WRO","01:50","HRG","06:00"],
    ["2026-07-30","flight","ENT4442","HRG","07:00","KTW","11:25"],
    ["2026-07-30","bus","FARE (BUS)","KTW","11:40","RZE","14:40"],
    ["2026-07-31","flight","ENT5547","RZE","11:30","RHO","14:05"],
    ["2026-07-31","flight","ENT7274","RHO","15:05","WRO","17:55"]
  ]}
];

/* =====================================================================
   UI helpers / stan
   ===================================================================== */
const $  = s=>document.querySelector(s);
const $$ = s=>Array.from(document.querySelectorAll(s));
function initials(name){ const p=(name||"").trim().split(/\s+/); return ((p[0]||"")[0]||"") + ((p[1]||"")[0]||""); }
function shortName(n){ n=n||""; return n.length>16 ? n.slice(0,15)+"…" : n; }

let ME = null;            // {id,email,name,base}
let MONTH = "2026-07";    // miesiąc grafiku
let ROWS = [];            // wiersze grafiku bieżącego miesiąca
let MEET_MONTH = "2026-07";
let PEOPLE = [];          // wszyscy użytkownicy (na potrzeby spotkań)
let MEET_MODE = "pair";
let SEEDING = false;
let ENTERED = false;

/* =====================================================================
   AUTH
   ===================================================================== */
$$("#authtabs button").forEach(b=>b.addEventListener("click",()=>{
  const m=b.dataset.auth;
  $$("#authtabs button").forEach(x=>x.classList.toggle("active",x===b));
  $("#loginForm").classList.toggle("hidden", m!=="login");
  $("#regForm").classList.toggle("hidden", m!=="register");
  $("#authMsg").textContent="";
}));

$("#loginForm").addEventListener("submit", async e=>{
  e.preventDefault();
  const email=$("#liEmail").value.trim(), password=$("#liPass").value;
  setMsg("#authMsg","Logowanie…");
  const {error}=await sb.auth.signInWithPassword({email,password});
  if(error) setMsg("#authMsg", tlErr(error.message), "err");
  else setMsg("#authMsg","");
});

$("#regForm").addEventListener("submit", async e=>{
  e.preventDefault();
  const name=$("#rgName").value.trim(), email=$("#rgEmail").value.trim(), password=$("#rgPass").value;
  if(password.length<6){ setMsg("#authMsg","Hasło musi mieć min. 6 znaków.","err"); return; }
  setMsg("#authMsg","Zakładam konto…");
  const {data,error}=await sb.auth.signUp({email,password});
  if(error){ setMsg("#authMsg", tlErr(error.message), "err"); return; }
  if(data.user){
    await sb.from("profiles").upsert({id:data.user.id, email, full_name:name||email});
  }
  if(!data.session){
    setMsg("#authMsg","Konto utworzone. Jeśli wymagane jest potwierdzenie e-mail — sprawdź skrzynkę, a potem zaloguj się.","ok");
  } else {
    setMsg("#authMsg","");
  }
});

$("#logout").addEventListener("click", async ()=>{ await sb.auth.signOut(); });

$("#seedDemo").addEventListener("click", seedDemo);
async function seedDemo(){
  const btn=$("#seedDemo");
  SEEDING=true; btn.disabled=true;
  setMsg("#seedMsg",'<span class="spin"></span> Tworzę konta demo…');
  try{
    for(const d of DEMO){
      let res=await sb.auth.signUp({email:d.email, password:DEMO_PASS});
      if(res.error && /(registered|exists)/i.test(res.error.message)){
        res=await sb.auth.signInWithPassword({email:d.email, password:DEMO_PASS});
      }
      if(res.error) throw new Error(d.email+": "+res.error.message);
      const uid=res.data.user.id;
      const e1=await sb.from("profiles").upsert({id:uid, email:d.email, full_name:d.name, base:d.base});
      if(e1.error) throw new Error("profiles: "+e1.error.message);
      const e2=await sb.from("schedules").upsert({user_id:uid, month:d.month, rows:d.rows});
      if(e2.error) throw new Error("schedules: "+e2.error.message);
    }
    await sb.auth.signOut();
    setMsg("#seedMsg","Gotowe ✓ Zaloguj się: <b>jessica.demo@crewmeet.app</b> lub <b>julia.demo@crewmeet.app</b> (hasło <b>crewmeet123</b>).","ok");
  }catch(err){
    setMsg("#seedMsg","Błąd: "+err.message+". Upewnij się, że w Supabase wykonano SQL i wyłączono potwierdzanie e-mail.","err");
  }finally{
    SEEDING=false; btn.disabled=false; showAuth();
  }
}

function tlErr(m){
  if(/Invalid login/i.test(m)) return "Błędny e-mail lub hasło.";
  if(/Email not confirmed/i.test(m)) return "E-mail niepotwierdzony. Wyłącz potwierdzanie w Supabase albo potwierdź link z maila.";
  if(/already registered/i.test(m)) return "Ten e-mail jest już zarejestrowany — zaloguj się.";
  return m;
}
function setMsg(sel, html, cls){ const el=$(sel); el.innerHTML=html||""; el.className="msg"+(cls?(" "+cls):""); }

/* ---------- reakcja na zmianę sesji ---------- */
sb.auth.onAuthStateChange((_event, session)=>{
  if(SEEDING) return;
  if(session && session.user) enterApp(session);
  else showAuth();
});
sb.auth.getSession().then(({data})=>{
  if(data.session && !SEEDING) enterApp(data.session);
  else showAuth();
});

let CUR_UID=null;
function showAuth(){
  ENTERED=false; ME=null; CUR_UID=null;
  $("#app").classList.add("hidden");
  $("#auth").classList.remove("hidden");
}

async function enterApp(session){
  if(CUR_UID===session.user.id && ENTERED) return; // już wejdziemy raz dla tej sesji
  CUR_UID=session.user.id;
  $("#auth").classList.add("hidden");
  $("#app").classList.remove("hidden");
  ME = { id:session.user.id, email:session.user.email, name:session.user.email, base:"POZ" };
  await loadProfile();
  $("#whoEmail").textContent=ME.email;
  $("#whoAv").textContent=initials(ME.name||ME.email)||"·";
  renderProfile();
  MONTH=$("#rMonth").value||"2026-07";
  await loadRoster();
  if(!ENTERED){ switchTab("profile"); ENTERED=true; }
}

async function loadProfile(){
  const {data,error}=await sb.from("profiles").select("*").eq("id",ME.id).maybeSingle();
  if(error){ console.warn(error); }
  if(data){ ME.name=data.full_name||ME.email; ME.base=data.base||"POZ"; }
  else { await sb.from("profiles").upsert({id:ME.id, email:ME.email, full_name:ME.email}); ME.name=ME.email; ME.base="POZ"; }
}

/* =====================================================================
   TABS
   ===================================================================== */
function switchTab(t){
  $$("#tabs button").forEach(b=>b.classList.toggle("active",b.dataset.tab===t));
  ["profile","roster","meet"].forEach(p=>$("#page-"+p).classList.toggle("hidden",p!==t));
  if(t==="meet") refreshMeet();
}
$$("#tabs button").forEach(b=>b.addEventListener("click",()=>switchTab(b.dataset.tab)));

/* =====================================================================
   PROFIL
   ===================================================================== */
function renderProfile(){
  $("#pAv").textContent=initials(ME.name||ME.email)||"·";
  $("#pName").textContent=ME.name||ME.email;
  $("#pEmailTxt").textContent=ME.email;
  $("#pName2").value = (ME.name && ME.name!==ME.email) ? ME.name : "";
  const sel=$("#pBase"); sel.innerHTML="";
  BASES.forEach(b=>{
    const o=document.createElement("option");
    o.value=b; o.textContent=`${b} — ${cityOf(b)}`;
    if(b===ME.base) o.selected=true; sel.appendChild(o);
  });
}
$("#pSave").addEventListener("click", async ()=>{
  ME.base=$("#pBase").value;
  const nm=$("#pName2").value.trim();
  ME.name = nm || ME.email;
  const {error}=await sb.from("profiles").upsert({id:ME.id, email:ME.email, full_name:ME.name, base:ME.base, updated_at:new Date().toISOString()});
  if(error){ alert("Błąd zapisu profilu: "+error.message); return; }
  $("#whoAv").textContent=initials(ME.name)||"·";
  renderProfile();
  const t=$("#pSaved"); t.classList.remove("hidden"); setTimeout(()=>t.classList.add("hidden"),1500);
});

/* =====================================================================
   GRAFIK
   ===================================================================== */
const KINDS=[["flight","Lot"],["bus","Bus/FARE"],["off","Wolne"],["reserve","Rezerwa"],["standby","Standby"],["rest","Odpoczynek"]];
function labelKind(k){ const f=KINDS.find(x=>x[0]===k); return f?f[1].toUpperCase():(k||"").toUpperCase(); }

async function loadRoster(){
  const {data,error}=await sb.from("schedules").select("rows").eq("user_id",ME.id).eq("month",MONTH).maybeSingle();
  if(error){ console.warn(error); }
  ROWS = (data && Array.isArray(data.rows)) ? data.rows.map(r=>r.slice()) : [];
  renderRoster();
}
function renderRoster(){
  const body=$("#rosterBody"); body.innerHTML="";
  ROWS.forEach((r,idx)=>body.appendChild(rosterRow(r,idx)));
  $("#rCount").textContent=`· ${ROWS.length} wierszy`;
  if($("#prevCard") && !$("#prevCard").classList.contains("hidden")) renderPreview();
}
function rosterRow(r,idx){
  const tr=document.createElement("tr");
  let dow=""; try{ const {y,m,d}=ymd(r[0]); dow=DOW_PL[new Date(Date.UTC(y,m-1,d)).getUTCDay()]; }catch(e){}
  let td=document.createElement("td"); td.className="day";
  td.innerHTML=`<input value="${r[0]||""}" data-i="${idx}" data-f="0" style="width:104px"><div class="dow">${dow}</div>`; tr.appendChild(td);
  td=document.createElement("td");
  const sel=document.createElement("select"); sel.dataset.i=idx; sel.dataset.f="1"; sel.style.width="92px";
  KINDS.forEach(([v,l])=>{const o=document.createElement("option");o.value=v;o.textContent=l;if(v===r[1])o.selected=true;sel.appendChild(o);});
  td.appendChild(sel); tr.appendChild(td);
  td=document.createElement("td"); td.innerHTML=`<input value="${(r[2]||"").replace(/"/g,'&quot;')}" data-i="${idx}" data-f="2" style="min-width:120px">`; tr.appendChild(td);
  td=document.createElement("td"); td.innerHTML=`<input value="${r[3]||""}" data-i="${idx}" data-f="3" style="width:58px;text-transform:uppercase">`; tr.appendChild(td);
  td=document.createElement("td"); td.innerHTML=`<input value="${r[4]||""}" data-i="${idx}" data-f="4" style="width:58px" placeholder="--:--">`; tr.appendChild(td);
  td=document.createElement("td"); td.innerHTML=`<input value="${r[5]||""}" data-i="${idx}" data-f="5" style="width:58px;text-transform:uppercase">`; tr.appendChild(td);
  td=document.createElement("td"); td.innerHTML=`<input value="${r[6]||""}" data-i="${idx}" data-f="6" style="width:58px" placeholder="--:--">`; tr.appendChild(td);
  td=document.createElement("td");
  const del=document.createElement("button"); del.className="btn danger sm"; del.textContent="✕";
  del.addEventListener("click",()=>{ ROWS.splice(idx,1); renderRoster(); });
  td.appendChild(del); tr.appendChild(td);
  return tr;
}
$("#rosterBody").addEventListener("input",e=>{
  const t=e.target; if(t.dataset.i===undefined) return;
  const i=+t.dataset.i, f=+t.dataset.f; let v=t.value;
  if(f===3||f===5) v=v.toUpperCase();
  ROWS[i][f]=v;
});
$("#addRow").addEventListener("click",()=>{ ROWS.push([MONTH+"-01","flight","","","","",""]); renderRoster(); });
$("#rMonth").addEventListener("change", async ()=>{ MONTH=$("#rMonth").value; await loadRoster(); });
async function persistRoster(){
  if(!ME) return {message:"brak sesji"};
  ROWS.sort((a,b)=> a[0]!==b[0] ? (a[0]<b[0]?-1:1) : toMin(a[4])-toMin(b[4]));
  const {error}=await sb.from("schedules").upsert({user_id:ME.id, month:MONTH, rows:ROWS, updated_at:new Date().toISOString()});
  return error||null;
}
function flash(sel){ const t=$(sel); if(!t) return; t.classList.remove("hidden"); setTimeout(()=>t.classList.add("hidden"),1600); }
$("#rSave").addEventListener("click", async ()=>{
  const err=await persistRoster();
  if(err){ alert("Błąd zapisu grafiku: "+err.message); return; }
  renderRoster(); flash("#rSaved");
});

/* ---------- Podgląd ---------- */
$("#togglePrev").addEventListener("click",()=>{
  const c=$("#prevCard"); c.classList.toggle("hidden");
  if(!c.classList.contains("hidden")) renderPreview();
});
function renderPreview(){
  const byDay={}; ROWS.forEach(r=>{ (byDay[r[0]]=byDay[r[0]]||[]).push(r); });
  const days=Object.keys(byDay).sort(); let html="";
  for(const d of days){
    let dow=""; try{ const {y,m,d:dn}=ymd(d); dow=DOW_PL[new Date(Date.UTC(y,m-1,dn)).getUTCDay()]; }catch(e){}
    html+=`<div class="prev-day"><div class="ph"><b>${d} · ${dow}</b></div>`;
    for(const r of byDay[d]){
      if(isMove(r)){
        html+=`<div class="prev-seg">
          <span class="pill ${r[1]}">${r[1]==="bus"?"BUS":"LOT"}</span>
          <span><b>${r[2]||""}</b> &nbsp;<span style="color:var(--text-dim)">${r[3]} <span class="arrow">→</span> ${r[5]}</span> <span style="color:var(--text-faint);font-size:11px">${cityOf(r[3])} → ${cityOf(r[5])}</span></span>
          <span class="rt">${r[4]}</span><span class="rt">${r[6]}</span></div>`;
      } else {
        html+=`<div class="prev-seg"><span class="pill ${r[1]}">${labelKind(r[1])}</span>
          <span style="color:var(--text-dim)">${r[2]||""} ${r[3]?("· "+cityOf(r[3])):""}</span><span></span><span></span></div>`;
      }
    }
    html+=`</div>`;
  }
  $("#prevHtml").innerHTML=html || `<div class="empty">Brak wierszy w tym miesiącu.</div>`;
}

/* ---------- PDF upload + parser ---------- */
const drop=$("#drop"), pdfInput=$("#pdfInput");
drop.addEventListener("click",()=>pdfInput.click());
$("#reparse").addEventListener("click",()=>pdfInput.click());
["dragenter","dragover"].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add("drag");}));
["dragleave","drop"].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove("drag");}));
drop.addEventListener("drop",e=>{ const f=e.dataTransfer.files[0]; if(f) handlePdf(f); });
pdfInput.addEventListener("change",e=>{ const f=e.target.files[0]; if(f) handlePdf(f); pdfInput.value=""; });

async function handlePdf(file){
  const st=$("#parseStatus");
  if(!window.pdfjsLib){ st.textContent="Brak biblioteki PDF.js (sprawdź internet)."; return; }
  st.innerHTML='<span class="spin"></span> Czytam PDF…';
  try{
    const buf=await file.arrayBuffer();
    const pdf=await pdfjsLib.getDocument({data:new Uint8Array(buf)}).promise;
    const pageLines=[];
    for(let p=1;p<=pdf.numPages;p++){
      const page=await pdf.getPage(p);
      const tc=await page.getTextContent();
      const its=tc.items.filter(it=>it.str && it.str.trim()!=="")
        .map(it=>({s:it.str,x:it.transform[4],y:it.transform[5]}));
      its.sort((a,b)=> (b.y-a.y) || (a.x-b.x)); // transitywnie: od góry, od lewej
      // grupowanie w wiersze po zbliżonym Y (klastrowanie)
      let cur=[], lastY=null;
      for(const it of its){
        if(lastY===null || Math.abs(it.y-lastY)<=3.2) cur.push(it);
        else { pageLines.push(cur); cur=[it]; }
        lastY=it.y;
      }
      if(cur.length) pageLines.push(cur);
    }
    const text=pageLines.map(ln=>{ ln.sort((a,b)=>a.x-b.x); return ln.map(i=>i.s).join(" "); }).join(" \n ");
    console.log("[CrewMeet] Tekst z PDF (pierwsze 1800 zn.):\n", text.slice(0,1800));
    const parsed=parseRoster(text);
    const real=parsed.flights+parsed.buses+parsed.offs;
    if(real>0){
      ROWS=parsed.rows;
      if(ROWS.length && /^\d{4}-\d{2}/.test(ROWS[0][0])){ MONTH=ROWS[0][0].slice(0,7); $("#rMonth").value=MONTH; }
      renderRoster();
      st.innerHTML='<span class="spin"></span> Zapisuję do bazy…';
      const e=await persistRoster();
      if(e){ st.innerHTML=`Rozpoznano ${parsed.rows.length} wierszy, ale zapis do bazy się nie powiódł: ${e.message}`; }
      else { st.innerHTML=`✓ Rozpoznano: <b>${parsed.flights}</b> lotów, <b>${parsed.buses}</b> przejazdów, <b>${parsed.offs}</b> dni wolnych/rezerw (${parsed.dates} dni) — i <b>zapisano do bazy</b>.`; flash("#rSaved"); }
    } else {
      const raw=parsed.raw||text.slice(0,4000);
      st.innerHTML=`Nie rozpoznałem lotów w tym PDF (dni rozpoznanych: ${parsed.dates}). Zaznacz poniższy tekst (kliknij w pole) i wyślij mi go — dopasuję parser idealnie:`
        +`<textarea readonly onclick="this.select()" style="width:100%;height:150px;margin-top:8px;font-family:var(--mono);font-size:11px;line-height:1.45;background:var(--inp);color:var(--text);border:1px solid var(--line);border-radius:8px;padding:8px">${esc(raw)}</textarea>`;
      console.log("[CrewMeet] PEŁNY tekst z PDF:\n", text);
    }
  }catch(err){ console.error(err); st.textContent="Błąd odczytu PDF: "+err.message; }
}
function parseRoster(text){
  const flat=text.replace(/ /g," ");
  let s = flat.replace(/\s+/g," ").replace(/(\d)\s*:\s*(\d)/g,"$1:$2").replace(/(\d{4})\s*-\s*(\d{2})\s*-\s*(\d{2})/g,"$1-$2-$3");
  const T="(\\d{1,2}:\\d{2})";
  // ROK + MIESIĄC z nagłówka "Miesiąc : 2026-07" (tolerujemy spację przed dwukropkiem)
  let year="2026", month=null;
  const hdr=s.match(/Miesi[ąa]c\s*:?\s*(\d{4})\s*-\s*(\d{2})/);
  if(hdr){ year=hdr[1]; month=hdr[2]; }
  else { const y=s.match(/\b(20\d\d)\s*-/); if(y) year=y[1]; }
  if(!month){ // miesiąc = najczęstsze "MM" we wzorcach "MM-DD"
    const cnt={}; let mt; const aRe=/\b(\d{2})\s*-\s*\d{2}\b/g;
    while((mt=aRe.exec(s))){ const a=+mt[1]; if(a>=1&&a<=12) cnt[mt[1]]=(cnt[mt[1]]||0)+1; }
    let best=null,bc=0; for(const k in cnt) if(cnt[k]>bc){bc=cnt[k];best=k;}
    month=best||"07";
  }
  // BLOKI-DNI: każdy dzień zaczyna się tokenem roku "YYYY-". pdf.js wypisuje numer dnia "MM-DD"
  // PO danych lotu, więc segmenty przypisujemy po ZAKRESIE bloku (między kolejnymi "YYYY-"), a nie po pozycji daty.
  const yrRe=new RegExp("\\b"+year+"\\s*-","g");
  const starts=[]; let ym;
  while((ym=yrRe.exec(s))) starts.push(ym.index);
  const dmRe=new RegExp("\\b"+month+"\\s*-\\s*(\\d{2})\\b");
  const ranges=[];
  for(let i=0;i<starts.length;i++){
    const a=starts[i], b=(i+1<starts.length)?starts[i+1]:s.length;
    const x=s.slice(a,b).match(dmRe);
    if(x && +x[1]>=1 && +x[1]<=31) ranges.push({a,b,date:`${year}-${month}-${x[1]}`});
  }
  if(!ranges.length){ // awaryjnie: kotwicz po pozycji "MM-DD"
    const g=new RegExp("\\b"+month+"\\s*-\\s*(\\d{2})\\b","g"); let p;
    while((p=g.exec(s))){ if(+p[1]>=1&&+p[1]<=31) ranges.push({a:p.index,b:s.length,date:`${year}-${month}-${p[1]}`}); }
    for(let i=0;i<ranges.length-1;i++) ranges[i].b=ranges[i+1].a;
  }
  if(!ranges.length) return {rows:[],flights:0,buses:0,offs:0,dates:0,raw:s.slice(0,4000)};
  const datesCount=ranges.length;
  const dateAt=pos=>{ for(const r of ranges){ if(pos>=r.a && pos<r.b) return r.date; } return ranges[ranges.length-1].date; };
  const found=[]; let m, flights=0, buses=0, offs=0;
  // KOTWICA: każdy wiersz ma "GG:MM GG:MM XXX YYY GG:MM" (STD, wylot, port, port, przylot).
  // Typ: ta sama baza (port=port) -> dzień wolny/rezerwa/standby; różne porty -> lot/bus.
  const segRe=new RegExp(T+"\\s+"+T+"\\s+([A-Z]{3})\\s+([A-Z]{3})\\s+"+T,"g");
  while((m=segRe.exec(s))){
    const depT=m[2], dep=m[3], arr=m[4], arrT=m[5];
    const ctx=s.slice(Math.max(0,m.index-44), m.index);
    let kind, label="";
    if(dep===arr){
      if(/rezerwa/i.test(ctx)){ kind="reserve"; label="Rezerwa"; }
      else if(/standby|dy.ur/i.test(ctx)){ kind="standby"; label="Tel. standby"; }
      else if(/wolna niedziela/i.test(ctx)){ kind="off"; label="Wolna niedziela"; }
      else if(/off on/i.test(ctx)){ kind="off"; label="OFF on request"; }
      else { kind="off"; label="Dzień wolny"; }
      offs++;
    } else if(/FARE/i.test(ctx)){
      kind="bus"; label="FARE (BUS)"; buses++;
    } else {
      kind="flight"; flights++;
      const codes=ctx.match(/[A-Z]{2,3}\d[A-Z0-9]{1,4}/g);
      label=codes?codes[codes.length-1]:"";
    }
    let dt=depT, at=arrT;
    if(kind==="off"){ dt=""; at=""; }
    found.push({pos:m.index, row:[dateAt(m.index),kind,label,dep,dt,arr,at]});
  }
  found.sort((a,b)=>a.pos-b.pos);
  // dedup (m.in. duplikaty lotow przez polnoc z dep 00:00)
  const out=[], seen=new Set();
  for(const r of found){
    const rr=r.row; let key;
    if(rr[1]==="flight"||rr[1]==="bus"){
      const add=toMin(rr[6])<toMin(rr[4])?1:0;
      key=rr[1]+"|"+rr[3]+"|"+rr[5]+"|"+mkDate(rr[0],rr[6],add);
      if(rr[4]==="00:00" && seen.has(key)) continue;
    } else key="x|"+rr[0]+"|"+rr[1];
    if(seen.has(key)) continue; seen.add(key); out.push(rr);
  }
  // uzupelnij dni bez rozpoznanego wiersza (np. sama "Availability")
  const have=new Set(out.map(r=>r[0]));
  for(const d of ranges){ if(!have.has(d.date)){ out.push([d.date,"rest","—","","","",""]); have.add(d.date); } }
  out.sort((a,b)=> a[0]!==b[0] ? (a[0]<b[0]?-1:1) : toMin(a[4])-toMin(b[4]));
  return {rows:out, flights, buses, offs, dates:datesCount, raw:s.slice(0,4000)};
}

/* =====================================================================
   SPOTKANIA
   ===================================================================== */
$("#mMonth").addEventListener("change",()=>{ MEET_MONTH=$("#mMonth").value; refreshMeet(); });
$("#thr").addEventListener("input",()=>$("#thrLbl").textContent=$("#thr").value);
$("#thr").addEventListener("change",renderMeet);
$("#recalc").addEventListener("click",refreshMeet);
$("#mA").addEventListener("change",renderMeet);
$("#mB").addEventListener("change",renderMeet);
$$("#meetMode button").forEach(b=>b.addEventListener("click",()=>{
  MEET_MODE=b.dataset.mode;
  $$("#meetMode button").forEach(x=>x.classList.toggle("active",x===b));
  $("#wrapA").classList.toggle("hidden", MEET_MODE==="all");
  $("#wrapB").classList.toggle("hidden", MEET_MODE==="all");
  renderMeet();
}));

async function loadEveryone(month){
  const {data:profs,error:e1}=await sb.from("profiles").select("id,email,full_name,base");
  if(e1) throw e1;
  const {data:scheds,error:e2}=await sb.from("schedules").select("user_id,rows").eq("month",month);
  if(e2) throw e2;
  const byUser={}; (scheds||[]).forEach(s=>{ byUser[s.user_id]=Array.isArray(s.rows)?s.rows:[]; });
  return (profs||[]).map(p=>({ id:p.id, email:p.email, name:p.full_name||p.email||"(bez nazwy)", base:p.base||"POZ", rows:byUser[p.id]||[] }));
}

async function refreshMeet(){
  if(!ME) return;
  setMsg("#loadMsg",'<span class="spin"></span> Pobieram dane z Supabase…');
  try{
    PEOPLE = await loadEveryone(MEET_MONTH);
  }catch(err){ setMsg("#loadMsg","Błąd pobierania: "+err.message,"err"); return; }
  // make sure ME is present
  if(!PEOPLE.some(p=>p.id===ME.id)) PEOPLE.unshift({id:ME.id,email:ME.email,name:ME.name,base:ME.base,rows:ROWS});
  // pokaż też bieżące (także niezapisane) edycje mojego grafiku, gdy miesiąc się zgadza
  if(MEET_MONTH===MONTH){ const meP=PEOPLE.find(p=>p.id===ME.id); if(meP){ meP.rows=ROWS; meP.base=ME.base; meP.name=ME.name; } }
  fillPeopleSelectors();
  setMsg("#loadMsg", PEOPLE.length<2 ? "W bazie jest mniej niż 2 osoby — dodaj kolejne konta (lub utwórz demo), żeby wykrywać spotkania." : `Wczytano ${PEOPLE.length} osób.`, PEOPLE.length<2?"err":"ok");
  renderMeet();
}
function fillPeopleSelectors(){
  const a=$("#mA"), b=$("#mB");
  const prevA=a.value, prevB=b.value;
  a.innerHTML=""; b.innerHTML="";
  PEOPLE.forEach(p=>{
    a.appendChild(new Option(`${p.name}${p.id===ME.id?" (ja)":""}`, p.id));
    b.appendChild(new Option(`${p.name}${p.id===ME.id?" (ja)":""}`, p.id));
  });
  // defaults: A = me, B = pierwsza inna osoba
  const others=PEOPLE.filter(p=>p.id!==ME.id);
  a.value = PEOPLE.some(p=>p.id===prevA)?prevA:ME.id;
  b.value = PEOPLE.some(p=>p.id===prevB && prevB!==a.value)?prevB:(others[0]?others[0].id:ME.id);
}
function personById(id){ return PEOPLE.find(p=>p.id===id); }

const CITY_COL={POZ:"oklch(0.66 0.15 255)",WRO:"oklch(0.74 0.13 165)",PMI:"oklch(0.82 0.13 90)",HRG:"oklch(0.68 0.17 12)",KTW:"oklch(0.68 0.16 300)",RZE:"oklch(0.76 0.11 220)",RHO:"oklch(0.72 0.15 55)",RMF:"oklch(0.74 0.15 150)",IEG:"oklch(0.68 0.18 350)",ADB:"oklch(0.64 0.16 265)",PMO:"oklch(0.82 0.12 95)",FUE:"oklch(0.70 0.16 295)",GDN:"oklch(0.70 0.13 205)",AYT:"oklch(0.72 0.16 40)",NBE:"oklch(0.70 0.14 130)",TIA:"oklch(0.70 0.15 20)",BOJ:"oklch(0.72 0.13 325)",LPA:"oklch(0.80 0.12 75)",SZZ:"oklch(0.66 0.14 235)",BZG:"oklch(0.72 0.12 185)",WAW:"oklch(0.68 0.15 285)",WMI:"oklch(0.66 0.15 290)",KRK:"oklch(0.72 0.14 105)"};
function colorFor(city){ if(CITY_COL[city]) return CITY_COL[city]; let h=0; const c=city||""; for(let i=0;i<c.length;i++) h=(h*31+c.charCodeAt(i))%360; return `oklch(0.72 0.14 ${h})`; }

function renderMeet(){
  if(!PEOPLE.length) return;
  if(MEET_MODE==="all"){ $("#pairView").classList.add("hidden"); $("#allView").classList.remove("hidden"); renderAll(); }
  else { $("#allView").classList.add("hidden"); $("#pairView").classList.remove("hidden"); renderPair(); }
}

function renderPair(){
  const a=personById($("#mA").value), b=personById($("#mB").value);
  const thr=(+$("#thr").value)*MIN;
  if(!a||!b){ return; }
  const sa=buildStays(a.rows,a.base,MEET_MONTH), sb_=buildStays(b.rows,b.base,MEET_MONTH);
  const {meetings,near}=(a.id===b.id)?{meetings:[],near:[]}:findMeetings(sa,sb_,thr);
  const totalMin=meetings.reduce((s,m)=>s+m.dur,0);
  $("#mStat").innerHTML=`
    <div class="s"><div class="n">${meetings.length}</div><div class="l">spotkań (> ${$("#thr").value} min)</div></div>
    <div class="s"><div class="n">${new Set(meetings.map(m=>m.city)).size}</div><div class="l">wspólnych miast</div></div>
    <div class="s"><div class="n">${fmtDur(totalMin)}</div><div class="l">łącznie razem</div></div>
    <div class="s"><div class="n">${near.length}</div><div class="l">muśnięć (poniżej progu)</div></div>`;
  const host=$("#meetList");
  if(a.id===b.id) host.innerHTML=`<div class="empty">Wybierz dwie różne osoby.</div>`;
  else if(!meetings.length && !near.length) host.innerHTML=`<div class="empty">Brak wspólnych miast w tym miesiącu. 🤷</div>`;
  else{
    let h=""; meetings.forEach(m=>h+=meetCard(m,a,b,false));
    if(near.length){ h+=`<div style="margin:18px 2px 12px;color:var(--hold);font:600 13px var(--font)">Muśnięcia — to samo miasto, ale krócej niż próg:</div>`; near.forEach(m=>h+=meetCard(m,a,b,true)); }
    host.innerHTML=h;
  }
  renderTimeline(a,b,sa,sb_,meetings);
  renderCalendar(a,b,sa,sb_,meetings,near);
}

function meetCard(m, a, b, isNear){
  const col=colorFor(m.city);
  return `<div class="meet-card ${isNear?'nearmiss':''}">
    <div class="city"><div class="code" style="background:${col}">${m.city}</div><div class="nm">${cityOf(m.city)}</div></div>
    <div class="body">
      <div class="when"><span>${fmtDayMon(m.start)} → ${fmtDayMon(m.end)}</span><span>${fmtHM(m.start)}–${fmtHM(m.end)}</span></div>
      <div class="dur">${isNear?'⏱ tylko ':''}${fmtDur(m.dur)} wspólnie${isNear?' (poniżej progu)':' w '+cityOf(m.city)}</div>
      <div class="ctx">${esc(a.name)} &amp; ${esc(b.name)} w tym samym mieście (${cityOf(m.city)}).</div>
    </div></div>`;
}

function renderTimeline(a,b,sa,sb_,meetings){
  const {start,end}=monthBounds(MEET_MONTH); const dur=end-start;
  const W=Math.max(900,(dur/DAY)*34), padL=80, padR=14, rowH=46, gap=18, topPad=26;
  const H=topPad+rowH*2+gap+24; const x=ms=>padL+((ms-start)/dur)*(W-padL-padR);
  let svg=`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="font-family:inherit">`;
  const days=Math.round(dur/DAY);
  for(let d=0;d<=days;d++){ const xx=x(start+d*DAY);
    svg+=`<line x1="${xx}" y1="${topPad-6}" x2="${xx}" y2="${H-18}" style="stroke:oklch(0.32 0.03 255 / 0.4)" stroke-width="1"/>`;
    if(d<days && d%2===0) svg+=`<text x="${xx+2}" y="${H-6}" style="fill:oklch(0.5 0.02 250)" font-size="10">${d+1}</text>`;
  }
  const tracks=[{p:a,s:sa,y:topPad},{p:b,s:sb_,y:topPad+rowH+gap}];
  for(const t of tracks){
    svg+=`<text x="6" y="${t.y+rowH/2+4}" style="fill:oklch(0.85 0.01 250)" font-size="11" font-weight="700">${esc(shortName(t.p.name))}</text>`;
    svg+=`<rect x="${padL}" y="${t.y}" width="${W-padL-padR}" height="${rowH}" rx="9" style="fill:oklch(0.145 0.02 255);stroke:oklch(0.3 0.03 255 / 0.4)"/>`;
    for(const s of t.s){ const x1=x(s.start),x2=x(s.end),w=Math.max(2,x2-x1),col=colorFor(s.city);
      svg+=`<rect x="${x1}" y="${t.y+5}" width="${w}" height="${rowH-10}" rx="5" style="fill:${col};fill-opacity:0.95"><title>${cityOf(s.city)} (${s.city}) ${fmtDT(s.start)} → ${fmtDT(s.end)}</title></rect>`;
      if(w>26) svg+=`<text x="${x1+5}" y="${t.y+rowH/2+4}" style="fill:oklch(0.16 0.02 255)" font-size="10" font-weight="800" font-family="'JetBrains Mono',monospace">${s.city}</text>`;
    }
  }
  for(const m of meetings){ const x1=x(m.start),x2=x(m.end),w=Math.max(3,x2-x1);
    svg+=`<rect x="${x1}" y="${topPad-4}" width="${w}" height="${rowH*2+gap+8}" rx="5" style="fill:oklch(0.78 0.12 165 / 0.16);stroke:oklch(0.78 0.12 165 / 0.55)" stroke-width="1"/>`;
    svg+=`<text x="${x1+w/2}" y="${topPad-8}" style="fill:oklch(0.86 0.1 165)" font-size="11" font-weight="800" text-anchor="middle">★ ${m.city}</text>`;
  }
  svg+=`</svg>`; $("#timeline").innerHTML=svg;
  const cities=[...new Set([...sa,...sb_].map(s=>s.city))];
  $("#tlLegend").innerHTML=cities.map(c=>`<span class="lg"><span class="sw" style="background:${colorFor(c)}"></span>${c} · ${cityOf(c)}</span>`).join("");
}

function renderCalendar(a,b,sa,sb_,meetings,near){
  const {start,end}=monthBounds(MEET_MONTH); const days=Math.round((end-start)/DAY); const tbl=$("#calTbl");
  let head="<tr><th class='rowlbl'>Osoba \\ dzień</th>"; for(let d=1;d<=days;d++) head+=`<th>${d}</th>`; head+="</tr>";
  const meetSet=new Set(), nearSet=new Set();
  const mark=(set,m)=>{ let d0=Math.max(0,Math.floor((m.start-start)/DAY)), d1=Math.min(days-1,Math.floor((m.end-1-start)/DAY)); for(let d=d0;d<=d1;d++) set.add(d); };
  meetings.forEach(m=>mark(meetSet,m)); near.forEach(m=>mark(nearSet,m));
  function rowFor(p,stays){
    let html=`<tr><td class='rowlbl'>${esc(shortName(p.name))}</td>`;
    for(let d=0;d<days;d++){
      const night=cityAt(stays,start+d*DAY+23*HOUR), noon=cityAt(stays,start+d*DAY+12*HOUR);
      const show=night||noon||"";
      const isMeet=meetSet.has(d), isNear=nearSet.has(d)&&!isMeet, share=isMeet||isNear;
      const cls="cell"+(isMeet?" meet":"")+(isNear?" near":"")+(share?" share":"");
      const star=isMeet?`<span class="star">★</span>`:"";
      html+=`<td><div class="${cls}" title="${cityOf(show)}">${show}${star}</div></td>`;
    }
    return html+"</tr>";
  }
  tbl.innerHTML=head+rowFor(a,sa)+rowFor(b,sb_);
}

/* ---------- Tryb: Ja ↔ wszyscy ---------- */
function renderAll(){
  const thr=(+$("#thr").value)*MIN;
  const me=personById(ME.id) || {id:ME.id,name:ME.name,base:ME.base,rows:ROWS};
  const sMe=buildStays(me.rows,me.base,MEET_MONTH);
  const others=PEOPLE.filter(p=>p.id!==ME.id);
  $("#allTitle").textContent="Ranking załogi — z kim spotykasz się najczęściej";
  if(!others.length){ $("#allList").innerHTML=`<div class="empty">Brak innych użytkowników. Dodaj konta (rejestracja) lub utwórz demo.</div>`; return; }
  const res=others.map(o=>{
    const so=buildStays(o.rows,o.base,MEET_MONTH);
    const {meetings,near}=findMeetings(sMe,so,thr);
    const totMin=meetings.reduce((s,m)=>s+m.dur,0);
    const cities=[...new Set(meetings.map(m=>m.city))];
    return {o, n:meetings.length, totMin, cities, near:near.length};
  }).sort((x,y)=> y.n-x.n || y.totMin-x.totMin);
  $("#allList").innerHTML=res.map((r,i)=>{
    const chips=r.cities.map(c=>`<span class="cc" style="background:${colorFor(c)}">${c}</span>`).join("");
    const cityHtml=r.cities.length?chips:`<span style="font:500 12px var(--mono);color:var(--text-faint)">${r.near?r.near+' muśnięć':'—'}</span>`;
    return `<div class="ov-row ${r.n?'':'zero'} ${(r.n&&i===0)?'top':''}" data-id="${r.o.id}">
      <div class="rank">${i+1}</div>
      <div class="who">${esc(r.o.name)}<small>baza ${r.o.base} · ${cityOf(r.o.base)}</small></div>
      <div class="cities">${cityHtml}</div>
      <div class="nums">
        <div class="b"><div class="v">${r.n}</div><div class="k">spotkań</div></div>
        <div class="b"><div class="v alt">${r.n?fmtDur(r.totMin):'0 min'}</div><div class="k">razem</div></div>
      </div>
    </div>`;
  }).join("");
  $$("#allList .ov-row").forEach(row=>row.addEventListener("click",()=>{
    // przełącz na widok pary: ja vs ta osoba
    MEET_MODE="pair";
    $$("#meetMode button").forEach(x=>x.classList.toggle("active",x.dataset.mode==="pair"));
    $("#wrapA").classList.remove("hidden"); $("#wrapB").classList.remove("hidden");
    $("#mA").value=ME.id; $("#mB").value=row.dataset.id;
    renderMeet();
    window.scrollTo({top:0,behavior:"smooth"});
  }));
}

function esc(s){ return (s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
