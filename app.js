(function(){
"use strict";

/* ---------- Utilitaires ---------- */
var $ = function(id){ return document.getElementById(id); };
var pad = function(n){ return String(n).padStart(2,"0"); };
var nf0 = new Intl.NumberFormat("fr-FR",{maximumFractionDigits:0});
var nf1 = new Intl.NumberFormat("fr-FR",{minimumFractionDigits:1,maximumFractionDigits:1});
var nf2 = new Intl.NumberFormat("fr-FR",{minimumFractionDigits:2,maximumFractionDigits:2});
var fmtShort = new Intl.DateTimeFormat("fr-FR",{day:"numeric",month:"short",timeZone:"UTC"});
var fmtLong = new Intl.DateTimeFormat("fr-FR",{weekday:"short",day:"numeric",month:"short",timeZone:"UTC"});
var fmtFull = new Intl.DateTimeFormat("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"UTC"});
var fmtDMY = new Intl.DateTimeFormat("fr-FR",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"});
var fmtMonth = new Intl.DateTimeFormat("fr-FR",{month:"long",year:"numeric",timeZone:"UTC"});

function localToday(){ var d=new Date(); return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); }
function dn(s){ var p=s.split("-").map(Number); return Math.round(Date.UTC(p[0],p[1]-1,p[2])/864e5); }
function fromDn(n){ var d=new Date(n*864e5); return d.getUTCFullYear()+"-"+pad(d.getUTCMonth()+1)+"-"+pad(d.getUTCDate()); }
function atDn(n){ return new Date(n*864e5); }
function lShort(s){ return fmtShort.format(atDn(dn(s))); }
function lLong(s){ return fmtLong.format(atDn(dn(s))); }
function mean(a){ if(!a.length) return null; var t=0; for(var i=0;i<a.length;i++) t+=a[i]; return t/a.length; }
function sgn(n,f){
  var t=f.format(Math.abs(n));
  if(Number(t.replace(/[\s  ]/g,"").replace(",","."))===0) return t;
  return (n<0?"−":"+")+t;
}
function niceStep(range,target){
  var raw=range/target, mag=Math.pow(10,Math.floor(Math.log10(raw))), n=raw/mag;
  return (n<1.5?1:n<3?2:n<7?5:10)*mag;
}
function csvCell(v){
  var s=String(v==null?"":v);
  if(/^[=+\-@\t\r]/.test(s)) s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}
function lsGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
function lsSet(k,v){ try{ localStorage.setItem(k,v); return true; }catch(e){ return false; } }
function mk(tag,cls,text){ var e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; }
function byDate(a,b){ return a.date<b.date?-1:a.date>b.date?1:0; }

/* ---------- Séances : types et couleurs ---------- */
var DEFAULT_TYPES=["Push","Pull","Legs","Upper","Lower","Full body","Rest"];
var DEFAULT_LOG=["Push","Pull","Legs","Upper","Lower","Rest"];
var PRESETS=[
  {name:"PPL", seq:["Push","Pull","Legs"]},
  {name:"PPLUL", seq:["Push","Pull","Legs","Upper","Lower"]},
  {name:"PPL × 2", seq:["Push","Pull","Legs","Push","Pull","Legs"]},
  {name:"Upper / Lower", seq:["Upper","Lower"]},
  {name:"Full body", seq:["Full body","Rest","Full body","Rest","Full body"]}
];
var KNOWN={"push":1,"pull":2,"legs":3,"jambes":3,"upper":4,"lower":5,"full body":6,"fullbody":6};
function isRest(l){ return /^(rest|repos)$/i.test(l); }
function canonLabel(s){
  s=String(s||"").replace(/\s+/g," ").trim().slice(0,20);
  if(!s) return "";
  if(/^repos$/i.test(s)) return "Rest";
  for(var i=0;i<DEFAULT_TYPES.length;i++) if(DEFAULT_TYPES[i].toLowerCase()===s.toLowerCase()) return DEFAULT_TYPES[i];
  return s.charAt(0).toUpperCase()+s.slice(1);
}
function typeClass(label){
  if(isRest(label)) return "trest";
  var k=label.toLowerCase().trim();
  if(KNOWN[k]) return "t"+KNOWN[k];
  var h=0; for(var i=0;i<k.length;i++) h=(h*31+k.charCodeAt(i))>>>0;
  return "t"+(7+h%4);
}
function uniq(a){ var o=[]; a.forEach(function(x){ if(o.indexOf(x)<0) o.push(x); }); return o; }

/* ---------- État ---------- */
var KEY="carnet-muscu-v1", PKEY="carnet-muscu-periode";
var tn0=localToday(), tp=tn0.split("-").map(Number);
var state={
  entries:new Map(), settings:null, sessions:new Map(), split:null, meals:new Map(), mDate:tn0, pick:-1, confirmClear:false, prefs:{fav:[],use:{}}, combos:[], pickU:"g", delCombo:null, customs:[], cust:null, delCust:false,
  today:tn0, period:30,
  ready:false, synced:false, formDirty:false, goalsDirty:false,
  saving:false, sSaving:false, confirmDel:false, showAll:false, dl:null, v:null, s:null,
  sDate:tn0, cal:{y:tp[0],m:tp[1]-1}, splitDraft:[], splitDirty:false
};
var store={mode:"pending", col:null};
var DEMO={targetWeight:81, targetKcal:2900, targetProtein:160, targetCarbs:380, targetFat:80};

/* Table Ciqual (Anses) : [code, nom, kcal, protéines, glucides, lipides, catégorie], pour 100 g */
var FOODS=[];
var GROUPS=["Plats composés et entrées","Fruits, légumes, légumineuses, oléagineux","Produits céréaliers","Viandes, œufs, poissons","Produits laitiers","Boissons","Produits sucrés","Glaces et sorbets","Matières grasses","Aides culinaires et ingrédients","Aliments infantiles"];

/* Unités « à la pièce » : code Ciqual -> [{l: singulier, pl: pluriel, g: grammes par unité}] (poids moyens indicatifs) */
var PIECES={};
(function(){
  function pc(ids,units){ var arr=units.map(function(u){ return {l:u[0],pl:u[1],g:u[2]}; }); ids.forEach(function(id){ PIECES[id]=arr; }); }
  var CS=["cuillère à soupe","cuillères à soupe"], CC=["cuillère à café","cuillères à café"];
  function sp(a,g){ return [a[0],a[1],g]; }
  pc([22000],[["œuf","œufs",55]]);
  pc([22010,22011,22014],[["œuf","œufs",50]]);
  pc([22505],[["œuf","œufs",60]]);
  pc([22001],[["blanc","blancs",33]]);
  pc([22002],[["jaune","jaunes",18]]);
  pc([22050],[["œuf de caille","œufs de caille",10]]);
  pc([13005],[["banane","bananes",120]]);
  pc([13039,13396,13086,13620,13122,13121,13191,13192,13190,13085,13175,13176],[["pomme","pommes",150]]);
  pc([13034],[["orange","oranges",130]]);
  pc([13024],[["clémentine","clémentines",70]]);
  pc([13021],[["kiwi","kiwis",75]]);
  pc([13043,13193,13194,13195,13398],[["pêche","pêches",150]]);
  pc([13149,13399,13148],[["nectarine","nectarines",140]]);
  pc([13037,13397,13188,13189],[["poire","poires",150]]);
  pc([13000],[["abricot","abricots",45]]);
  pc([13100],[["prune","prunes",30]]);
  pc([13004],[["avocat","avocats",140]]);
  pc([13025],[["mangue","mangues",250]]);
  pc([13066],[["kaki","kakis",150]]);
  pc([13012],[["figue","figues",50]]);
  pc([13011],[["datte","dattes",8]]);
  pc([13023],[["litchi","litchis",10]]);
  pc([13040],[["pamplemousse","pamplemousses",250]]);
  pc([13014],[["fraise","fraises",20]]);
  pc([13008],[["cerise","cerises",8]]);
  pc([13038,13212,13185,13151],[["pot","pots",100]]);
  pc([20385,20276,20584],[["tomate","tomates",120]]);
  pc([20172],[["tomate cerise","tomates cerises",15]]);
  pc([20009],[["carotte","carottes",80]]);
  pc([20034,20239,20238],[["oignon","oignons",100]]);
  pc([20097],[["échalote","échalotes",25]]);
  pc([11000],[["gousse","gousses",4]]);
  pc([4008,4003,4026,4002],[["pomme de terre","pommes de terre",150]]);
  pc([4101],[["patate douce","patates douces",200]]);
  pc([20056],[["champignon","champignons",18]]);
  pc([20041,20087,20085,20168],[["poivron","poivrons",150]]);
  pc([20020],[["courgette","courgettes",200]]);
  pc([20053],[["aubergine","aubergines",250]]);
  pc([20045],[["radis","radis",8]]);
  pc([11004],[["cornichon","cornichons",8]]);
  pc([13033,13032,13184,13186],[["olive","olives",4]]);
  pc([19593,19594,19599,19587,19575,19624,19600,19723,19726,19578,19559,19581,19628,19682,19676],[["pot","pots",125]]);
  pc([19860],[["pot","pots",150]]);
  pc([19664,19663,19666],[["petit-suisse","petits-suisses",60]]);
  pc([19644,19645,19646,19648,19711,19501],[["pot","pots",100]]);
  pc([19042,19041,19024,19023,19033,19016,19039,19037,19038,19051,19050],[["verre","verres",200],["bol","bols",250]]);
  pc([18900,18901,18113,18107,18111,18899,18904,18112],[["verre","verres",200],["bol","bols",250]]);
  pc([2070,2012,2013,2072,2004,2074,2073],[["verre","verres",200]]);
  pc([12300],[["tranche","tranches",20]]);
  pc([12303,12304],[["portion","portions",17]]);
  pc([19590,19591,12072],[["boule","boules",125]]);
  pc([12115,12099,12110,12113,12114],[["tranche","tranches",25]]);
  pc([12006,12007,12001,12003],[["portion","portions",30],["camembert","camemberts",250]]);
  pc([16400,16402,16403,16404,16414,16413,16412],[["noix de beurre","noix de beurre",10],sp(CC,5)]);
  pc([19410,19417,19415],[sp(CS,15)]);
  pc([7200,7201,7117,7111,7109],[["tranche","tranches",25]]);
  pc([7001,7007,7100,7110,7010,7002],[["tranche","tranches",30],["baguette","baguettes",250]]);
  pc([7300,7340,7330,7310,7302,7301],[["biscotte","biscottes",9]]);
  pc([7352,7353,7354,7357],[["galette","galettes",9]]);
  pc([7180],[["pain pita","pains pita",60]]);
  pc([7815,7813],[["tortilla","tortillas",60]]);
  pc([7259,7262],[["pain","pains",70]]);
  pc([7258],[["bagel","bagels",90]]);
  pc([7615,7616,7620,7621,7619,7603],[["croissant","croissants",60]]);
  pc([7730,7733],[["pain au chocolat","pains au chocolat",70]]);
  pc([7710,7711],[["pain au lait","pains au lait",40]]);
  pc([24632,24631,24630],[["madeleine","madeleines",25]]);
  pc([23799,23800],[["crêpe","crêpes",50]]);
  pc([24684,24676,24656,24687],[["cookie","cookies",30]]);
  pc([24015,24001,24000],[["biscuit","biscuits",8]]);
  pc([31106,31113,31114,31115],[["barre","barres",25]]);
  pc([32140,9313],[sp(CS,10)]);
  pc([6250,6252,6254,6256],[["steak","steaks",125]]);
  pc([6251,6253,6255,6257,6259],[["steak","steaks",100]]);
  pc([28900,28901,28902,28906,28907,28910,28912,28913,28925,28803],[["tranche","tranches",40]]);
  pc([28800,28801,28811,28812,28844,28845],[["tranche","tranches",15]]);
  pc([28964,28963,28965],[["tranche","tranches",30]]);
  pc([28727],[["tranche","tranches",15]]);
  pc([30300,30301,30302,30308,30311,30314,30315,30317,30316],[["tranche","tranches",5]]);
  pc([30742,30743,30134,30131,30130],[["saucisse","saucisses",50]]);
  pc([30115,30005],[["chipolata","chipolatas",60]]);
  pc([30150,30156,30155],[["merguez","merguez",70]]);
  pc([30110,30011],[["saucisse","saucisses",120]]);
  pc([36017,36039,36040],[["filet","filets",150]]);
  pc([36018,36041],[["filet","filets",120]]);
  pc([36024,36002,36004,36006,36031,36030],[["cuisse","cuisses",150]]);
  pc([36022],[["pilon","pilons",100]]);
  pc([36304,36306,36308],[["escalope","escalopes",120]]);
  pc([6521,6520],[["escalope","escalopes",120]]);
  pc([21500,21501,21521,21522,21524],[["côtelette","côtelettes",70]]);
  pc([28100,28101],[["côte","côtes",150]]);
  pc([26039,26181,26180,26245,26242],[["boîte","boîtes",110]]);
  pc([26034,26040,26697,26698,26035,26231],[["boîte","boîtes",95]]);
  pc([26037],[["tranche","tranches",30]]);
  pc([10007,10101,10086],[["crevette","crevettes",8]]);
  pc([26046],[["bâtonnet","bâtonnets",18]]);
  pc([10035,10011],[["huître","huîtres",35]]);
  pc([36027,25512,1033],[["nugget","nuggets",20]]);
  pc([31016],[["morceau","morceaux",6],sp(CC,5)]);
  pc([31017],[sp(CC,5)]);
  pc([31008],[sp(CC,7),sp(CS,20)]);
  pc([31037,30996,31038,30994,31024,30995,31062,30997,31006,30999,31083,30887,31068,31053,30993,30990,30992,31039,30889,30888],[sp(CC,10),sp(CS,20)]);
  pc([31032],[sp(CC,8),sp(CS,20)]);
  pc([15202],[sp(CC,8),sp(CS,16)]);
  pc([31005,31074,31085,31070,31069,31030],[["carré","carrés",5]]);
  pc([31004,31020,31120,31018,31009,31010],[["carré","carrés",6]]);
  pc([17270,17440,17130,17400,17040,17001,17220,17210,17190,17420,17110,17100],[sp(CS,10),sp(CC,4)]);
  pc([11054],[sp(CS,15)]);
  pc([11008,11073],[sp(CS,15)]);
  pc([11013,11021],[sp(CC,5)]);
  pc([11110,11108],[sp(CS,12)]);
  pc([11104],[sp(CS,15)]);
  pc([15000,15041,15042],[["amande","amandes",1.2]]);
  pc([15005],[["noix","noix",4]]);
  pc([15004,15033,15050],[["noisette","noisettes",1.2]]);
  pc([15055,15019,15054],[["noix de cajou","noix de cajou",1.5]]);
  pc([18004,18071,18073,18072,18070,18151],[["tasse","tasses",150]]);
  pc([18020,18154,18155],[["tasse","tasses",200]]);
  pc([18066,18430,18044,18045,18046],[["verre","verres",200],["bouteille","bouteilles",500]]);
  pc([18018,18063,18060],[["canette","canettes",330],["verre","verres",200]]);
  pc([5001,5010,5000,5009,5008,5011],[["demi","demis",250],["bouteille","bouteilles",330]]);
  pc([5214,5215,5216,5210],[["verre","verres",125]]);
})();

/* Aliments perso : ajoutés à la suite de la table Ciqual */
var BASE_LEN=FOODS.length, customIds=[];
GROUPS.push("Mes aliments");
function plural(s){ return /[sx]$/i.test(s)?s:s+"s"; }
function applyCustoms(){
  customIds.forEach(function(id){ delete PIECES[id]; });
  FOODS.length=BASE_LEN; customIds=[];
  state.customs.forEach(function(c){
    FOODS.push([c.id,c.n,c.k,c.p,c.c,c.f,11]); customIds.push(c.id);
    if(c.ul&&c.ug) PIECES[c.id]=[{l:c.ul,pl:plural(c.ul),g:c.ug}];
  });
  NORM=null; IDX=null;
}

(function(){ var raw=lsGet(PKEY), p=Number(raw); if(raw!==null&&[0,7,30,90].indexOf(p)>=0) state.period=p; })();

/* ---------- Nettoyage des données ---------- */
function cleanG(x){
  if(x==null) return null;
  var n=Number(x);
  return (isFinite(n)&&n>=0&&n<=1500)?Math.round(n):null;
}
function cleanEntry(date,o){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!o) return null;
  var w=Number(o.weight), k=Number(o.kcal);
  w=(o.weight!=null&&isFinite(w)&&w>=20&&w<=400)?w:null;
  k=(o.kcal!=null&&isFinite(k)&&k>=0&&k<=15000)?Math.round(k):null;
  var p=cleanG(o.protein), c=cleanG(o.carbs), f=cleanG(o.fat);
  if(w==null&&k==null&&p==null&&c==null&&f==null) return null;
  return {date:date, weight:w, kcal:k, protein:p, carbs:c, fat:f, note:typeof o.note==="string"?o.note.slice(0,80):"", updatedAt:Number(o.updatedAt)||0};
}
function cleanTarget(x,lo,hi){
  if(x==null) return null;
  var n=Number(x);
  return (isFinite(n)&&n>=lo&&n<=hi)?n:null;
}
function cleanSettings(o){
  if(!o) return null;
  var g=["gain","lose","maintain"].indexOf(o.goal)>=0?o.goal:"gain";
  var tk=cleanTarget(o.targetKcal,500,15000);
  return {
    goal:g, targetWeight:cleanTarget(o.targetWeight,20,400), targetKcal:tk==null?null:Math.round(tk),
    targetProtein:cleanTarget(o.targetProtein,10,1500), targetCarbs:cleanTarget(o.targetCarbs,10,1500), targetFat:cleanTarget(o.targetFat,10,1500)
  };
}
function cleanSession(date,o){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!o) return null;
  var l=canonLabel(o.label);
  return l?{date:date,label:l,updatedAt:Number(o.updatedAt)||0}:null;
}
function cleanSplit(o){
  if(!o||!Array.isArray(o.labels)) return null;
  var a=o.labels.map(canonLabel).filter(Boolean).slice(0,14);
  return a.length?a:null;
}

function cleanItem(x){
  if(!x) return null;
  var g=Number(x.g), k=Number(x.k), p=Number(x.p), c=Number(x.c), f=Number(x.f);
  if(![g,k,p,c,f].every(isFinite)||g<=0||g>5000||k<0||k>1000||p<0||p>100||c<0||c>100||f<0||f>100) return null;
  var it={id:String(x.id==null?"":x.id).slice(0,12), n:String(x.n==null?"":x.n).slice(0,120), k:k, p:p, c:c, f:f, g:g};
  if(x.ug!=null){
    var ug=Number(x.ug), q=Number(x.q);
    if(isFinite(ug)&&isFinite(q)&&ug>0&&ug<=3000&&q>0&&q<=500){
      it.q=q; it.ug=ug; it.ul=String(x.ul==null?"":x.ul).slice(0,24); it.up=String(x.up==null?(x.ul||""):x.up).slice(0,24);
    }
  }
  return it;
}
function cleanMeal(date,o){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!o||!Array.isArray(o.items)) return null;
  var items=[];
  o.items.slice(0,60).forEach(function(x){ var it=cleanItem(x); if(it) items.push(it); });
  return items.length?{date:date, items:items, updatedAt:Number(o.updatedAt)||0}:null;
}
function cleanPrefs(o){
  var out={fav:[],use:{}};
  if(!o) return out;
  if(Array.isArray(o.fav)) o.fav.slice(0,100).forEach(function(id){ id=String(id).slice(0,12); if(id&&out.fav.indexOf(id)<0) out.fav.push(id); });
  if(o.use&&typeof o.use==="object"){
    Object.keys(o.use).slice(0,400).forEach(function(id){
      var u=o.use[id]; if(!u) return;
      var c=Math.round(Number(u.c)), t=Number(u.t), q=Number(u.q);
      if(!isFinite(c)||c<1||!isFinite(t)) return;
      var r={c:Math.min(c,9999), t:t};
      if(u.q!=null&&isFinite(q)&&q>0&&q<=5000){ r.q=q; r.u=String(u.u==null?"g":u.u).slice(0,3); }
      out.use[id.slice(0,12)]=r;
    });
  }
  return out;
}
function cleanCombos(o){
  var arr=Array.isArray(o)?o:(o&&Array.isArray(o.list)?o.list:[]), out=[];
  arr.slice(0,30).forEach(function(cb){
    if(!cb||!Array.isArray(cb.items)) return;
    var items=[];
    cb.items.slice(0,60).forEach(function(x){ var it=cleanItem(x); if(it) items.push(it); });
    var name=String(cb.name==null?"":cb.name).replace(/\s+/g," ").trim().slice(0,30);
    if(name&&items.length) out.push({id:String(cb.id||("c"+Date.now().toString(36)+out.length)).slice(0,20), name:name, items:items, color:/^t(?:[1-9]|10)$/.test(cb.color)?cb.color:"", updatedAt:Number(cb.updatedAt)||0});
  });
  return out;
}

