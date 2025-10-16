// UMD版: window.THREE / window.CANNON を使用
(function(){
  if(!window.THREE){ alert("THREE not loaded"); return; }
  if(!window.CANNON){ alert("CANNON not loaded"); return; }

  // ★GLBの置き場所が /ts/OMD-GAME/ 直下なら "./" のまま。
  //   もし "assets/" に入れたなら "./assets/" に変更してください。
  const ASSET_PREFIX = "./";

  // ★ここも実ファイル名と一致させてください（大文字小文字も厳密）
  const GLB_LIST = [
    "hair_tools_air_dryer.glb",
    "office_lamp.glb",
    "vase_bottle.glb",
    "victorian_chair.glb",
    "women_stone_bust.glb"
  ];

  // ---------- UI: 簡易デバッグ表示 ----------
  const logBox = document.createElement("div");
  logBox.style.cssText = "position:fixed;right:12px;top:12px;z-index:10;width:38vw;max-width:520px;max-height:42vh;overflow:auto;font:12px/1.35 ui-monospace,monospace;color:#e6f0ff;background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.16);border-radius:10px;padding:8px 10px;white-space:pre-wrap;backdrop-filter:blur(6px)";
  logBox.textContent = "LOG:\n";
  document.body.appendChild(logBox);
  const log = (...a)=>{ logBox.textContent += a.join(" ") + "\n"; logBox.scrollTop = logBox.scrollHeight; console.log(...a); };

  // ---------- Three.js ----------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0c0d10);
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth/window.innerHeight, 0.1, 200);
  camera.position.set(4,4,9);
  const renderer = new THREE.WebGLRenderer({antialias:true});
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  document.body.appendChild(renderer.domElement);

  // Controls（OrbitControlsがあれば使用、無ければフォールバック）
  if(THREE.OrbitControls){
    new THREE.OrbitControls(camera, renderer.domElement);
  }else{
    log("OrbitControls missing → fallback control");
    const target = new THREE.Vector3(0,0,0);
    let isDown=false, lx=0, ly=0;
    const sph = new THREE.Spherical();
    function move(dx=0, dy=0, zoom=1){
      const off = camera.position.clone().sub(target);
      sph.setFromVector3(off);
      sph.theta -= dx*0.005; sph.phi -= dy*0.005;
      sph.phi = Math.max(0.05, Math.min(Math.PI-0.05, sph.phi));
      sph.radius = Math.max(1.5, Math.min(50, sph.radius*zoom));
      off.setFromSpherical(sph);
      camera.position.copy(target.clone().add(off));
      camera.lookAt(target);
    }
    renderer.domElement.addEventListener("mousedown", e=>{isDown=true; lx=e.clientX; ly=e.clientY;});
    window.addEventListener("mouseup", ()=>{isDown=false;});
    window.addEventListener("mousemove", e=>{ if(!isDown) return; move(e.clientX-lx, e.clientY-ly, 1); lx=e.clientX; ly=e.clientY; });
    renderer.domElement.addEventListener("wheel", e=>{ e.preventDefault(); move(0,0, Math.exp(e.deltaY*0.001)); }, {passive:false});
    move();
  }

  scene.add(new THREE.HemisphereLight(0xffffff,0x222233,0.9));
  const dir = new THREE.DirectionalLight(0xffffff,1.0);
  dir.position.set(5,8,3); dir.castShadow = true; scene.add(dir);

  const ground = new THREE.Mesh(
    new THREE.BoxGeometry(14,0.4,14),
    new THREE.MeshStandardMaterial({color:0x3f4147, roughness:.9, metalness:.05})
  );
  ground.position.y = -0.2; ground.receiveShadow = true; scene.add(ground);

  // ---------- cannon.js ----------
  const world = new CANNON.World();
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.gravity.set(0,-9.82,0);
  world.allowSleep = true;

  const groundBody = new CANNON.Body({
    mass: 0,
    shape: new CANNON.Box(new CANNON.Vec3(7,0.2,7)),
    material: new CANNON.Material({friction:0.8, restitution:0.0})
  });
  groundBody.position.set(0,-0.2,0);
  world.addBody(groundBody);

  // ---------- GLTF Loader ----------
  if(!THREE.GLTFLoader){
    log("ERROR: THREE.GLTFLoader is undefined（GLTFLoader.jsの読み込み順/パスを再確認）");
    return;
  }
  const loader = new THREE.GLTFLoader();

  // 事前フェッチでHTTPとMIMEをチェック（200でもtypeがtext/htmlならNG）
  for(const name of GLB_LIST){
    const url = ASSET_PREFIX + name + "?_t=" + Date.now();
    try{
      const r = await fetch(url, {method:"GET"});
      log("[FETCH]", name, "status:", r.status, "| type:", r.headers.get("content-type"));
    }catch(e){ log("[FETCH-ERROR]", name, e.toString()); }
  }

  // ロード & カタログ化
  const catalog = []; // { template, shape }
  const thumbs = new THREE.Group(); scene.add(thumbs);
  let firstSpawned = false;

  function buildTrimeshFrom(root){
    root.updateMatrixWorld(true);
    const geoms = [];
    root.traverse(o=>{
      if(o.isMesh && o.geometry){
        const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        g.applyMatrix4(o.matrixWorld);
        geoms.push(g);
      }
    });
    if(geoms.length===0){
      return new CANNON.Box(new CANNON.Vec3(0.5,0.5,0.5));
    }
    // BufferGeometryUtils(UMD)
    if(!THREE.BufferGeometryUtils || !THREE.BufferGeometryUtils.mergeBufferGeometries){
      log("ERROR: BufferGeometryUtils missing（パス/順序を確認）");
      return new CANNON.Box(new CANNON.Vec3(0.5,0.5,0.5));
    }
    const merged = THREE.BufferGeometryUtils.mergeBufferGeometries(geoms, false);
    merged.computeVertexNormals();
    const pos = merged.attributes.position.array;
    const vertices = new Float32Array(pos);
    const indices = new (vertices.length/3 > 65535 ? Uint32Array : Uint16Array)(vertices.length/3);
    for(let i=0;i<indices.length;i++) indices[i]=i;
    return new CANNON.Trimesh(vertices, indices);
  }

  for (let i=0; i<GLB_LIST.length; i++){
    const name = GLB_LIST[i];
    const url  = ASSET_PREFIX + name;
    loader.load(url, (glb)=>{
      log("[GLTF] loaded", name);
      const template = glb.scene || (glb.scenes && glb.scenes[0]);
      template.traverse(o=>{
        if(o.isMesh){
          o.castShadow = true; o.receiveShadow = true;
          if(o.material){ o.material.metalness ??= 0.1; o.material.roughness ??= 0.85; }
        }
      });
      const shape = buildTrimeshFrom(template.clone(true));
      catalog[i] = { template, shape };

      // サムネを左奥に並べる（視覚的にロード確認）
      const t = template.clone(true);
      t.position.set(-5 + i*2.5, 0.2, -5.5);
      thumbs.add(t);

      // ★初回ロード成功時に自動スポーン（ここが重要！）
      if(!firstSpawned){
        firstSpawned = true;
        selected = i;
        spawn(i);
        log("[SPAWN auto]", name);
      }
    }, undefined, (err)=>{
      log("[GLTF-ERROR]", name, String(err));
    });
  }

  // ---------- ゲーム本体 ----------
  const objects = []; // {mesh, body}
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
      material: new CANNON.Material({friction:0.6, restitution:0.05})
    });
    body.position.set(mesh.position.x, mesh.position.y, mesh.position.z);
    world.addBody(body);

    objects.push({mesh, body});
  }

  function resetAll(){
    for(const o of objects){ scene.remove(o.mesh); world.removeBody(o.body); }
    objects.length = 0; spawnX=0; spawnYaw=0;
    if(catalog[selected]){ spawn(selected); }
    log("[RESET]");
  }

  window.addEventListener("keydown", (e)=>{
    const k = e.key.toLowerCase();
    if(k>='1' && k<='5'){ selected = Math.min(GLB_LIST.length-1, Math.max(0, parseInt(k)-1)); spawnX=0; spawnYaw=0; spawn(selected); }
    if(k===' '){ spawn(selected); }
    if(k==='r'){ resetAll(); }
    if(k==='['){ spawnYaw -= 0.08; }
    if(k===']'){ spawnYaw += 0.08; }
    if(k==='arrowleft'){ spawnX -= 0.15; }
    if(k==='arrowright'){ spawnX += 0.15; }
    if(k==='d'){ logBox.style.display = (logBox.style.display==='none' ? 'block' : 'none'); }
  });

  // ---------- スコア/HUD ----------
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
      const box = new THREE.Box3().setFromObject(o.mesh);
      minX = Math.min(minX, box.min.x); minY = Math.min(minY, box.min.y); minZ = Math.min(minZ, box.min.z);
      maxX = Math.max(maxX, box.max.x); maxY = Math.max(maxY, box.max.y); maxZ = Math.max(maxZ, box.max.z);
      vSum += o.body.velocity.length(); n++;

      const up = new CANNON.Vec3(0,1,0);
      const localUp = new CANNON.Vec3(0,1,0);
      const worldUp = o.body.quaternion.vmult(localUp);
      const dot = Math.max(-1, Math.min(1, (worldUp.x*up.x+worldUp.y*up.y+worldUp.z*up.z) / (worldUp.length() * up.length())));
      const angle = Math.acos(dot);
      const angErr = Math.min(angle, Math.abs(Math.PI - angle));
      tiltSum += angErr;
    }

    if(n===0){ return {phiScore:0, verticalScore:0, stabilityScore:0, heightScore:0, total:0}; }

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
    const t = clamp(scores.total), p = clamp(scores.phiScore), v = clamp(scores.verticalScore),
          s = clamp(scores.stabilityScore), h = clamp(scores.heightScore);
    const prev = parseFloat(hud.total.textContent) || 0;
    hud.total.textContent = t.toFixed(1);
    hud.phi.textContent   = p.toFixed(0);
    hud.vert.textContent  = v.toFixed(0);
    hud.stab.textContent  = s.toFixed(0);
    hud.h.textContent     = h.toFixed(0);
    if(t > prev){ hud.root.classList.remove('flash'); void hud.root.offsetWidth; hud.root.classList.add('flash'); }
  }

  // ---------- ループ ----------
  function loop(){
    requestAnimationFrame(loop);
    world.step(1/60);
    for(const o of objects){
      o.mesh.position.copy(o.body.position);
      const q = o.body.quaternion; o.mesh.quaternion.set(q.x,q.y,q.z,q.w);
    }
    updateHUD(computeScores());
    renderer.render(scene, camera);
  }
  loop();

  window.addEventListener("resize", ()=>{
    camera.aspect = window.innerWidth/window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
})();
