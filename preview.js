(() => {
  'use strict';
  const flow = window.ARVI_FLOW;
  const screens = new Map(flow.screens.map(screen => [screen.id, screen]));
  const forEntity=(entity,type)=>flow.screens.find(s=>s.entity===entity && s.type===type);
  // All menus, including Explorar otro, enter placement directly.
  for(const menu of flow.screens.filter(s=>s.type==='menu')){
    for(const b of menu.buttons){
      const scan=screens.get(b.target);
      if(scan?.type==='scan') b.target=forEntity(scan.entity,'place').id;
    }
  }
  const app = document.getElementById('app');
  const status = document.getElementById('preview-status');
  let current, statusTimer;
  let version = 0;
  let navigating = false;
  let cameraStream, cameraDenied=false;
  let cameraRequest = 0;
  let modelLife, surface, starting=false;
  const viewer=()=>import('./silletera-3d.js?v=28');
  async function selectCharacter(place){
    const menu=current;
    const token=version;
    starting=true;
    cameraDenied=false;
    let session;
    try {
      // WebXR requires the original tap, before any navigation delay or asset load.
      if(!navigator.xr?.requestSession) throw new DOMException('WebXR','NotSupportedError');
      session=await navigator.xr.requestSession('immersive-ar',{
        requiredFeatures:['hit-test','dom-overlay'],optionalFeatures:['anchors'],
        domOverlay:{root:document.body}
      });
      if(version!==token){await session.end();return;}
      await show(place.id,true,false,true);
      if(current.id!==place.id || version!==token+1){await session.end();return;}
      const module=await viewer();
      if(version!==token+1){await session.end();return;}
      const active=await module.startSurface(app,place.entity,()=>{
        if(surface===active){
          surface=null;
          navigating=false;
          show(menu.id);
          history.replaceState({screen:menu.id},'','#'+menu.id);
        }
      },session);
      if(version!==token+1){active.close();return;}
      surface=active;
    } catch(error){
      if(session) await session.end().catch(()=>{});
      if(version!==token && (version!==token+1 || current.id!==place.id)) return;
      if(['NotAllowedError','SecurityError'].includes(error.name)){
        if(current!==menu) history.back();
        message('Permite la cÃ¡mara y la realidad aumentada en los permisos del sitio y vuelve a elegir el personaje.');
        return;
      }
      await show(place.id,current===menu,true);
      message('CÃ¡mara en modo manual. Sin detecciÃ³n de superficies ni anclaje.');
    } finally {starting=false;}
  }
  const loaded = new Map();
  const asset = path => `assets/${path}.png?v=botones2026d`;
  function preload(path) {
    if (!path) return Promise.resolve();
    if (!loaded.has(path)) loaded.set(path, new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => { loaded.delete(path); reject(new Error(`No se pudo cargar ${path}`)); };
      img.src = asset(path);
    }));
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
      if (cameraDenied || !navigator.mediaDevices?.getUserMedia) throw new Error('Camera unavailable');
      const stream = cameraStream?.active ? cameraStream : await navigator.mediaDevices.getUserMedia({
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
      cameraDenied=true;
      stopCamera();
      notice.textContent = 'CÃ¡mara no disponible. Revisa el permiso de cÃ¡mara del navegador.';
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
  portraitLayouts.place.buttons.push({id:'escanear',box:[76,5,43,7]});
  function portraitContent(){
    const logo={logo:true};
    const name=current.title.replace(/^(Ubica|Enfoca) a /,'');
    switch(current.type){
      case 'home': return [null,logo,['ArvÃ­ RA','El mural cobra vida'],[]];
      case 'welcome': return [null,['Realidad aumentada','El mural cobra vida','Descubre cinco historias del territorio'],logo];
      case 'menu': return [null,[current.title],...portraitLayouts.menu.buttons.slice(1).map(slot=>[current.buttons.find(b=>b.id===slot.id).label])];
      case 'scan': return [['Enfoca a '+name,'Apunta a la tarjeta o al mural','y mantÃ©n quieto el dispositivo']];
      case 'place': return [['Ubica a '+name,'Elige un lugar con espacio para moverte alrededor']];
      case 'view': return [['MuÃ©vete alrededor para observarme']];
      default: return [];
    }
  }
  // Clip bounds in the original 2560 Ã— 1600 artwork. Controls remain separate.
  const muralClip={src:"assets/mural-v2.mp4",bounds:[0,168,2560,896]};
  const introClips={
    home:{src:'assets/portada-brisa.mp4',bounds:[880,0,1680,1600]},
    welcome:muralClip,
    menu:muralClip
  };
  function fitMural(x=0,y=0,w=2560,h=1600,top=0,height=100){
    const video=app.querySelector('.mural-loop');
    if(!video) return;
    const [left,start,width,rows]=introClips[current.type].bounds;
    rect(video,[100*(left-x)/w,top+height*(start-y)/h,100*width/w,height*rows/h],100,100);
    const bottom=Math.max(0,100*(start+rows-y-h)/rows);
    video.style.clipPath='inset(0 0 '+bottom+'% 0)';
  }
  function arrange() {
    if (!current) return;
    const wide = app.clientWidth, tall = app.clientHeight;
    const layout = app.classList.contains('portrait') && portraitLayouts[current.type];
    const artwork = app.querySelector('.background');
    let pieces = app.querySelector('.slices');
    if (!layout) {
      pieces?.remove();
      fitMural();
      for (const spec of current.buttons) {
        const button = app.querySelector('#'+spec.id);
        button.querySelector("img")?.style.removeProperty("clip-path");
        rect(button,spec.bounds);
      }
      return;
    }
    // Keep the original HUD proportions and reserve more space for the model.
    const gallery=current.type==='info';
    const narrow=gallery && wide/tall<0.68;
    const galleryWidth=Math.min(96,51*1090/850*tall/wide);
    app.classList.toggle('gallery-narrow',narrow);
    const compact=['place','view','scan'].includes(current.type);
    const scale=compact ? Math.min(0.8,Math.max(0.5,320/wide)) : 1;
    const introScale={home:0.75,welcome:0.72,menu:0.7}[current.type];
    function fitBox([x,y,w,h]){
      if(introScale){
        if(y<10) return [x,y,w,h];
        if(w===100){
          // Align both murals below the home control, preserving the full width.
          if(introClips[current.type]===muralClip) return [50,33,100,46];
          const height=100-(100-h)*introScale;
          return [50,height/2,100,height];
        }
        return [50+(x-50)*introScale,100-(100-y)*introScale,w*introScale,h*introScale];
      }
      const edge=y<10 ? 0 : y>60 ? 100 : y;
      const anchor=y<10 ? (x<50 ? 0 : 100) : 50;
      return [anchor+(x-anchor)*scale,edge+(y-edge)*scale,w*scale,h*scale];
    }
    if (!pieces) {
      pieces=document.createElement('div');
      pieces.className='slices';

      const content=portraitContent();
      layout.parts.forEach((_,i)=>{
        const tile=document.createElement('div'), lines=content[i];
        if(!lines) tile.style.backgroundImage='url("'+artwork.src+'")';
        else if(lines.logo){
          tile.className='brand';
          const logo=new Image();
          logo.src='assets/logo-arvi.png';
          logo.alt='Parque ArvÃ­ CorporaciÃ³n';
          tile.append(logo);
        } else {
          tile.className='caption';
          for(const line of lines){
            const row=document.createElement('span');
            row.textContent=line;
            if(line==='ArvÃ­ RA'){
              row.textContent='ArvÃ­';
              const accent=document.createElement('b');
              accent.textContent='RA';
              row.append(accent);
            }
            tile.append(row);
          }
        }
        pieces.append(tile);
      });
      app.append(pieces);
    }
    if(layout.panel){
      const bottom=(100-layout.panel)*scale;
      pieces.style.setProperty('--panel',(100-bottom)+'%');
      app.style.setProperty('--hud-bottom',bottom+'%');
      app.style.setProperty('--hud-top',7*scale+'%');
    }
    layout.parts.forEach(({src,box,cover},index)=>{
      let [x,y,w,h]=src;
      let [cx,cy,bw,bh]=fitBox(box);
      if(current.type==='menu' && index>=2){
        const card=fitBox(layout.buttons[index-1].box);
        bw=Math.min(22,bw*Math.max(1,520/wide));
        cy=card[1]+Math.min(card[3]/2,card[2]/2*wide*224/(277*tall))+2*introScale;
      }
      const tile=pieces.children[index];
      if(tile.className){
        rect(tile,[cx-bw/2,cy-bh/2,bw,bh],100,100);
        return;
      }
      if(gallery && index===0){
        // The exported photo includes navigation and a counter along its edges.
        if(narrow) [x,y,w,h]=[1432,357,819,740];
        else { [x,y,w,h]=[1298,347,1090,850]; bw=galleryWidth; }
      }
      const target=bw*wide/(bh*tall);
      const ratio=w/h;
      if(cover){
        if(ratio>target){
          const focus=gallery ? ({silletera:.22,olinguito:.29,sietecueros:.73}[current.entity] ?? .5)
            : 0.5;
          x+=Math.max(0,Math.min(w-h*target,w*focus-h*target/2));
          w=h*target;
        }
        else {if(current.type!=='home') y+=(h-w/target)/2;h=w/target;}
      }
      const width=cover?bw:Math.min(bw,bh*tall*ratio/wide);
      const height=cover?bh:Math.min(bh,bw*wide/ratio/tall);
      if(introClips[current.type]===muralClip && index===0) cy=56-height/2;
      if(introClips[current.type] && index===0) fitMural(x,y,w,h,cy-height/2,height);
      Object.assign(pieces.children[index].style,{
        left:(cx-width/2)+'%',top:(cy-height/2)+'%',width:width+'%',height:height+'%',
        backgroundSize:(256000/w)+'% '+(160000/h)+'%',
        backgroundPosition:(100*x/(2560-w)||0)+'% '+(100*y/(1600-h)||0)+'%'
      });
    });
    for(const {id,box} of layout.buttons){
      let [cx,cy,w,h]=fitBox(box);
      if(gallery && !narrow && (id==='anterior'||id==='siguiente')){
        cx=50+(id==='anterior'?-1:1)*galleryWidth*.435;
        cy=26;
      }
      const button=app.querySelector('#'+id);
      if(!button) continue;
      rect(button,[cx-w/2,cy-h/2,w,h],100,100);
      // Clip the outer corners of the supplied pill artwork after object-fit.
      const img=button.querySelector('img');
      if(img && button.classList.contains('shape-pill')){
        const [, ,aw,ah]=current.buttons.find(b=>b.id===id).visualBounds;
        const width=w*wide/100,height=h*tall/100;
        const fit=Math.min(width/aw,height/ah);
        img.style.clipPath='inset('+Math.max(0,(height-ah*fit)/2)+'px '+Math.max(0,(width-aw*fit)/2)+'px round 999px)';
      }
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
    const target=screens.get(spec.target);
    if(current.type==='menu' && target?.type==='place') return selectCharacter(target);
    if(spec.scan && surface){
      const active=surface;
      surface=null;
      navigating=true;
      await active.close();
      if(current.entity===target.entity && current.type==='place') await show(target.id,true);
      return;
    }
    if(surface && spec.action==='place'){
      navigating=true;
      const active=surface;
      const ok=await active.confirm();
      navigating=false;
      if(!ok || active!==surface) return;
    }
    if ((current.id === 's26' && spec.media === 'silletera-animacion') || (current.id === 's16' && spec.media === 'sietecueros-animacion') || (current.id === 's21' && spec.media === 'olinguito-animacion') || (current.id === 's06' && spec.media === 'aguapanela-animacion') || (current.id === 's11' && spec.media === 'barranquero-animacion')) {
      if (!app.dispatchEvent(new CustomEvent('arvi:walk', {cancelable:true}))) return;
      message('Espera a que cargue el personaje y vuelve a pulsar.');
      return;
    }
    app.dispatchEvent(new CustomEvent(`arvi:${spec.action}`,{bubbles:true,detail:{screen:current.id,entity:current.entity,button:spec.id,media:spec.media}}));
    if (spec.action === 'media') { message('Vista previa: este video o animaciÃ³n estÃ¡ pendiente de su archivo.'); return; }
    if (spec.action === 'gallery') { message('Vista previa: falta recibir las fotos 2 y 3 de esta galerÃ­a.'); return; }
    if (!spec.target || navigating) return;
    navigating = true;
    setTimeout(() => show(spec.target,true),100);
  }
  async function show(id,push = false,manualCamera = false, enteringAR = false) {
    let screen = screens.get(id);
    if (!screen) return;
    if (surface && !surface.placed && screen.entity===surface.entity && ['view','info'].includes(screen.type)) {
      const place=flow.screens.find(s=>s.entity===screen.entity && s.type==='place');
      if(place){ history.replaceState({screen:place.id},'','#'+place.id); return show(place.id); }
    }
    // Only a scan or an active XR session carries camera access into placement.
    const tracked=enteringAR || manualCamera || screen.type==='scan' || (['place','view','info'].includes(screen.type) &&
      (surface?.entity===screen.entity || (push ? current?.entity===screen.entity && current.tracked : history.state?.tracked)));
    const preview=!tracked && (screen.type==='place'||screen.type==='view');
    if(screen.type==='place' && current?.type!=='scan'){
      const scan=forEntity(screen.entity,'scan');
      const slot=forEntity(screen.entity,'view').buttons.find(b=>b.id==='reubicar');
      const buttons=screen.buttons.map(b=>b.id==='volver'?{...b,target:scan.back}:b);
      buttons.push({...slot,id:'escanear',label:'Escanear',art:null,target:scan.id,scan:true});
      screen={...screen,back:scan.back,buttons};
    }
    if(tracked) screen={...screen,tracked:true};
    const token = ++version;
    app.setAttribute('aria-busy','true');
    try {
      await Promise.all([preload(screen.background),preload(screen.overlay),...screen.buttons.filter(b=>b.art).map(b=>preload(b.art))]);
      if (token !== version) return;
      for (const old of app.querySelectorAll('button')) old.lifecycle?.abort();
      const fragment = document.createDocumentFragment();
      let video, cameraNotice;
      if (screen.overlay && !preview) {
        video = document.createElement('video');
        Object.assign(video,{className:'scan-camera',muted:true,playsInline:true,autoplay:true});
        cameraNotice = document.createElement('p');
        cameraNotice.className = 'camera-notice';
        cameraNotice.setAttribute('role','status');
        cameraNotice.textContent = 'Activando cÃ¡maraâ€¦';
        fragment.append(video,cameraNotice);
      }
      if (screen.overlay || screen.background) {
        const background = document.createElement('img');
        Object.assign(background,{className:'background',alt:screen.title,src:asset(screen.overlay || screen.background),draggable:false});
        fragment.append(background);
        if(screen.type==='info'){
          // The exported banner includes the original buttons. Stretch a clean
          // slice between the logo divider and the first button behind the new row.
          const strip=document.createElement('div');
          strip.className='info-strip';
          rect(strip,[604,1344,1722,180]);
          strip.style.backgroundImage='url("'+background.src+'")';
          strip.style.backgroundSize=(256000/12)+'% '+(160000/180)+'%';
          strip.style.backgroundPosition=(100*602/(2560-12))+'% '+(100*1344/(1600-180))+'%';
          fragment.append(strip);
        }
        if(introClips[screen.type]){
          const loop=document.createElement('video');
          Object.assign(loop,{className:'mural-loop',muted:true,playsInline:true,loop:true,autoplay:true});
          loop.setAttribute('aria-hidden','true');
          loop.onplaying=()=>loop.style.opacity='1';
          loop.onerror=()=>loop.remove();
          loop.src=introClips[screen.type].src;
          fragment.append(loop);
        }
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
        if(spec.scan){
          button.classList.add('scan-start');
          button.textContent='Escanear';
        }
        wirePress(button);
        button.addEventListener('click',()=>activate(spec));
        fragment.append(button);
      }
      if(!video || surface || current?.entity!==screen.entity || screen.type==='scan'){
        stopCamera();
        if(!tracked || screen.type==='scan') cameraDenied=false;
      }
      modelLife?.abort();
      const oldLoop=app.querySelector('.mural-loop');
      if(oldLoop){oldLoop.pause();oldLoop.removeAttribute('src');oldLoop.load();}
      app.classList.toggle('idle-preview',preview); app.replaceChildren(fragment); current = screen; app.dataset.kind=screen.type; orient();
      if(surface && (surface.entity!==screen.entity || !['place','view','info'].includes(screen.type))){
        const old=surface; surface=null; old.close();
      }
      if(surface) surface.screen(screen.type);
      if (video && !surface && !enteringAR) startCamera(video,cameraNotice);
      if (screen.live3d && !surface && !enteringAR) {
        modelLife = new AbortController();
        const signal = modelLife.signal;
        viewer().then(module => {
          if (!signal.aborted) return module.mountCharacter(app,signal,screen.entity);
        }).catch(()=>message('No se pudo cargar el visor 3D.'));
      }
      if(screen.type==='menu'){
        viewer().catch(()=>{});
        for(const choice of screen.buttons){
          const place=screens.get(choice.target);
          if(place?.type==='place') preload(place.overlay).catch(()=>{});
        }
      }
      app.dataset.screen = screen.id;
      app.dataset.live3d = screen.live3d ? 'true' : 'false';
      app.setAttribute('aria-label',screen.title); app.setAttribute('aria-busy','false');
      document.title = `ArvÃ­ RA Â· ${screen.title}`;
      status.hidden = true;
      if (push) history.pushState({screen:id,tracked:!!tracked},'',`#${id}`);
      for (const target of new Set(screen.buttons.map(b=>b.target).filter(Boolean))) preload(screens.get(target).background).catch(()=>{});
    } catch (error) {
      if (token === version) { app.setAttribute('aria-busy','false'); message(error.message); }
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