function cleanCustoms(o){
  var arr=Array.isArray(o)?o:(o&&Array.isArray(o.list)?o.list:[]), out=[];
  arr.slice(0,100).forEach(function(x){
    if(!x) return;
    var id=String(x.id==null?"":x.id).slice(0,12), n=String(x.n==null?"":x.n).replace(/\s+/g," ").trim().slice(0,60);
    var k=Number(x.k), p=Number(x.p), c=Number(x.c), f=Number(x.f);
    if(!id||!n||![k,p,c,f].every(isFinite)||k<0||k>1000||p<0||p>100||c<0||c>100||f<0||f>100) return;
    var r={id:id,n:n,k:k,p:p,c:c,f:f};
    var ul=String(x.ul==null?"":x.ul).trim().slice(0,20), ug=Number(x.ug);
    if(ul&&isFinite(ug)&&ug>0&&ug<=3000){ r.ul=ul; r.ug=ug; }
    out.push(r);
  });
  return out;
}

/* ---------- Stockage ---------- */
function use(name){
  try{
    if(window.claude && window.claude.use) return Promise.resolve(window.claude.use(name)).catch(function(){ return null; });
  }catch(e){}
  return Promise.resolve(null);
}
function persistLocal(){
  var entries={}, sessions={}, meals={};
  state.entries.forEach(function(e,k){ entries[k]=e; });
  state.sessions.forEach(function(e,k){ sessions[k]=e; });
  state.meals.forEach(function(e,k){ meals[k]=e; });
  return lsSet(KEY, JSON.stringify({entries:entries, settings:state.settings, sessions:sessions, split:state.split, meals:meals, prefs:state.prefs, combos:state.combos, customs:state.customs}));
}
function startLocal(){
  store.mode="local";
  try{
    var raw=lsGet(KEY);
    if(raw){
      var o=JSON.parse(raw);
      Object.keys(o.entries||{}).forEach(function(k){ var e=cleanEntry(k,o.entries[k]); if(e) state.entries.set(k,e); });
      Object.keys(o.sessions||{}).forEach(function(k){ var s=cleanSession(k,o.sessions[k]); if(s) state.sessions.set(k,s); });
      Object.keys(o.meals||{}).forEach(function(k){ var m=cleanMeal(k,o.meals[k]); if(m) state.meals.set(k,m); });
      state.settings=cleanSettings(o.settings);
      state.split=Array.isArray(o.split)?cleanSplit({labels:o.split}):null;
      state.prefs=cleanPrefs(o.prefs); state.combos=cleanCombos(o.combos); state.customs=cleanCustoms(o.customs);
    }
  }catch(e){}
  applyCustoms();
  onReady();
}
function startCloud(db,uid){
  store.mode="cloud";
  store.col=db.collection("data/users/"+uid);
  var first=true;
  var slow=setTimeout(function(){ if(!state.synced) setChip("Synchronisation lente…","warn"); },10000);
  store.col.onSnapshot(function(snap){
    var m=new Map(), sess=new Map(), meals=new Map(), settings=null, split=null, prefs=null, combos=null, customs=null;
    snap.docs.forEach(function(d){
      var data=d.data();
      if(d.id==="settings"){ settings=cleanSettings(data); }
      else if(d.id==="split"){ split=cleanSplit(data); }
      else if(d.id==="prefs"){ prefs=cleanPrefs(data); }
      else if(d.id==="combos"){ combos=cleanCombos(data); }
      else if(d.id==="customs"){ customs=cleanCustoms(data); }
      else if(/^s-\d{4}-\d{2}-\d{2}$/.test(d.id)){ var se=cleanSession(d.id.slice(2),data); if(se) sess.set(se.date,se); }
      else if(/^f-\d{4}-\d{2}-\d{2}$/.test(d.id)){ var me=cleanMeal(d.id.slice(2),data); if(me) meals.set(me.date,me); }
      else { var e=cleanEntry(d.id,data); if(e) m.set(d.id,e); }
    });
    state.entries=m; state.sessions=sess; state.meals=meals; state.settings=settings; state.split=split;
    state.prefs=prefs||{fav:[],use:{}}; state.combos=combos||[]; state.customs=customs||[]; applyCustoms();
    if(!snap.metadata.fromCache){ state.synced=true; clearTimeout(slow); }
    if(first){ first=false; onReady(); } else { refresh(); }
  }, function(){
    clearTimeout(slow);
    setChip("Stockage indisponible","bad");
  });
}
/* ---------- Connexion Google + sauvegarde en ligne (Firebase) ---------- */
/* ⚠️ Remplace les valeurs ci-dessous par celles de ton projet Firebase (voir les instructions). */
var FIREBASE_CONFIG={
  apiKey:"AIzaSyC0dviMkv-unoZlicyLFKl2MfgFuYf1FWM",
  authDomain:"lkn-makro.firebaseapp.com",
  projectId:"lkn-makro",
  appId:"1:783569384610:web:0adb6b4dc3b79de88fd3fb"
};
var fb={ready:false, auth:null, db:null, user:null, busy:false};
function fbConfigured(){
  return !!(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.apiKey.indexOf("COLLE_")!==0);
}
function fbPath(uid){ return "users/"+uid+"/data"; }
function withTimeout(p,ms){
  return Promise.race([p,new Promise(function(res){ setTimeout(res,ms); })]);
}
/* Adaptateur : même interface que celle attendue par startCloud / save*, mais sur Firestore */
function wrapCol(col){
  return {
    doc:function(id){
      var d=col.doc(id);
      return {
        set:function(v){ return withTimeout(d.set(JSON.parse(JSON.stringify(v))),5000); },
        delete:function(){ return withTimeout(d.delete(),5000); }
      };
    },
    onSnapshot:function(ok,err){ return col.onSnapshot({includeMetadataChanges:true},ok,err); }
  };
}
function renderAuth(){
  var b=$("authBtn");
  if(!fb.ready){ b.hidden=true; $("accSec").hidden=true; return; }
  b.hidden=false;
  b.textContent=fb.user?"Déconnexion":"Connexion Google";
  b.title=fb.user?(fb.user.email||""):"Enregistrer mes données sur mon compte Google";
  $("idSlot").hidden=false;
  $("welcome").hidden=!!fb.user;
  $("me").hidden=!fb.user;
  $("accSec").hidden=false; $("accOut").hidden=!!fb.user; $("accIn").hidden=!fb.user;
  if(state.ready) renderToday();
  if(fb.user){ $("accName").textContent=fb.user.displayName||"Connecté"; $("accMail").textContent=fb.user.email||""; }
  if(fb.user){
    var nm=(fb.user.displayName||fb.user.email||"").trim(), first=nm.split(/[\s@]/)[0]||"Toi";
    $("meName").textContent=first;
    var img=$("meImg"), ini=$("meInit");
    ini.textContent=first.charAt(0).toUpperCase();
    if(fb.user.photoURL){ img.hidden=false; ini.hidden=true; img.src=fb.user.photoURL; }
    else { img.hidden=true; ini.hidden=false; }
  }
}
function setAuthBusy(on){ ["authBtn","gBtn","gBtn2","logoutBtn2"].forEach(function(i){ $(i).disabled=on; }); }
$("meImg").addEventListener("error",function(){ this.hidden=true; $("meInit").hidden=false; });
/* Au premier login sur cet appareil : envoie les données locales existantes vers le compte (sans écraser ce qui existe déjà en ligne) */
async function migrateLocal(uid){
  var mkey="carnet-muscu-migrated-"+uid;
  if(lsGet(mkey)) return;
  var raw=lsGet(KEY);
  if(!raw){ lsSet(mkey,"1"); return; }
  var o; try{ o=JSON.parse(raw); }catch(e){ return; }
  if(!o) return;
  var now=Date.now(), docs=[];
  Object.keys(o.entries||{}).forEach(function(k){ var e=cleanEntry(k,o.entries[k]); if(e) docs.push([k,e]); });
  Object.keys(o.sessions||{}).forEach(function(k){ var x=cleanSession(k,o.sessions[k]); if(x) docs.push(["s-"+k,x]); });
  Object.keys(o.meals||{}).forEach(function(k){ var x=cleanMeal(k,o.meals[k]); if(x) docs.push(["f-"+k,x]); });
  if(o.settings){ var st=cleanSettings(o.settings); if(st) docs.push(["settings",st]); }
  if(Array.isArray(o.split)){ var sp=cleanSplit({labels:o.split}); if(sp) docs.push(["split",{labels:sp,updatedAt:now}]); }
  var pf=cleanPrefs(o.prefs); if(pf&&((pf.fav&&pf.fav.length)||Object.keys(pf.use||{}).length)) docs.push(["prefs",{fav:pf.fav,use:pf.use,updatedAt:now}]);
  var cb=cleanCombos(o.combos); if(cb&&cb.length) docs.push(["combos",{list:cb,updatedAt:now}]);
  var cu=cleanCustoms(o.customs); if(cu&&cu.length) docs.push(["customs",{list:cu,updatedAt:now}]);
  var col=fb.db.collection(fbPath(uid));
  var existing=new Set();
  (await col.get()).forEach(function(d){ existing.add(d.id); });
  var todo=docs.filter(function(d){ return !existing.has(d[0]); });
  for(var i=0;i<todo.length;i+=400){
    var batch=fb.db.batch();
    todo.slice(i,i+400).forEach(function(d){ batch.set(col.doc(d[0]),JSON.parse(JSON.stringify(d[1]))); });
    await batch.commit();
  }
  lsSet(mkey,"1");
}
async function fbLogin(){
  fb.busy=true; setAuthBusy(true);
  var cred;
  try{
    cred=await fb.auth.signIn();
  }catch(e){
    fb.busy=false; setAuthBusy(false);
    if(e&&e.code!=="auth/popup-closed-by-user"&&e.code!=="auth/cancelled-popup-request") setChip(e&&e.code==="auth/popup-blocked"?"Popup bloquée par le navigateur":"Connexion impossible","bad");
    return;
  }
  try{ await migrateLocal(cred.user.uid); }catch(e){}
  location.reload();
}
async function fbLogout(){
  fb.busy=true; setAuthBusy(true);
  try{ await fb.auth.signOut(); }catch(e){}
  location.reload();
}
$("authBtn").addEventListener("click",function(){ if(fb.user) fbLogout(); else fbLogin(); });
$("gBtn").addEventListener("click",function(){ if(!fb.user) fbLogin(); });
$("gBtn2").addEventListener("click",function(){ if(!fb.user) fbLogin(); });
$("logoutBtn2").addEventListener("click",function(){ if(fb.user) fbLogout(); });

/* ---------- Réglages : packs graphiques ---------- */
var THEMES=[
  {id:"argent",n:"Argent",d:"Métal extrudé, la DA LKN"},
  {id:"terminal",n:"Terminal",d:"Ligne de commande, tout en mono"},
  {id:"carnet",n:"Carnet",d:"Papier quadrillé, stylo bleu"},
  {id:"fonte",n:"Fonte",d:"Salle de muscu, disques colorés"}
];
var OLD_THEMES={neon:"fonte",clair:"carnet",or:"argent",rouge:"fonte",ocean:"argent"};
var TKEY="lkn-theme";
function curTheme(){
  var t=document.documentElement.getAttribute("data-theme");
  if(OLD_THEMES[t]) t=OLD_THEMES[t];
  return THEMES.some(function(x){ return x.id===t; })?t:"argent";
}
function applyTheme(id){
  document.documentElement.setAttribute("data-theme",id);
  try{ localStorage.setItem(TKEY,id); }catch(e){}
  var m=document.querySelector('meta[name="theme-color"]');
  if(m){ var c=getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(); if(c) m.setAttribute("content",c); }
}
function renderThemes(){
  var grid=$("themeGrid"), cur=curTheme();
  grid.textContent="";
  THEMES.forEach(function(t){
    var b=mk("button","theme-card"); b.type="button";
    b.setAttribute("data-theme",t.id);
    b.setAttribute("aria-pressed",String(t.id===cur));
    var pv=mk("span","tc-prev");
    pv.appendChild(mk("span","tc-btn")); pv.appendChild(mk("span","tc-l"));
    var row=mk("span","tc-row");
    ["var(--c-prot)","var(--c-carb)","var(--c-fat)"].forEach(function(col){ var i=document.createElement("i"); i.style.background=col; row.appendChild(i); });
    pv.appendChild(row);
    b.appendChild(pv);
    b.appendChild(mk("span","tc-name",t.n));
    b.appendChild(mk("span","tc-desc",t.d));
    b.appendChild(mk("span","tc-check","✓"));
    b.addEventListener("click",function(){ applyTheme(t.id); renderThemes(); });
    grid.appendChild(b);
  });
}
var sheetFrom=null;
function openSheet(){
  sheetFrom=document.activeElement;
  renderThemes();
  $("sheetBg").hidden=false;
  document.body.style.overflow="hidden";
  $("sheetX").focus();
}
function closeSheet(){
  $("sheetBg").hidden=true;
  document.body.style.overflow="";
  if(sheetFrom&&sheetFrom.focus) sheetFrom.focus();
}
$("gearBtn").addEventListener("click",openSheet);
$("sheetX").addEventListener("click",closeSheet);
$("sheetBg").addEventListener("click",function(ev){ if(ev.target===$("sheetBg")) closeSheet(); });
document.addEventListener("keydown",function(ev){ if(ev.key==="Escape"&&!$("sheetBg").hidden) closeSheet(); });
applyTheme(curTheme());

function startFirebase(){
  if(!fbConfigured()){ startLocal(); return; }
  var done=false;
  var timer=setTimeout(function(){ if(!done){ done=true; renderAuth(); startLocal(); } },8000);
  /* SDK modulaire chargé à la demande : rien n'est téléchargé avant d'en avoir besoin */
  import("./fb.js").then(function(m){
    var h=m.init(FIREBASE_CONFIG);
    fb.auth=h.auth; fb.db=h.db; fb.ready=true;
    fb.auth.onAuthStateChanged(function(user){
      if(fb.busy) return;
      if(done){
        /* connexion / déconnexion venue d'un autre onglet : on recharge pour repartir proprement */
        if((user?user.uid:null)!==(fb.user?fb.user.uid:null)) location.reload();
        return;
      }
      done=true; clearTimeout(timer);
      fb.user=user||null;
      renderAuth();
      if(user){
        var wrapped={ collection:function(){ return wrapCol(fb.db.collection(fbPath(user.uid))); } };
        startCloud(wrapped,user.uid);
      } else startLocal();
    });
  }).catch(function(){ if(!done){ done=true; clearTimeout(timer); startLocal(); } });
}
function initStorage(){
  var settled=false;
  var timer=setTimeout(function(){ if(!settled){ settled=true; startFirebase(); } },8000);
  Promise.all([use("db"),use("user")]).then(function(r){
    if(settled) return;
    var db=r[0], user=r[1];
    return Promise.resolve(user?user.id():null).catch(function(){ return null; }).then(function(uid){
      if(settled) return;
      settled=true; clearTimeout(timer);
      if(db&&uid) startCloud(db,uid); else startFirebase();
    });
  });
}
async function saveEntry(e){
  var prev=state.entries.get(e.date);
  state.entries.set(e.date,e);
  try{
    if(store.mode==="cloud") await store.col.doc(e.date).set(e);
    else if(!persistLocal()) throw new Error("local");
  }catch(err){
    if(prev) state.entries.set(e.date,prev); else state.entries.delete(e.date);
    throw err;
  }
}
async function removeEntry(date){
  var prev=state.entries.get(date);
  state.entries.delete(date);
  try{
    if(store.mode==="cloud") await store.col.doc(date).delete();
    else if(!persistLocal()) throw new Error("local");
  }catch(err){
    if(prev) state.entries.set(date,prev);
    throw err;
  }
}
async function saveSettings(s){
  var prev=state.settings;
  state.settings=s;
  try{
    if(store.mode==="cloud") await store.col.doc("settings").set(s);
    else if(!persistLocal()) throw new Error("local");
  }catch(err){ state.settings=prev; throw err; }
}
async function saveSession(s){
  var prev=state.sessions.get(s.date);
  state.sessions.set(s.date,s);
  try{
    if(store.mode==="cloud") await store.col.doc("s-"+s.date).set(s);
    else if(!persistLocal()) throw new Error("local");
  }catch(err){
    if(prev) state.sessions.set(s.date,prev); else state.sessions.delete(s.date);
    throw err;
  }
}
async function removeSession(date){
  var prev=state.sessions.get(date);
  state.sessions.delete(date);
  try{
    if(store.mode==="cloud") await store.col.doc("s-"+date).delete();
    else if(!persistLocal()) throw new Error("local");
  }catch(err){
    if(prev) state.sessions.set(date,prev);
    throw err;
  }
}
async function saveSplit(arr){
  var prev=state.split;
  state.split=arr;
  try{
    if(store.mode==="cloud") await store.col.doc("split").set({labels:arr,updatedAt:Date.now()});
    else if(!persistLocal()) throw new Error("local");
  }catch(err){ state.split=prev; throw err; }
}

