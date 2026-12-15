import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const characters = {
  silletera: { name: 'Silletera', file: 'silletera.glb?v=ofrenda1' },
  sietecueros: { name: 'Amarrabollo', file: 'amarrabollo.glb?v=brote1' },
  barranquero: { name: 'Barranquero', file: 'barranquero.glb?v=flight1', distance: 2.32 },
  aguapanela: { name: 'Aguapanela', file: 'aguapanela.glb?v=walk1' },
  olinguito: { name: 'Olinguito', file: 'olinguito.glb?v=vuelta2', distance: 2.16 }
};
// Orthographic silhouettes baked in model space. One transparent quad, no shadow pass.
function contactShadow(parent,entity,floor,signal) {
  const oli=entity==='olinguito';
  const flower=entity==='sietecueros';
  const animated=flower || oli || entity==='aguapanela';
  const name=entity==='sietecueros'?'amarrabollo':entity;
  const texture=new THREE.TextureLoader().load('assets/shadows/'+name+'.png?v=3',()=>{
    if(!signal.aborted) plane.visible=true;
  });
  texture.generateMipmaps=false;
  texture.minFilter=THREE.LinearFilter;
  texture.format=THREE.RedFormat;
  const frames=new THREE.Vector3();
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{mask:{value:texture},frames:{value:frames}},
    defines:animated?{ATLAS:1}:{},
    vertexShader:`
      varying vec2 vUv;
      void main(){
        vUv=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform sampler2D mask;
      uniform vec3 frames;
      varying vec2 vUv;
      float sampleMask(float index){
        #ifdef ATLAS
          vec2 cell=vec2(mod(index,16.),15.-floor(index/16.));
          return texture2D(mask,(cell+clamp(vUv,0.004,0.996))/16.).r;
        #else
          return texture2D(mask,vUv).r;
        #endif
      }
      void main(){
        float a=sampleMask(frames.x);
        #ifdef ATLAS
          a=mix(a,sampleMask(frames.y),frames.z);
        #endif
        gl_FragColor=vec4(0.,0.,0.,0.30*a);
      }`
  });
  const size=flower?2.6:oli?2.8:animated?2.4:2.1;
  const plane=new THREE.Mesh(new THREE.PlaneGeometry(size,size),material);
  plane.visible=false;
  plane.rotation.x=-Math.PI/2;
  plane.position.set(0,floor+0.001,animated&&!oli&&!flower?0.4:0);
  plane.renderOrder=-1;
  parent.add(plane);
  signal.addEventListener('abort',()=>{
    plane.removeFromParent();
    plane.geometry.dispose();
    material.dispose();
    texture.dispose();
  },{once:true});
  if(!animated) return;
  return (idle,walk)=>{
    const stepping=walk?.isRunning();
    const first=oli?80:72, start=stepping?first:0, count=stepping?(flower?144:oli?160:180):first;
    const cursor=((stepping?walk:idle)?.time||0)*(flower?6:oli?8:12);
    const i=Math.floor(cursor)%count;
    frames.set(start+i,start+(i+1)%count,cursor%1);
  };
}
const sizes = new Map();
function pinch(target, entity, signal, apply, enabled=()=>true) {
  const touches=new Map();
  let start=0, initial=1;
  const size=()=>sizes.get(entity) ?? (entity==='aguapanela'?0.68:1);
  const distance=()=>{
    const [a,b]=touches.values();
    return Math.hypot(a.x-b.x,a.y-b.y);
  };
  apply(size());
  const opts={signal,capture:true};
  target.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='touch'||!enabled()||e.target.closest('button'))return;
    touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(touches.size===2){start=distance();initial=size();}
  },opts);
  target.addEventListener('pointermove',e=>{
    if(!touches.has(e.pointerId))return;
    touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(touches.size!==2||!start||!enabled())return;
    const value=THREE.MathUtils.clamp(initial*distance()/start,0.15,3);
    sizes.set(entity,value);
    apply(value);
  },opts);
  const end=e=>{touches.delete(e.pointerId);start=0;};
  for(const event of ['pointerup','pointercancel'])target.addEventListener(event,end,opts);
  window.addEventListener('resize',()=>{touches.clear();start=0;},opts);
}
// The two bird meshes use different skeletons but share the same perch.
function birdVisibility(model,entity) {
  if(entity!=='barranquero') return;
  const idle=model.getObjectByName('IdleBird'), flight=model.getObjectByName('AleteoBird');
  return action=>{
    flight.visible=!!action?.isRunning();
    idle.visible=!flight.visible;
  };
}
function advanceAnimation(mixer,rest,walk,delta) {
  if (!mixer) return;
  const playing=walk?.isRunning();
  mixer.update(delta);
  // LoopOnce restores the bind pose before a newly started action is sampled.
  // Evaluate Idle before rendering this same frame, outside the mixer callback.
  if (playing && !walk.isRunning()) {
    walk.stop();
    rest.reset().play();
    mixer.update(0);
  }
}

