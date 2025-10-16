import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as BufferGeometryUtils from "three/addons/utils/BufferGeometryUtils.js";
import * as CANNON from "cannon-es";

const logEl = document.getElementById('log');
function log(...args){
  console.log(...args);
  const line = args.map(a=> typeof a==='string'? a : JSON.stringify(a)).join(' ');
  logEl.textContent += line + "\n";
  logEl.scrollTop = logEl.scrollHeight;
}

// ---- GLB LIST ----
const GLB_LIST = [
  "hair_tools_air_dryer.glb",
  "office_lamp.glb",
  "vase_bottle.glb",
  "victorian_chair.glb",
  "women_stone_bust.glb"
];
log("GLB_LIST:", GLB_LIST.join(", "));

// ---- Preflight check (fetch) ----
for (const url of GLB_LIST){
  try{
    const res = await fetch(url, { method: 'GET' });
    log("[FETCH]", url, res.status, res.statusText, "| type:", res.headers.get('content-type'));
    if(!res.ok){ log("  -> Fetch not OK; the model may not load."); }
  }catch(e){
    log("[FETCH-ERROR]", url, String(e));
  }
}

// ---- LoadingManager (three) ----
const manager = new THREE.LoadingManager();
manager.onStart = (url, i, total)=> log("[LM] start", url, `(${i+1}/${total})`);
manager.onLoad  = ()=> log("[LM] all loaded");
manager.onProgress = (url, i, total)=> log("[LM] progress", url, `(${i+1}/${total})`);
manager.onError = (url)=> log("[LM-ERROR]", url);

const loader = new GLTFLoader(manager);

// ---- Three.js ----
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0c0d10);
const camera = new THREE.PerspectiveCamera(60, innerWidth/innerHeight, 0.1, 200);
camera.position.set(4,4,9);
const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
new OrbitControls(camera, renderer.domElement);

scene.add(new THREE.HemisphereLight(0xffffff,0x222233,0.9));
const dir = new THREE.DirectionalLight(0xffffff,1.0);
dir.position.set(5,8,3); dir.castShadow = true; scene.add(dir);

const gndGeo = new THREE.BoxGeometry(14,0.4,14);
const gndMat = new THREE.MeshStandardMaterial({color:0x3f4147, roughness:.9, metalness:.05});
const gndMesh = new THREE.Mesh(gndGeo,gndMat);
gndMesh.position.y=-0.2; gndMesh.receiveShadow = true; scene.add(gndMesh);

// ---- cannon-es ----
const world = new CANNON.World({gravity:new CANNON.Vec3(0,-9.82,0)});
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = true;
const groundBody = new CANNON.Body({
  type:CANNON.Body.STATIC,
  shape:new CANNON.Box(new CANNON.Vec3(7,0.2,7)),
  material:new CANNON.Material({friction:0.8,restitution:0.0})
});
groundBody.position.set(0,-0.2,0); world.addBody(groundBody);

// ---- Load assets ----
const catalog = []; // {template, shape}
const thumbs = new THREE.Group(); scene.add(thumbs);

for (let i=0;i<GLB_LIST.length;i++){
  const url = GLB_LIST[i];
  try{
    log("[GLTF] loading", url);
    const glb = await loader.loadAsync(url);
    log("[GLTF] loaded", url);
    const template = glb.scene;
    template.traverse(o=>{ if(o.isMesh){ o.castShadow = true; o.receiveShadow = true; o.material.metalness ??= 0.1; o.material.roughness ??= 0.85; }});
    const shape = buildTrimeshFromRoot(template);
    catalog[i] = {template, shape};
    const t = template.clone(true);
    t.position.set(-5 + i*2.5, 0.2, -5.5);
    thumbs.add(t);
  }catch(e){
    log("[GLTF-ERROR]", url, String(e));
  }
}

function buildTrimeshFromRoot(root){
  root.updateWorldMatrix(true,true);
  const geoms = [];
  root.traverse(o=>{
    if(o.isMesh && o.geometry){
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      geoms.push(g);
    }
  });
  if(geoms.length===0){
    log("[COLLIDER] fallback unit box");
    return new CANNON.Box(new CANNON.Vec3(0.5,0.5,0.5));
  }
  const merged = BufferGeometryUtils.mergeGeometries(geoms, false);
  merged.computeVertexNormals();
  const pos = merged.attributes.position.array;
  const vertices = new Float32Array(pos);
  const indices = new (vertices.length/3 > 65535 ? Uint32Array : Uint16Array)(vertices.length/3);
  for(let i=0;i<indices.length;i++) indices[i]=i;
  return new CANNON.Trimesh(vertices, indices);
}

// ---- Spawn / drop ----
const objects = [];
let holder = null;
let selected = 0;
let spawnX = 0;
let spawnYaw = 0;

function spawn(i){
  if(!catalog[i]){ log("[SPAWN] catalog empty at", i); return; }
  const mesh = catalog[i].template.clone(true);
  mesh.position.set(spawnX, 2.0, 0);
  mesh.rotation.set(0, spawnYaw, 0);
  scene.add(mesh);

  const body = new CANNON.Body({
    mass: 1.2,
    shape: catalog[i].shape,
    material:new CANNON.Material({friction:0.6,restitution:0.05}),
    type: CANNON.Body.KINEMATIC
  });
  body.position.set(mesh.position.x, mesh.position.y, mesh.position.z);
  world.addBody(body);

  holder = {mesh, body};
  objects.push(holder);
  log("[SPAWN] i=", i, "objects=", objects.length);
}
function drop(){ if(holder){ holder.body.type = CANNON.Body.DYNAMIC; holder = null; log("[DROP]"); } }
spawn(selected);