async function savePrefs(){
  try{
    if(store.mode==="cloud") await store.col.doc("prefs").set({fav:state.prefs.fav, use:state.prefs.use, updatedAt:Date.now()});
    else persistLocal();
  }catch(err){}
}
async function saveCombos(list){
  var prev=state.combos;
  state.combos=list;
  try{
    if(store.mode==="cloud") await store.col.doc("combos").set({list:list, updatedAt:Date.now()});
    else if(!persistLocal()) throw new Error("local");
  }catch(err){ state.combos=prev; throw err; }
}

async function saveCustoms(list){
  var prev=state.customs;
  state.customs=list; applyCustoms();
  try{
    if(store.mode==="cloud") await store.col.doc("customs").set({list:list, updatedAt:Date.now()});
    else if(!persistLocal()) throw new Error("local");
  }catch(err){ state.customs=prev; applyCustoms(); throw err; }
}

async function saveMeal(date,items){
  var prev=state.meals.get(date), rec={date:date, items:items, updatedAt:Date.now()};
  state.meals.set(date,rec);
  try{
    if(store.mode==="cloud") await store.col.doc("f-"+date).set(rec);
    else if(!persistLocal()) throw new Error("local");
  }catch(err){
    if(prev) state.meals.set(date,prev); else state.meals.delete(date);
    throw err;
  }
}
async function removeMeal(date){
  var prev=state.meals.get(date);
  state.meals.delete(date);
  try{
    if(store.mode==="cloud") await store.col.doc("f-"+date).delete();
    else if(!persistLocal()) throw new Error("local");
  }catch(err){
    if(prev) state.meals.set(date,prev);
    throw err;
  }
}

/* ---------- Données d'exemple ---------- */
function makeDemo(){
  var out=[], end=dn(state.today);
  for(var t=0;t<56;t++){
    if(t%11===6) continue;
    var w=78.2+t*0.045+Math.sin(t*1.7)*0.35+Math.sin(t*0.5)*0.2;
    var k=2900+Math.round((Math.sin(t*2.3)*180+Math.cos(t*0.9)*120)/10)*10;
    var noK=t%9===4, p=null, c=null, f=null;
    if(!noK){
      p=Math.round(155+Math.sin(t*1.3)*15); f=Math.round(80+Math.cos(t*0.7)*10);
      c=Math.max(0,Math.round((k-4*p-9*f)/4));
    }
    out.push({date:fromDn(end-(55-t)), weight:Math.round(w*10)/10, kcal:noK?null:k, protein:p, carbs:c, fat:f, note:"", demo:true});
  }
  return out;
}
function makeDemoSessions(){
  var m=new Map(), end=dn(state.today), seq=["Push","Pull","Legs","Rest"];
  for(var i=0;i<45;i++){
    if(i%13===9) continue;
    var d=end-44+i, date=fromDn(d);
    m.set(date,{date:date,label:seq[i%4],demo:true});
  }
  return m;
}
function sessionsView(){
  var demo=state.sessions.size===0;
  return {map:demo?makeDemoSessions():state.sessions, demo:demo};
}

/* ---------- Calculs ---------- */
function view(){
  var real=Array.from(state.entries.values()).sort(byDate);
  var demo=real.length===0;
  var base=state.settings||{goal:"gain",targetWeight:null,targetKcal:null,targetProtein:null,targetCarbs:null,targetFat:null};
  var settings=base;
  if(demo){
    settings={goal:base.goal};
    ["targetWeight","targetKcal","targetProtein","targetCarbs","targetFat"].forEach(function(k){ settings[k]=base[k]!=null?base[k]:DEMO[k]; });
  }
  return {entries:demo?makeDemo():real, demo:demo, settings:settings};
}
function slope(pts,minSpan){
  if(pts.length<4) return null;
  var xs=pts.map(function(p){return p.x;});
  var span=Math.max.apply(null,xs)-Math.min.apply(null,xs);
  if(span<minSpan) return null;
  var mx=mean(xs), my=mean(pts.map(function(p){return p.y;})), num=0, den=0;
  pts.forEach(function(p){ num+=(p.x-mx)*(p.y-my); den+=(p.x-mx)*(p.x-mx); });
  return den?num/den:null;
}
function computeStats(v){
  var E=v.entries, s={}, tN=dn(state.today);
  var wE=E.filter(function(e){return e.weight!=null;});
  var kE=E.filter(function(e){return e.kcal!=null;});
  s.hasW=wE.length>0;
  if(wE.length){
    var last=wE[wE.length-1], ld=dn(last.date), fd=dn(wE[0].date);
    s.last=last;
    s.avg=mean(wE.filter(function(e){return dn(e.date)>=ld-6;}).map(function(e){return e.weight;}));
    if(ld-fd>=7){
      var firstAvg=mean(wE.filter(function(e){return dn(e.date)<=fd+6;}).map(function(e){return e.weight;}));
      s.change=s.avg-firstAvg; s.since=wE[0].date;
    }
    var win=wE.filter(function(e){return dn(e.date)>=ld-27;});
    var sl=slope(win.map(function(e){return {x:dn(e.date),y:e.weight};}),10);
    s.rate=sl==null?null:sl*7;
    var span=win.length?ld-dn(win[0].date):0;
    var kWin=kE.filter(function(e){var d=dn(e.date);return d>=ld-27&&d<=ld;});
    if(sl!=null&&span>=13&&kWin.length>=10){
      s.tdee=Math.round((mean(kWin.map(function(e){return e.kcal;}))-sl*7700)/10)*10;
    } else if(sl==null||span<13){
      s.tdeeNote="Encore "+Math.max(1,14-span)+" j de pesées régulières pour l'estimer.";
    } else {
      s.tdeeNote="Il faut 10 jours de calories sur 28 j.";
    }
  } else { s.tdeeNote="Il faut des pesées et des calories sur 2 semaines."; }
  var k7=kE.filter(function(e){var d=dn(e.date);return d>=tN-6&&d<=tN;});
  s.k7=mean(k7.map(function(e){return e.kcal;})); s.k7n=k7.length;
  var m7=E.filter(function(e){var d=dn(e.date);return d>=tN-6&&d<=tN;});
  var avgOf=function(key){ var a=m7.filter(function(e){return e[key]!=null;}).map(function(e){return e[key];}); return a.length?mean(a):null; };
  s.mp=avgOf("protein"); s.mc=avgOf("carbs"); s.mf=avgOf("fat");
  s.mn=m7.filter(function(e){return e.protein!=null||e.carbs!=null||e.fat!=null;}).length;
  var has=new Set(E.map(function(e){return e.date;})), d=tN;
  if(!has.has(fromDn(d))) d--;
  var c=0; while(has.has(fromDn(d))){ c++; d--; }
  s.streak=c;
  return s;
}
function insightText(v,s){
  if(s.rate==null||s.avg==null) return null;
  var g=v.settings.goal, bw=s.avg, pw=s.rate, a=nf2.format(Math.abs(pw))+" kg/sem", t="";
  if(g==="gain"){
    var lo=bw*0.0025, hi=bw*0.005, z="+"+nf2.format(lo)+" à +"+nf2.format(hi)+" kg/sem";
    if(pw>hi) t="Ton poids monte de "+a+", plus vite que la zone habituelle d'une prise propre ("+z+" pour "+nf1.format(bw)+" kg). Une part plus grande de gras est probable : surveille ton surplus.";
    else if(pw>=lo) t="Ton poids monte de "+a+", dans la zone habituelle d'une prise propre ("+z+" pour ton poids).";
    else if(pw>-lo) t="Ton poids bouge de "+a+", sous la zone habituelle d'une prise ("+z+"). Si cela dure, un petit ajout de calories peut aider.";
    else t="Ton poids baisse de "+a+" alors que ta phase est la prise de masse. Compare avec tes calories moyennes.";
  } else if(g==="lose"){
    var lo2=bw*0.005, hi2=bw*0.01, z2="−"+nf2.format(lo2)+" à −"+nf2.format(hi2)+" kg/sem";
    if(pw<=-hi2) t="Ton poids baisse de "+a+", plus vite que 1 % du poids par semaine. Le risque de perdre du muscle augmente : pense à remonter un peu les calories.";
    else if(pw<=-lo2) t="Ton poids baisse de "+a+", dans la zone habituelle d'une sèche ("+z2+" pour ton poids).";
    else if(pw<0) t="Ton poids baisse de "+a+", plus lentement que la zone d'une sèche ("+z2+").";
    else t="Ton poids ne baisse pas (+"+nf2.format(pw)+" kg/sem) alors que ta phase est la sèche.";
  } else {
    var lim=bw*0.0025;
    if(Math.abs(pw)<=lim) t="Ton poids est stable ("+sgn(pw,nf2)+" kg/sem), en phase avec le maintien.";
    else t="Ton poids dérive de "+sgn(pw,nf2)+" kg/sem alors que ta phase est le maintien.";
  }
  var tw=v.settings.targetWeight;
  if(tw!=null){
    var rem=tw-bw;
    if(Math.abs(rem)<0.3) t+=" Tu es à ton poids cible.";
    else if(pw*rem>0){
      var wk=rem/pw;
      if(wk<=104) t+=" À ce rythme, tu atteins "+nf1.format(tw)+" kg vers le "+fmtDMY.format(atDn(dn(state.today)+Math.round(wk*7)))+".";
    }
  }
  return t;
}

/* ---------- Rendu : en-tête, repères, macros ---------- */
function setChip(text,cls){
  var c=$("saveChip"); c.textContent=text; c.className="chip"+(cls?" "+cls:"");
}
function renderHeader(){
  $("todayLabel").textContent=fmtFull.format(atDn(dn(state.today)));
  var v=state.v, s=state.s;
  var sc=$("streakChip");
  if(!v.demo && s.streak>0){ sc.hidden=false; sc.textContent=""; var b=mk("b",null,String(s.streak)); sc.appendChild(b); sc.appendChild(document.createTextNode(s.streak>1?" jours de suite":" jour de suite")); }
  else sc.hidden=true;
  $("demoBanner").hidden=!v.demo;
  if(store.mode==="cloud"){ if(!$("saveChip").classList.contains("bad") && !$("saveChip").classList.contains("warn")) setChip("Enregistré sur ton compte"); }
  else if(store.mode==="local") setChip("Sur cet appareil uniquement","warn");
}
function renderKpis(){
  var v=state.v, s=state.s, st=v.settings;
  $("kWeight").textContent=s.avg!=null?nf1.format(s.avg):"—";
  $("kWeightSub").textContent=s.change!=null?"Depuis le "+lShort(s.since)+" : "+sgn(s.change,nf1)+" kg":(s.last?"Dernière pesée : "+nf1.format(s.last.weight)+" kg":"Aucune pesée");
  $("kRate").textContent=s.rate!=null?sgn(s.rate,nf2):"—";
  $("kRateSub").textContent=s.rate!=null?"Tendance sur 28 jours":"Il faut 4 pesées sur 10 jours.";
  $("kKcal").textContent=s.k7!=null?nf0.format(s.k7):"—";
  var sub=s.k7n?(s.k7n+" jour"+(s.k7n>1?"s":"")+" sur 7"):"Rien saisi ces 7 derniers jours";
  if(st.targetKcal!=null&&s.k7!=null){ var dd=s.k7-st.targetKcal; sub+=" · objectif "+nf0.format(st.targetKcal)+" ("+sgn(dd,nf0)+")"; }
  $("kKcalSub").textContent=sub;
  $("kTdee").textContent=s.tdee!=null?"≈ "+nf0.format(s.tdee):"—";
  $("kTdeeSub").textContent=s.tdee!=null?"Calories moyennes moins l'écart de poids, sur 28 j":(s.tdeeNote||"");
}
function renderInsight(){
  var t=insightText(state.v,state.s);
  $("insight").hidden=!t;
  if(t) $("insightText").textContent=t;
}
function renderMacros(){
  var s=state.s, st=state.v.settings, body=$("mBody");
  body.textContent="";
  if(!s.mn){
    body.appendChild(mk("p","empty","Aucune macro saisie ces 7 derniers jours. Ajoute-les dans la saisie du jour."));
    return;
  }
  var all=s.mp!=null&&s.mc!=null&&s.mf!=null, kc=all?4*s.mp+4*s.mc+9*s.mf:0;
  var share={p:null,c:null,f:null};
  if(all&&kc>0){ share.p=4*s.mp/kc; share.c=4*s.mc/kc; share.f=9*s.mf/kc; }
  if(share.p!=null){
    var bar=mk("div","sbar"); bar.setAttribute("role","img");
    bar.setAttribute("aria-label","Répartition des calories : protéines "+Math.round(share.p*100)+" %, glucides "+Math.round(share.c*100)+" %, lipides "+Math.round(share.f*100)+" %");
    [["p",share.p],["c",share.c],["f",share.f]].forEach(function(x){ var i=mk("i",x[0]); i.style.width=(x[1]*100).toFixed(1)+"%"; bar.appendChild(i); });
    body.appendChild(bar);
    body.appendChild(mk("p","hint","Répartition des calories : "+Math.round(share.p*100)+" % protéines · "+Math.round(share.c*100)+" % glucides · "+Math.round(share.f*100)+" % lipides"));
  }
  var rows=[
    {name:"Protéines",avg:s.mp,tg:st.targetProtein,col:"var(--c-prot)",sh:share.p,gkg:true},
    {name:"Glucides",avg:s.mc,tg:st.targetCarbs,col:"var(--c-carb)",sh:share.c},
    {name:"Lipides",avg:s.mf,tg:st.targetFat,col:"var(--c-fat)",sh:share.f}
  ];
  var wrap=mk("div","mrows");
  rows.forEach(function(r){
    var row=mk("div","mrow"), top=mk("div","mtop"), nm=mk("span","mname"), dot=mk("i","dotc");
    dot.style.background=r.col; nm.appendChild(dot); nm.appendChild(document.createTextNode(r.name)); top.appendChild(nm);
    var val=mk("span","mval"); val.appendChild(mk("b",null,r.avg!=null?nf0.format(r.avg):"—")); val.appendChild(document.createTextNode(" g")); top.appendChild(val);
    row.appendChild(top);
    if(r.tg!=null&&r.avg!=null){
      var tr=mk("div","track"), fill=mk("i"); fill.style.width=Math.min(100,r.avg/r.tg*100).toFixed(1)+"%"; fill.style.background=r.col; tr.appendChild(fill); row.appendChild(tr);
    }
    var parts=[];
    if(r.tg!=null) parts.push("objectif "+nf0.format(r.tg)+" g");
    if(r.gkg&&r.avg!=null&&s.avg) parts.push(nf1.format(r.avg/s.avg)+" g/kg");
    if(r.sh!=null) parts.push(Math.round(r.sh*100)+" % des kcal");
    if(parts.length) row.appendChild(mk("div","msub",parts.join(" · ")));
    wrap.appendChild(row);
  });
  body.appendChild(wrap);
}

