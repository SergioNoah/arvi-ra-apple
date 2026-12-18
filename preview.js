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
  // iPadOS may send a desktop Safari user agent. Ask WebKit about AR links separately.
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh|MacIntel/.test(navigator.userAgent+' '+navigator.platform) && navigator.maxTouchPoints>1);
  const quickLook = appleMobile && document.createElement('a').relList.supports?.('ar');
  const trial=new URLSearchParams(location.search).get('prueba');
  const automatic=trial==='automatica';
  const walkTest=entity=>quickLook && entity==='aguapanela' &&
    (automatic || trial==='caminata' || trial==='toque2');
  function appleLink(entity,spec){
    const link=document.createElement('a');
    link.id=spec.id;
    link.className='art-button apple-ar';
    link.rel='ar';
    const model=walkTest(entity) ? (automatic?'aguapanela-auto':'aguapanela-touch2')
      : (entity==='sietecueros'?'amarrabollo':entity);
    link.href='assets/apple/'+model+'.usdz';
    link.setAttribute('aria-label','Ver en RA con el visor de Apple');
    // WebKit requires a single image child and a genuine tap on the link.
    const icon=new Image();
    icon.src=asset('buttons/camera-reticle');
    icon.alt='Ver en RA';
    link.append(icon);
    if(walkTest(entity)) link.addEventListener('click',()=>{status.hidden=true;});
    rect(link,spec.bounds);
    return link;
  }
  async function selectCharacter(place){
    if(appleMobile){
      await show(forEntity(place.entity,'view').id,true);
      if(walkTest(place.entity)) return;
      message(quickLook ? 'Toca «Ver en RA» y apunta al piso o a una mesa. Cierra el visor para volver a las animaciones.' :
        'Vista 3D. Abre este enlace en Safari en un iPhone o iPad compatible para usar la realidad aumentada.');
      return;
    }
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
        message('Permite la cámara y la realidad aumentada en los permisos del sitio y vuelve a elegir el personaje.');
        return;
      }
      await show(place.id,current===menu,true);
      message('Cámara en modo manual. Sin detección de superficies ni anclaje.');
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
      notice.textContent = 'Cámara no disponible. Revisa el permiso de cámara del navegador.';
      notice.hidden = false;
    }
  }
  function message(text, persistent=false) {
    clearTimeout(statusTimer);
    status.textContent = text; status.hidden = false;
    if(!persistent) statusTimer = setTimeout(() => { status.hidden = true; }, 4200);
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
      case 'home': return [null,logo,['Arví RA','El mural cobra vida'],[]];
      case 'welcome': return [null,['Realidad aumentada','El mural cobra vida','Descubre cinco historias del territorio'],logo];
      case 'menu': return [null,[current.title],...portraitLayouts.menu.buttons.slice(1).map(slot=>[current.buttons.find(b=>b.id===slot.id).label])];
      case 'scan': return [['Enfoca a '+name,'Apunta a la tarjeta o al mural','y mantén quieto el dispositivo']];
      case 'place': return [['Ubica a '+name,'Elige un lugar con espacio para moverte alrededor']];
      case 'view': return [['Muévete alrededor para observarme']];
      default: return [];
    }
  }
  // Clip bounds in the original 2560 × 1600 artwork. Controls remain separate.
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
  let section=2;
  function verticalDesign(pieces,W,H){
    const kind=current.type, loop=app.querySelector('.mural-loop');
    function layer(name,src){
      let el=pieces.querySelector('.'+name);
      if(!el){el=document.createElement('div');el.className=name;pieces.append(el);}
      if(src) el.style.backgroundImage='url("assets/vertical/'+src+'")';
      return el;
    }
    function box(el,x,y,w,h){
      if(el) rect(el,[x-w/2,y-h/2,w,h],W,H);
    }
    if(loop)loop.style.clipPath="none";
    const hit=id=>app.querySelector('#'+id);
    if(kind==='home'){
      const compact=H/W<1.76;

      const u=compact?Math.max(W/390,H/580):Math.max(W/390,H/786);
      const top=compact?Math.max(-58*u,H-580*u):H-786*u;
      const cover=layer('cover','home.jpg');
      box(cover,W/2,top+422*u,390*u,844*u);
      cover.style.clipPath='inset(0 0 '+(compact?40:17.9)+'% 0)';
      box(loop,W/2,top+255*u,390*u,510*u);
      const curves=layer('cover-curves',compact?'curves.png':null);
      curves.hidden=!compact;
      const title=layer('cover-title','../title-vertical.png');
      title.innerHTML='<span>ARVÍ <b>RA</b></span>';
      title.setAttribute('aria-label','Arví RA');
      title.setAttribute('role','img');
      if(compact){
        const v=Math.min(W/390,H/500);
        const height=W*586/1040;
        box(curves,W/2,H-60*v-height/2,W,height);
        box(title,529*W/1040,H-60*v-140*W/1040,400*W/1040,94*W/1040);
        box(hit('comenzar'),W/2,H-36*v,144*v,40.54*v);
      }else{
        box(title,W/2+4.5*u,top+623*u,200*u,47*u);
        const width=Math.min(W*.46,182*u);
        box(hit('comenzar'),W/2,H-53*u,width,width*210/746);
      }
      return;
    }
    const height={welcome:230,menu:404,place:234,scan:240,view:252,info:526}[kind];
    const u=Math.min(W/390,H/(kind==='info'?1050:824));
    const banner=layer('leaf',kind+'.png');
    box(banner,W/2,H-height*u/2,390*u,height*u);
    function slot(el,x,y,w,h){box(el,W/2+(x-195)*u,H-y*u,w*u,h*u);}
    if(kind==='welcome'||kind==='menu'){
      const welcome=kind==='welcome';
      const span=Math.max(W*1.28,(H-u*(welcome?374:385))*2560/1042);
      const left=(W-span)/2+(welcome?1-section:1)*(span*(welcome?.42:.447)-W/2);
      const wall=layer('wall','wall.jpg');
      box(wall,left+span/2,span*.3125,span,span*.625);
      const floor=layer('floor','wall.jpg');
      Object.assign(floor.style,{top:span*.45+'px',bottom:0,left:left+'px',width:span+'px'});
      box(loop,left+span/2,span*616/2560,span,span*896/2560);
      if(welcome){
        slot(hit('comenzar'),195,77,296,54);
        const nav=layer('tour','nav'+section+'.png');
        slot(nav,195,293,390,122);
        if(!nav.children.length){
          for(const dir of [-1,1]){
            const btn=document.createElement('button');
            btn.type='button';btn.setAttribute('aria-label',dir<0?'Sección anterior':'Sección siguiente');
            btn.onclick=()=>{section=(section+dir+3)%3;arrange();};
            nav.append(btn);
          }
        }
      }else{
        layoutCards();
      }
      function layoutCards(){
        portraitLayouts.menu.buttons.slice(1).forEach(({id},i)=>{
          const x=[85,195,305,140,250][i], y=i<3?254:123;
          slot(hit(id),x,y,96,77);
          slot(pieces.children[i+2],x,y-59,109,21);
        });
      }
      return;
    }
    if(kind==='info'){
      const photoH=H-515*u, photoW=Math.min(W*.99,photoH*1090/850);
      app.style.setProperty('--photos-height',photoH+'px');
      const textWidth=Math.min(W*.84,399*u);
      banner.style.width=Math.min(W,490*u)+'px';
      banner.style.left=(W-Math.min(W,490*u))/2+'px';
      box(pieces.children[1],W/2,H-284*u,textWidth,textWidth*936/1090);
      slot(hit('volver3d'),116,78,151,48);
      slot(hit('explorar'),274,78,151,48);
      for(const dir of [-1,1])box(hit(dir<0?'anterior':'siguiente'),W/2+dir*photoW*.435,photoH/2,photoW*.1,photoH*.18);
      return;
    }
    app.style.setProperty('--hud-bottom',(height-10)*u+'px');
    slot(pieces.children[0],229,height-64,174,64);
    if(kind==='view'){
      slot(hit('animacion'),195,133,307,49);
      slot(hit('conocer'),116,75,149,46);
      slot(hit('explorar'),274,75,149,46);
    }else if(kind==='place'){
      slot(hit('ubicar'),130,83,183,55);
      slot(hit('volver'),291,83,119,55);
    }else{
      slot(hit('explorar'),195,85,218,56);
      slot(hit('buscando'),195,282,230,44);
    }
  }
  function arrange() {
    if (!current) return;
    const wide = app.clientWidth, tall = app.clientHeight;
    const layout = app.classList.contains('portrait') && portraitLayouts[current.type];
    const artwork = app.querySelector('.background');
    const movie=app.querySelector('.mural-loop');
    if(movie && current.type==='home'){
      const src=layout?'assets/portada-vertical.mp4':introClips.home.src;
      if(movie.getAttribute('src')!==src){movie.style.opacity='0';movie.src=src;}
    }
    let pieces = app.querySelector('.slices');
    if (!layout) {
      if(movie && pieces)app.insertBefore(movie,pieces);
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
    function fitBox([x,y,w,h]){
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
          logo.alt='Parque Arví Corporación';
          tile.append(logo);
        } else {
          tile.className='caption';
          for(const line of lines){
            const row=document.createElement('span');
            row.textContent=line;
            if(line==='Arví RA'){
              row.textContent='Arví';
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
      if(introClips[current.type]) return;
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

      Object.assign(pieces.children[index].style,{
        left:(cx-width/2)+'%',top:(cy-height/2)+'%',width:width+'%',height:height+'%',
        backgroundSize:(256000/w)+'% '+(160000/h)+'%',
        backgroundPosition:(100*x/(2560-w)||0)+'% '+(100*y/(1600-h)||0)+'%'
      });
    });
    if(movie && movie.parentNode!==pieces)pieces.append(movie);
    verticalDesign(pieces,wide,tall);
    for(const {id,box} of layout.buttons){
      let [cx,cy,w,h]=fitBox(box);
      if(gallery && !narrow && (id==='anterior'||id==='siguiente')){
        cx=50+(id==='anterior'?-1:1)*galleryWidth*.435;
        cy=26;
      }
      const button=app.querySelector('#'+id);
      if(!button) continue;
      if(box[1]<10 || id==='reconocer') rect(button,[cx-w/2,cy-h/2,w,h],100,100);
      // Clip the outer corners of the supplied pill artwork after object-fit.
      const img=button.querySelector('img');
      if(img && button.classList.contains('shape-pill')){
        const [, ,aw,ah]=current.buttons.find(b=>b.id===id).visualBounds;
        const width=button.clientWidth,height=button.clientHeight;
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
    if (spec.action === 'media') { message('Vista previa: este video o animación está pendiente de su archivo.'); return; }
    if (spec.action === 'gallery') return;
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
        cameraNotice.textContent = 'Activando cámara…';
        fragment.append(video,cameraNotice);
      }
      if (screen.overlay || screen.background) {
        const background = document.createElement('img');
        Object.assign(background,{className:'background',alt:screen.title,src:asset(screen.overlay || screen.background),draggable:false});
        fragment.append(background);
        if(screen.type==='home'){
          const title=document.createElement('div');
          title.className='cover-title-wide';
          title.innerHTML='<span>ARVÍ <b>RA</b></span>';
          title.style.backgroundImage='url(assets/title-wide.png)';
          rect(title,[91,578,792,196]);
          fragment.append(title);
          const credits=document.createElement('a');
          credits.className='credits-link';
          credits.href='credits.html';
          credits.textContent='Créditos y fuentes';
          // fragment.append(credits);
        }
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
          const gallery=document.createElement('section');
          gallery.className='photos';
          gallery.innerHTML='<img alt=""><nav><button type="button" aria-label="Foto anterior">‹</button><span aria-live="polite"></span><button type="button" aria-label="Foto siguiente">›</button></nav>';
          const count={aguapanela:7,sietecueros:2,barranquero:4,olinguito:1,silletera:6}[screen.entity];
          if(count===1) gallery.querySelector('nav').style.display='none';
          let number=1;
          function showPhoto(step){
            number=(number+step+count-1)%count+1;
            const img=gallery.querySelector('img');
            img.src='assets/gallery/'+screen.entity+number+'.jpg?v=14';
            img.alt=(screen.entity==='sietecueros'?'Amarrabollo':screen.entity)+' · '+number;
            gallery.querySelector('span').textContent=number+' / '+count;
          }
          gallery.querySelectorAll('button').forEach((button,i)=>button.onclick=()=>showPhoto(i?1:-1));
          showPhoto(0);
          fragment.append(gallery);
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
        if(appleMobile && screen.type==='view' && spec.id==='reubicar'){
          if(quickLook) fragment.append(appleLink(screen.entity,spec));
          continue;
        }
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
      app.classList.toggle('idle-preview',preview); app.replaceChildren(fragment); current = screen; if(screen.type==="welcome")section=2; app.dataset.kind=screen.type; orient();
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
      document.title = `Arví RA · ${screen.title}`;
      status.hidden = true;
      if(screen.type==='view' && walkTest(screen.entity)){
        message(automatic ? 'Pulsa «Ver en RA» y apunta al piso. La araña caminará sola después de 6 segundos de reposo.'
          : 'Pulsa «Ver en RA» y apunta al piso. En RA, toca la araña para verla caminar.',true);
      }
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