// Warm studio lighting. AO is baked offline in GLTFLoader traversal order.
const strengths={silletera:.35,amarrabollo:.55,aguapanela:.45,barranquero:.45,olinguito:.50};
const studioVertex = 'attribute float arviAO; varying float occlusion; varying vec2 texCoord;\n' +
  THREE.ShaderLib.standard.vertexShader.replace('#include <uv_vertex>',
    'occlusion=arviAO; texCoord=uv;');
const studioFragment = `
#include <common>
#include <color_pars_fragment>
varying vec3 vViewPosition;
varying vec3 vNormal;
varying float occlusion;
varying vec2 texCoord;
uniform vec3 tint;
uniform sampler2D albedo;
uniform float strength;
uniform float gloss;
void main(){
  vec4 diffuseColor=vec4(tint,1.);
  #ifdef TEXTURED
    diffuseColor*=texture2D(albedo,texCoord);
  #endif
  #include <color_fragment>
  vec3 n=normalize(vNormal),v=normalize(vViewPosition);
  vec3 l=normalize(vec3(-.68,.85,.68));
  float key=smoothstep(-.35,1.,dot(n,l));
  float fill=clamp(dot(n,vec3(.85,.3,.4)),0.,1.);
  float edge=1.-clamp(dot(n,v),0.,1.);
  float rim=edge*edge*max(0.,dot(n,normalize(vec3(.8,.65,-.55))));
  vec3 light=vec3(.34,.35,.43)+n.y*.105+fill*.13+key*vec3(.83,.69,.53);
  float spec=pow(max(0.,dot(n,normalize(v+l))),gloss>.2?55.:12.);
  vec3 base=sRGBTransferOETF(diffuseColor).rgb;
  vec3 lit=base*light+spec*gloss+rim*vec3(.55,.37,.18);
  gl_FragColor=sRGBTransferEOTF(vec4(lit*(1.-strength*occlusion),1.));
  #include <colorspace_fragment>
}`;
function studio(gltf,name,bytes){
  const parts=[];
  gltf.scene.traverse(o=>{if(o.isMesh)parts.push(o)});
  const count=parts.reduce((sum,o)=>sum+o.geometry.attributes.position.count,0);
  if(bytes?.length!==count){
    console.warn('AO no disponible para',name);
    bytes=new Uint8Array(count);
  }
  let offset=0;
  const materials=new Map();
  for(const o of parts){
    const end=offset+o.geometry.attributes.position.count;
    o.geometry.setAttribute('arviAO',new THREE.BufferAttribute(bytes.subarray(offset,end),1,true));
    offset=end;
    const m=o.material;
    if(!materials.has(m)){
      const gloss=/Eyes/.test(m.name)?.45:m.name==='M_Body'?.095:
        /Branch|M_Trunk|Fur/.test(m.name)?.015:/M_Barranquero|Amarrabollo/.test(m.name)?.055:.035;
      materials.set(m,new THREE.ShaderMaterial({
        name:m.name,side:m.side,vertexColors:m.name==='Silletera_Flor',
        defines:m.map?{TEXTURED:1}:{},toneMapped:false,
        uniforms:{tint:{value:m.color},albedo:{value:m.map},strength:{value:strengths[name]},gloss:{value:gloss}},
        vertexShader:studioVertex,fragmentShader:studioFragment
      }));
    }
    o.material=materials.get(m);
  }
  return gltf;
}
const sources = new Map();
function loadModel(file) {
  if (!sources.has(file)) {
    const name=file.split('.')[0];
    const ao=fetch(`assets/ao/${name}.bin?v=1`).then(async response=>
      response.ok ? new Uint8Array(await response.arrayBuffer()) : null).catch(()=>null);
    sources.set(file, Promise.all([new GLTFLoader().loadAsync(`assets/models/${file}`),ao])
      .then(([gltf,bytes])=>studio(gltf,name,bytes)).catch(error => {
      sources.delete(file);
      throw error;
    }));
  }
  return sources.get(file);
}

