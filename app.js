const fluidCanvas = document.getElementById('fluidCanvas');
const overlayCanvas = document.getElementById('overlayCanvas');
const ctx = fluidCanvas.getContext('2d');
const octx = overlayCanvas.getContext('2d');
const pyPrevCanvas = document.getElementById('webcamPreview');
const pctx = pyPrevCanvas ? pyPrevCanvas.getContext('2d') : null;

const W = fluidCanvas.width, H = fluidCanvas.height;
const GRID_X = 51, GRID_Y = 30;
const CELL_W = W / GRID_X, CELL_H = H / GRID_Y;

let viscosity = 0.15, flowSpeed = 1.00, gravity = 9.8, pressure = 400;
let trialActive = false;
let trialCounter = 0;

let baselineVelocity = null;
let baselineDispersion = null;
let restartCounter = [];
restartCounter = 0; 

let barrierAccum = null;

function resetBarrierAccum() {
  barrierAccum = {
    meanSpeed: 0,
    stdDevSpeed: 0,
    TI: 0,
    avgDeflectionDeg: 0,
    deflectionRatePct: 0,
    peakVorticity: 0,
    count: 0
  };
}

let particles = [];
const N = 2000;

function initParticles() {
  particles = [];
  for (let i = 0; i < N; i++) {
    particles.push({
      x: Math.random() * W,
      y: Math.random() * H,
      vx: 0,
      vy: 0,
      color: "rgba(210, 26, 130, 0.7)" 
    });
  }
}

const $ = s => document.getElementById(s);
const viscI = $("visc"), flowI = $("flow"), gravI = $("grav"), pressI = $("press");
const viscV = $("viscVal"), flowV = $("flowVal"), gravV = $("gravVal"), pressV = $("pressVal");
const bTypeSel = $("barrierType");
const bSize = $("barrierSize"), bSizeV = $("barrierSizeVal");
const wsUrlI = $("wsUrl"), wsBtn = $("wsConnect"), wsState = $("wsState");
const btnStart = $("startTrial"), btnStop = $("stopTrial"), btnExport = $("exportCSV");
const btnRestart = $("restartBtn"), btnSoftRestart = $("softRestartBtn");

let showWebcamVectors = true;
const vectorsToggle = document.getElementById("toggleWebcamVectors");
if(vectorsToggle){
vectorsToggle.checked = showWebcamVectors;
vectorsToggle.addEventListener('change', e=>{
showWebcamVectors = e.target.checked;
});
}

window.addEventListener("DOMContentLoaded", ()=>{
if(btnStart) btnStart.addEventListener('click', startTrial);
if(btnStop) btnStop.addEventListener('click', stopTrial);
if(btnExport) btnExport.addEventListener('click', exportCSV);
if(btnRestart) btnRestart.addEventListener('click', hardReset);
if(btnSoftRestart) btnSoftRestart.addEventListener('click', softRestart);
});

function safeVal(el, v){ if(el) el.textContent = String(v); }
function safeSetInput(el, v){ if(el) el.value = v; }

function updateScenarioRationale() {
const rationaleBox = document.getElementById("scenarioRationale");
if(!rationaleBox) return;
let best = null, bestScore = Infinity;
for(const s of scenarios){
const score =
Math.abs(viscosity - (s.vis[0]+s.vis[1])/2) +
Math.abs(flowSpeed - (s.flow[0]+s.flow[1])/2) +
Math.abs(gravity - (s.grav[0]+s.grav[1])/2) +
Math.abs(pressure - (s.press[0]+s.press[1])/2);
    
    if(score < bestScore){ bestScore=score; best=s; }
}
    if(best && bestScore < 5){
rationaleBox.textContent = `${best.name}: ${best.rationale}`;
} else {
    rationaleBox.textContent = "Custom parameters: manual configuration";
  }
}

const barrierCycle = ["circle","rect","line","right-angle","wedge"]; 
let barrierIndex = 0;

function makeBarrier(type){
  switch(type){
    case "circle":
      return { shape:"circle", cx: W*0.5, cy: H*0.5, r: 60 };
    case "rect":
      return { shape:"rect", cx: W*0.55, cy: H*0.52, w: 160, h: 100, angle: 0 };
    case "line": {
      const x1 = W*0.35, y1 = H*0.4, x2 = W*0.75, y2 = H*0.45;
      return { shape:"line", x1, y1, x2, y2, thickness: 6, cx: (x1+x2)/2, cy:(y1+y2)/2 };
    }
    case "right-angle": {
      const cx = W*0.55, cy = H*0.55, size=120;
      return { shape:"right-angle", cx, cy, size };
    }
    case "wedge": {
      const cx = W*0.5, cy = H*0.5, width=140, height=120;
      const ax = cx-width*0.5, ay = cy-height*0.5;
      const bx = ax, by = cy+height*0.5;
      const cxp = cx+width*0.5, cyp = cy;
      return { shape:"wedge", ax, ay, bx, by, cx: cxp, cy: cyp }; 
    }
    default:
      return { shape:"circle", cx: W*0.5, cy: H*0.5, r: 60 };
  }
}
let barriers = [ makeBarrier(barrierCycle[barrierIndex]) ];

if(bTypeSel) bTypeSel.addEventListener('change', ()=>{
  const v = bTypeSel.value;
  barriers = [ makeBarrier(v) ];
});
if(bSize) bSize.addEventListener('input', e=>{
  const s = +e.target.value; safeVal(bSizeV, s);
  const b = barriers[0];
  if(!b) return;
  if(b.shape==='circle'){ b.r = s; }
  else if(b.shape==='rect'){ b.w = s*2; b.h = Math.max(20, s*1.3); }
  else if(b.shape==='line'){
    const cx = b.cx, cy = b.cy;
    const half = Math.max(20, s*1.5);
    b.x1 = cx - half; b.y1 = cy;
    b.x2 = cx + half; b.y2 = cy;
  } else if(b.shape==='right-angle'){
    b.size = Math.max(20, s*2);
  } else if(b.shape==='wedge'){
    const width = Math.max(40, s*2.2), height = Math.max(30, s*1.8);
    const cx = W*0.5, cy = H*0.5;
    const ax = cx - width*0.5, ay = cy - height*0.5;
    const bx = ax, by = cy + height*0.5;
    const tipx = cx + width*0.5, tipy = cy;
    barriers[0] = { shape:"wedge", ax, ay, bx, by, cx: tipx, cy: tipy };
  }
});

let camData = { vectors: [], analysis: { average_speed: 0 } };
let WebSocket = null;

if(wsBtn) wsBtn.addEventListener('click', ()=>{
  if(ws && ws.readyState===WebSocket.OPEN){ ws.close(); return; }
  connectWS(wsUrlI ? wsUrlI.value : 'ws://localhost:8765');
});