/* ---------- Courbes ---------- */
function rangeFor(E){
  var end=dn(state.today);
  if(E.length) end=Math.max(end,dn(E[E.length-1].date));
  var start;
  if(state.period===0){ start=Math.min(E.length?dn(E[0].date):end-29,end-13); }
  else start=end-(state.period-1);
  return {start:start,end:end};
}
function movAvg(arr,key,i){
  var d=dn(arr[i].date), t=0, c=0;
  for(var j=i;j>=0&&dn(arr[j].date)>=d-6;j--){ t+=arr[j][key]; c++; }
  return t/c;
}
function xTicks(start,end,W,m,pw,H){
  if(end===start) return "";
  var n=W<440?3:5, out="";
  for(var i=0;i<n;i++){
    var d=start+Math.round((end-start)*i/(n-1));
    var x=m.l+(d-start)/(end-start)*pw;
    var a=i===0?"start":i===n-1?"end":"middle";
    out+='<text class="tick" x="'+x.toFixed(1)+'" y="'+(H-8)+'" text-anchor="'+a+'">'+lShort(fromDn(d))+'</text>';
  }
  return out;
}
function drawWeight(v,W){
  var r=rangeFor(v.entries), start=r.start, end=r.end;
  var all=v.entries.filter(function(e){return e.weight!=null;});
  var pts=[];
  all.forEach(function(e,i){ var d=dn(e.date); if(d>=start&&d<=end) pts.push({d:d,date:e.date,w:e.weight,a:movAvg(all,"weight",i)}); });
  if(!pts.length) return null;
  var H=240, m={l:46,r:14,t:18,b:28}, pw=W-m.l-m.r, ph=H-m.t-m.b;
  var lo=Math.min.apply(null,pts.map(function(p){return Math.min(p.w,p.a);}));
  var hi=Math.max.apply(null,pts.map(function(p){return Math.max(p.w,p.a);}));
  var tw=v.settings.targetWeight, showT=false;
  if(tw!=null&&tw>=lo-6&&tw<=hi+6){ showT=true; lo=Math.min(lo,tw); hi=Math.max(hi,tw); }
  var padv=Math.max(0.4,(hi-lo)*0.08); lo-=padv; hi+=padv;
  if(hi-lo<1.6){ var c=(hi+lo)/2; lo=c-0.8; hi=c+0.8; }
  var step=niceStep(hi-lo,4), fm=(step%1!==0)?nf1:nf0;
  var X=function(d){ return m.l+(end===start?pw/2:(d-start)/(end-start)*pw); };
  var Y=function(val){ return m.t+(hi-val)/(hi-lo)*ph; };
  var s='<svg viewBox="0 0 '+W+' '+H+'" width="'+W+'" height="'+H+'" role="img" aria-label="Courbe du poids sur la période choisie">';
  for(var t=Math.ceil(lo/step)*step;t<=hi+1e-9;t+=step){
    var tv=Math.round(t*1000)/1000, y=Y(tv).toFixed(1);
    s+='<line class="grid" x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+y+'" y2="'+y+'"/><text class="tick" x="'+(m.l-8)+'" y="'+(Number(y)+4)+'" text-anchor="end">'+fm.format(tv)+'</text>';
  }
  if(showT){
    var ty=Y(tw).toFixed(1);
    s+='<line class="target" x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+ty+'" y2="'+ty+'"/><text class="target-label" x="'+(W-m.r)+'" y="'+(Number(ty)-5)+'" text-anchor="end">Objectif '+nf1.format(tw)+' kg</text>';
  }
  if(tw!=null&&!showT){ var up=tw>hi; s+='<text class="target-label" x="'+(W-m.r)+'" y="'+(up?m.t+10:m.t+ph-4)+'" text-anchor="end">'+(up?"▲":"▼")+' Objectif '+nf1.format(tw)+' kg</text>'; }
  var rad=pts.length>45?2:3;
  pts.forEach(function(p){ s+='<circle class="dot-w" cx="'+X(p.d).toFixed(1)+'" cy="'+Y(p.w).toFixed(1)+'" r="'+rad+'"/>'; });
  if(pts.length>1) s+='<path class="avg-w" pathLength="1" d="'+pts.map(function(p,i){ return (i?"L":"M")+X(p.d).toFixed(1)+" "+Y(p.a).toFixed(1); }).join(" ")+'"/>';
  var lp=pts[pts.length-1], lx=X(lp.d), ly=Y(lp.w);
  s+='<circle class="last-w" cx="'+lx.toFixed(1)+'" cy="'+ly.toFixed(1)+'" r="5"/>';
  s+='<text class="val" x="'+lx.toFixed(1)+'" y="'+(ly<m.t+14?ly+20:ly-10).toFixed(1)+'" text-anchor="'+(lx>W-60?"end":"middle")+'">'+nf1.format(lp.w)+'</text>';
  s+=xTicks(start,end,W,m,pw,H);
  s+='<line class="cross" x1="0" x2="0" y1="'+m.t+'" y2="'+(m.t+ph)+'"/><circle class="hov" cx="0" cy="0" r="5"/></svg>';
  return {
    html:s,
    items:pts.map(function(p){ return {x:X(p.d), y:Y(p.w), text:lLong(p.date)+" · "+nf1.format(p.w)+" kg · moy. 7 j "+nf1.format(p.a)+" kg"}; }),
    def:"Dernière pesée le "+lShort(lp.date)+" : "+nf1.format(lp.w)+" kg, moyenne 7 j "+nf1.format(lp.a)+" kg."
  };
}
function drawKcal(v,W){
  var r=rangeFor(v.entries), start=r.start, end=r.end;
  var all=v.entries.filter(function(e){return e.kcal!=null;});
  var pts=[];
  all.forEach(function(e,i){ var d=dn(e.date); if(d>=start&&d<=end) pts.push({d:d,date:e.date,k:e.kcal,a:movAvg(all,"kcal",i)}); });
  if(!pts.length) return null;
  var H=240, m={l:46,r:14,t:18,b:28}, pw=W-m.l-m.r, ph=H-m.t-m.b;
  var tk=v.settings.targetKcal;
  var mx=Math.max.apply(null,pts.map(function(p){return p.k;}));
  if(tk!=null) mx=Math.max(mx,tk*1.12);
  var step=niceStep(mx*1.05,4), top=Math.ceil(mx*1.05/step)*step;
  var days=end-start+1, slot=pw/days, bw=Math.max(1.5,Math.min(slot*0.72,26));
  var X=function(d){ return m.l+(d-start+0.5)*slot; };
  var Y=function(val){ return m.t+(top-val)/top*ph; };
  var s='<svg viewBox="0 0 '+W+' '+H+'" width="'+W+'" height="'+H+'" role="img" aria-label="Calories par jour sur la période choisie">';
  for(var t=0;t<=top+1e-9;t+=step){
    var y=Y(t).toFixed(1);
    s+='<line class="grid" x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+y+'" y2="'+y+'"/><text class="tick" x="'+(m.l-8)+'" y="'+(Number(y)+4)+'" text-anchor="end">'+nf0.format(t)+'</text>';
  }
  var inZone=0;
  if(tk!=null){
    var y1=Y(tk*1.1), y2=Y(tk*0.9);
    s+='<rect class="band" x="'+m.l+'" y="'+y1.toFixed(1)+'" width="'+pw+'" height="'+(y2-y1).toFixed(1)+'"/>';
  }
  pts.forEach(function(p){
    var off=tk!=null&&Math.abs(p.k-tk)/tk>0.1;
    if(tk!=null&&!off) inZone++;
    var x=X(p.d)-bw/2, y=Y(p.k);
    s+='<rect class="bar'+(off?" off":"")+'" x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(0,Y(0)-y).toFixed(1)+'" rx="1.5"/>';
  });
  if(tk!=null){
    var ty=Y(tk).toFixed(1);
    s+='<line class="target" x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+ty+'" y2="'+ty+'"/><text class="target-label" x="'+(W-m.r)+'" y="'+(Number(ty)-5)+'" text-anchor="end">Objectif '+nf0.format(tk)+'</text>';
  }
  if(pts.length>1) s+='<path class="avg-k" pathLength="1" d="'+pts.map(function(p,i){ return (i?"L":"M")+X(p.d).toFixed(1)+" "+Y(p.a).toFixed(1); }).join(" ")+'"/>';
  s+=xTicks(start,end,W,m,pw,H);
  s+='<line class="cross" x1="0" x2="0" y1="'+m.t+'" y2="'+(m.t+ph)+'"/></svg>';
  var lp=pts[pts.length-1];
  var def="Dernière saisie le "+lShort(lp.date)+" : "+nf0.format(lp.k)+" kcal, moyenne 7 j "+nf0.format(lp.a)+" kcal.";
  if(tk!=null) def+=" "+inZone+" jour"+(inZone>1?"s":"")+" sur "+pts.length+" dans ±10 % de l'objectif.";
  return {
    html:s,
    items:pts.map(function(p){ return {x:X(p.d), y:null, text:lLong(p.date)+" · "+nf0.format(p.k)+" kcal · moy. 7 j "+nf0.format(p.a)+" kcal"}; }),
    def:def
  };
}
function attachHover(plot,items,readout,def){
  var svg=plot.querySelector("svg");
  readout.textContent=def;
  if(!svg||!items.length) return;
  var cross=svg.querySelector(".cross"), hov=svg.querySelector(".hov");
  function show(it){
    cross.setAttribute("x1",it.x); cross.setAttribute("x2",it.x); cross.style.opacity=1;
    if(hov&&it.y!=null){ hov.setAttribute("cx",it.x); hov.setAttribute("cy",it.y); hov.style.opacity=1; }
    readout.textContent=it.text;
  }
  function reset(){ cross.style.opacity=0; if(hov) hov.style.opacity=0; readout.textContent=def; }
  function move(ev){
    var rc=svg.getBoundingClientRect(), x=(ev.clientX-rc.left)*(svg.viewBox.baseVal.width/rc.width);
    var best=items[0], bd=1e9;
    items.forEach(function(it){ var dd=Math.abs(it.x-x); if(dd<bd){ bd=dd; best=it; } });
    show(best);
  }
  svg.addEventListener("pointermove",move);
  svg.addEventListener("pointerdown",move);
  svg.addEventListener("pointerleave",reset);
}
var lastW={w:0,k:0};
function renderCharts(){
  var v=state.v;
  $("legT").hidden=v.settings.targetWeight==null;
  $("legK").hidden=v.settings.targetKcal==null;
  var wp=$("wPlot"), kp=$("kPlot");
  var ww=Math.max(280,Math.floor(wp.clientWidth||320)), kw=Math.max(280,Math.floor(kp.clientWidth||320));
  lastW.w=ww; lastW.k=kw;
  var a=drawWeight(v,ww), b=drawKcal(v,kw);
  if(a){ wp.innerHTML=a.html; attachHover(wp,a.items,$("wRead"),a.def); }
  else { wp.innerHTML=emptyHTML("Aucune pesée sur cette période."); $("wRead").textContent=""; }
  if(b){ kp.innerHTML=b.html; attachHover(kp,b.items,$("kRead"),b.def); }
  else { kp.innerHTML=emptyHTML("Aucune calorie saisie sur cette période."); $("kRead").textContent=""; }
  Array.prototype.forEach.call($("periodSeg").querySelectorAll("button"),function(btn){
    btn.setAttribute("aria-pressed",String(Number(btn.dataset.p)===state.period));
  });
}

/* ---------- Tableau hebdo et historique ---------- */
function renderWeekly(){
  var E=state.v.entries, wk=new Map();
  E.forEach(function(e){
    var d=dn(e.date), ws=d-((d+3)%7), o=wk.get(ws);
    if(!o){ o={ws:ws,w:[],k:[],p:[],days:0}; wk.set(ws,o); }
    o.days++; if(e.weight!=null) o.w.push(e.weight); if(e.kcal!=null) o.k.push(e.kcal); if(e.protein!=null) o.p.push(e.protein);
  });
  var arr=Array.from(wk.values()).sort(function(a,b){ return b.ws-a.ws; }).slice(0,8);
  var thisWs=dn(state.today)-((dn(state.today)+3)%7);
  var wrap=$("weeklyWrap"); wrap.textContent="";
  var tb=mk("table"), thead=mk("thead"), hr=mk("tr");
  ["Semaine","Poids moy.","Écart","Calories moy.","Protéines moy.","Jours"].forEach(function(h){ hr.appendChild(mk("th",null,h)); });
  thead.appendChild(hr); tb.appendChild(thead);
  var body=mk("tbody");
  arr.forEach(function(o){
    var prev=wk.get(o.ws-7), tr=mk("tr");
    var c1=mk("td",null,"Du "+lShort(fromDn(o.ws)));
    if(o.ws===thisWs) c1.appendChild(mk("span","tag","En cours"));
    tr.appendChild(c1);
    var wa=mean(o.w), pa=prev?mean(prev.w):null;
    tr.appendChild(mk("td",null,wa!=null?nf1.format(wa)+" kg":"—"));
    tr.appendChild(mk("td",null,(wa!=null&&pa!=null)?sgn(wa-pa,nf1)+" kg":"—"));
    var ka=mean(o.k);
    tr.appendChild(mk("td",null,ka!=null?nf0.format(ka)+" kcal":"—"));
    var pr=mean(o.p);
    tr.appendChild(mk("td",null,pr!=null?nf0.format(pr)+" g":"—"));
    tr.appendChild(mk("td",null,o.days+" / 7"));
    body.appendChild(tr);
  });
  tb.appendChild(body); wrap.appendChild(tb);
}
function renderHistory(){
  var v=state.v, E=v.entries, list=$("histList");
  list.textContent="";
  var delta=new Map(), pw=null;
  E.forEach(function(e){ if(e.weight!=null){ if(pw!=null) delta.set(e.date,e.weight-pw); pw=e.weight; } });
  var rev=E.slice().reverse(), lim=state.showAll?rev.length:10;
  rev.slice(0,lim).forEach(function(e){
    var li=mk("li","row"), dt=mk("div","r-date",lLong(e.date));
    if(v.demo) dt.appendChild(mk("span","tag","Exemple"));
    li.appendChild(dt);
    var vals=mk("div","r-vals");
    vals.appendChild(mk("span",null,e.weight!=null?nf1.format(e.weight)+" kg":"— kg"));
    vals.appendChild(mk("span","r-d",delta.has(e.date)?sgn(delta.get(e.date),nf1):""));
    vals.appendChild(mk("span",null,e.kcal!=null?nf0.format(e.kcal)+" kcal":"— kcal"));
    if(e.protein!=null||e.carbs!=null||e.fat!=null){
      vals.appendChild(mk("span","r-d","P "+(e.protein!=null?e.protein:"—")+" · G "+(e.carbs!=null?e.carbs:"—")+" · L "+(e.fat!=null?e.fat:"—")+" g"));
    }
    li.appendChild(vals);
    if(!v.demo){
      var b=mk("button","link","Modifier"); b.type="button"; b.setAttribute("aria-label","Modifier la saisie du "+lLong(e.date));
      b.addEventListener("click",function(){ state.formDirty=false; fillForm(e.date); goTo("secMacros"); $("entryForm").scrollIntoView({block:"center"}); $("fWeight").focus(); });
      li.appendChild(b);
    }
    if(e.note) li.appendChild(mk("div","r-note",e.note));
    list.appendChild(li);
  });
  $("histCount").textContent=v.demo?"Exemples":(E.length+" saisie"+(E.length>1?"s":""));
  var more=$("histMore");
  more.hidden=rev.length<=10;
  more.textContent=state.showAll?"Réduire":"Tout afficher ("+rev.length+")";
  $("exportBtn").hidden=!(state.dl&&(!v.demo||state.sessions.size>0));
}

/* ---------- Formulaire de saisie ---------- */
function setVal(id,val){ var el=$(id); if(el.value!==val) el.value=val; }
function gv(x){ return x!=null?String(x):""; }
function readG(id){
  var r=$(id).value.trim().replace(",","."); if(r==="") return null;
  var n=Number(r); return isFinite(n)?n:null;
}
function updateMacroHint(){
  var P=readG("fProt"), C=readG("fCarb"), F=readG("fFat"), K=readG("fKcal"), h=$("macroHint");
  if(P==null&&C==null&&F==null){ h.textContent=""; return; }
  if(P==null||C==null||F==null){ h.textContent=K==null?"Renseigne les trois macros pour calculer les calories.":""; return; }
  var km=Math.round(4*P+4*C+9*F);
  if(K==null) h.textContent="≈ "+nf0.format(km)+" kcal d'après les macros, enregistrées comme total du jour.";
  else if(Math.abs(K-km)>km*0.1) h.textContent="Tes macros font ≈ "+nf0.format(km)+" kcal, soit "+nf0.format(Math.abs(K-km))+" kcal d'écart avec ton total.";
  else h.textContent="≈ "+nf0.format(km)+" kcal d'après les macros, cohérent avec ton total.";
}
function fillFormValues(){
  var date=currentDate(), e=state.entries.get(date);
  setVal("fWeight",e?gv(e.weight):"");
  setVal("fKcal",e?gv(e.kcal):"");
  setVal("fProt",e?gv(e.protein):"");
  setVal("fCarb",e?gv(e.carbs):"");
  setVal("fFat",e?gv(e.fat):"");
  setVal("fNote",e?e.note:"");
  updateMacroHint();
  renderEntryMeta();
}
function fillForm(date){
  setVal("fDate",date);
  state.confirmDel=false;
  fillFormValues();
  state.formDirty=false;
}
function currentDate(){ return $("fDate").value||state.today; }
function msg(id,text,cls){ var m=$(id); m.textContent=text||""; m.className="msg"+(cls?" "+cls:""); if(text&&(cls==="ok"||cls==="bad")) feedback(text,cls); }
function renderEntryMeta(){
  var date=currentDate(), exists=state.entries.has(date);
  $("hEntry").textContent=date===state.today?"Saisie du jour":"Saisie du "+lShort(date);
  $("saveBtn").textContent=exists?"Mettre à jour":"Enregistrer";
  $("saveBtn").disabled=state.saving||store.mode==="pending";
  $("delBtn").hidden=!exists||state.confirmDel;
  $("delConfirm").hidden=!(exists&&state.confirmDel);
  var lw=null;
  state.entries.forEach(function(e){ if(e.weight!=null&&(lw==null||e.date>lw.date)) lw=e; });
  $("fWeight").placeholder=lw?nf1.format(lw.weight).replace(",","."):"0.0";
  var st=state.settings, real=state.v&&!state.v.demo;
  $("fKcal").placeholder=real&&st&&st.targetKcal!=null?String(st.targetKcal):"0";
  $("fProt").placeholder=real&&st&&st.targetProtein!=null?String(st.targetProtein):"0";
  $("fCarb").placeholder=real&&st&&st.targetCarbs!=null?String(st.targetCarbs):"0";
  $("fFat").placeholder=real&&st&&st.targetFat!=null?String(st.targetFat):"0";
  $("goalsBtn").disabled=store.mode==="pending";
}
function fillGoals(){
  var s=state.settings||{goal:"gain",targetWeight:null,targetKcal:null,targetProtein:null,targetCarbs:null,targetFat:null};
  setVal("gGoal",s.goal);
  setVal("gWeight",gv(s.targetWeight)); setVal("gKcal",gv(s.targetKcal));
  setVal("gProt",gv(s.targetProtein)); setVal("gCarb",gv(s.targetCarbs)); setVal("gFat",gv(s.targetFat));
}

