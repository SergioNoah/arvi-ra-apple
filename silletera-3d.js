import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const characters = {
  silletera: { name: 'Silletera', file: 'silletera.glb' },
  sietecueros: { name: 'Amarrabollo', file: 'amarrabollo.glb' },
  barranquero: { name: 'Barranquero', file: 'barranquero.glb', distance: 2.16 },
  aguapanela: { name: 'Aguapanela', file: 'aguapanela.glb?v=walk1' },
  olinguito: { name: 'Olinguito', file: 'olinguito.glb?v=4', distance: 2.16 }
};
const sources = new Map();
function loadModel(file) {
  if (!sources.has(file)) {
    sources.set(file, new GLTFLoader().loadAsync(`assets/models/${file}`).catch(error => {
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
    let follow = 0;
    const root = model.getObjectByName('ROOT');
    if (idle) {
      mixer = new THREE.AnimationMixer(model);
      const rest = mixer.clipAction(idle).setLoop(THREE.LoopRepeat, Infinity).play();
      const clip = gltf.animations.find(a => a.name === 'Caminata');
      if (clip && container.dataset.screen === 's06') {
        const walk = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
        container.addEventListener('arvi:walk', event => {
          event.preventDefault();
          if (walk.isRunning()) return;
          rest.stop();
          lastTime = performance.now();
          walk.reset().play();
        }, {signal});
        mixer.addEventListener('finished', event => {
          if (event.action === walk) rest.reset().play();
        });
      }
    }
    let lastTime = performance.now();
    scene.add(model);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x38553e, 2.4));
    const key = new THREE.DirectionalLight(0xfff5e6, 2.7);
    key.position.set(-1, 2, 3);
    scene.add(key);
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.domElement.setAttribute('aria-label', `${name} 3D: arrastra para cambiar el ángulo`);
    renderer.domElement.setAttribute('role', 'img');
    viewport.append(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 25);
    camera.position.set(0, 0.54, distance);
    if (entity === 'aguapanela') camera.position.set(0, 1.22, 1.65);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.5, 0);
    controls.enableDamping = true;
    controls.enablePan = false;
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
      mixer?.update((now - lastTime) / 1000);
      // Follow part of the forward movement while preserving the user's orbit.
      if (root && mixer) {
        const next = 0.78 * root.position.z;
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