safeVal(viscV, viscosity); safeVal(flowV, flowSpeed); safeVal(gravV, gravity); safeVal(pressV, pressure);
safeVal(bSizeV, bSize ? bSize.value : '');

const scenarios = [
  { name:"Low-visc water flow", rationale:"Mimics water at room temp (low viscosity, steady flow).", vis:[0.01,0.05], flow:[1.0,3.0], grav:[9.5,9.8], press:[300,900] },
  { name:"High-visc oil stream", rationale:"Models heavy oil (thicker viscosity, sluggish motion).", vis:[0.3,0.8], flow:[0.4,1.2], grav:[9.0,9.8], press:[600,1600] },
  { name:"Fast jet (turbulent-ish)", rationale:"Simulates turbulent jets with high velocity and moderate viscosity.", vis:[0.02,0.15], flow:[2.0,5.0], grav:[9.6,9.8], press:[800,2000] },
  { name:"Buoyant plume (low grav)", rationale:"Represents smoke/gas plume with reduced effective gravity.", vis:[0.05,0.25], flow:[0.8,2.5], grav:[4.0,8.0], press:[200,1400] },
  { name:"Calm settling (weak flow)", rationale:"Slow settling of fluid with weak currents.", vis:[0.1,0.4], flow:[0.2,0.8], grav:[9.0,9.8], press:[100,800] }
];

function randIn([a,b]){ return a+Math.random()*(b-a); }
function applyRandomScenario(){
  const s = scenarios[Math.floor(Math.random()*scenarios.length)];
  viscosity = +randIn(s.vis).toFixed(3);
  flowSpeed = +randIn(s.flow).toFixed(2);
  gravity   = +randIn(s.grav).toFixed(2);
  pressure  = +randIn(s.press).toFixed(0);

  if(viscI){ viscI.value=viscosity; viscV.textContent=viscosity; }
  if(flowI){ flowI.value=flowSpeed; flowV.textContent=flowSpeed; }
  if(gravI){ gravI.value=gravity; gravV.textContent=gravity; }
  if(pressI){ pressI.value=pressure; pressV.textContent=pressure; }

  console.log(`[Scenario Applied] ${s.name}: ${s.rationale}`);
  const rationaleBox=document.getElementById("scenarioRationale");
  if(rationaleBox) rationaleBox.textContent = `${s.name}: ${s.rationale}`;
}

function buildSimGrid(){
  const grid = new Array(GRID_X*GRID_Y);
  for(let i=0;i<grid.length;i++){
    const gx = i % GRID_X, gy = (i/GRID_X|0);
    grid[i] = { gx, gy, x: (gx+0.5)*CELL_W, y: (gy+0.5)*CELL_H, vx:0, vy:0, n:0 }; 
  }
  for(const p of particles){
    const gx = Math.max(0, Math.min(GRID_X-1, Math.floor(p.x / CELL_W)));
    const gy = Math.max(0, Math.min(GRID_Y-1, Math.floor(p.y / CELL_H)));
    const idx = gy*GRID_X + gx;
    const cell = grid[idx];
    cell.vx += p.vx; cell.vy += p.vy; cell.n++;
  }
  for(const c of grid){
    if(c.n>0){ c.vx/=c.n; c.vy/=c.n; }
  }
  return grid;
}
let simGrid = buildSimGrid();

function buildSimGridVectors(){
  simGrid = buildSimGrid();
  const vecs = [];
  for(const c of simGrid){
    vecs.push({ vx: c.vx, vy: c.vy, gx: c.gx, gy: c.gy, x: c.x, y: c.y }); 
  }
  return vecs;
}

function stepSimulation(){
  const g = gravity*0.001;
  const vis = Math.max(0, Math.min(1, viscosity))*0.05;
  const pressK = pressure*0.00002;

  const b = barriers[0];
  for(const p of particles){
    p.vx += (flowSpeed - p.vx)*0.02;
    p.vy += g;
    p.vx += (Math.random()-0.5)*pressK;
    p.vy += (Math.random()-0.5)*pressK;
    p.vx *= (1-vis);
    p.vy *= (1-vis);
    p.x += p.vx; p.y += p.vy;
   
    if(b) collideWithBarrier(p, b);
    if(p.x<0){p.x=0;p.vx*=-0.6}
    if(p.x>W){p.x=W;p.vx*=-0.6}
    if(p.y<0){p.y=0;p.vy*=-0.6}
    if(p.y>H){p.y=H;p.vy*=-0.6}
  }
}

function collideWithBarrier(p, b){
  switch(b.shape){
    case "circle": {
      const dx = p.x - b.cx, dy = p.y - b.cy, R=b.r;
      const d2 = dx*dx+dy*dy;
      if(d2 < R*R){
        const d = Math.sqrt(d2)||1;
        const nx = dx/d, ny = dy/d;
        const dot = p.vx*nx + p.vy*ny;
        p.vx -= 2*dot*nx; p.vy -= 2*dot*ny;
        const k = (R - d) + 0.1;
        p.x += nx*k; p.y += ny*k;
      }
      break;
    }
    case "rect": {
      const x0=b.cx-b.w/2, y0=b.cy-b.h/2, x1=b.cx+b.w/2, y1=b.cy+b.h/2;
      if(p.x>=x0 && p.x<=x1 && p.y>=y0 && p.y<=y1){
        const left = p.x-x0, right=x1-p.x, top=p.y-y0, bottom=y1-p.y;
        const m = Math.min(left,right,top,bottom);
        if(m===left){ p.x=x0; p.vx*=-0.6; }
        else if(m===right){ p.x=x1; p.vx*=-0.6; }
        else if(m===top){ p.y=y0; p.vy*=-0.6; }
        else { p.y=y1; p.vy*=-0.6; }
      }
      break;
    }
    case "line": {
      const {x1,y1,x2,y2,thickness} = b;
      const dx = x2-x1, dy=y2-y1;
      const len2 = dx*dx+dy*dy || 1;
      let t = ((p.x-x1)*dx + (p.y-y1)*dy)/len2;
      t = Math.max(0, Math.min(1, t));
      const lx = x1 + t*dx, ly = y1 + t*dy;
      const nx = p.x - lx, ny = p.y - ly;
      const dist = Math.hypot(nx,ny);
      if(dist < thickness){
        const nxx = nx/(dist||1), nyy = ny/(dist||1);
        const dot = p.vx*nxx + p.vy*nyy;
        p.vx -= 2*dot*nxx; p.vy -= 2*dot*nyy;
        const k = (thickness - dist) + 0.1;
        p.x += nxx*k; p.y += nyy*k;
      }
      break;
    }
    case "right-angle": {
      const s = b.size;
      const nearX = pointToSegmentDist(p.x,p.y, b.cx, b.cy, b.cx+s, b.cy);
      const nearY = pointToSegmentDist(p.x,p.y, b.cx, b.cy, b.cx, b.cy+s);
      const thickness = 6;
      if(nearX.dist < thickness){
        const nx = 0, ny = Math.sign(p.y - b.cy) || 1;
        const dot = p.vx*nx + p.vy*ny;
        p.vx -= 2*dot*nx; p.vy -= 2*dot*ny;
        p.y += Math.sign(ny)*(thickness - nearX.dist + 0.1);
      } else if(nearY.dist < thickness){
        const nx = Math.sign(p.x - b.cx) || 1, ny = 0;
        const dot = p.vx*nx + p.vy*ny;
        p.vx -= 2*dot*nx; p.vy -= 2*dot*ny;
        p.x += Math.sign(nx)*(thickness - nearY.dist + 0.1);
      }
      break;
    }
    case "wedge": {
      const A = {x:b.ax, y:b.ay}, B = {x:b.bx, y:b.by}, C = {x:b.cx, y:b.cy}; 
      const eps = 5;
      const dAB = pointToSegmentDist(p.x,p.y, A.x,A.y, B.x,B.y);
      const dBC = pointToSegmentDist(p.x,p.y, B.x,B.y, C.x,C.y);
      const dCA = pointToSegmentDist(p.x,p.y, C.x,C.y, A.x,A.y);
      let hit = null;
      if(dAB.dist<eps) hit = dAB; else if(dBC.dist<eps) hit = dBC; else if(dCA.dist<eps) hit = dCA;
      if(hit){
        const nx = (p.x - hit.cx), ny = (p.y - hit.cy);
        const nlen = Math.hypot(nx,ny)||1;
        const nxx = nx/nlen, nyy = ny/nlen;
        const dot = p.vx*nxx + p.vy*nyy;
        p.vx -= 2*dot*nxx; p.vy -= 2*dot*nyy;
        const k = (eps - hit.dist) + 0.1;
        p.x += nxx*k; p.y += nyy*k;
      }
      break;
    }
  }
}