// ---- Input ----
addEventListener('keydown', (e)=>{
  const k = e.key.toLowerCase();
  if(k>='1' && k<='5'){
    selected = Math.min(4, Math.max(0, parseInt(k)-1));
    spawnX = 0; spawnYaw = 0; spawn(selected);
  }
  if(k===' '){ drop(); }
  if(k==='r'){ resetAll(); }
  if(k==='['){ spawnYaw -= 0.08; }
  if(k===']'){ spawnYaw += 0.08; }
  if(k==='arrowleft'){ spawnX -= 0.15; }
  if(k==='arrowright'){ spawnX += 0.15; }
});
function resetAll(){
  for(const o of objects){ scene.remove(o.mesh); world.removeBody(o.body); }
  objects.length = 0; holder=null; spawnX=0; spawnYaw=0; spawn(selected);
  log("[RESET]");
}

// Gamepad
function gamepad(){
  const gp = navigator.getGamepads?.()[0];
  if(!gp) return;
  const axX = gp.axes[0]||0; spawnX += axX*0.12;
  const L2 = gp.buttons[6]?.value??0, R2 = gp.buttons[7]?.value??0;
  spawnYaw += (R2-L2)*0.04;
  if(gp.buttons[0]?.pressed) drop(); // ✕
}

// ---- Scoring ----
const PHI = (1 + Math.sqrt(5)) / 2;
const hud = {
  total: document.getElementById('hudTotal'),
  phi:   document.getElementById('hudPhi'),
  vert:  document.getElementById('hudVert'),
  stab:  document.getElementById('hudStab'),
  h:     document.getElementById('hudH'),
  root:  document.getElementById('hud')
};

function computeScores(){
  let minX= 1e9, minY= 1e9, minZ= 1e9;
  let maxX=-1e9, maxY=-1e9, maxZ=-1e9;
  let vSum = 0, n=0, tiltSum = 0;

  for(const o of objects){
    if(o.body.type !== CANNON.Body.DYNAMIC) continue;
    o.mesh.updateWorldMatrix(true,true);
    const box = new THREE.Box3().setFromObject(o.mesh);
    minX = Math.min(minX, box.min.x); minY = Math.min(minY, box.min.y); minZ = Math.min(minZ, box.min.z);
    maxX = Math.max(maxX, box.max.x); maxY = Math.max(maxY, box.max.y); maxZ = Math.max(maxZ, box.max.z);
    vSum += o.body.velocity.length(); n++;

    const up = new CANNON.Vec3(0,1,0);
    const localUp = new CANNON.Vec3(0,1,0);
    const q = o.body.quaternion;
    const worldUp = q.vmult(localUp);
    const dot = Math.max(-1, Math.min(1, worldUp.dot(up) / (worldUp.length() * up.length())));
    const angle = Math.acos(dot);
    const angErr = Math.min(angle, Math.abs(Math.PI - angle));
    tiltSum += angErr;
  }

  if(n===0){
    return {phiScore:0, verticalScore:0, stabilityScore:0, heightScore:0, total:0};
  }

  const width = Math.max(0.001, maxX - minX);
  const height = Math.max(0.001, maxY - minY);
  const ratio = height / width;
  const phiErr = Math.abs(ratio - PHI);
  const phiScore = Math.max(0, 100 - phiErr*100);

  const angErrAvg = tiltSum / n;
  const verticalScore = Math.max(0, 100 - (angErrAvg * 120));

  const vAvg = vSum / n;
  const stabilityScore = Math.max(0, 100 - vAvg*400);

  const heightScore = Math.min(100, height * 12);

  const total = (phiScore*0.35) + (verticalScore*0.25) + (stabilityScore*0.25) + (heightScore*0.15);
  return {phiScore, verticalScore, stabilityScore, heightScore, total};
}

function updateHUD(scores){
  const clamp = v => Math.max(0, Math.min(100, v));
  const t = clamp(scores.total);
  const p = clamp(scores.phiScore);
  const v = clamp(scores.verticalScore);
  const s = clamp(scores.stabilityScore);
  const h = clamp(scores.heightScore);

  const prev = parseFloat(hud.total.textContent) || 0;
  hud.total.textContent = t.toFixed(1);
  hud.phi.textContent   = p.toFixed(0);
  hud.vert.textContent  = v.toFixed(0);
  hud.stab.textContent  = s.toFixed(0);
  hud.h.textContent     = h.toFixed(0);

  if(t > prev){ hud.root.classList.remove('flash'); void hud.root.offsetWidth; hud.root.classList.add('flash'); }
}

// ---- Loop ----
function animate(){
  requestAnimationFrame(animate);
  if(holder){
    holder.body.velocity.set(0,0,0);
    holder.body.angularVelocity.set(0,0,0);
    holder.body.position.x = spawnX;
    const q = new CANNON.Quaternion(); q.setFromEuler(0,spawnYaw,0);
    holder.body.quaternion.copy(q);
  }
  world.fixedStep();
  for(const o of objects){
    o.mesh.position.copy(o.body.position);
    o.mesh.quaternion.copy(o.body.quaternion);
  }
  updateHUD(computeScores());
  renderer.render(scene,camera);
}
animate();

addEventListener('resize', ()=>{
  camera.aspect = innerWidth/innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
