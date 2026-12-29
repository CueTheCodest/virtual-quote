/* layout regression — the build-out view must never render wider than the
   phone viewport. jsdom has no layout engine, so this suite drives REAL
   headless Chrome: index.html is served into fixed-width iframes (360 px
   and friends) and the rendered document is measured — scrollWidth vs
   innerWidth, every element's bounding box, and the stage inside its card.
   This is the test that would have caught the Dec 29 overflow.
   Requires Chrome/Edge; prints SKIP and exits 0 when no browser is found. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const html = fs.readFileSync("index.html", "utf8");

/* in-page probe: measures the fresh view, then drives a fully-answered
   build to the finish card (spec box, build list, outage rows — the
   surfaces that carried the overflow) and measures again */
const PROBE = `<script>
function measure(tag){
  var stage=document.getElementById('stage');
  var svg=stage&&stage.querySelector('svg');
  var sr=svg&&svg.getBoundingClientRect(), cr=stage&&stage.getBoundingClientRect();
  var out={iw:innerWidth,sw:document.documentElement.scrollWidth,
    stageInCard: !!(sr&&cr&&sr.left>=cr.left-1&&sr.right<=cr.right+1&&sr.width<=cr.width+1),bad:[]};
  document.querySelectorAll('body *').forEach(function(el){
    var r=el.getBoundingClientRect();
    if(r.width>0 && (r.right>innerWidth+1 || r.left<-1)) out.bad.push(el.tagName+(el.id?'#'+el.id:'')+' R'+Math.round(r.right));
  });
  out.bad=out.bad.slice(0,20);
  var pre=document.createElement('pre'); pre.className='probe-'+tag;
  pre.style.cssText='position:fixed;top:0;left:0;z-index:99999;background:#fff;color:#000;font-size:10px';
  pre.textContent=tag+' '+JSON.stringify(out); document.body.appendChild(pre);
}
setTimeout(function(){
  measure('FRESH');
  A.zip='77018'; A.acCount='2'; A.acTon='4'; A.acTon2='2.5'; A.acBackup='all';
  A.loadsKitchen=['fridge','dishwasher','oven','microwave']; A.loadsHome=['wellPump','poolPump','evCharger','hotTub'];
  A.brands=['Kohler','Generac']; A.genKw='26'; A.sit='away'; A.pad='concrete';
  A.fuel='lp'; A.tank='500'; A.tankLoc='Above ground'; A.ats='Service entrance';
  A.serviceAmps='200A'; A.panelWork='upgrade'; A.battType='bank'; A.batt=3;
  A.loadshed='AC only'; A.surge='yes'; A.monitoring='yes'; A.cold='yes'; A.permit='yes';
  hard={lra:'42',nec:'done',gasbtu:'dk',gasline:'dk',spaces:'45',meterpanel:'dk',flood:'Zone X',clearance:'dk'};
  finished=true; mode='rehash'; cur=0;
  renderFlow(); renderSummary(); renderDiagram();
  measure('BUILT');
},1200);
<\/script></body>`;

function findChrome(){
  if(process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  for(const c of candidates) if(fs.existsSync(c)) return c;
  for(const bin of ["chrome","chrome.exe","msedge","msedge.exe"]){
    try{ return execFileSync("where",[bin],{encoding:"utf8"}).split(/\r?\n/)[0].trim() || null; }
    catch(e){}
  }
  return null;
}

const PHONE_W = [320, 360, 390, 430];
const STATES = ["FRESH", "BUILT"];

let pass = 0, fail = 0;
function ok(cond, msg){ if(cond){ pass++; console.log("  PASS", msg); } else { fail++; console.log("  FAIL", msg); } }

const chrome = findChrome();
if(!chrome){
  console.log("SKIP — no Chrome/Edge found; layout suite needs a real browser engine");
  process.exit(0);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vq-layout-"));
const appHtml = html.replace("</body>", PROBE);
fs.writeFileSync(path.join(dir, "app.html"), appHtml);

const iframes = PHONE_W.map(w =>
  `<iframe data-w="${w}" src="app.html" style="width:${w}px;height:800px;border:0;display:inline-block;vertical-align:top"></iframe>`
).join("");
const host = `<!doctype html><meta charset="utf-8"><style>body{margin:0}</style>${iframes}` +
  `<script>setTimeout(function(){var res=[];document.querySelectorAll("iframe").forEach(function(f){` +
  `try{var d=f.contentDocument;${JSON.stringify(STATES)}.forEach(function(t){` +
  `var p=d.querySelector(".probe-"+t);res.push("W="+f.dataset.w+" "+t+" :: "+(p?p.textContent:"NO_PROBE"));});}` +
  `catch(e){res.push("W="+f.dataset.w+" ERR "+e);}});` +
  `var pre=document.createElement("pre");pre.id="hostOut";pre.textContent=res.join(String.fromCharCode(10));` +
  `document.body.appendChild(pre);},4500)</` + `script>`;
fs.writeFileSync(path.join(dir, "host.html"), host);

let dump;
try{
  dump = execFileSync(chrome, [
    "--headless=new","--disable-gpu","--allow-file-access-from-files",
    "--window-size=1900,900","--virtual-time-budget=10000","--dump-dom",
    "file:///" + path.join(dir,"host.html").replace(/\\/g,"/")
  ], { encoding:"utf8", timeout:60000, stdio:["ignore","pipe","ignore"] });
}catch(e){
  console.log("SKIP — Chrome failed to run: " + e.message);
  process.exit(0);
}

const m = dump.match(/<pre id="hostOut">([\s\S]*?)<\/pre>/);
if(!m){ console.log("FAIL — probe output missing from Chrome dump"); process.exit(1); }

const lines = m[1].replace(/&quot;/g,'"').replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").split(/\r?\n/).filter(Boolean);
if(!lines.length || !lines[0].match(/^W=/)) console.log("DEBUG raw:", JSON.stringify(m[1].slice(0,500)));
const results = {};
lines.forEach(function(line){
  const mm = line.match(/^W=(\d+) (\w+) :: (.*)$/);
  if(!mm) return;
  try{ results[mm[1]+":"+mm[2]] = JSON.parse(mm[3].replace(/^\w+\s+/,"")); }catch(e){}
});

PHONE_W.forEach(function(w){
  STATES.forEach(function(st){
    const r = results[w+":"+st];
    ok(!!r, `viewport ${w}px ${st}: probe reported`);
    if(!r) return;
    ok(r.sw <= r.iw + 1, `viewport ${w}px ${st}: scrollWidth ${r.sw} <= innerWidth ${r.iw}`);
    ok((r.bad||[]).length === 0, `viewport ${w}px ${st}: no element exceeds the viewport${r.bad&&r.bad.length?" — "+r.bad.slice(0,5).join(", "):""}`);
    ok(r.stageInCard === true, `viewport ${w}px ${st}: stage bounding box sits inside its card`);
  });
});

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