function pointToSegmentDist(px,py, x1,y1,x2,y2){
  const dx = x2-x1, dy=y2-y1;
  const len2 = dx*dx+dy*dy || 1;
  let t = ((px-x1)*dx + (py-y1)*dy)/len2;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t*dx, cy = y1 + t*dy;
  const dist = Math.hypot(px-cx, py-cy);
  return { dist, cx, cy, t };
}

function drawSimulation(){
  simGrid = buildSimGrid();
  const img = ctx.createImageData(W,H);
  const data = img.data;
  for(let gy=0; gy<GRID_Y; gy++){
    for(let gx=0; gx<GRID_X; gx++){
      const c = simGrid[gy*GRID_X+gx];
      const sp = Math.min(1, Math.hypot(c.vx,c.vy)/3);
      const r = Math.floor(sp*220 + 20*sp), g = Math.floor(30* (1-sp) + 10), b = Math.floor(80 + 40*sp);
      const x0 = Math.floor(gx*CELL_W), y0 = Math.floor(gy*CELL_H);
      const x1 = Math.floor((gx+1)*CELL_W), y1 = Math.floor((gy+1)*CELL_H);
      for(let y=y0;y<y1;y++){
        for(let x=x0;x<x1;x++){
          const off = (y*W + x)*4;
          data[off]=r; data[off+1]=g; data[off+2]=b; data[off+3]=255;
        }
      }
    }
  }
  ctx.putImageData(img,0,0);

  ctx.globalCompositeOperation='lighter';
  ctx.fillStyle='rgba(255,255,255,0.35)';
  for(const p of particles){ ctx.fillRect(p.x, p.y, 1.2, 1.2); }
  ctx.globalCompositeOperation='source-over';

  drawBarrier(barriers[0]);

  octx.clearRect(0,0,overlayCanvas.width, overlayCanvas.height);
  drawVectorsSim();
  drawVectorsCam();
}