/* ---------- Onglet Split ---------- */
function logOptions(){
  var base=(state.split&&state.split.length)?uniq(state.split):DEFAULT_LOG.slice();
  if(base.filter(isRest).length===0) base.push("Rest");
  var cur=state.sessions.get(state.sDate);
  if(cur&&base.indexOf(cur.label)<0) base.push(cur.label);
  return base;
}
function suggestNext(date){
  var cyc=state.split;
  if(!cyc||!cyc.length) return null;
  var L=cyc.length, hasRest=cyc.some(isRest);
  var H=Array.from(state.sessions.values()).filter(function(s){ return s.date<date; }).sort(byDate)
    .map(function(s){ return s.label; }).filter(function(l){ return hasRest||!isRest(l); });
  if(!H.length) return cyc[0];
  var best=0, bi=0;
  for(var n=0;n<L;n++){
    var k=0;
    while(k<Math.min(H.length,L) && H[H.length-1-k]===cyc[(((n-1-k)%L)+L)%L]) k++;
    if(k>best){ best=k; bi=n; }
  }
  return best?cyc[bi]:cyc[0];
}
function renderLog(){
  var date=state.sDate, cur=state.sessions.get(date);
  $("hLog").textContent=date===state.today?"Séance du jour":"Séance du "+lShort(date);
  setVal("sDate",date);
  var opts=logOptions(), sug=suggestNext(date), box=$("sOpts");
  box.textContent="";
  opts.forEach(function(l){
    var on=!!cur&&cur.label===l;
    var b=mk("button","opt "+typeClass(l)); b.type="button";
    b.setAttribute("aria-pressed",String(on));
    b.disabled=store.mode==="pending";
    b.appendChild(mk("i","dotc")); b.appendChild(document.createTextNode(l));
    if(sug===l&&!on) b.classList.add("sug");
    b.addEventListener("click",function(){ logSession(l); });
    box.appendChild(b);
  });
  $("sSuggest").textContent=sug?"Prochaine séance prévue : "+sug+".":"Définis ton split plus bas pour avoir une suggestion.";
  $("sClear").hidden=!cur;
}
async function logSession(label){
  if(store.mode==="pending"||state.sSaving) return;
  var date=state.sDate;
  if(dn(date)>dn(state.today)) return msg("sMsg","La date ne peut pas être dans le futur.","bad");
  var cur=state.sessions.get(date);
  if(cur&&cur.label===label) return;
  state.sSaving=true;
  try{
    await saveSession({date:date,label:label,updatedAt:Date.now()});
    msg("sMsg",label+" noté pour le "+lShort(date)+".","ok");
  }catch(err){
    msg("sMsg","Impossible d'enregistrer. Réessaie dans un instant.","bad");
  }finally{
    state.sSaving=false; refresh();
  }
}
function renderCalendar(sv){
  var y=state.cal.y, m=state.cal.m, map=sv.map;
  var title=fmtMonth.format(new Date(Date.UTC(y,m,1)));
  $("calTitle").textContent=title.charAt(0).toUpperCase()+title.slice(1);
  var tp2=state.today.split("-").map(Number), curIdx=tp2[0]*12+(tp2[1]-1);
  $("calNext").disabled=(y*12+m)>=curIdx;
  var grid=$("calGrid"); grid.textContent="";
  ["L","M","M","J","V","S","D"].forEach(function(d){ var c=mk("div","dow",d); c.setAttribute("aria-hidden","true"); grid.appendChild(c); });
  var firstDn=Math.round(Date.UTC(y,m,1)/864e5), lead=(firstDn+3)%7;
  var nDays=new Date(Date.UTC(y,m+1,0)).getUTCDate(), todayN=dn(state.today);
  for(var i=0;i<lead;i++) grid.appendChild(mk("div","day blank"));
  var counts=new Map(), sessN=0, restN=0;
  for(var d=1;d<=nDays;d++){
    (function(d){
      var date=y+"-"+pad(m+1)+"-"+pad(d), n=firstDn+d-1, future=n>todayN, s=map.get(date);
      var b=mk("button","day"); b.type="button";
      b.appendChild(mk("span","num",String(d)));
      var lab=s?s.label:"";
      if(s){
        b.classList.add(typeClass(s.label),"has"); if(isRest(s.label)) b.classList.add("rest");
        var l=mk("span","lab",s.label); l.title=s.label; b.appendChild(l);
        if(!future){ counts.set(s.label,(counts.get(s.label)||0)+1); if(isRest(s.label)) restN++; else sessN++; }
      } else b.appendChild(mk("span","lab",""));
      if(state.entries.has(date)) b.appendChild(mk("i","trk"));
      if(date===state.today) b.classList.add("today");
      if(date===state.sDate) b.classList.add("sel");
      b.setAttribute("aria-label",fmtFull.format(atDn(n))+(lab?" : "+lab:" : rien noté"));
      if(future) b.disabled=true;
      else b.addEventListener("click",function(){
        state.sDate=date; msg("sMsg",""); refresh();
        if(window.matchMedia&&matchMedia("(max-width:919px)").matches) $("sLogCard").scrollIntoView({block:"nearest"});
      });
      grid.appendChild(b);
    })(d);
  }
  var sum=$("calSum"); sum.textContent="";
  if(counts.size){
    sum.appendChild(mk("span","label",sessN+" séance"+(sessN>1?"s":"")+" · "+restN+" repos"));
    Array.from(counts.entries()).sort(function(a,b){ return b[1]-a[1]; }).forEach(function(kv){
      var c=mk("span","cchip "+typeClass(kv[0])); c.style.padding="4px 12px";
      c.appendChild(mk("i","dotc")); c.appendChild(document.createTextNode(kv[0]+" "+kv[1]));
      sum.appendChild(c);
    });
  } else sum.appendChild(mk("span","hint","Rien noté ce mois-ci."));
  var n28=0;
  map.forEach(function(s){ var d=dn(s.date); if(d>todayN-28&&d<=todayN&&!isRest(s.label)) n28++; });
  $("calRate").textContent=n28?"Rythme : environ "+nf1.format(n28/4)+" séances par semaine sur les 4 dernières semaines.":"";
}
function renderSplitBuilder(){
  var draft=state.splitDraft;
  $("splitNow").textContent=(state.split&&state.split.length)?"Cycle enregistré : "+state.split.join(" · "):"Aucun split enregistré pour l'instant.";
  var pr=$("presets"); pr.textContent="";
  PRESETS.forEach(function(p){
    var b=mk("button","pill",p.name); b.type="button"; b.title=p.seq.join(" · ");
    b.addEventListener("click",function(){ state.splitDraft=p.seq.slice(); state.splitDirty=true; msg("splitMsg",""); renderSplitBuilder(); });
    pr.appendChild(b);
  });
  var cy=$("cycle"); cy.textContent="";
  if(!draft.length) cy.appendChild(mk("span","hint","Choisis un modèle ou ajoute des séances."));
  draft.forEach(function(l,i){
    var c=mk("span","cchip "+typeClass(l));
    c.appendChild(mk("span","ix",String(i+1))); c.appendChild(mk("i","dotc")); c.appendChild(document.createTextNode(l));
    var x=mk("button",null,"×"); x.type="button"; x.setAttribute("aria-label","Retirer "+l+" en position "+(i+1));
    x.addEventListener("click",function(){ state.splitDraft.splice(i,1); state.splitDirty=true; msg("splitMsg",""); renderSplitBuilder(); });
    c.appendChild(x); cy.appendChild(c);
  });
  var ad=$("addTypes"); ad.textContent="";
  DEFAULT_TYPES.forEach(function(l){
    var b=mk("button","pill "+typeClass(l)); b.type="button"; b.appendChild(mk("i","dotc")); b.appendChild(document.createTextNode(l));
    b.addEventListener("click",function(){ addToDraft(l); });
    ad.appendChild(b);
  });
  $("splitSave").disabled=store.mode==="pending"||!draft.length;
}
function addToDraft(label){
  var l=canonLabel(label); if(!l) return;
  if(state.splitDraft.length>=14){ msg("splitMsg","14 séances au maximum dans un cycle.","bad"); return; }
  state.splitDraft.push(l); state.splitDirty=true; msg("splitMsg",""); renderSplitBuilder();
}
function renderSplit(){
  var sv=sessionsView();
  $("sDemoBanner").hidden=!sv.demo;
  renderLog(); renderCalendar(sv); renderSplitBuilder();
}

/* ---------- Orchestration ---------- */
function refresh(){
  state.v=view(); state.s=computeStats(state.v);
  if(!state.splitDirty) state.splitDraft=(state.split||[]).slice();
  renderHeader(); renderToday();
  Object.keys(VIEW_RENDER).forEach(function(k){ STALE[k]=true; });
  renderView(document.body.dataset.view||"home");
}
var STALE={};
var VIEW_RENDER={
  home:function(){},
  macros:function(){ renderEntryMeta(); if(!state.formDirty) fillFormValues(); if(!state.goalsDirty) fillGoals(); },
  stats:function(){ renderKpis(); renderInsight(); renderMacros(); renderCharts(); renderWeekly(); renderHistory(); },
  cal:function(){ renderSplit(); },
  food:function(){ renderPlate(); renderCombos(); renderFoodList(); }
};
function renderView(v){ if(!VIEW_RENDER[v]||!state.v) return; STALE[v]=false; VIEW_RENDER[v](); }
function onReady(){
  state.ready=true;
  $("fDate").value=state.today; $("fDate").max=state.today;
  $("sDate").max=state.today;
  refresh();
  if(!state.settings) $("goalsCard").open=true;
}


/* ---------- Carte « Aujourd'hui » ---------- */
function setRing(id,frac,over,alert){
  var fg=$(id), wrap=fg.closest(".ring");
  fg.style.strokeDashoffset=String(100-Math.max(0,Math.min(1,frac))*100);
  wrap.classList.toggle("over",!!over);
  wrap.classList.toggle("warn",!!alert&&!over&&frac>=0.9);
}
function firstName(){
  var u=fb&&fb.user; if(!u) return "";
  var n=(u.displayName||u.email||"").trim();
  return n.split(/[\s@]/)[0]||"";
}
function renderToday(){
  if(!$("todayCard")) return;
  $("todayCard").classList.remove("skel");
  var e=state.entries.get(state.today)||null, st=state.settings||{};
  /* L'assiette du jour (si elle contient des aliments) alimente les anneaux en direct */
  var pm=state.meals.get(state.today), pt=(pm&&pm.items.length)?totalsOf(pm.items):null;
  if(pt) e={kcal:Math.round(pt.k), protein:Math.round(pt.p), carbs:Math.round(pt.c), fat:Math.round(pt.f)};
  var nm=firstName();
  $("tdHi").textContent=nm?"Salut "+nm:"Salut";
  $("tdDate").textContent=fmtFull.format(atDn(dn(state.today)));
  /* calories */
  var k=e&&e.kcal!=null?e.kcal:null, tk=st.targetKcal!=null?st.targetKcal:null;
  var bigB=$("tdKBig"), bigL=$("tdKLbl");
  if(tk!=null){
    var left=tk-(k||0);
    if(left>=0){ bigB.textContent=nf0.format(left); bigL.textContent="kcal restantes"; }
    else { bigB.textContent="+"+nf0.format(-left); bigL.textContent="kcal au-dessus"; }
    setRing("rgK",(k||0)/tk,left<0,true);
  } else {
    bigB.textContent=k!=null?nf0.format(k):"—"; bigL.textContent=k!=null?"kcal aujourd'hui":"kcal";
    setRing("rgK",0,false);
  }
  /* macros */
  [["P",e&&e.protein,st.targetProtein],["C",e&&e.carbs,st.targetCarbs],["F",e&&e.fat,st.targetFat]].forEach(function(m){
    var v=m[1]!=null?m[1]:null, t=m[2]!=null?m[2]:null;
    $("tdV"+m[0]).textContent=v!=null?nf0.format(v):"—";
    $("tdS"+m[0]).textContent=t!=null?"/ "+nf0.format(t)+" g":"g";
    setRing("rg"+m[0],t!=null&&v!=null?v/t:0,false);
  });
  /* séance */
  var done=state.sessions.get(state.today), sug=suggestNext(state.today), lab=null, tx="";
  if(done){ lab=done.label; tx=(isRest(lab)?"Repos":lab)+" ✓"; }
  else if(sug){ lab=sug; tx=(isRest(sug)?"Repos prévu":"Prévue : "+sug); }
  var chip=$("tdSess");
  if(lab){ chip.hidden=false; chip.className="td-sess "+typeClass(lab); $("tdSessTx").textContent=tx; }
  else chip.hidden=true;
  /* aide / appel à l'action */
  $("tdCta").hidden=!!e;
  $("tdHint").hidden=!(st.targetKcal==null&&st.targetProtein==null&&st.targetCarbs==null&&st.targetFat==null);
}

/* ---------- Barre de navigation du bas ---------- */
var NAVS=["secMacros","secStats","secCal","secFood"], navTick=false;
function updateNav(){
  navTick=false;
  var nav=$("bnav"); if(!nav) return;
  var v=document.body.dataset.view||"home", map={home:"home",macros:"secMacros",stats:"secStats",cal:"secCal",food:"secFood"}, cur=map[v];
  nav.hidden=(v==="home");
  document.body.classList.toggle("has-nav",v!=="home");
  Array.prototype.forEach.call(nav.querySelectorAll("button"),function(b){
    if(b.dataset.go===cur) b.setAttribute("aria-current","true"); else b.removeAttribute("aria-current");
  });
}
function queueNav(){ if(!navTick){ navTick=true; requestAnimationFrame(updateNav); } }
window.addEventListener("scroll",queueNav,{passive:true});
window.addEventListener("resize",queueNav);
$("bnav").addEventListener("click",function(ev){
  var b=ev.target.closest("[data-go]"); if(b) goTo(b.dataset.go);
});
$("tdCta").addEventListener("click",function(){ goTo("secMacros"); });
queueNav();

/* ---------- Apparition douce des cartes (et animation des barres / courbes) ---------- */
(function(){
  var calm=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if(calm||!("IntersectionObserver" in window)) return;
  var items=document.querySelectorAll(".card:not(.td-card),.kpi,.insight");
  var io=new IntersectionObserver(function(list){
    list.forEach(function(en){
      if(!en.isIntersecting) return;
      var el=en.target; io.unobserve(el);
      el.classList.add("in","fx");
      setTimeout(function(){ el.classList.remove("fx"); },2000);
    });
  },{threshold:0.06,rootMargin:"0px 0px -4% 0px"});
  Array.prototype.forEach.call(items,function(el){ el.classList.add("rv"); io.observe(el); });
  document.documentElement.classList.add("rv-on");
})();

/* ---------- Menu et navigation ---------- */
var VIEWS={home:"home",secMacros:"macros",secStats:"stats",secCal:"cal",secFood:"food"};
function setView(v,push){
  if(document.body.dataset.view===v) return;
  document.body.dataset.view=v;
  if(push){ try{ history.pushState({v:v},""); }catch(e){} }
  try{ if(navigator.vibrate) navigator.vibrate(8); }catch(e){}
  window.scrollTo(0,0);
  ["intro","panelTrack","panelSplit","panelFood"].forEach(function(id){ var el=$(id); el.style.animation="none"; void el.offsetWidth; el.style.animation=""; });
  updateNav();
  if(state.ready){ if(v==="stats") requestAnimationFrame(function(){ renderView("stats"); }); else if(STALE[v]) renderView(v); }
}
function goTo(id){ var v=VIEWS[id]; if(v) setView(v,true); }
window.addEventListener("popstate",function(ev){ setView((ev.state&&ev.state.v)||"home",false); });
$("menu").addEventListener("click",function(ev){
  var b=ev.target.closest("[data-go]"); if(b) goTo(b.dataset.go);
});
$("toTop").addEventListener("click",function(){
  var calm=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({top:0,behavior:calm?"auto":"smooth"});
});
window.addEventListener("scroll",function(){ $("toTop").hidden=window.scrollY<500; },{passive:true});

/* ---------- Événements : suivi ---------- */
$("fDate").addEventListener("change",function(){ state.formDirty=false; msg("entryMsg",""); fillForm(currentDate()); });
["fWeight","fKcal","fProt","fCarb","fFat","fNote"].forEach(function(id){
  $(id).addEventListener("input",function(){ state.formDirty=true; msg("entryMsg",""); updateMacroHint(); });
});
["gGoal","gWeight","gKcal","gProt","gCarb","gFat"].forEach(function(id){ $(id).addEventListener("input",function(){ state.goalsDirty=true; msg("goalsMsg",""); }); });

$("entryForm").addEventListener("submit",async function(ev){
  ev.preventDefault();
  if(state.saving||store.mode==="pending") return;
  var date=currentDate();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return msg("entryMsg","Choisis une date valide.","bad");
  if(dn(date)>dn(state.today)) return msg("entryMsg","La date ne peut pas être dans le futur.","bad");
  var w=readG("fWeight"), k=readG("fKcal"), p=readG("fProt"), c=readG("fCarb"), f=readG("fFat");
  if(w!=null&&(w<20||w>400)) return msg("entryMsg","Le poids doit être compris entre 20 et 400 kg.","bad");
  if(k!=null&&(k<0||k>15000)) return msg("entryMsg","Les calories doivent être comprises entre 0 et 15 000.","bad");
  if([p,c,f].some(function(x){ return x!=null&&(x<0||x>1500); })) return msg("entryMsg","Les macros doivent être comprises entre 0 et 1 500 g.","bad");
  if(k==null&&p!=null&&c!=null&&f!=null) k=Math.round(4*p+4*c+9*f);
  if(w==null&&k==null&&p==null&&c==null&&f==null) return msg("entryMsg","Renseigne au moins une valeur.","bad");
  var entry={
    date:date, weight:w, kcal:k==null?null:Math.round(k),
    protein:p==null?null:Math.round(p), carbs:c==null?null:Math.round(c), fat:f==null?null:Math.round(f),
    note:$("fNote").value.trim().slice(0,80), updatedAt:Date.now()
  };
  state.saving=true; renderEntryMeta();
  try{
    await saveEntry(entry);
    state.formDirty=false;
    msg("entryMsg","Enregistré pour le "+lShort(date)+".","ok");
  }catch(err){
    msg("entryMsg","Impossible d'enregistrer. Réessaie dans un instant.","bad");
  }finally{
    state.saving=false; refresh();
  }
});
$("delBtn").addEventListener("click",function(){ state.confirmDel=true; renderEntryMeta(); });
$("delNo").addEventListener("click",function(){ state.confirmDel=false; renderEntryMeta(); });
$("delYes").addEventListener("click",async function(){
  var date=currentDate();
  state.saving=true; state.confirmDel=false;
  try{
    await removeEntry(date);
    state.formDirty=false; fillForm(date);
    msg("entryMsg","Saisie du "+lShort(date)+" supprimée.","ok");
  }catch(err){
    msg("entryMsg","Impossible de supprimer. Réessaie dans un instant.","bad");
  }finally{
    state.saving=false; refresh();
  }
});

