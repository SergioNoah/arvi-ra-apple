(() => {
  'use strict';
  const flow = window.ARVI_FLOW;
  const screens = new Map(flow.screens.map(screen => [screen.id, screen]));
  const app = document.getElementById('app');
  const status = document.getElementById('preview-status');
  let current, statusTimer;
  let version = 0;
  let navigating = false;
  let cameraStream;
  let cameraRequest = 0;
  let modelLife, surface, starting=false;
  async function offerSurface(module,screen,signal){
    if (screen.type!=='place' || !navigator.xr || !await navigator.xr.isSessionSupported('immersive-ar').catch(()=>false) || signal.aborted) return;
    const button=document.createElement('button');
    button.className='surface-start';
    button.textContent='Usar superficie real';
    app.append(button);
    button.onclick=async()=>{
      if(starting || signal.aborted) return;
      starting=true;
      button.disabled=true;
      button.textContent='Activando realidad aumentada…';
      stopCamera();
      modelLife.abort();
      try {
        const active=await module.startSurface(app,screen.entity,()=>{
          if(surface===active){surface=null; navigating=false; show(current.id);}
        });
        if(current!==screen){active.close();return;}
        surface=active;
        button.remove();
      } catch {
        await show(current.id);
        message('No se pudo activar la realidad aumentada. Estás en la vista previa manual.');
      } finally {starting=false;}
    };
  }
  const loaded = new Map();

  const asset = path => 'assets/'+path+'.png?v=fichas20261214';
  function preload(path) {
    if (!path) return Promise.resolve();
    if (!loaded.has(path)) {
      const urls = [asset(path)];
      if (path.startsWith('screens/')) urls.unshift('assets/'+path+'.webp?v=18');
      const pending = new Promise((resolve,reject)=>{
        function attempt() {
          const img = new Image();
          const timer = setTimeout(()=>img.onerror(),15000);
          img.onload = ()=>{ clearTimeout(timer); resolve(img.src); };
          img.onerror = ()=>{
            clearTimeout(timer);
            img.onload = img.onerror = null;
            if (urls.length) return attempt();
            loaded.delete(path);
            reject(new Error('No se pudo cargar la pantalla.'));
          };
          img.src = urls.shift();
        }
        attempt();
      });
      loaded.set(path,pending);
    }
    return loaded.get(path);
  }
  function stopCamera() {
    cameraRequest++;
    cameraStream?.getTracks().forEach(track => track.stop());
    cameraStream = null;
  }

  async function startCamera(video, notice) {
    const request = ++cameraRequest;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera unavailable');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } }, audio: false
      });
      if (request !== cameraRequest || !video.isConnected) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      cameraStream = stream;
      video.srcObject = stream;
      await video.play();
      notice.hidden = true;
    } catch {
      if (request !== cameraRequest) return;
      stopCamera();
      notice.textContent = 'Cámara no disponible. Revisa el permiso de cámara del navegador.';
      notice.hidden = false;
    }
  }
  function message(text) {
    clearTimeout(statusTimer);
    status.textContent = text; status.hidden = false;
    statusTimer = setTimeout(() => { status.hidden = true; }, 4200);
  }
  function rect(element, bounds, width = flow.width, height = flow.height) {
    const [x,y,w,h] = bounds;
    Object.assign(element.style, {left:`${100*x/width}%`,top:`${100*y/height}%`,width:`${100*w/width}%`,height:`${100*h/height}%`});
  }
  function wirePress(button) {
    let pointerId = null, downAt = 0, releaseTimer, key = null;
    const press = () => { clearTimeout(releaseTimer); downAt = performance.now(); button.classList.add('is-pressed'); };
    const release = (immediate = false) => {
      clearTimeout(releaseTimer);
      releaseTimer = setTimeout(() => button.classList.remove('is-pressed'), immediate ? 0 : Math.max(0,90-(performance.now()-downAt)));
    };
    button.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || pointerId !== null) return;
      pointerId = event.pointerId; press();
    });
    const up = event => { if (event.pointerId === pointerId) { pointerId = null; release(event.type === 'pointercancel'); } };
    const reset = () => { pointerId = null; key = null; release(true); };
    for (const name of ['pointerup','pointercancel']) window.addEventListener(name,up,{signal:button.lifecycle.signal});
    window.addEventListener('blur',reset,{signal:button.lifecycle.signal});
    button.addEventListener('blur',reset);
    button.addEventListener('keydown', event => {
      if (event.repeat || ![' ','Enter'].includes(event.key)) return;
      key = event.key; press();
    });
    button.addEventListener('keyup', event => { if (event.key === key) { key = null; release(); } });
  }
  const portraitLayouts = window.ARVI_PORTRAIT;
  function arrange() {
    if (!current) return;
    const wide = app.clientWidth, tall = app.clientHeight;
    const layout = app.classList.contains('portrait') && portraitLayouts[current.type];
    const artwork = app.querySelector('.background');
    let pieces = app.querySelector('.slices');
    if (!layout) {
      pieces?.remove();
      for (const spec of current.buttons) {
        const button = app.querySelector('#'+spec.id);
        rect(button,spec.bounds);
      }
      return;
    }
    if (!pieces) {
      pieces=document.createElement('div');
      pieces.className='slices';
      if (layout.panel) pieces.style.setProperty('--panel',layout.panel+'%');
      layout.parts.forEach(()=>{
        const tile=document.createElement('div');
        tile.style.backgroundImage='url("'+artwork.src+'")';
        pieces.append(tile);
      });
      app.append(pieces);
    }
    layout.parts.forEach(({src,box,cover},index)=>{
      let [x,y,w,h]=src;
      let [cx,cy,bw,bh]=box;
      if(current.type==='menu' && index>=2){
        const card=layout.buttons[index-2].box;
        cy=card[1]+Math.min(9,14.5*wide*224/(277*tall))+2;
      }
      const target=bw*wide/(bh*tall);
      const ratio=w/h;
      if(cover){
        if(ratio>target){x+=(w-h*target)/2;w=h*target;}
        else {y+=(h-w/target)/2;h=w/target;}
      }
      const width=cover?bw:Math.min(bw,bh*tall*ratio/wide);
      const height=cover?bh:Math.min(bh,bw*wide/ratio/tall);
      Object.assign(pieces.children[index].style,{
        left:(cx-width/2)+'%',top:(cy-height/2)+'%',width:width+'%',height:height+'%',
        backgroundSize:(256000/w)+'% '+(160000/h)+'%',
        backgroundPosition:(100*x/(2560-w)||0)+'% '+(100*y/(1600-h)||0)+'%'
      });
    });
    for(const {id,box:[cx,cy,w,h]} of layout.buttons){
      const button=app.querySelector('#'+id);
      if(button) rect(button,[cx-w/2,cy-h/2,w,h],100,100);
    }
  }
  function orient(){
    app.classList.toggle('portrait',innerHeight>innerWidth);
    arrange();
  }
  window.addEventListener('resize',orient);
  new ResizeObserver(arrange).observe(app);
  orient();
  async function activate(spec) {
    if(starting || navigating) return;
    if(surface && spec.action==='place'){
      navigating=true;
      const active=surface;
      const ok=await active.confirm();
      navigating=false;
      if(!ok || active!==surface) return;
    }
    if (current.id === 's06' && spec.media === 'aguapanela-animacion') {
      if (!app.dispatchEvent(new CustomEvent('arvi:walk', {cancelable:true}))) return;
      message('Espera a que cargue Aguapanela y vuelve a pulsar.');
      return;
    }
    app.dispatchEvent(new CustomEvent(`arvi:${spec.action}`,{bubbles:true,detail:{screen:current.id,entity:current.entity,button:spec.id,media:spec.media}}));
    if (spec.action === 'media') { message('Vista previa: este video o animación está pendiente de su archivo.'); return; }
    if (spec.action === 'gallery') { message('Vista previa: falta recibir las fotos 2 y 3 de esta galería.'); return; }
    if (!spec.target || navigating) return;
    navigating = true;
    setTimeout(() => show(spec.target,true),100);
  }
  async function show(id,push = false) {
    const screen = screens.get(id);
    if (!screen) return;
    if (surface && !surface.placed && screen.entity===surface.entity && ['view','info'].includes(screen.type)) {
      const place=flow.screens.find(s=>s.entity===screen.entity && s.type==='place');
      if(place){ history.replaceState({screen:place.id},'','#'+place.id); return show(place.id); }
    }
    const token = ++version;
    app.setAttribute('aria-busy','true');
    try {
      clearTimeout(statusTimer);
      statusTimer = setTimeout(()=>{
        status.textContent='Cargando…';
        status.hidden=false;
      },400);
      const [backgroundUrl] = await Promise.all([preload(screen.overlay || screen.background),...screen.buttons.filter(b=>b.art).map(b=>preload(b.art))]);
      if (token !== version) return;
      for (const old of app.querySelectorAll('button')) old.lifecycle.abort();
      const fragment = document.createDocumentFragment();
      let video, cameraNotice;
      if (screen.overlay) {
        video = document.createElement('video');
        Object.assign(video,{className:'scan-camera',muted:true,playsInline:true,autoplay:true});
        cameraNotice = document.createElement('p');
        cameraNotice.className = 'camera-notice';
        cameraNotice.setAttribute('role','status');
        cameraNotice.textContent = 'Activando cámara…';
        fragment.append(video,cameraNotice);
      }
      if (screen.overlay || screen.background) {
        const background = document.createElement('img');
        Object.assign(background,{className:'background',alt:screen.title,src:backgroundUrl,draggable:false});
        fragment.append(background);
      }
      for (const spec of screen.buttons) {
        const button = document.createElement('button');
        Object.assign(button,{type:'button',id:spec.id,className:`art-button ${spec.animateScale ? 'scale-button' : ''} shape-${spec.shape}`});
        button.setAttribute('aria-label',spec.label);
        button.dataset.target = spec.target; button.dataset.action = spec.action;
        button.lifecycle = new AbortController();
        rect(button,spec.bounds);
        if (spec.art) {
          const image = document.createElement('img');
          Object.assign(image,{src:asset(spec.art),alt:'',draggable:false,className:'button-art'});
          const [x,y,w,h] = spec.visualBounds;
          rect(image,[x-spec.bounds[0],y-spec.bounds[1],w,h],spec.bounds[2],spec.bounds[3]);
          button.append(image);
        }
        wirePress(button);
        button.addEventListener('click',()=>activate(spec));
        fragment.append(button);
      }
      stopCamera();
      modelLife?.abort();
      app.replaceChildren(fragment); current = screen; app.dataset.kind=screen.type; orient();
      if(surface && (surface.entity!==screen.entity || !['place','view','info'].includes(screen.type))){
        const old=surface; surface=null; old.close();
      }
      if(surface) surface.screen(screen.type);
      if (video && !surface) startCamera(video,cameraNotice);
      if (screen.live3d && !surface) {
        modelLife = new AbortController();
        const signal = modelLife.signal;
        import('./silletera-3d.js?v=17').then(module => {
          if (!signal.aborted) module.mountCharacter(app,signal,screen.entity).then(()=>offerSurface(module,screen,signal));
        }).catch(()=>message('No se pudo cargar el visor 3D.'));
      }
      app.dataset.screen = screen.id;
      app.dataset.live3d = screen.live3d ? 'true' : 'false';
      app.setAttribute('aria-label',screen.title); app.setAttribute('aria-busy','false');
      document.title = `Arví RA · ${screen.title}`;
      clearTimeout(statusTimer);
      status.hidden = true;
      if (push) history.pushState({screen:id},'',`#${id}`);
      for (const target of new Set(screen.buttons.map(b=>b.target).filter(Boolean))) preload(screens.get(target).background).catch(()=>{});
    } catch (error) {
      if (token === version) { app.setAttribute('aria-busy','false'); clearTimeout(statusTimer);
        status.textContent='No se pudo cargar la pantalla. ';
        const retry=document.createElement('button');
        retry.textContent='Reintentar';
        retry.style.pointerEvents='auto';
        retry.onclick=()=>{status.hidden=true;show(id,push);};
        status.append(retry);
        status.hidden=false; }
    } finally { if (token === version) navigating = false; }
  }
  window.addEventListener('pagehide',()=>{stopCamera();modelLife?.abort();});
  window.addEventListener('pageshow',event=>{ if (event.persisted && current?.overlay) show(current.id); });
  window.addEventListener('popstate',()=>show(location.hash.slice(1)||flow.start));
  window.addEventListener('keydown',event=>{
    if (event.key === 'Escape' && current?.back && !navigating) { event.preventDefault(); show(current.back,true); }
  });
  window.addEventListener('arvi-preview:recognize',()=>{
    const target = current?.buttons.find(button=>button.action==='recognize');
    if (target) activate(target);
  });
  show(screens.has(location.hash.slice(1)) ? location.hash.slice(1) : flow.start);
})();