function drawBarrier(b){
  if(!b) return;
  ctx.strokeStyle='#a7b7ce'; ctx.lineWidth=2;
  switch(b.shape){
    case "circle":
      ctx.beginPath(); ctx.arc(b.cx,b.cy,b.r,0,Math.PI*2); ctx.stroke(); break;
    case "rect":
      ctx.strokeRect(b.cx - b.w/2, b.cy - b.h/2, b.w, b.h); break;
    case "line":
      ctx.beginPath(); ctx.moveTo(b.x1,b.y1); ctx.lineTo(b.x2,b.y2); ctx.stroke(); break;
    case "right-angle":
      ctx.beginPath(); ctx.moveTo(b.cx, b.cy); ctx.lineTo(b.cx + b.size, b.cy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(b.cx, b.cy); ctx.lineTo(b.cx, b.cy + b.size); ctx.stroke(); break;
    case "wedge":
      ctx.beginPath(); ctx.moveTo(b.ax,b.ay); ctx.lineTo(b.bx,b.by); ctx.lineTo(b.cx,b.cy); ctx.closePath(); ctx.stroke(); break;
  }
}

function drawVectorsSim(){
  const sx = overlayCanvas.width / W, sy = overlayCanvas.height / H;
  octx.save();
  octx.translate(0.5,0.5);
  octx.strokeStyle='rgba(255,255,255,0.9)';
  for(const c of simGrid){
    const x = (c.gx+0.5)*CELL_W*sx, y=(c.gy+0.5)*CELL_H*sy;
    const k = 12;
    octx.beginPath();
    octx.moveTo(x,y);
    octx.lineTo(x + c.vx*k*sx, y + c.vy*k*sy);
    octx.stroke();
  }
  octx.restore();
}

function drawVectorsCam(){
  const sx = overlayCanvas.width / W, sy = overlayCanvas.height / H;
  octx.strokeStyle='rgba(255,230,80,0.95)';
  for(const v of camData.vectors){
    const x = v.x*sx, y=v.y*sy;
    octx.beginPath();
    octx.moveTo(x,y);
    octx.lineTo(x+v.dx*sx*10, y+v.dy*sy*10);
    octx.stroke();
  }
}

function computeVelocityStats(){
  let sum=0;
  for(const p of particles) sum += Math.hypot(p.vx,p.vy);
  const avgSpeed = sum/particles.length;
  return { avgSpeed };
}

function computeDispersion(){
  let mx=0,my=0; for(const p of particles){ mx+=p.x; my+=p.y; }
  mx/=particles.length; my/=particles.length;
  let varr=0;
  for(const p of particles){ const dx=p.x-mx, dy=p.y-my; varr += dx*dx+dy*dy; }
  return Math.sqrt(varr/particles.length)/Math.sqrt(W*W+H*H);
}

function barrierCenter(b){
  if(!b) return {cx:W*0.5, cy:H*0.5};
  switch(b.shape){
    case "circle": return {cx:b.cx, cy:b.cy};
    case "rect": return {cx:b.cx, cy:b.cy};
    case "line": return {cx:b.cx, cy:b.cy};
    case "right-angle": return {cx:b.cx + b.size*0.4, cy:b.cy + b.size*0.4};
    case "wedge": { 
      const cx = (b.ax + b.bx + b.cx)/3, cy = (b.ay + b.by + b.cy)/3;
      return {cx, cy};
    }
    default: return {cx:W*0.5, cy:H*0.5};
  }
}

function sampleAroundBarrier(b){
  const c = barrierCenter(b);
  const cx = Math.max(1, Math.min(GRID_X-2, Math.floor(c.cx/CELL_W)));
  const cy = Math.max(1, Math.min(GRID_Y-2, Math.floor(c.cy/CELL_H)));
  const out=[];
  for(let gy=Math.max(1,cy-2); gy<=Math.min(GRID_Y-2,cy+2); gy++){
    for(let gx=Math.max(1,cx-2); gx<=Math.min(GRID_X-2,cx+2); gx++){
      const cell = simGrid[gy*GRID_X+gx];
      out.push({ gx,gy,vx:cell.vx,vy:cell.vy });
    }
  }
  return out;
}

function computeBarrierMetrics(){
  const b = barriers[0];
  if(!b || b.shape==='none') return [];
  const samples = sampleAroundBarrier(b);
  if(!samples.length) return [];

  const speeds = samples.map(s=>Math.hypot(s.vx,s.vy));
  const meanSpeed = speeds.reduce((a,b)=>a+b,0)/speeds.length;
  const stdDev = Math.sqrt(speeds.reduce((a,x)=>a+(x-meanSpeed)*(x-meanSpeed),0)/speeds.length);
  const TI = meanSpeed ? stdDev/meanSpeed : 0;

  const defAngles = samples.map(s=>Math.atan2(s.vy,s.vx)*180/Math.PI);
  const avgDeflectionDeg = defAngles.reduce((a,b)=>a+b,0)/defAngles.length;
  const deflectionRatePct = (defAngles.filter(a=>Math.abs(a-avgDeflectionDeg)>5).length/samples.length)*100;

  let peakVorticity = 0;
  for(const s of samples){
    const left = simGrid[(s.gy)*GRID_X + (s.gx-1)];
    const right= simGrid[(s.gy)*GRID_X + (s.gx+1)];
    const up   = simGrid[(s.gy-1)*GRID_X + (s.gx)];
    const down = simGrid[(s.gy+1)*GRID_X + (s.gx)];
    if(left && right && up && down){
      const dvy_dx = (right.vy - left.vy) / (2*CELL_W); 
      const dvx_dy = (down.vx  - up.vx ) / (2*CELL_H);
      const vort = dvy_dx - dvx_dy;
      if(Math.abs(vort)>peakVorticity) peakVorticity = Math.abs(vort);
    }
  }

  return [{
    barrier: b.shape, meanSpeed, stdDevSpeed: stdDev, TI, avgDeflectionDeg, deflectionRatePct, peakVorticity
  }];
}

function pearson(a,b){
  const n = Math.min(a.length,b.length);
  if(n<3) return 0;
  let sx=0,sy=0,sxx=0,syy=0,sxy=0;
  for(let i=0;i<n;i++){ const x=a[i], y=b[i]; sx+=x; sy+=y; sxx+=x*x; syy+=y*y; sxy+=x*y; }
  const mx=sx/n,my=sy/n;
  const cov = sxy/n - mx*my;
  const vx = sxx/n - mx*mx;
  const vy = syy/n - my*my;
  const denom = Math.sqrt(vx*vy)||1e-9;
  return cov/denom;
}

function compareSimToCam(simVectors, camVectors){
  if(!camVectors.length||!simVectors.length) return { r_u:0, r_v:0, r_mag:0, meanAngularDeg:180, rmsErr:0, ratePaths:0 };
  const n = Math.min(simVectors.length, camVectors.length);
  const xs=[], ys=[], xc=[], yc=[];
  for(let i=0;i<n;i++){
    xs.push(simVectors[i].vx); ys.push(simVectors[i].vy);
    xc.push(camVectors[i].dx); yc.push(camVectors[i].dy);
  }
  const r_u = pearson(xs,xc), r_v=pearson(ys,yc);
  const mags = xs.map((u,i)=>Math.hypot(u,ys[i]));
  const magc = xc.map((u,i)=>Math.hypot(u,yc[i]));
  const r_mag = pearson(mags,magc);

  const anglesSim = xs.map((u,i)=>Math.atan2(ys[i],u));
  const anglesCam = xc.map((u,i)=>Math.atan2(yc[i],u));
  const diffs = anglesSim.map((a,i)=>{
    let d = Math.abs(a-anglesCam[i]);
    if(d>Math.PI) d = 2*Math.PI - d;
    return d;
  });
  const meanAngularDeg = (diffs.reduce((a,b)=>a+b,0)/diffs.length)*180/Math.PI;

  const sqErrs = xs.map((u,i)=>{ const dx=u-xc[i], dy=ys[i]-yc[i]; return dx*dx+dy*dy; });
  const rmsErr = Math.sqrt(sqErrs.reduce((a,b)=>a+b,0)/sqErrs.length);
  const threshold = 0.1;
  const above = sqErrs.filter(e=>Math.sqrt(e)>threshold).length;
  const ratePaths = above/sqErrs.length*100;

  return { r_u,r_v,r_mag,meanAngularDeg,rmsErr,ratePaths };
}

// === Reset all logging sections ===
function resetLogs() {
  // Section I: Effect of Fluid Variables
  sectionI_A = [["Trial","ConditionID","Replicate","Seed",
                 "Viscosity (Pa·s)","Flow Speed (m/s)","Gravity (m/s²)","Pressure (Pa)",
                 "Avg Velocity Measured (m/s)","Rate of Deviation (%)","Remarks"]];
  
  sectionI_B = [["Trial","ConditionID","Replicate","Seed",
                 "Viscosity (Pa·s)","Flow Speed (m/s)","Gravity (m/s²)","Pressure (Pa)",
                 "Dispersion Rate Measured","Rate of Deviation (%)","Remarks"]];
  
  // Section II: Influence of Barrier Shape
  sectionII_A = [["Trial","ConditionID","Replicate","Seed",
                  "Barrier Shape","Incoming Velocity (m/s)",
                  "Mean Deflection Angle (°)","Rate of Particles Deflected","Remarks"]];
  
  sectionII_B = [["Trial","ConditionID","Replicate","Seed",
                  "Barrier Shape","Sampling Radius (m)",
                  "Mean Velocity (m/s)","Std. Dev. Velocity (m/s)",
                  "TI (σu/ū)","Peak Vorticity (1/s)","Remarks"]];
  
  // Section III: Webcam vs Simulation Accuracy
  sectionIII_A = [["Trial","ConditionID","Replicate","Seed",
                   "Pearson r (u)","Pearson r (v)","Pearson r (magnitude)",
                   "Mean Angular Agreement (°)","Remarks"]];
  
  sectionIII_B = [["Trial","ConditionID","Replicate","Seed",
                   "Mean Sim Speed (m/s)","Mean Webcam Speed (m/s)",
                   "Rate of Speed Deviation (%)","Path RMS Error (m)",
                   "Rate of Paths Above Error Threshold","Remarks"]];
}

if(bTypeSel) bTypeSel.value = barrierCycle[0];
barriers = [ makeBarrier(barrierCycle[0]) ];

console.log("Hard reset: simulation, counters, and logs cleared.");

function remarkSectionII(defAngle,TI){ return (Math.abs(defAngle)<=10 && TI<=0.5) ? "Acceptable" : "Not Acceptable"; }
function remarkSectionIII(r,ang,dev,rms){ return (r>=0.8 && ang<=15 && dev<=10 && rms<=0.1) ? "Acceptable" : "Not Acceptable"; }
function computeDeviation(curr, base){ return base ? ((curr - base) / base * 100) : 0; }
function num(v){ return (v==null||isNaN(v)) ? '' : Number(v).toFixed(3); }

function logSnapshot(){
  const stats = computeVelocityStats();
  const dispersion = computeDispersion();

  if(baselineVelocity==null) baselineVelocity = stats.avgSpeed;
  if(baselineDispersion==null) baselineDispersion = dispersion;

  const dV = computeDeviation(stats.avgSpeed, baselineVelocity);
  sectionI_A.push([
    trialCounter, viscosity, flowSpeed, gravity, pressure,
    stats.avgSpeed.toFixed(3),
    dV.toFixed(1),
    remarkSectionI(dV)
  ]);

  const dD = computeDeviation(dispersion, baselineDispersion);
  sectionI_B.push([
    trialCounter, viscosity, flowSpeed, gravity, pressure,
    dispersion.toFixed(3),
    dD.toFixed(1),
    remarkSectionI(dD)
  ]);

  if (barrierAccum && barrierAccum.count > 0) {
  const avgMeanSpeed = barrierAccum.meanSpeed / barrierAccum.count;
  const avgStdDev    = barrierAccum.stdDevSpeed / barrierAccum.count;
  const avgTI        = barrierAccum.TI / barrierAccum.count;
  const avgDefl      = barrierAccum.avgDeflectionDeg / barrierAccum.count;
  const avgRateDefl  = barrierAccum.deflectionRatePct / barrierAccum.count;
  const avgPeakVort  = barrierAccum.peakVorticity / barrierAccum.count;

  sectionII_A.push([
    trialCounter,
    barriers[0]?.shape || "none",
    stats.avgSpeed.toFixed(3),
    avgDefl.toFixed(2),
    avgRateDefl.toFixed(1),
    remarkSectionII(avgDefl, avgTI)
  ]);
  sectionII_B.push([
    trialCounter,
    barriers[0]?.shape || "none",
    60,
    avgMeanSpeed.toFixed(3),
    avgStdDev.toFixed(3),
    avgTI.toFixed(3),
    avgPeakVort.toFixed(3),
    remarkSectionII(avgDefl, avgTI)
  ]);
} else {
  sectionII_A.push([
    trialCounter,
    barriers[0]?.shape || "none",
    stats.avgSpeed.toFixed(3),
    "",
    "",
    "No Data"
  ]);
  sectionII_B.push([
    trialCounter,
    barriers[0]?.shape || "none",
    60,
    "",
    "",
    "",
    "",
    "No Data"
  ]);
}

  const camVectors = (camData && Array.isArray(camData.vectors)) ? camData.vectors : [];
  const cmp = compareSimToCam(buildSimGridVectors(), camVectors);

  sectionIII_A.push([
    trialCounter,
    num(cmp.r_u),
    num(cmp.r_v),
    num(cmp.r_mag),
    num(cmp.meanAngularDeg),
    remarkSectionIII(cmp.r_mag, cmp.meanAngularDeg, 0, 0)
  ]);

  const meanSim = stats.avgSpeed;
  const meanCam = camData?.analysis?.average_speed ?? 0;
  const rateDev = computeDeviation(meanSim, meanCam);

  sectionIII_B.push([
    trialCounter,
    meanSim.toFixed(3),
    meanCam.toFixed(3),
    rateDev.toFixed(1),
    num(cmp.rmsErr),
    num(cmp.ratePaths),
    remarkSectionIII(cmp.r_mag, cmp.meanAngularDeg, rateDev, cmp.rmsErr)
  ]);
}

function exportCSV() {
  let masterCSV = [];

  function appendSection(section, label) {
    if (!section || section.length <= 1) return;
    masterCSV.push([label]);
    section.forEach(row => masterCSV.push(row));
    masterCSV.push([]);
  }

  appendSection(sectionI_A, "Section I-A: Average Particle Velocity");
  appendSection(sectionI_B, "Section I-B: Dispersion Rate Over Time");
  appendSection(sectionII_A, "Section II-A: Flow Redirection / Deflection");
  appendSection(sectionII_B, "Section II-B: Turbulence Intensity Near Barrier Edges");
  appendSection(sectionIII_A, "Section III-A: Motion Vector Correlation");
  appendSection(sectionIII_B, "Section III-B: Velocity & Path Deviation");

  const csvContent = masterCSV.map(e => e.join(",")).join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", "FLUXSIM_experiment_log.csv");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  console.log("Exported master CSV with all sections merged.");
}

// Make global
window.exportCSV = exportCSV;


function updateMetricsPanel(){
  const stats=computeVelocityStats();
  const disp=computeDispersion();
  const bm=computeBarrierMetrics();

  const mAvg = document.getElementById("mAvgVel");
  const mDisp = document.getElementById("mDisp");
  const mTI = document.getElementById("mTI");
  const mVort = document.getElementById("mVort");

  if(mAvg) mAvg.textContent = stats.avgSpeed.toFixed(3);
  if(mDisp) mDisp.textContent = disp.toFixed(3);

  if(bm.length){
    if(mTI) mTI.textContent = bm[0].TI.toFixed(3);
    if(mVort) mVort.textContent = bm[0].peakVorticity.toFixed(3);
  } else {
    if(mTI) mTI.textContent = "–";
    if(mVort) mVort.textContent = "–";
  }
}

// === Randomized factorial design with replicates ===
const trialParams = [
  { condition_id:1, replicate:1, seed:482193, viscosity:0.5, flowSpeed:0.10, gravity:9.81, pressure:105000 },
  { condition_id:2, replicate:1, seed:194827, viscosity:2.0, flowSpeed:0.10, gravity:9.81, pressure:95000 },
  { condition_id:3, replicate:1, seed:839201, viscosity:0.5, flowSpeed:0.60, gravity:9.81, pressure:95000 },
  { condition_id:4, replicate:1, seed:290174, viscosity:2.0, flowSpeed:0.60, gravity:9.00, pressure:95000 },
  { condition_id:5, replicate:1, seed:671920, viscosity:0.5, flowSpeed:0.10, gravity:9.00, pressure:95000 },
  { condition_id:6, replicate:1, seed:912384, viscosity:2.0, flowSpeed:0.60, gravity:9.81, pressure:105000 },
  { condition_id:7, replicate:1, seed:153782, viscosity:0.5, flowSpeed:0.60, gravity:9.00, pressure:105000 },
  { condition_id:8, replicate:1, seed:735610, viscosity:2.0, flowSpeed:0.10, gravity:9.00, pressure:105000 },

  { condition_id:1, replicate:2, seed:562918, viscosity:0.5, flowSpeed:0.10, gravity:9.81, pressure:105000 },
  { condition_id:2, replicate:2, seed:301729, viscosity:2.0, flowSpeed:0.10, gravity:9.81, pressure:95000 },
  { condition_id:3, replicate:2, seed:820394, viscosity:0.5, flowSpeed:0.60, gravity:9.81, pressure:95000 },
  { condition_id:4, replicate:2, seed:459128, viscosity:2.0, flowSpeed:0.60, gravity:9.00, pressure:95000 },
  { condition_id:5, replicate:2, seed:184027, viscosity:0.5, flowSpeed:0.10, gravity:9.00, pressure:95000 },
  { condition_id:6, replicate:2, seed:902134, viscosity:2.0, flowSpeed:0.60, gravity:9.81, pressure:105000 },
  { condition_id:7, replicate:2, seed:743910, viscosity:0.5, flowSpeed:0.60, gravity:9.00, pressure:105000 },
  { condition_id:8, replicate:2, seed:657839, viscosity:2.0, flowSpeed:0.10, gravity:9.00, pressure:105000 },

  { condition_id:1, replicate:3, seed:293847, viscosity:0.5, flowSpeed:0.10, gravity:9.81, pressure:105000 },
  { condition_id:2, replicate:3, seed:928374, viscosity:2.0, flowSpeed:0.10, gravity:9.81, pressure:95000 },
  { condition_id:3, replicate:3, seed:482910, viscosity:0.5, flowSpeed:0.60, gravity:9.81, pressure:95000 },
  { condition_id:4, replicate:3, seed:375829, viscosity:2.0, flowSpeed:0.60, gravity:9.00, pressure:95000 },
  { condition_id:5, replicate:3, seed:564738, viscosity:0.5, flowSpeed:0.10, gravity:9.00, pressure:95000 },
  { condition_id:6, replicate:3, seed:817263, viscosity:2.0, flowSpeed:0.60, gravity:9.81, pressure:105000 },
  { condition_id:7, replicate:3, seed:920384, viscosity:0.5, flowSpeed:0.60, gravity:9.00, pressure:105000 },
  { condition_id:8, replicate:3, seed:142536, viscosity:2.0, flowSpeed:0.10, gravity:9.00, pressure:105000 }
];

let autoTrialCount = 0;
let maxAutoTrials = trialParams.length;

function startTrial() {
  autoTrialCount = 0;   // reset batch
  trialCounter = 0;     // reset trial number
  console.log("Starting auto-trial sequence...");
  onStartTrial();
}

function onStartTrial() {
  if (autoTrialCount >= maxAutoTrials) {
    console.log("All auto trials completed.");
    setStatus("All auto-trials complete", "pill ok");
    return;
  }

  trialActive = true;
  autoTrialCount++;
  trialCounter++;

  const p = trialParams[autoTrialCount - 1];
  viscosity = p.viscosity;
  flowSpeed = p.flowSpeed;
  gravity   = p.gravity;
  pressure  = p.pressure;

  if (viscI) { viscI.value = viscosity; viscV.textContent = viscosity; }
  if (flowI) { flowI.value = flowSpeed; flowV.textContent = flowSpeed; }
  if (gravI) { gravI.value = gravity; gravV.textContent = gravity; }
  if (pressI){ pressI.value = pressure; pressV.textContent = pressure; }

  console.log(`[Auto Trial ${autoTrialCount}/${maxAutoTrials}] CondID=${p.condition_id}, Rep=${p.replicate}, Seed=${p.seed}`);

  resetBarrierAccum();
  setStatus(`Trial ${trialCounter} running...`, "pill");

  // Run simulation for 15s
  setTimeout(() => {
    stopTrial(true); // autoNext = true triggers next trial
  }, 15000);
}

function stopTrial(autoNext=false){
  try{
    trialActive = false;
    if(btnStart) btnStart.disabled = false;
    if(btnStop) btnStop.disabled = true;

    // Log snapshot for the current trial
    logSnapshot();

    setStatus(`Trial ${autoTrialCount}/${maxAutoTrials} completed`, "pill ok");
    console.log(`Trial #${trialCounter} stopped.`);

    if(autoNext && autoTrialCount < maxAutoTrials){
      setStatus(`Cooldown 10s before next trial...`, "pill");
      console.log("Cooldown 10s before next trial...");
      setTimeout(()=>{
        onStartTrial(); // next trial
      }, 10000);
    }
  }catch(e){ console.error(e); }
}

function stopTrial(autoNext = false) {
  if (!trialActive) return;
  trialActive = false;

  function resetLogs() {
  sectionI_A = [["Trial","Viscosity","Flow Speed","Gravity","Pressure","Avg Velocity Measured","Rate of Deviation","Remarks"]];
  sectionI_B = [["Trial","Viscosity","Flow Speed","Gravity","Pressure","Dispersion Rate Measured","Rate of Deviation","Remarks"]];
  sectionII_A = [["Trial","Barrier Shape","Incoming Velocity","Mean Deflection Angle","Rate of Particles Deflected","Remarks"]];
  sectionII_B = [["Trial","Barrier Shape","Sampling Radius","Mean Velocity","Std. Dev. Velocity","TI","Peak Vorticity","Remarks"]];
  sectionIII_A = [["Trial","Pearson r (u)","Pearson r (v)","Pearson r (magnitude)","Mean Angular Agreement","Remarks"]];
  sectionIII_B = [["Trial","Mean Sim Speed","Mean Webcam Speed","Rate of Speed Deviation","Path RMS Error","Rate of Paths Above Error Threshold","Remarks"]];
}

  // log current trial
  logSnapshot();
  console.log(`Trial #${trialCounter} stopped.`);

  setStatus(`Trial ${autoTrialCount}/${maxAutoTrials} completed`, "pill ok");

  if (autoNext && autoTrialCount < maxAutoTrials) {
    console.log("Waiting 10s before next trial...");
    setStatus(`Waiting 10s before next trial…`, "pill");
    setTimeout(() => {
      onStartTrial();
    }, 10000);
  } else if (autoNext && autoTrialCount >= maxAutoTrials) {
    setStatus("All auto-trials complete", "pill ok");
    console.log("Auto-trial sequence complete.");
    autoTrialCount = 0;
  }
}

function finalizeTrials() {
  function averageColumn(section, colIndex) {
    const data = section.slice(1); // skip header
    const nums = data.map(r => parseFloat(r[colIndex])).filter(v => !isNaN(v));
    if (nums.length === 0) return '';
    return (nums.reduce((a,b)=>a+b,0)/nums.length).toFixed(3);
  }

  // Section I-A average velocity
  const avgVel = averageColumn(sectionI_A, 5);
  sectionI_A.push(['Average','','','','', avgVel,'','']);

  // Section I-B average dispersion
  const avgDisp = averageColumn(sectionI_B, 5);
  sectionI_B.push(['Average','','','','', avgDisp,'','']);

  // Section II-A: avg deflection angle
  const avgDef = averageColumn(sectionII_A, 3);
  sectionII_A.push(['Average','','','', avgDef,'','']);

  // Section II-B: avg TI
  const avgTI = averageColumn(sectionII_B, 5);
  sectionII_B.push(['Average','','','', '', '', avgTI,'','']);

  // Section III-A: Pearson r magnitude avg
  const avgRmag = averageColumn(sectionIII_A, 3);
  sectionIII_A.push(['Average','','',avgRmag,'','']);

  // Section III-B: RMS error avg
  const avgRMS = averageColumn(sectionIII_B, 4);
  sectionIII_B.push(['Average','','','', avgRMS,'','']);

  console.log('All trial averages computed.');
  
  exportCSV();
}

function manualRestart(){
  initParticles();
  ctx.clearRect(0,0,W,H);
  octx.clearRect(0,0,overlayCanvas.width, overlayCanvas.height);
  if(pctx && pyPrevCanvas){ pctx.clearRect(0,0,pyPrevCanvas.width, pyPrevCanvas.height); }

  baselineVelocity = null;
  baselineDispersion = null;

  if(!trialActive) trialCounter = 0;

  if(trialActive){
    restartCounter++;
    console.log(`Restart #${restartCounter} in current trial`);
    if(restartCounter >= 5){
      restartCounter = 0;
      barrierIndex = (barrierIndex + 1) % barrierCycle.length;
      barriers = [ makeBarrier(barrierCycle[barrierIndex]) ];
      if(bTypeSel) bTypeSel.value = barrierCycle[barrierIndex];
      console.log(`Barrier rotated to: ${barrierCycle[barrierIndex]}`);
    }
  }

  viscosity = parseFloat(viscI.value);
  flowSpeed = parseFloat(flowI.value);
  gravity   = parseFloat(gravI.value);
  pressure  = parseFloat(pressI.value);

  console.log("Simulation restarted.");
}

let websocketPreviewActive = false;

function drawVectorsOnPreview(wctx, canvas){
  if(!showWebcamVectors) return;
  if(camData?.vectors?.length){
    wctx.strokeStyle = 'yellow';
    for(const v of camData.vectors){
      const scaleX = canvas.width / W;
      const scaleY = canvas.height / H;
      const x = v.x * scaleX;
      const y = v.y * scaleY;
      wctx.beginPath();
      wctx.moveTo(x, y);
      wctx.lineTo(x + v.dx*10, y + v.dy*10);
      wctx.stroke();
    }
  }
}

function startCombinedWebcam(){
  const previewCanvas = document.getElementById('webcamPreview');
  if(!previewCanvas) return;
  const wctx = previewCanvas.getContext('2d');

  navigator.mediaDevices.getUserMedia({ video: true }).then(stream=>{
    const video = document.createElement('video');
    video.autoplay = true; video.playsInline = true; video.muted = true;
    video.srcObject = stream;

    function drawFrame(){
      if(video.videoWidth > 0 && !wsPreviewActive){
        wctx.drawImage(video, 0, 0, previewCanvas.width, previewCanvas.height);
        drawVectorsOnPreview(wctx, previewCanvas);
      }
      requestAnimationFrame(drawFrame);
    }
    requestAnimationFrame(drawFrame);
  }).catch(err=>{
    console.warn('Webcam access denied or unavailable:', err);
  });
}
startCombinedWebcam();

function connectWS(url){
try{
if(ws) ws.close();
ws = new WebSocket(url);
if(wsState){ wsState.textContent='Connecting...'; wsState.className='pill'; }

ws.onopen = ()=>{ if(wsState){ wsState.textContent='Connected'; wsState.className='pill ok'; } if(wsBtn) wsBtn.textContent='Disconnect'; };
ws.onclose= ()=>{ if(wsState){ wsState.textContent='Disconnected'; wsState.className='pill bad'; } if(wsBtn) wsBtn.textContent='Connect'; wsPreviewActive = false; };
ws.onerror= ()=>{ if(wsState){ wsState.textContent='Error'; wsState.className='pill bad'; } };

ws.onmessage = (ev)=>{
try{
const msg = JSON.parse(ev.data);
if(msg.type === 'flow'){
camData.vectors = Array.isArray(msg.vectors) ? msg.vectors : [];
camData.analysis = { average_speed: msg.average_speed || 0 };

if(msg.preview && pctx && pyPrevCanvas){
wsPreviewActive = true;
const img = new Image();
img.onload = ()=>{
pctx.clearRect(0,0,pyPrevCanvas.width, pyPrevCanvas.height);
pctx.drawImage(img, 0,0, pyPrevCanvas.width, pyPrevCanvas.height);
drawVectorsOnPreview(pctx, pyPrevCanvas);
};
img.src = 'data:image/jpeg;base64,' + msg.preview;
} else {
wsPreviewActive = false;
}
}
    }catch(e){ console.error('WS parse error', e); }
};
}catch(e){ console.error('connectWS error', e); }
}

startCombinedWebcam();

startCombinedWebcam();

// === FIX: Section I remark function ===
function remarkSectionI(dev) {
  return Math.abs(dev) <= 10 ? "Acceptable" : "Not Acceptable";
}

// === UI helper ===
function setStatus(msg, cls = "pill") {
  const box = document.getElementById("statusBox");
  if (box) {
    box.textContent = msg;
    box.className = cls;
  }
  console.log(msg);
}

// === FIX: Hard reset and Soft restart ===
function hardReset() {
  initParticles();
  trialCounter = 0;
  baselineVelocity = null;
  baselineDispersion = null;
  restartCounter = 0;

  // clear logs but keep headers
  sectionI_A.length = 1;
  sectionI_B.length = 1;
  sectionII_A.length = 1;
  sectionII_B.length = 1;
  sectionIII_A.length = 1;
  sectionIII_B.length = 1;

  // reset barrier
  barrierIndex = 0;
  barriers = [ makeBarrier(barrierCycle[0]) ];
  if (bTypeSel) bTypeSel.value = barrierCycle[0];

  updateScenarioRationale();
  setStatus("Hard reset complete", "pill ok");
}

function softRestart() {
  manualRestart();
  updateScenarioRationale();
  setStatus("Soft restart complete", "pill ok");
}

// === FIX: update rationale live when parameters change ===
[viscI, flowI, gravI, pressI].forEach(inp => {
  if (inp) inp.addEventListener("input", updateScenarioRationale);
});

// === CLEAN: Webcam + WebSocket ===
let ws = null;
let wsPreviewActive = false;

function startCombinedWebcam() {
  const previewCanvas = document.getElementById('webcamPreview');
  if (!previewCanvas) return;
  const wctx = previewCanvas.getContext('2d');

  navigator.mediaDevices.getUserMedia({ video: true }).then(stream => {
    const video = document.createElement('video');
    video.autoplay = true; video.playsInline = true; video.muted = true;
    video.srcObject = stream;

    function drawFrame() {
      if (video.videoWidth > 0 && !wsPreviewActive) {
        wctx.drawImage(video, 0, 0, previewCanvas.width, previewCanvas.height);
        drawVectorsOnPreview(wctx, previewCanvas);
      }
      requestAnimationFrame(drawFrame);
    }
    requestAnimationFrame(drawFrame);
  }).catch(err => {
    console.warn('Webcam access denied or unavailable:', err);
  });
}

function connectWS(url) {
  try {
    if (ws) ws.close();
    ws = new WebSocket(url);
    if (wsState) { wsState.textContent = 'Connecting...'; wsState.className = 'pill'; }

    ws.onopen = () => {
      if (wsState) { wsState.textContent = 'Connected'; wsState.className = 'pill ok'; }
      if (wsBtn) wsBtn.textContent = 'Disconnect';
    };

    ws.onclose = () => {
      if (wsState) { wsState.textContent = 'Disconnected'; wsState.className = 'pill bad'; }
      if (wsBtn) wsBtn.textContent = 'Connect';
      wsPreviewActive = false;
    };

    ws.onerror = () => {
      if (wsState) { wsState.textContent = 'Error'; wsState.className = 'pill bad'; }
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'flow') {
          camData.vectors = Array.isArray(msg.vectors) ? msg.vectors : [];
          camData.analysis = { average_speed: msg.average_speed || 0 };

          if (msg.preview && pctx && pyPrevCanvas) {
            wsPreviewActive = true;
            const img = new Image();
            img.onload = () => {
              pctx.clearRect(0, 0, pyPrevCanvas.width, pyPrevCanvas.height);
              pctx.drawImage(img, 0, 0, pyPrevCanvas.width, pyPrevCanvas.height);
              drawVectorsOnPreview(pctx, pyPrevCanvas);
            };
            img.src = 'data:image/jpeg;base64,' + msg.preview;
          } else {
            wsPreviewActive = false;
          }
        }
      } catch (e) {
        console.error('WS parse error', e);
      }
    };
  } catch (e) {
    console.error('connectWS error', e);
  }
}