$("goalsForm").addEventListener("submit",async function(ev){
  ev.preventDefault();
  if(store.mode==="pending") return;
  var tw=readG("gWeight"), tk=readG("gKcal"), tp3=readG("gProt"), tc=readG("gCarb"), tf=readG("gFat");
  if(tw!=null&&(tw<20||tw>400)) return msg("goalsMsg","Le poids cible doit être compris entre 20 et 400 kg.","bad");
  if(tk!=null&&(tk<500||tk>15000)) return msg("goalsMsg","Les calories visées doivent être comprises entre 500 et 15 000.","bad");
  if([tp3,tc,tf].some(function(x){ return x!=null&&(x<10||x>1500); })) return msg("goalsMsg","Les macros visées doivent être comprises entre 10 et 1 500 g.","bad");
  try{
    await saveSettings({
      goal:$("gGoal").value, targetWeight:tw, targetKcal:tk==null?null:Math.round(tk),
      targetProtein:tp3==null?null:Math.round(tp3), targetCarbs:tc==null?null:Math.round(tc), targetFat:tf==null?null:Math.round(tf)
    });
    state.goalsDirty=false;
    msg("goalsMsg","Objectifs enregistrés.","ok");
  }catch(err){
    msg("goalsMsg","Impossible d'enregistrer. Réessaie dans un instant.","bad");
  }finally{ refresh(); }
});

$("periodSeg").addEventListener("click",function(ev){
  var b=ev.target.closest("button"); if(!b) return;
  state.period=Number(b.dataset.p); lsSet(PKEY,String(state.period));
  renderCharts();
});
$("histMore").addEventListener("click",function(){ state.showAll=!state.showAll; renderHistory(); });
$("exportBtn").addEventListener("click",function(){
  if(!state.dl) return;
  var dates=uniq(Array.from(state.entries.keys()).concat(Array.from(state.sessions.keys()))).sort();
  var rows=["Date;Poids (kg);Calories (kcal);Protéines (g);Glucides (g);Lipides (g);Séance;Note"];
  dates.forEach(function(dt){
    var e=state.entries.get(dt), s=state.sessions.get(dt);
    rows.push([
      dt, e&&e.weight!=null?String(e.weight).replace(".",","):"", e&&e.kcal!=null?e.kcal:"",
      e&&e.protein!=null?e.protein:"", e&&e.carbs!=null?e.carbs:"", e&&e.fat!=null?e.fat:"",
      s?csvCell(s.label):"", e?csvCell(e.note):""
    ].join(";"));
  });
  msg("exportMsg","");
  state.dl.save({filename:"carnet-muscu.csv", data:"﻿"+rows.join("\r\n")}).then(function(){
    msg("exportMsg","Fichier enregistré.","ok");
  }).catch(function(err){
    if(err&&err.code==="declined") return;
    msg("exportMsg","Export impossible ici.","bad");
  });
});

/* ---------- Événements : split ---------- */
$("sDate").addEventListener("change",function(){
  var d=$("sDate").value;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||dn(d)>dn(state.today)){ $("sDate").value=state.sDate; return; }
  state.sDate=d; var p=d.split("-").map(Number); state.cal={y:p[0],m:p[1]-1}; msg("sMsg",""); refresh();
});
$("sClear").addEventListener("click",async function(){
  if(state.sSaving) return;
  var date=state.sDate; state.sSaving=true;
  try{ await removeSession(date); msg("sMsg","Séance du "+lShort(date)+" effacée.","ok"); }
  catch(err){ msg("sMsg","Impossible d'effacer. Réessaie dans un instant.","bad"); }
  finally{ state.sSaving=false; refresh(); }
});
$("calPrev").addEventListener("click",function(){ var c=state.cal; c.m--; if(c.m<0){ c.m=11; c.y--; } renderSplit(); });
$("calNext").addEventListener("click",function(){ var c=state.cal; c.m++; if(c.m>11){ c.m=0; c.y++; } renderSplit(); });
$("calToday").addEventListener("click",function(){
  var p=state.today.split("-").map(Number); state.cal={y:p[0],m:p[1]-1}; state.sDate=state.today; msg("sMsg",""); refresh();
});
$("sCustomAdd").addEventListener("click",function(){ var i=$("sCustom"); addToDraft(i.value); i.value=""; i.focus(); });
$("sCustom").addEventListener("keydown",function(ev){ if(ev.key==="Enter"){ ev.preventDefault(); $("sCustomAdd").click(); } });
$("splitClear").addEventListener("click",function(){ state.splitDraft=[]; state.splitDirty=true; msg("splitMsg",""); renderSplitBuilder(); });
$("splitSave").addEventListener("click",async function(){
  if(store.mode==="pending"||!state.splitDraft.length) return;
  var arr=state.splitDraft.slice();
  try{
    await saveSplit(arr);
    state.splitDirty=false;
    msg("splitMsg","Split enregistré : "+arr.join(" · ")+".","ok");
  }catch(err){
    msg("splitMsg","Impossible d'enregistrer. Réessaie dans un instant.","bad");
  }finally{ refresh(); }
});