export async function mountCharacter(container, signal, entity) {
  const { name, file, distance = 1.9 } = characters[entity];
  const viewport = document.createElement('div');
  viewport.className = 'model-viewport';
  const notice = document.createElement('p');
  notice.className = 'model-notice';
  notice.setAttribute('role', 'status');
  notice.textContent = `Cargando ${name}…`;
  viewport.append(notice);
  container.append(viewport);
  let renderer, controls, frame, resize, mixer;
  const dispose = () => {
    cancelAnimationFrame(frame);
    mixer?.stopAllAction();
    resize?.disconnect();
    controls?.dispose();
    renderer?.dispose();
    renderer?.forceContextLoss();
    viewport.remove();
  };
  signal.addEventListener('abort', dispose, { once: true });
  try {
    const gltf = await loadModel(file);
    if (signal.aborted) return;
    const scene = new THREE.Scene();
    // Only one viewport is mounted at a time. Keep the skin bound to its original bones.
    const model = gltf.animations.length ? gltf.scene : gltf.scene.clone(true);
    const idle = gltf.animations.find(clip => clip.name === 'Idle');
    let follow = 0, rest, walk;
    const root = model.getObjectByName('ROOT');
    if (idle) {
      mixer = new THREE.AnimationMixer(model);
      rest = mixer.clipAction(idle).setLoop(THREE.LoopRepeat, Infinity).play();
      const clip = gltf.animations.find(a => a.name === (entity==='silletera'?'Ofrenda':entity==='sietecueros'?'Floracion':entity==='olinguito'?'Vuelta':entity==='barranquero'?'Aleteo':'Caminata'));
      if (clip && ['s06','s11','s16','s21','s26'].includes(container.dataset.screen)) {
        walk = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
        container.addEventListener('arvi:walk', event => {
          event.preventDefault();
          if (walk.isRunning()) return;
          if(entity==='silletera') rest.fadeOut(.2); else rest.stop();
          lastTime = performance.now();
          walk.reset().play(); if(entity==='silletera') walk.fadeIn(.2);
        }, {signal});
      }
    }
    let lastTime = performance.now();
    const pivot=new THREE.Group();
    pivot.position.y=0.5;
    const offset=new THREE.Group();
    offset.position.y=-0.5;
    offset.add(model);
    const floor={aguapanela:0.3358,barranquero:0.1209,olinguito:0}[entity]??0;
    const showBird=birdVisibility(model,entity);
    const syncShadow=contactShadow(offset,entity,floor,signal);
    pivot.add(offset);
    scene.add(pivot);
    pinch(viewport,entity,signal,value=>pivot.scale.setScalar(value));
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.domElement.setAttribute('aria-label', `${name} 3D: arrastra para cambiar el ángulo`);
    renderer.domElement.setAttribute('role', 'img');
    viewport.append(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 25);
    camera.position.set(0, 0.78, distance);
    if (entity === 'aguapanela') camera.position.set(0, 1.22, 1.65);
    if (entity==='sietecueros') camera.position.set(0,1.08,2.22);
    if (entity==='olinguito') camera.position.set(0,1.52,2.23);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, entity==='barranquero'?0.58:entity==='olinguito'?0.31:0.5, 0);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.touches.TWO = null;
    controls.minDistance = 0.65;
    controls.maxDistance = 3;
    controls.minPolarAngle = 0.15;
    controls.maxPolarAngle = Math.PI * 0.9;
    controls.update();
    const fit = () => {
      const width = viewport.clientWidth, height = viewport.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(19*Math.PI/180)/Math.min(1,camera.aspect)));
      camera.updateProjectionMatrix();
    };
    resize = new ResizeObserver(fit);
    resize.observe(viewport);
    fit();
    notice.textContent = 'Vista previa 3D · Arrastra para cambiar el ángulo';
    const animate = () => {
      if (signal.aborted) return;
      controls.update();
      const now = performance.now();
      advanceAnimation(mixer,rest,walk,(now - lastTime) / 1000);
      showBird?.(walk);
      syncShadow?.(rest,walk);
      // Follow part of the forward movement while preserving the user's orbit.
      if (entity==='aguapanela' && root && mixer) {
        const next = 0.78 * root.position.z * pivot.scale.x;
        camera.position.z += next - follow;
        controls.target.z += next - follow;
        follow = next;
      }
      lastTime = now;
      renderer.render(scene, camera);
      frame = requestAnimationFrame(animate);
    };
    animate();
  } catch {
    if (!signal.aborted) notice.textContent = 'No se pudo abrir el modelo 3D. Revisa que el preview esté activo.';
  }
}