// ✅ Only start webcam once
startCombinedWebcam();

// === Barrier click reposition ===
fluidCanvas.addEventListener('click', (e) => {
  const rect = fluidCanvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) * W / rect.width;
  const y = (e.clientY - rect.top) * H / rect.height;
  const b = barriers[0];
  if (!b) return;
  switch (b.shape) {
    case "circle": b.cx = x; b.cy = y; break;
    case "rect": b.cx = x; b.cy = y; break;
    case "line": {
      const dx = (b.x2 - b.x1), dy = (b.y2 - b.y1);
      const halfx = dx / 2, halfy = dy / 2;
      b.x1 = x - halfx; b.y1 = y - halfy;
      b.x2 = x + halfx; b.y2 = y + halfy;
      b.cx = x; b.cy = y;
      break;
    }
    case "right-angle": b.cx = x; b.cy = y; break;
    case "wedge": {
      const width = Math.hypot(b.cx - ((b.ax + b.bx) / 2), b.cy - ((b.ay + b.by) / 2)) * 2 || 140;
      const height = Math.abs(b.by - b.ay) || 120;
      const ax = x - width * 0.5, ay = y - height * 0.5;
      const bx = ax, by = y + height * 0.5;
      const tipx = x + width * 0.5, tipy = y;
      barriers[0] = { shape: "wedge", ax, ay, bx, by, cx: tipx, cy: tipy };
      break;
    }
  }
});