/* ---------- Ton Assiette : recherche d'aliments et totaux ---------- */
var nfM=new Intl.NumberFormat("fr-FR",{maximumFractionDigits:1});
var NORM=null;
function norm(s){
  return String(s).toLowerCase().replace(/œ/g,"oe").replace(/æ/g,"ae").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
}
function searchFoods(q,grp){
  if(!NORM) NORM=FOODS.map(function(f){ return norm(f[1]); });
  var terms=q?q.split(" "):[], res=[];
  for(var i=0;i<FOODS.length;i++){
    if(grp>=0&&FOODS[i][6]!==grp) continue;
    var n=NORM[i], score=0, ok=true;
    for(var t=0;t<terms.length;t++){
      var ix=n.indexOf(terms[t]);
      if(ix<0){ ok=false; break; }
      score+=ix===0?0:(n.charAt(ix-1)===" "?1:3);
    }
    if(ok) res.push([score+(terms.length?n.length/1000:0)+boostOf(FOODS[i][0]),i]);
  }
  res.sort(function(a,b){ return a[0]-b[0]||a[1]-b[1]; });
  return res.map(function(x){ return x[1]; });
}
function mealItems(){ var m=state.meals.get(state.mDate); return m?m.items:[]; }
function totalsOf(items){
  var t={k:0,p:0,c:0,f:0};
  items.forEach(function(x){ var r=x.g/100; t.k+=x.k*r; t.p+=x.p*r; t.c+=x.c*r; t.f+=x.f*r; });
  return t;
}
function macroLine(p,c,f){ return "P "+nfM.format(p)+" · G "+nfM.format(c)+" · L "+nfM.format(f); }
var IDX=null;
function idxOf(id){
  if(!IDX){ IDX={}; FOODS.forEach(function(f,i){ IDX[String(f[0])]=i; }); }
  var v=IDX[String(id)]; return v==null?-1:v;
}
function isFav(id){ return state.prefs.fav.indexOf(String(id))>=0; }
function boostOf(id){
  var k=String(id), b=0, u=state.prefs.use[k];
  if(state.prefs.fav.indexOf(k)>=0) b-=6;
  if(u) b-=Math.min(u.c,15)*0.4;
  return b;
}
function fmtQ(q){
  var w=Math.floor(q+1e-9), f=Math.round((q-w)*100)/100, m={0.25:"¼",0.5:"½",0.75:"¾"};
  if(f===0) return String(w);
  if(m[f]!=null) return (w?String(w):"")+m[f];
  return nfM.format(q);
}
/* Accepte 2, 1,5, 1/2, 1 1/2, ½, 1½ */
function parseQty(str){
  var s=String(str==null?"":str).trim().replace(",",".").replace(/[¼½¾]/g,function(c){ return " "+({"¼":"1/4","½":"1/2","¾":"3/4"})[c]; }).trim();
  var m=s.match(/^(?:(\d+(?:\.\d+)?)(?:\s+|$))?(?:(\d+)\s*\/\s*(\d+))?$/);
  if(!m||(m[1]==null&&m[2]==null)) return null;
  var v=m[1]!=null?Number(m[1]):0;
  if(m[2]!=null){ var d=Number(m[3]); if(!d) return null; v+=Number(m[2])/d; }
  return (isFinite(v)&&v>0)?v:null;
}
function foodRow(i){
  var f=FOODS[i], li=mk("li","frow"), b=mk("button","fitem"), main=mk("span","fi-main"), k=mk("span","fi-k");
  b.type="button"; b.dataset.i=String(i);
  main.appendChild(mk("span","fi-name",f[1]));
  main.appendChild(mk("span","fi-sub",macroLine(f[3],f[4],f[5])+" · pour 100 g"+(PIECES[f[0]]?" · à la pièce possible":"")));
  k.appendChild(document.createTextNode(nf0.format(f[2]))); k.appendChild(mk("small",null,"kcal"));
  b.appendChild(main); b.appendChild(k);
  var on=isFav(f[0]), st=mk("button","fstar",on?"★":"☆");
  st.type="button"; st.dataset.star=String(f[0]); st.setAttribute("aria-pressed",String(on));
  st.setAttribute("aria-label",(on?"Retirer des favoris : ":"Ajouter aux favoris : ")+f[1]);
  li.appendChild(b); li.appendChild(st);
  if(typeof f[0]==="string"){ var ed=mk("button","fstar","✎"); ed.type="button"; ed.dataset.edit=f[0]; ed.setAttribute("aria-label","Modifier "+f[1]); li.appendChild(ed); }
  return li;
}
function renderFoodList(){
  var pickOn=state.pick>=0, ul=$("foodList"), more=$("foodMore");
  var cOn=state.cust!=null; $("customBox").hidden=!cOn; $("addRow").hidden=cOn||pickOn; $("foodPick").hidden=!pickOn; ul.hidden=pickOn||cOn; more.hidden=pickOn||cOn; $("comboBox").hidden=pickOn||cOn; if(cOn) pickOn=true;
  if(pickOn) return;
  ul.textContent="";
  var q=norm($("foodQ").value), grp=Number($("foodGrp").value);
  if(!q&&grp<0){
    var P=state.prefs, seen={}, n=0;
    var sect=function(title,ids,fold){
      var rows=ids.map(idxOf).filter(function(i){ return i>=0; });
      if(!rows.length) return;
      var h=mk("li","fhead");
      if(fold){
        var tb=mk("button","fold",title+" ("+rows.length+") "+(state.favHide?"▸":"▾")); tb.type="button"; tb.dataset.fold="1"; tb.setAttribute("aria-expanded",String(!state.favHide));
        h.appendChild(tb); ul.appendChild(h);
        if(state.favHide){ n+=rows.length; return; }
      } else { h.textContent=title; ul.appendChild(h); }
      rows.forEach(function(i){ ul.appendChild(foodRow(i)); n++; });
    };
    var favs=P.fav.slice().sort(function(a,b){ return ((P.use[b]||{c:0}).c)-((P.use[a]||{c:0}).c); });
    favs.forEach(function(id){ seen[id]=1; });
    var ks=Object.keys(P.use);
    var often=ks.filter(function(id){ return !seen[id]&&P.use[id].c>=2; }).sort(function(a,b){ return P.use[b].c-P.use[a].c||P.use[b].t-P.use[a].t; }).slice(0,8);
    often.forEach(function(id){ seen[id]=1; });
    var rec=ks.filter(function(id){ return !seen[id]; }).sort(function(a,b){ return P.use[b].t-P.use[a].t; }).slice(0,8);
    rec.forEach(function(id){ seen[id]=1; });
    var mine=state.customs.map(function(c){ return c.id; }).filter(function(id){ return !seen[id]; }).slice(0,15);
    sect("★ Favoris",favs,true); sect("Souvent mangés",often); sect("Récents",rec); sect("Mes aliments",mine);
    more.textContent=n?"":"Tape le nom d’un aliment pour commencer. Appuie sur ☆ pour le mettre en favori.";
    return;
  }
  var res=searchFoods(q,grp);
  if(!res.length){ more.textContent="Aucun aliment trouvé. Essaie un mot plus court."; return; }
  res.slice(0,40).forEach(function(i){ ul.appendChild(foodRow(i)); });
  more.textContent=res.length>40?"40 résultats affichés sur "+nf0.format(res.length)+" : précise ta recherche.":nf0.format(res.length)+(res.length>1?" résultats.":" résultat.");
}
function pickUnitObj(){
  var f=FOODS[state.pick]; if(!f) return null;
  var pcs=PIECES[f[0]]; if(!pcs||state.pickU==="g") return null;
  return pcs[Number(state.pickU)]||null;
}
function setPickUnit(v,qty){
  state.pickU=v; $("pickU").value=v;
  var un=pickUnitObj();
  var vals=un?(un.g>=200?[0.25,0.5,1,2]:un.g>=60?[0.5,1,1.5,2,3]:[1,2,3,4,6]):[50,100,150,200];
  var qb=$("pickQuick"); qb.textContent="";
  vals.forEach(function(x){
    var b=mk("button","pill",un?fmtQ(x):nf0.format(x)+" g");
    b.type="button"; b.dataset.v=String(x); qb.appendChild(b);
  });
  $("pickG").value=qty!=null?(un?fmtQ(qty):String(qty)):(un?"1":"100");
  updatePickPrev();
}
function updatePickPrev(){
  var f=FOODS[state.pick]; if(!f) return;
  var un=pickUnitObj(), q=parseQty($("pickG").value);
  $("pickUnitLbl").textContent=un?(q!=null&&q>1?un.pl:un.l):"g";
  if(q==null){ $("pickPrev").textContent=""; return; }
  var g=un?q*un.g:q, r=g/100;
  $("pickPrev").textContent=(un?fmtQ(q)+" "+(q>1?un.pl:un.l)+" ≈ "+nfM.format(Math.round(g*10)/10)+" g = ":nfM.format(g)+" g = ")+nf0.format(Math.round(f[2]*r))+" kcal · "+macroLine(f[3]*r,f[4]*r,f[5]*r);
}
function openPick(i){
  var f=FOODS[i]; if(!f) return;
  state.pick=i; state.cust=null; msg("foodMsg","");
  $("pickName").textContent=f[1];
  $("pickBase").textContent="Pour 100 g : "+nf0.format(f[2])+" kcal · "+macroLine(f[3],f[4],f[5]);
  var pcs=PIECES[f[0]], sel=$("pickU"), use=state.prefs.use[String(f[0])], v="g", qty=null;
  sel.textContent="";
  $("pickUField").hidden=!pcs;
  if(pcs){
    pcs.forEach(function(u,ix){ sel.appendChild(new Option(u.l+" (≈ "+nfM.format(u.g)+" g)",String(ix))); });
    sel.appendChild(new Option("grammes (g)","g"));
    v="0";
    if(use&&use.q!=null&&(use.u==="g"||pcs[Number(use.u)])){ v=use.u; qty=use.q; }
  } else if(use&&use.u==="g"&&use.q!=null) qty=use.q;
  renderFoodList(); setPickUnit(v,qty);
  $("pickG").focus(); $("pickG").select();
  try{ $("foodPick").scrollIntoView({block:"nearest",behavior:"smooth"}); }catch(e){}
}
function closePick(){ state.pick=-1; renderFoodList(); }
function renderPlate(){
  var items=mealItems(), t=totalsOf(items), st=state.settings, ul=$("plateList");
  $("plateDate").textContent=state.mDate===state.today?"Aujourd’hui":lShort(state.mDate);
  var kc=Math.round(t.k);
  $("pK").textContent=nf0.format(kc); $("pP").textContent=nfM.format(t.p); $("pC").textContent=nfM.format(t.c); $("pF").textContent=nfM.format(t.f);
  var sub="";
  if(!items.length) sub=prevMeal()?"Ajoute des aliments ou reprends ceux de la veille avec « Copier la veille ».":"Ajoute des aliments pour voir tes totaux.";
  $("pSub").textContent=sub;
  ul.textContent="";
  if(!items.length){ var em=mk("li","empty"); em.innerHTML='<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/></svg>'; em.appendChild(mk("p",null,"Ton assiette est vide")); ul.appendChild(em); }
  items.forEach(function(x,i){
    var r=x.g/100, li=mk("li","pitem"), top=mk("div","pi-top"), bot=mk("div","pi-bot"), piece=x.ug!=null;
    var del=mk("button","pi-del","✕"); del.type="button"; del.dataset.del=String(i); del.setAttribute("aria-label","Retirer "+x.n);
    top.appendChild(mk("span","pi-name",x.n)); top.appendChild(del);
    var inp=document.createElement("input");
    inp.dataset.i=String(i);
    if(piece){
      var box=mk("div","pi-g pc"), mn=mk("button","pi-step","−"), pl=mk("button","pi-step","+");
      mn.type="button"; mn.dataset.step="-1"; mn.dataset.i=String(i); mn.setAttribute("aria-label","Diminuer la quantité de "+x.n);
      pl.type="button"; pl.dataset.step="1"; pl.dataset.i=String(i); pl.setAttribute("aria-label","Augmenter la quantité de "+x.n);
      inp.type="text"; inp.inputMode="decimal"; inp.value=fmtQ(x.q);
      inp.setAttribute("aria-label","Quantité de "+x.n+" en "+x.up);
      box.appendChild(mn); box.appendChild(inp); box.appendChild(pl);
      box.appendChild(mk("span",null,x.q>1?x.up:x.ul));
      bot.appendChild(box);
    } else {
      var lab=mk("label","pi-g");
      inp.type="number"; inp.inputMode="decimal"; inp.step="1"; inp.min="1"; inp.max="5000"; inp.value=String(x.g);
      inp.setAttribute("aria-label","Quantité de "+x.n+" en grammes");
      lab.appendChild(inp); lab.appendChild(document.createTextNode("g"));
      bot.appendChild(lab);
    }
    bot.appendChild(mk("span","pi-vals",(piece?"≈ "+nfM.format(x.g)+" g · ":"")+nf0.format(Math.round(x.k*r))+" kcal · "+macroLine(x.p*r,x.c*r,x.f*r)));
    li.appendChild(top); li.appendChild(bot); ul.appendChild(li);
  });
  $("plateToEntry").disabled=!items.length;
  $("plateClear").disabled=!items.length;
  renderBars(t,kc); updateCopy(); renderFsum(t,kc);
  $("plateClear").textContent=state.confirmClear?"Oui, vider":"Vider l’assiette";
  renderToday();
}
function prevMeal(){
  var m=state.meals.get(fromDn(dn(state.mDate)-1));
  return (m&&m.items.length)?m:null;
}
function updateCopy(){
  var pm=prevMeal(), b=$("plateCopy");
  b.disabled=!pm;
  b.textContent=pm?"Copier la veille ("+nf0.format(Math.round(totalsOf(pm.items).k))+" kcal)":"Copier la veille";
}
function renderBars(t,kc){
  var box=$("pBars"), st=state.settings; box.textContent="";
  var rows=[
    ["Calories",kc,st&&st.targetKcal,"kcal","var(--accent)"],
    ["Protéines",t.p,st&&st.targetProtein,"g","var(--c-prot)"],
    ["Glucides",t.c,st&&st.targetCarbs,"g","var(--c-carb)"],
    ["Lipides",t.f,st&&st.targetFat,"g","var(--c-fat)"]
  ];
  var any=false;
  rows.forEach(function(r){
    if(r[2]==null) return;
    any=true;
    var tgt=r[2], val=r[1], left=tgt-val, over=left<0;
    var row=mk("div","pb-row"), top=mk("div","pb-top"), tr=mk("div","track"), fill=mk("i");
    top.appendChild(mk("b",null,r[0]));
    top.appendChild(mk("span","pb-val",(r[3]==="kcal"?nf0.format(Math.round(val)):nfM.format(val))+" / "+nf0.format(tgt)+" "+r[3]));
    fill.style.width=Math.min(100,tgt>0?val/tgt*100:0).toFixed(1)+"%";
    fill.style.background=over?"var(--danger)":(r[0]==="Calories"&&tgt>0&&val/tgt>=0.9?"var(--t3)":r[4]);
    tr.appendChild(fill);
    row.appendChild(top); row.appendChild(tr);
    var amt=Math.abs(left), txt=r[3]==="kcal"?nf0.format(Math.round(amt)):nf0.format(Math.round(amt));
    row.appendChild(mk("div","pb-sub"+(over?" over":""),over?"+"+txt+" "+r[3]+" au-dessus de l’objectif":"Reste "+txt+" "+r[3]));
    box.appendChild(row);
  });
  if(!any) box.appendChild(mk("p","hint","Définis tes objectifs dans « Tes Macros » pour suivre ta progression ici."));
}
function icoSvg(k){
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(k==="edit"?'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>':'<path d="M12 5v14M5 12h14"/>')+'</svg>';
}
function renderCombos(){
  var ul=$("comboList"), list=state.combos;
  ul.textContent="";
  $("comboHint").hidden=list.length>0;
  list.forEach(function(cb){
    var t=totalsOf(cb.items), li=mk("li","crow"), info=mk("div","cinfo"), main=mk("span","fi-main");
    if(cb.color) info.style.borderLeftColor="var(--"+cb.color+")";
    main.appendChild(mk("span","fi-name",cb.name));
    main.appendChild(mk("span","fi-sub",cb.items.length+" aliment"+(cb.items.length>1?"s":"")+" · "+nf0.format(Math.round(t.k))+" kcal · "+macroLine(t.p,t.c,t.f)));
    info.appendChild(main);
    var ed=mk("button","cico"); ed.type="button"; ed.dataset.edit=cb.id; ed.setAttribute("aria-label","Modifier le repas type "+cb.name); ed.innerHTML=icoSvg("edit");
    var ad=mk("button","cico add"); ad.type="button"; ad.dataset.add=cb.id; ad.setAttribute("aria-label","Ajouter le repas type "+cb.name+" à l’assiette"); ad.innerHTML=icoSvg("add");
    li.appendChild(info); li.appendChild(ed); li.appendChild(ad); ul.appendChild(li);
  });
}
function recordUse(id,opt){
  if(!id) return;
  var P=state.prefs, k=String(id), u=P.use[k]||{c:0,t:0};
  u.c=Math.min(9999,u.c+1); u.t=Date.now();
  if(opt){ u.q=opt.q; u.u=opt.u; }
  P.use[k]=u;
  var ks=Object.keys(P.use);
  if(ks.length>300){
    ks.sort(function(a,b){ return P.use[a].c-P.use[b].c||P.use[a].t-P.use[b].t; });
    ks.slice(0,ks.length-300).forEach(function(x){ if(P.fav.indexOf(x)<0) delete P.use[x]; });
  }
}
function toggleFav(id){
  var k=String(id), a=state.prefs.fav, ix=a.indexOf(k);
  if(ix>=0) a.splice(ix,1);
  else { if(a.length>=100){ msg("foodMsg","100 favoris au maximum.","bad"); return; } a.unshift(k); }
  savePrefs(); renderFoodList();
}
async function commitMeal(items,okText){
  if(store.mode==="pending"){ msg("plateMsg","Connexion en cours, réessaie dans un instant.","bad"); renderPlate(); return false; }
  var date=state.mDate;
  try{
    if(items.length) await saveMeal(date,items); else await removeMeal(date);
    msg("plateMsg",okText||"",okText?"ok":"");
    return true;
  }catch(err){
    msg("plateMsg","Impossible d’enregistrer. Réessaie dans un instant.","bad");
    return false;
  }finally{ renderPlate(); }
}
function cloneItem(x){
  var o={id:x.id,n:x.n,k:x.k,p:x.p,c:x.c,f:x.f,g:x.g};
  if(x.ug!=null){ o.q=x.q; o.ug=x.ug; o.ul=x.ul; o.up=x.up; }
  return o;
}
function cloneItems(){ return mealItems().map(cloneItem); }
async function addPicked(){
  var f=FOODS[state.pick]; if(!f) return;
  var un=pickUnitObj(), q=parseQty($("pickG").value);
  if(q==null) return msg("foodMsg","Indique une quantité (ex. 150, 1/2 ou 1,5).","bad");
  if(un&&q>200) return msg("foodMsg","Quantité trop grande en "+un.pl+".","bad");
  var g=un?Math.round(q*un.g*10)/10:Math.round(q*10)/10;
  if(!(g>0)||g>5000) return msg("foodMsg","Indique une quantité inférieure à 5 000 g.","bad");
  var items=cloneItems(), it={id:String(f[0]),n:f[1],k:f[2],p:f[3],c:f[4],f:f[5],g:g};
  if(un){ it.q=Math.round(q*100)/100; it.ug=un.g; it.ul=un.l; it.up=un.pl; }
  items.push(it);
  state.confirmClear=false;
  var ok=await commitMeal(items,"");
  if(ok){
    recordUse(f[0], un?{q:it.q,u:String(state.pickU)}:{q:g,u:"g"}); savePrefs();
    var t=totalsOf(items), short=f[1].length>48?f[1].slice(0,46)+"…":f[1];
    var qt=un?fmtQ(q)+" "+(q>1?un.pl:un.l)+" ("+nfM.format(g)+" g)":nfM.format(g)+" g";
    state.pick=-1; $("foodQ").value=""; renderFoodList();
    msg("foodMsg","Ajouté : "+short+" ("+qt+"). Total : "+nf0.format(Math.round(t.k))+" kcal.","ok");
  }
}
function initFoodUI(){
  var sel=$("foodGrp");
  sel.appendChild(new Option("Toutes les catégories","-1"));
  GROUPS.forEach(function(g,i){ sel.appendChild(new Option(g,String(i))); });
  $("foodCount").textContent="Chargement…";
  $("mDate").value=state.today; $("mDate").max=state.today;
  renderFoodList(); renderPlate();
}
var foodQT=0;
$("foodQ").addEventListener("input",function(){ state.pick=-1; msg("foodMsg",""); clearTimeout(foodQT); foodQT=setTimeout(renderFoodList,120); });
$("foodGrp").addEventListener("change",function(){ state.pick=-1; msg("foodMsg",""); renderFoodList(); });
$("foodList").addEventListener("click",function(ev){
  var fd=ev.target.closest("button[data-fold]"); if(fd){ state.favHide=!state.favHide; lsSet("lkn-favhide",state.favHide?"1":"0"); renderFoodList(); return; }
  var s=ev.target.closest("button[data-star]"); if(s){ toggleFav(s.dataset.star); return; }
  var e=ev.target.closest("button[data-edit]"); if(e){ openCustom(e.dataset.edit); return; }
  var b=ev.target.closest("button[data-i]"); if(b) openPick(Number(b.dataset.i));
});
$("pickQuick").addEventListener("click",function(ev){
  var b=ev.target.closest("button[data-v]"); if(!b) return;
  var un=pickUnitObj(), x=Number(b.dataset.v);
  $("pickG").value=un?fmtQ(x):String(x); updatePickPrev();
});
$("pickU").addEventListener("change",function(){ setPickUnit($("pickU").value,null); });
$("pickG").addEventListener("input",updatePickPrev);
$("pickG").addEventListener("keydown",function(ev){ if(ev.key==="Enter"){ ev.preventDefault(); addPicked(); } });
$("pickAdd").addEventListener("click",addPicked);
$("pickCancel").addEventListener("click",closePick);
$("mDate").addEventListener("change",function(){
  var d=$("mDate").value;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||dn(d)>dn(state.today)){ $("mDate").value=state.mDate; return; }
  state.mDate=d; state.confirmClear=false; msg("plateMsg",""); renderPlate();
});
$("plateList").addEventListener("click",function(ev){
  var s=ev.target.closest("button[data-step]");
  if(s){
    var items=cloneItems(), it=items[Number(s.dataset.i)]; if(!it||it.ug==null) return;
    var step=it.ug>=200?0.25:(it.ug<=20?1:0.5), q=Math.round((it.q+Number(s.dataset.step)*step)*100)/100;
    if(q<step-1e-9||q*it.ug>5000) return;
    it.q=q; it.g=Math.round(q*it.ug*10)/10; state.confirmClear=false; commitMeal(items,""); return;
  }
  var b=ev.target.closest("button[data-del]"); if(!b) return;
  var items2=cloneItems(); items2.splice(Number(b.dataset.del),1);
  state.confirmClear=false; commitMeal(items2,"");
});
$("plateList").addEventListener("change",function(ev){
  var inp=ev.target.closest("input[data-i]"); if(!inp) return;
  var i=Number(inp.dataset.i), q=parseQty(inp.value), items=cloneItems(), it=items[i]; if(!it) return;
  if(it.ug!=null){
    if(q==null||q>500||q*it.ug>5000){ renderPlate(); return msg("plateMsg","Quantité invalide (5 000 g au maximum).","bad"); }
    it.q=Math.round(q*100)/100; it.g=Math.round(q*it.ug*10)/10;
  } else {
    if(q==null||q>5000){ renderPlate(); return msg("plateMsg","La quantité doit être comprise entre 1 et 5 000 g.","bad"); }
    it.g=Math.round(q*10)/10;
  }
  commitMeal(items,"");
});
/* Fenêtre « repas type » : créer / modifier / supprimer */
var CB_COLORS=["t1","t2","t3","t4","t5","t6","t7","t8"], cbFrom=null;
function cbUnit(){
  var f=FOODS[state.cbp]; if(!f) return null;
  var pcs=PIECES[f[0]], v=$("cbU").value;
  return (pcs&&v!=="g")?(pcs[Number(v)]||null):null;
}
function cbPreview(){
  var f=FOODS[state.cbp]; if(!f) return;
  var un=cbUnit(), q=parseQty($("cbG").value);
  $("cbUL").textContent=un?(q!=null&&q>1?un.pl:un.l):"g";
  if(q==null){ $("cbPrev").textContent=""; return; }
  var g=un?q*un.g:q, r=g/100;
  $("cbPrev").textContent=(un?fmtQ(q)+" "+(q>1?un.pl:un.l)+" ≈ "+nfM.format(Math.round(g*10)/10)+" g = ":nfM.format(g)+" g = ")+nf0.format(Math.round(f[2]*r))+" kcal · "+macroLine(f[3]*r,f[4]*r,f[5]*r);
}
function cbPickClose(){ state.cbp=-1; $("cbPick").hidden=true; $("cbRes").hidden=false; }
function cbPickOpen(i){
  var f=FOODS[i]; if(!f) return;
  state.cbp=i;
  var pcs=PIECES[f[0]], sel=$("cbU"); sel.textContent="";
  $("cbUF").hidden=!pcs;
  if(pcs){
    pcs.forEach(function(u,ix){ sel.appendChild(new Option(u.l+" (≈ "+nfM.format(u.g)+" g)",String(ix))); });
    sel.appendChild(new Option("grammes (g)","g")); sel.value="0"; $("cbG").value="1";
  } else $("cbG").value="100";
  $("cbPName").textContent=f[1]; $("cbPick").hidden=false; $("cbRes").hidden=true;
  msg("cbMsg",""); cbPreview(); $("cbG").focus(); $("cbG").select();
}
function cbPickAdd(){
  var f=FOODS[state.cbp]; if(!f||!state.cb) return;
  var un=cbUnit(), q=parseQty($("cbG").value);
  if(q==null) return msg("cbMsg","Indique une quantité (ex. 150, 1/2 ou 1,5).","bad");
  if(un&&q>200) return msg("cbMsg","Quantité trop grande en "+un.pl+".","bad");
  var g=un?Math.round(q*un.g*10)/10:Math.round(q*10)/10;
  if(!(g>0)||g>5000) return msg("cbMsg","Indique une quantité inférieure à 5 000 g.","bad");
  if(state.cb.items.length>=60) return msg("cbMsg","60 aliments au maximum dans un repas type.","bad");
  var it={id:String(f[0]),n:f[1],k:f[2],p:f[3],c:f[4],f:f[5],g:g};
  if(un){ it.q=Math.round(q*100)/100; it.ug=un.g; it.ul=un.l; it.up=un.pl; }
  state.cb.items.push(it);
  cbPickClose(); $("cbQ").value=""; cbSearch(); renderCbBuild();
}
function cbSearch(){
  var ul=$("cbRes"), q=norm($("cbQ").value), idx;
  ul.textContent="";
  if(q) idx=searchFoods(q,-1).slice(0,8);
  else {
    var P=state.prefs, ids=P.fav.slice(0,6);
    Object.keys(P.use).sort(function(x,y){ return P.use[y].t-P.use[x].t; }).forEach(function(id){ if(ids.length<10&&ids.indexOf(id)<0) ids.push(id); });
    idx=ids.map(idxOf).filter(function(i){ return i>=0; });
  }
  idx.forEach(function(i){
    var f=FOODS[i], li=mk("li"), b=mk("button","fitem"), main=mk("span","fi-main"), k=mk("span","fi-k");
    b.type="button"; b.dataset.i=String(i);
    main.appendChild(mk("span","fi-name",f[1])); main.appendChild(mk("span","fi-sub",macroLine(f[3],f[4],f[5])+" · pour 100 g"));
    k.appendChild(document.createTextNode(nf0.format(f[2]))); k.appendChild(mk("small",null,"kcal"));
    b.appendChild(main); b.appendChild(k); li.appendChild(b); ul.appendChild(li);
  });
}
function renderCbBuild(){
  var cb=state.cb; if(!cb) return;
  var ul=$("cbItems"); ul.textContent="";
  cb.items.forEach(function(x,i){
    var r=x.g/100, li=mk("li","pitem"), top=mk("div","pi-top"), bot=mk("div","pi-bot"), piece=x.ug!=null;
    var del=mk("button","pi-del","✕"); del.type="button"; del.dataset.cbdel=String(i); del.setAttribute("aria-label","Retirer "+x.n);
    top.appendChild(mk("span","pi-name",x.n)); top.appendChild(del);
    var inp=document.createElement("input"); inp.dataset.cbi=String(i);
    if(piece){
      var box=mk("div","pi-g pc"), mn=mk("button","pi-step","−"), pl=mk("button","pi-step","+");
      mn.type="button"; mn.dataset.cbstep="-1"; mn.dataset.cbi=String(i); mn.setAttribute("aria-label","Diminuer la quantité de "+x.n);
      pl.type="button"; pl.dataset.cbstep="1"; pl.dataset.cbi=String(i); pl.setAttribute("aria-label","Augmenter la quantité de "+x.n);
      inp.type="text"; inp.inputMode="decimal"; inp.value=fmtQ(x.q); inp.setAttribute("aria-label","Quantité de "+x.n+" en "+x.up);
      box.appendChild(mn); box.appendChild(inp); box.appendChild(pl); box.appendChild(mk("span",null,x.q>1?x.up:x.ul));
      bot.appendChild(box);
    } else {
      var lab=mk("label","pi-g");
      inp.type="number"; inp.inputMode="decimal"; inp.step="1"; inp.min="1"; inp.max="5000"; inp.value=String(x.g); inp.setAttribute("aria-label","Quantité de "+x.n+" en grammes");
      lab.appendChild(inp); lab.appendChild(document.createTextNode("g")); bot.appendChild(lab);
    }
    bot.appendChild(mk("span","pi-vals",(piece?"≈ "+nfM.format(x.g)+" g · ":"")+nf0.format(Math.round(x.k*r))+" kcal · "+macroLine(x.p*r,x.c*r,x.f*r)));
    li.appendChild(top); li.appendChild(bot); ul.appendChild(li);
  });
  var t=totalsOf(cb.items);
  $("cbTot").textContent=cb.items.length?cb.items.length+" aliment"+(cb.items.length>1?"s":"")+" · "+nf0.format(Math.round(t.k))+" kcal · "+macroLine(t.p,t.c,t.f):"Aucun aliment pour l’instant : cherche-en un ci-dessous.";
  var sw=$("cbColors"); sw.textContent="";
  [""].concat(CB_COLORS).forEach(function(c){
    var b=mk("button","sw-btn",c?"":"∅"); b.type="button"; b.dataset.col=c;
    b.setAttribute("aria-pressed",String(cb.color===c)); b.setAttribute("aria-label",c?"Couleur "+c.slice(1):"Sans couleur");
    if(c) b.style.background="var(--"+c+")";
    sw.appendChild(b);
  });
}
function openCb(id){
  var ex=id?state.combos.filter(function(c){ return c.id===id; })[0]:null;
  if(id&&!ex) return;
  state.cb=ex?{id:ex.id,color:ex.color||"",items:ex.items.map(cloneItem)}:{id:"",color:"t2",items:[]};
  state.delCb=false; state.cbp=-1;
  $("cbT").textContent=ex?"Modifier le repas type":"Nouveau repas type";
  $("cbName").value=ex?ex.name:""; $("cbQ").value="";
  $("cbDel").hidden=!ex; $("cbDel").textContent="Supprimer";
  cbPickClose(); msg("cbMsg",""); renderCbBuild(); cbSearch();
  cbFrom=document.activeElement; $("cbBg").hidden=false; document.body.style.overflow="hidden";
  if(!ex) $("cbName").focus();
}
function closeCb(){
  state.cb=null; $("cbBg").hidden=true; document.body.style.overflow="";
  if(cbFrom&&cbFrom.focus) cbFrom.focus();
}
$("cbOpen").addEventListener("click",function(){ openCb(null); });
$("cbX").addEventListener("click",closeCb);
$("cbCancel").addEventListener("click",closeCb);
document.addEventListener("keydown",function(ev){ if(ev.key==="Escape"&&state.cb) closeCb(); });
var cbQT=0;
$("cbQ").addEventListener("input",function(){ cbPickClose(); clearTimeout(cbQT); cbQT=setTimeout(cbSearch,120); });
$("cbRes").addEventListener("click",function(ev){ var b=ev.target.closest("button[data-i]"); if(b) cbPickOpen(Number(b.dataset.i)); });
$("cbU").addEventListener("change",function(){ $("cbG").value=cbUnit()?"1":"100"; cbPreview(); });
$("cbG").addEventListener("input",cbPreview);
$("cbG").addEventListener("keydown",function(ev){ if(ev.key==="Enter"){ ev.preventDefault(); cbPickAdd(); } });
$("cbPAdd").addEventListener("click",cbPickAdd);
$("cbPCancel").addEventListener("click",cbPickClose);
$("cbColors").addEventListener("click",function(ev){
  var b=ev.target.closest("button[data-col]"); if(!b||!state.cb) return;
  state.cb.color=b.dataset.col; renderCbBuild();
});
$("cbItems").addEventListener("click",function(ev){
  if(!state.cb) return;
  var d=ev.target.closest("button[data-cbdel]");
  if(d){ state.cb.items.splice(Number(d.dataset.cbdel),1); renderCbBuild(); return; }
  var s2=ev.target.closest("button[data-cbstep]"); if(!s2) return;
  var it=state.cb.items[Number(s2.dataset.cbi)]; if(!it||it.ug==null) return;
  var step=it.ug>=200?0.25:(it.ug<=20?1:0.5), q=Math.round((it.q+Number(s2.dataset.cbstep)*step)*100)/100;
  if(q<step-1e-9||q*it.ug>5000) return;
  it.q=q; it.g=Math.round(q*it.ug*10)/10; renderCbBuild();
});
$("cbItems").addEventListener("change",function(ev){
  var inp=ev.target.closest("input[data-cbi]"); if(!inp||!state.cb) return;
  var it=state.cb.items[Number(inp.dataset.cbi)], q=parseQty(inp.value); if(!it) return;
  if(it.ug!=null){
    if(q==null||q>500||q*it.ug>5000){ renderCbBuild(); return msg("cbMsg","Quantité invalide (5 000 g au maximum).","bad"); }
    it.q=Math.round(q*100)/100; it.g=Math.round(q*it.ug*10)/10;
  } else {
    if(q==null||q>5000){ renderCbBuild(); return msg("cbMsg","La quantité doit être comprise entre 1 et 5 000 g.","bad"); }
    it.g=Math.round(q*10)/10;
  }
  renderCbBuild();
});
$("cbSave").addEventListener("click",async function(){
  var cb=state.cb; if(!cb) return;
  var name=$("cbName").value.replace(/\s+/g," ").trim().slice(0,30);
  if(!name) return msg("cbMsg","Donne un nom à ton repas type.","bad");
  if(!cb.items.length) return msg("cbMsg","Ajoute au moins un aliment.","bad");
  if(store.mode==="pending") return msg("cbMsg","Connexion en cours, réessaie dans un instant.","bad");
  var list=state.combos.slice(), lower=name.toLowerCase(), pos=-1, dup=false;
  list.forEach(function(c,i){ if(c.id===cb.id) pos=i; else if(c.name.toLowerCase()===lower) dup=true; });
  if(dup) return msg("cbMsg","Un repas type porte déjà ce nom.","bad");
  var rec={id:cb.id||"c"+Date.now().toString(36), name:name, color:cb.color, items:cb.items.map(cloneItem), updatedAt:Date.now()};
  if(pos>=0) list[pos]=rec;
  else { if(list.length>=30) return msg("cbMsg","30 repas types au maximum.","bad"); list.push(rec); }
  try{ await saveCombos(list); }catch(err){ return msg("cbMsg","Impossible d’enregistrer. Réessaie dans un instant.","bad"); }
  closeCb(); renderCombos();
  msg("foodMsg","Repas type « "+name+" » "+(pos>=0?"modifié":"enregistré")+".","ok");
});
$("cbDel").addEventListener("click",async function(){
  var cb=state.cb; if(!cb||!cb.id) return;
  if(!state.delCb){
    state.delCb=true; $("cbDel").textContent="Oui, supprimer";
    setTimeout(function(){ if(state.delCb&&state.cb){ state.delCb=false; $("cbDel").textContent="Supprimer"; } },4000);
    return;
  }
  var id=cb.id;
  try{ await saveCombos(state.combos.filter(function(c){ return c.id!==id; })); }
  catch(err){ return msg("cbMsg","Impossible de supprimer. Réessaie dans un instant.","bad"); }
  closeCb(); renderCombos(); msg("foodMsg","Repas type supprimé.","ok");
});
$("comboList").addEventListener("click",async function(ev){
  var e=ev.target.closest("button[data-edit]"); if(e){ openCb(e.dataset.edit); return; }
  var b=ev.target.closest("button[data-add]"); if(!b) return;
  var cb=state.combos.filter(function(c){ return c.id===b.dataset.add; })[0]; if(!cb) return;
  var items=cloneItems().concat(cb.items.map(cloneItem));
  if(items.length>60) return msg("foodMsg","L’assiette est pleine (60 aliments au maximum).","bad");
  state.confirmClear=false;
  var ok=await commitMeal(items,"");
  if(ok){
    cb.items.forEach(function(x){ recordUse(x.id); }); savePrefs();
    var t=totalsOf(cb.items);
    msg("foodMsg","Ajouté : "+cb.name+" ("+nf0.format(Math.round(t.k))+" kcal).","ok");
    renderFoodList();
  }
});
$("plateClear").addEventListener("click",function(){
  if(!state.confirmClear){
    state.confirmClear=true; renderPlate();
    setTimeout(function(){ if(state.confirmClear){ state.confirmClear=false; renderPlate(); } },4000);
    return;
  }
  state.confirmClear=false; commitMeal([],"Assiette vidée.");
});
$("plateToEntry").addEventListener("click",function(){
  var items=mealItems(); if(!items.length) return;
  var t=totalsOf(items);
  fillForm(state.mDate);
  setVal("fKcal",String(Math.round(t.k))); setVal("fProt",String(Math.round(t.p)));
  setVal("fCarb",String(Math.round(t.c))); setVal("fFat",String(Math.round(t.f)));
  state.formDirty=true; msg("entryMsg","Totaux de l’assiette reportés : vérifie puis enregistre.","ok");
  updateMacroHint(); renderEntryMeta();
  msg("plateMsg","Reporté dans « Tes Macros ».","ok");
  goTo("secMacros");
});