// The XR layer owns the camera. Keep its reference space across place/view/info.
export async function startSurface(app, entity, onEnd) {
  const session = await navigator.xr.requestSession('immersive-ar', {
    requiredFeatures:['hit-test','dom-overlay'], optionalFeatures:['anchors'],
    domOverlay:{root:document.body}
  });
  let renderer, source, anchor, pending, hit, mode='place', closed=false, mixer, walk, rest;
  const stage=new THREE.Group(), scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera();
  const tip=document.createElement('p');
  tip.className='surface-tip';
  const life=new AbortController();
  let started=false;
  function release() {
    if (closed) return;
    closed=true;
    life.abort();
    pending?.(false);
    renderer?.setAnimationLoop(null);
    try { source?.cancel(); } catch {}
    try { anchor?.delete(); } catch {}
    renderer?.dispose();
    mixer?.stopAllAction();
    tip.remove();
    document.documentElement.classList.remove('surface-ar');
    if (started) onEnd();
  }
  session.addEventListener('end',release,{once:true});
  try {
    renderer=new THREE.WebGLRenderer({alpha:true,antialias:true});
    renderer.setClearColor(0x000000,0);
    document.documentElement.classList.add('surface-ar');
    tip.textContent='Activando cámara…';
    document.body.append(tip);
    renderer.xr.enabled=true;
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);
    const viewer=await session.requestReferenceSpace('viewer');
    source=await session.requestHitTestSource({space:viewer,entityTypes:['plane']});
    if (!source || closed) throw Error('Sin detección de planos');
    const space=renderer.xr.getReferenceSpace();
    const gltf=await loadModel(characters[entity].file);
    if (closed) throw Error('Sesión finalizada');
    const model=gltf.scene;
    model.updateMatrixWorld(true);
    model.traverse(node=>node.skeleton?.update());
    const bounds=new THREE.Box3().setFromObject(model,true);
    const base=new THREE.Group();
    base.position.y=-bounds.min.y;
    base.add(model);
    stage.add(base);
    const showBird=birdVisibility(model,entity);
    const syncShadow=contactShadow(stage,entity,0,life.signal);
    pinch(document.body,entity,life.signal,value=>stage.scale.setScalar(0.35*value),()=>mode!=='info');
    stage.visible=false;
    scene.add(stage);
    const idle=gltf.animations.find(a=>a.name==='Idle');
    const clip=gltf.animations.find(a=>a.name===(entity==='silletera'?'Ofrenda':entity==='sietecueros'?'Floracion':entity==='olinguito'?'Vuelta':entity==='barranquero'?'Aleteo':'Caminata'));
    if (idle && clip) {
      mixer=new THREE.AnimationMixer(model);
      rest=mixer.clipAction(idle).play();
      walk=mixer.clipAction(clip).setLoop(THREE.LoopOnce,1);
      app.addEventListener('arvi:walk',e=>{
        if(mode!=='view') return;
        e.preventDefault();
        if(!walk.isRunning()){if(entity==='silletera') rest.fadeOut(.2); else rest.stop();walk.reset().play(); if(entity==='silletera') walk.fadeIn(.2);}
      },{signal:life.signal});
    }
    const up=new THREE.Vector3(0,1,0), normal=new THREE.Vector3(), q=new THREE.Quaternion();
    let last=0, fixed=false, placement=0;
    function hint(t){if(tip.textContent!==t)tip.textContent=t;tip.hidden=!t;}
    renderer.setAnimationLoop((time,frame)=>{
      if(!frame || closed) return;
      const viewerPose=frame.getViewerPose(space);
      stage.visible=false;
      hit=null;
      if(!viewerPose) hint('Mueve el dispositivo lentamente para recuperar la posición');
      else if(mode==='place' && !fixed){
        for(const result of frame.getHitTestResults(source)){
          const pose=result.getPose(space);
          if(!pose) continue;
          const {position,orientation}=pose.transform;
          normal.copy(up).applyQuaternion(q.copy(orientation));
          const eye=viewerPose.transform.position;
          if(normal.y<0.97 || position.y>=eye.y) continue;
          stage.position.copy(position);
          stage.rotation.y=Math.atan2(eye.x-position.x,eye.z-position.z);
          hit=result;
          stage.visible=true;
          break;
        }
        hint(hit?'Pulsa Ubicar aquí para fijar el personaje':'Apunta a una mesa o al piso y mueve el dispositivo lentamente');
      } else if(mode!=='info'){
        const pose=anchor && frame.getPose(anchor.anchorSpace,space);
        if(pose) stage.position.copy(pose.transform.position);
        stage.visible=!anchor || !!pose;
        hint(stage.visible?'':'Buscando el punto de apoyo…');
      } else hint('');
      if(pending){
        const resolve=pending; pending=null;
        if(!hit) resolve(false);
        else {
          fixed=true;
          const ticket=++placement;
          let request;
          try {request=hit.createAnchor?.();} catch {}
          if(request) request.then(a=>{
            if(closed || !fixed || placement!==ticket) a.delete(); else anchor=a;
          }).catch(()=>{}); // The local-space pose remains fixed without optional anchors.
          resolve(true);
        }
      }
      if(last) advanceAnimation(mixer,rest,walk,(time-last)/1000);
      showBird?.(walk);
      syncShadow?.(rest,walk);
      last=time;
      renderer.render(scene,camera);
    });
    started=true;
    return {
      entity,
      get placed(){return fixed;},
      confirm(){return new Promise(resolve=>{pending=resolve;});},
      screen(type){
        mode=type;
        if(type==='place'){
          anchor?.delete();anchor=null;fixed=false;
        }
        if(type!=='view' && walk){walk.stop();rest.reset().play();}
      },
      close(){session.end().catch(()=>{});release();}
    };
  } catch(error) {
    release();
    await session.end().catch(()=>{});
    throw error;
  }
}