// === Main loop ===
function frame() {
  stepSimulation();
  drawSimulation();
  updateMetricsPanel();

  const bm = computeBarrierMetrics();
  if (bm.length && barrierAccum) {
    barrierAccum.meanSpeed        += bm[0].meanSpeed;
    barrierAccum.stdDevSpeed      += bm[0].stdDevSpeed;
    barrierAccum.TI               += bm[0].TI;
    barrierAccum.avgDeflectionDeg += bm[0].avgDeflectionDeg;
    barrierAccum.deflectionRatePct+= bm[0].deflectionRatePct;
    barrierAccum.peakVorticity    += bm[0].peakVorticity;
    barrierAccum.count++;
  }

  requestAnimationFrame(frame);
}

  requestAnimationFrame(frame);

requestAnimationFrame(frame);

// === Boot ===
window.addEventListener("load", () => {
  resetLogs ();
  initParticles();
  if (typeof makeBarrier === "function" && typeof barrierCycle !== "undefined") {
    barriers = [ makeBarrier(barrierCycle[0]) ];
    if (bTypeSel) bTypeSel.value = barrierCycle[0];
  }
  requestAnimationFrame(frame);

  const btnStart = document.getElementById("btnStart");
  const btnStop  = document.getElementById("btnStop");
  const btnExport= document.getElementById("btnExportCSV");

  if(btnStart) btnStart.addEventListener("click", () => {
    startTrial();
    btnStart.disabled = true;
    btnStop.disabled  = false;
  });

  if(btnStop) btnStop.addEventListener("click", () => {
    stopTrial();
    btnStart.disabled = false;
    btnStop.disabled  = true;
  });

  if(btnExport) btnExport.addEventListener("click", () => {
    exportCSV();
  });

});