/* Copier la veille */
$("plateCopy").addEventListener("click",async function(){
  var pm=prevMeal(); if(!pm) return msg("plateMsg","Rien dans l’assiette de la veille.","bad");
  var items=cloneItems().concat(pm.items.map(cloneItem));
  if(items.length>60) return msg("plateMsg","L’assiette est pleine (60 aliments au maximum).","bad");
  state.confirmClear=false;
  var ok=await commitMeal(items,"");
  if(ok){
    pm.items.forEach(function(x){ recordUse(x.id); }); savePrefs();
    msg("plateMsg","Assiette de la veille ajoutée ("+nf0.format(Math.round(totalsOf(pm.items).k))+" kcal).","ok");
    renderFoodList();
  }
});

/* Aliments perso */
function updateCHint(){
  var p=readG("cProt"), c=readG("cCarb"), f=readG("cFat"), k=readG("cKcal"), h=$("cHint");
  if(p==null&&c==null&&f==null){ h.textContent=""; return; }
  var km=Math.round(4*(p||0)+4*(c||0)+9*(f||0));
  if(k==null) h.textContent="≈ "+nf0.format(km)+" kcal d’après les macros, utilisées comme calories.";
  else if(Math.abs(k-km)>Math.max(15,km*0.15)) h.textContent="Tes macros font ≈ "+nf0.format(km)+" kcal : vérifie l’étiquette.";
  else h.textContent="Cohérent avec tes macros (≈ "+nf0.format(km)+" kcal).";
}
function openCustom(id){
  var c=id?state.customs.filter(function(x){ return x.id===id; })[0]:null;
  if(id&&!c) return;
  state.pick=-1; state.cust=c?c.id:""; state.delCust=false; msg("cMsg","");
  $("cTitle").textContent=c?"Modifier l’aliment":"Nouvel aliment";
  $("cName").value=c?c.n:($("foodQ").value||"").trim().slice(0,60);
  $("cKcal").value=c?String(c.k):""; $("cProt").value=c?String(c.p):""; $("cCarb").value=c?String(c.c):""; $("cFat").value=c?String(c.f):"";
  $("cUnit").value=c&&c.ul?c.ul:""; $("cUnitG").value=c&&c.ug?String(c.ug):"";
  $("cDelete").hidden=!c; $("cDelete").textContent="Supprimer";
  updateCHint(); renderFoodList();
  $("cName").focus();
  try{ $("customBox").scrollIntoView({block:"nearest",behavior:"smooth"}); }catch(e){}
}
function closeCustom(){ state.cust=null; state.delCust=false; renderFoodList(); }
async function saveCustom(){
  var name=$("cName").value.replace(/\s+/g," ").trim().slice(0,60);
  if(!name) return msg("cMsg","Donne un nom à l’aliment.","bad");
  var p=readG("cProt"), c=readG("cCarb"), f=readG("cFat"), k=readG("cKcal");
  if(k==null&&p==null&&c==null&&f==null) return msg("cMsg","Indique au moins les calories ou les macros.","bad");
  p=p==null?0:p; c=c==null?0:c; f=f==null?0:f;
  if(k==null) k=Math.round(4*p+4*c+9*f);
  if(k<0||k>1000) return msg("cMsg","Les calories pour 100 g doivent être comprises entre 0 et 1 000.","bad");
  if([p,c,f].some(function(x){ return x<0||x>100; })) return msg("cMsg","Les macros pour 100 g doivent être comprises entre 0 et 100 g.","bad");
  if(p+c+f>100.5) return msg("cMsg","Protéines + glucides + lipides dépassent 100 g pour 100 g de produit.","bad");
  var ul=$("cUnit").value.trim().slice(0,20), ug=readG("cUnitG");
  if(ul&&!(ug!=null&&ug>0&&ug<=3000)) return msg("cMsg","Indique le poids d’une unité (1 à 3 000 g).","bad");
  if(!ul&&ug!=null) return msg("cMsg","Donne un nom à l’unité (ex. barre, pot).","bad");
  if(store.mode==="pending") return msg("cMsg","Connexion en cours, réessaie dans un instant.","bad");
  var r1=function(x){ return Math.round(x*10)/10; };
  var isNew=state.cust==="", id=isNew?"u"+Date.now().toString(36):state.cust;
  var rec={id:id,n:name,k:r1(k),p:r1(p),c:r1(c),f:r1(f)};
  if(ul){ rec.ul=ul; rec.ug=r1(ug); }
  var list=state.customs.slice();
  if(isNew){ if(list.length>=100) return msg("cMsg","100 aliments perso au maximum.","bad"); list.push(rec); }
  else list=list.map(function(x){ return x.id===id?rec:x; });
  try{
    await saveCustoms(list);
  }catch(err){ return msg("cMsg","Impossible d’enregistrer. Réessaie dans un instant.","bad"); }
  state.cust=null; state.delCust=false;
  if(isNew){ openPick(idxOf(id)); msg("foodMsg","Aliment créé : choisis la quantité à ajouter.","ok"); }
  else { renderFoodList(); msg("foodMsg","Aliment modifié.","ok"); }
}
$("customOpen").addEventListener("click",function(){ openCustom(null); });
$("cCancel").addEventListener("click",closeCustom);
$("cSave").addEventListener("click",saveCustom);
["cProt","cCarb","cFat","cKcal"].forEach(function(id){ $(id).addEventListener("input",function(){ msg("cMsg",""); updateCHint(); }); });
$("cDelete").addEventListener("click",async function(){
  if(!state.delCust){
    state.delCust=true; $("cDelete").textContent="Oui, supprimer";
    setTimeout(function(){ if(state.delCust){ state.delCust=false; $("cDelete").textContent="Supprimer"; } },4000);
    return;
  }
  var id=state.cust;
  try{ await saveCustoms(state.customs.filter(function(x){ return x.id!==id; })); }
  catch(err){ return msg("cMsg","Impossible de supprimer. Réessaie dans un instant.","bad"); }
  var P=state.prefs; delete P.use[id]; var ix=P.fav.indexOf(id); if(ix>=0) P.fav.splice(ix,1); savePrefs();
  state.cust=null; state.delCust=false; renderFoodList(); msg("foodMsg","Aliment supprimé (les assiettes déjà enregistrées ne changent pas).","ok");
});

/* ---------- Divers ---------- */
if(window.ResizeObserver){
  new ResizeObserver(function(){
    if(!state.v) return;
    var w=Math.max(280,Math.floor($("wPlot").clientWidth||0)), k=Math.max(280,Math.floor($("kPlot").clientWidth||0));
    if(w!==lastW.w||k!==lastW.k) renderCharts();
  }).observe($("wPlot"));
}
document.addEventListener("visibilitychange",function(){
  if(document.hidden||!state.ready) return;
  var t=localToday();
  if(t!==state.today){
    var wasToday=currentDate()===state.today, sWasToday=state.sDate===state.today, mWasToday=state.mDate===state.today;
    state.today=t; $("fDate").max=t; $("sDate").max=t;
    if(wasToday&&!state.formDirty){ $("fDate").value=t; }
    if(sWasToday) state.sDate=t;
    $("mDate").max=t; if(mWasToday){ state.mDate=t; $("mDate").value=t; }
    var p=t.split("-").map(Number); state.cal={y:p[0],m:p[1]-1};
    refresh();
  }
});

/* ---------- Retour visuel, états vides, résumé de l'assiette ---------- */
var toastT=null, lastKc=null;
state.favHide=lsGet("lkn-favhide")==="1";
function feedback(text,cls){
  try{ if(navigator.vibrate) navigator.vibrate(cls==="bad"?[30,40,30]:12); }catch(e){}
  var t=$("toast"); if(!t) return;
  t.textContent=text; t.className="toast show"+(cls==="bad"?" bad":"");
  clearTimeout(toastT);
  toastT=setTimeout(function(){ t.className="toast"+(cls==="bad"?" bad":""); },2600);
}
function emptyHTML(t){
  return '<div class="empty"><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/></svg><p>'+t+'</p></div>';
}
function renderFsum(t,kc){
  var st=state.settings, tk=st&&st.targetKcal!=null?st.targetKcal:null, fs=$("fsum"); if(!fs) return;
  $("fsK").textContent=nf0.format(kc)+(tk!=null?" / "+nf0.format(tk)+" kcal":" kcal");
  $("fsM").textContent=macroLine(t.p,t.c,t.f)+" g";
  $("fsPct").textContent=tk?Math.round(kc/tk*100)+"%":"—";
  setRing("rgFS",tk?kc/tk:0,tk!=null&&kc>tk,true);
  if(lastKc!=null&&kc!==lastKc){ fs.classList.remove("pop"); void fs.offsetWidth; fs.classList.add("pop"); }
  lastKc=kc;
}

/* ---------- Table Ciqual : chargée à la demande (foods.json), mise en cache ---------- */
var FURL="foods.json?v=1";
function useFoods(a){
  if(!Array.isArray(a)||!a.length) throw new Error("bad");
  FOODS=a; BASE_LEN=a.length; applyCustoms();
  NORM=FOODS.map(function(f){ return norm(f[1]); });
  $("foodCount").textContent=nf0.format(FOODS.length)+" aliments";
  renderFoodList();
}
function loadFoods(){
  var net=function(){
    return fetch(FURL).then(function(r){
      if(!r.ok) throw new Error("http");
      var c=r.clone();
      try{ if(window.caches) caches.open("lkn-foods").then(function(ca){ return ca.put(FURL,c); }).catch(function(){}); }catch(e){}
      return r.json();
    });
  };
  var first=window.caches?caches.open("lkn-foods").then(function(ca){ return ca.match(FURL); }).then(function(m){ return m?m.json():net(); }).catch(net):net();
  first.then(useFoods).catch(function(){
    $("foodCount").textContent="Table indisponible";
    msg("foodMsg","Impossible de charger la table des aliments. Vérifie ta connexion puis recharge.","bad");
  });
}

/* ---------- Démarrage ---------- */
$("todayLabel").textContent=fmtFull.format(atDn(dn(state.today)));
state.v=view(); state.s=computeStats(state.v);
renderKpis(); renderInsight(); renderMacros(); renderCharts(); renderWeekly(); renderHistory(); renderHeader(); renderSplit();
$("fDate").value=state.today; $("fDate").max=state.today; $("sDate").max=state.today;
initFoodUI(); loadFoods();
use("downloads").then(function(d){ state.dl=d; if(state.v) renderHistory(); });
initStorage();
})();
