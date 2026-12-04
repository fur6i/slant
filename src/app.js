import { icon } from './icons.js';
import { BOARD_BACKGROUNDS, BOARD_COLORS, BOARD_TEMPLATES, clone, COVERS, emptyWorkspace, escapeHTML as esc, hexColor, kindOf, loadWorkspace,
  makeBoardPage, makeNotebook, makeNotebookPage, makeWhiteboard, PAPER, PAPER_SIZES, saveWorkspace, sticky, STICKY_COLORS, uid } from './model.js';
import { boardUsesDarkInk, boxFromPoints, contentBounds, darkInk, elementBounds, hitElement, intersects, lassoHits, onImageReady, renderBoard,
  renderSurface, selectionScaleLimits, stickyHeight, transformedElement, translateElement } from './ink.js';
import { BOARD_MAX_ZOOM, BOARD_MIN_ZOOM, cameraAt, project, unproject, viewportBounds, zoomAround } from './board.js';
import { drawPenPreview, PENS } from './pens.js';
import { lassoRegion } from './lasso.js';
import { DOCUMENTS, libraryMarkup } from './library.js';
import { exportLibrary, exportNotebook, exportPDF, exportPNG, importLibrary, importNotebook, importPDF, pdfBackground, readImage } from './files.js';

const $=id=>document.getElementById(id);
const sheet=$('sheet'), sheetBase=$('sheet-base'), desk=$('desk'), dialog=$('dialog'), menu=$('menu');
const isCompact=matchMedia('(max-width:760px)');
const systemDark=matchMedia('(prefers-color-scheme: dark)');
const THEMES={system:['Use Windows setting','display'],light:['Light','sun'],dark:['Dark','moon']};
const appearance={theme:'system',darkPaper:true};
const TOOL_LIST=[
  ['pen','Pen','P'],['marker','Highlighter','H'],['eraser','Eraser','E'],['lasso','Lasso selection','L'],
  ['shape','Shapes','S'],['text','Text','T'],['sticky','Sticky note','N'],['image','Insert image','I'],['hand','Pan','V']
];
const TOOL_SETTINGS={
  pen:{color:'#302b43',size:4,profile:'fountain'},
  marker:{color:'#f4c851',size:25},
  eraser:{size:15},
  shape:{color:'#7658c4',size:3,mode:'rectangle'},
  text:{color:'#302b43',size:25,font:'sans'}
};
const SWATCHES={'#302b43':'Ink','#8054db':'Violet','#367fbf':'Blue','#479a88':'Teal','#d55769':'Rose','#f4c851':'Gold'};
const SELECTION_COLORS={...SWATCHES,'#ffffff':'White','#000000':'Black'};
let customColors=[];
const LASSO_MODES={freehand:'Freehand',rectangle:'Rectangle'};
const SHAPES={rectangle:'Rectangle',ellipse:'Ellipse',line:'Line',arrow:'Arrow'};
const ZOOM_STEPS=[.25,.4,.5,.65,.75,.85,1,1.15,1.25,1.5,1.75,2,2.5,3];
const BOARD_ZOOMS=[.025,.05,.075,.1,.15,.25,.4,.5,.65,.75,1,1.25,1.5,2,2.5,3,4,5,6];
const penOptions=Object.fromEntries(Object.entries(PENS).map(([id,{sensitivity,sharpness,smoothing}])=>
  [id,{sensitivity,sharpness,smoothing}]));
const viewOptions={type:'all',sort:'updated',layout:'grid'};
const openTabs=[];
const pendingPDFRemovals=new Set();
const isLegacy=location.protocol==='http:'&&['127.0.0.1','localhost'].includes(location.hostname);
const history=new Map();
const backgrounds=new Map();
const thumbnailBackgrounds=new WeakMap();
let workspace, notebook, page;
let storedRevision=0;
let view='library', filter='all', tool='pen', zoom=null, scale=1;
let libraryOpen=!isCompact.matches, editorLibraryOpen=false, pagesOpen=!isCompact.matches;
let pointer=null, selection=new Set(), imagePlacement=null, clipboard=[];
let lassoMode='freehand';
let frame=0, toastTimer=0, menuAnchor=null, saveRevision=0, saveStatus='saved', storageReady=true;
let saveQueue=Promise.resolve();
let queuedRevision=0, saveTimer=0, saveWindowStart=null;
let paintedScene=null, sceneAppend=null, overlayVisible=false;
let previewTimer=0, previewPage=null;
let openDialogAction=null;
let activeBackground=null, backgroundRequest=0;
let lastStickyColor=Object.keys(STICKY_COLORS)[0], spacePan=false, minimapOpen=true, minimapCamera=null, mapDrag=null;
let minimapViewport=null;
let cameraTimer=0, touchGesture=null;
const boardTouches=new Map();

function applyAppearance() {
  const dark=appearance.theme==='dark'||(appearance.theme==='system'&&systemDark.matches);
  document.documentElement.dataset.theme=dark?'dark':'light';
  document.querySelector('meta[name="theme-color"]').content=dark?'#222221':'#f5f2eb';
  globalThis.chrome?.webview?.postMessage(dark?'appearance:dark':'appearance:light');
  if(!workspace) return;
  paintHeader();
  if(view==='editor') {
    minimapCamera=null;
    renderToolbar();
    renderPages();
    schedulePaint();
  } else renderLibrary();
}

function loadAppearance() {
  try {
    const saved=JSON.parse(localStorage.getItem('papertrail.appearance'));
    if(Object.hasOwn(THEMES,saved?.theme)) appearance.theme=saved.theme;
    if(typeof saved?.darkPaper==='boolean') appearance.darkPaper=saved.darkPaper;
  } catch {}
  applyAppearance();
}

function changeAppearance(theme) {
  if(theme==='paper') appearance.darkPaper=!appearance.darkPaper;
  else if(Object.hasOwn(THEMES,theme)) appearance.theme=theme;
  try { localStorage.setItem('papertrail.appearance',JSON.stringify(appearance)); } catch {}
  applyAppearance();
  $('appearance-open').focus({preventScroll:true});
}

function darkPaper(page) {
  const followsAppearance=appearance.darkPaper&&document.documentElement.dataset.theme==='dark'&&!page.pdf;
  return page.board?boardUsesDarkInk(page,followsAppearance):followsAppearance;
}

const libraryObserver=new IntersectionObserver(entries=>{
  for(const entry of entries) {
    if(!entry.isIntersecting) continue;
    libraryObserver.unobserve(entry.target);
    paintLibraryPreview(entry.target);
  }
},{root:$('library-view'),rootMargin:'120px'});

const thumbObserver=new IntersectionObserver(entries=>{
  for(const entry of entries) {
    if(!entry.isIntersecting) continue;
    thumbObserver.unobserve(entry.target);
    drawThumbnail(entry.target);
  }
},{root:$('pages-panel'),rootMargin:'100px'});

function iconButton(action,name,label,{active=false,disabled=false,shortcut='',css='',size=19}={}) {
  return `<button type="button" class="icon-button ${active?'selected':''} ${css}" data-action="${action}" aria-label="${esc(label)}"
    title="${esc(label+(shortcut?` (${shortcut})`:''))}" ${active?'aria-pressed="true"':''} ${disabled?'disabled':''}>${icon(name,size)}</button>`;
}

function button(action,name,label,css='secondary') {
  return `<button type="button" data-action="${action}" class="button ${css}">${name?icon(name,16):''}${esc(label)}</button>`;
}

function toast(message,duration=3000) {
  $('toast').textContent=message;
  $('toast').hidden=false;
  clearTimeout(toastTimer);
  if(duration) toastTimer=setTimeout(()=>$('toast').hidden=true,duration);
}

function persist(removedPDFs=[],defer=false) {
  if(!storageReady) return;
  ++saveRevision;
  for(const id of removedPDFs) pendingPDFRemovals.add(id);
  if(saveStatus!=='saving') { saveStatus='saving'; paintSaveStatus(); }
  if(!defer) { flushSave(); return; }
  clearTimeout(saveTimer);
  saveWindowStart??=performance.now();
  saveTimer=setTimeout(saveAfterInput,Math.min(280,Math.max(0,1500-(performance.now()-saveWindowStart))));
}

function saveAfterInput() {
  const remaining=1500-(performance.now()-saveWindowStart);
  if((pointer||boardTouches.size)&&remaining>0) {
    saveTimer=setTimeout(saveAfterInput,Math.min(120,remaining));
    return;
  }
  flushSave();
}

function flushSave() {
  clearTimeout(saveTimer);
  saveTimer=0;
  saveWindowStart=null;
  const revision=saveRevision;
  if(revision===queuedRevision) return saveQueue;
  queuedRevision=revision;
  saveQueue=saveQueue.then(async()=>{
    if(revision!==saveRevision) return;
    const removals=[...pendingPDFRemovals];
    storedRevision=await saveWorkspace(workspace,storedRevision,removals);
    for(const id of removals) pendingPDFRemovals.delete(id);
    if(revision===saveRevision) { saveStatus='saved'; paintSaveStatus(); }
  }).catch(error=>{
    if(revision===saveRevision) {
      saveStatus='error';
      paintSaveStatus();
      toast(error.name==='RevisionConflict'?'Another window saved changes. Export a backup before reloading this window.':
        'Saving failed. Export a notebook backup to keep your changes.',0);
    }
  });
  return saveQueue;
}

function paintSaveStatus() {
  const status=$('save-label');
  if(!status) return;
  const labels={saving:'Saving…',saved:'Saved locally',error:'Save failed',offline:'Storage unavailable'};
  status.textContent=labels[saveStatus];
  status.parentElement.title=labels[saveStatus];
}

function sidebar() {
  const panel=$('library-panel');
  const scrollTop=panel.querySelector('.library-content')?.scrollTop??0;
  const valid=workspace.notebooks.filter(book=>!book.trashed);
  const recent=valid.filter(book=>book.openedAt||book.id===workspace.activeId)
    .sort((a,b)=>(b.openedAt??0)-(a.openedAt??0)).slice(0,5);
  const nav=(kind,name,label,count)=>`<button type="button" class="nav-item ${view==='library'&&filter===kind?'active':''}" data-action="filter:${kind}">
    ${icon(name,17)}<span class="grow">${esc(label)}</span>${count==null?'':`<span class="count">${count}</span>`}</button>`;
  panel.hidden=!(view==='editor'?editorLibraryOpen:libraryOpen);
  panel.innerHTML=`
    <div class="library-content">
    <div class="sidebar-head library-heading">Library</div>
    <nav class="nav-group" aria-label="Library views">
      ${nav('all','bookshelf','All documents')}
      ${nav('recent','clock','Recent')}
      ${nav('favorites','star','Favorites')}
      ${nav('marked','flag','Bookmarked pages')}
    </nav>
    ${view==='editor'&&recent.length?`<section aria-label="Recent documents">
      <div class="sidebar-head"><span>Open recent</span></div>
      <div class="nav-group">
        ${recent.map(book=>`<button type="button" class="notebook-link ${view==='editor'&&book===notebook?'active':''}" data-action="notebook:${book.id}">
          <span class="notebook-cover" style="--cover:${book.cover}">${icon(DOCUMENTS[kindOf(book)].icon,13)}</span>
          <span class="grow">${esc(book.title)}</span>${book.favorite?'<span class="mini-star">'+icon('star',13)+'</span>':''}
        </button>`).join('')}
      </div>
    </section>`:''}
    <div class="sidebar-divider"></div>
    <section aria-label="Folders">
      <div class="sidebar-head"><span>Folders</span>${iconButton('new-folder','plus','New folder',{size:15})}</div>
      <nav class="nav-group" aria-label="Folders">
        ${workspace.folders.map(folder=>nav('folder-'+folder.id,'folder',folder.title,valid.filter(book=>book.folder===folder.id).length)).join('')}
      </nav>
    </section>
    </div>
    <div class="library-bottom">
      <div class="sidebar-divider"></div>
      ${isLegacy?button('legacy-export','export','Export old library'):''}
      <button type="button" class="nav-item" data-action="import">${icon('import',17)}<span>Import file</span></button>
      ${nav('trash','trash','Trash')}
    </div>`;
  panel.querySelector('.library-content').scrollTop=scrollTop;
}

function filterTitle() {
  if(filter==='recent') return 'Recent documents';
  if(filter==='favorites') return 'Favorites';
  if(filter==='marked') return 'Bookmarked pages';
  if(filter==='trash') return 'Trash';
  return workspace.folders.find(folder=>'folder-'+folder.id===filter)?.title??'Documents';
}

function renderLibrary() {
  const library=$('library-view'), top=library.scrollTop;
  libraryObserver.disconnect();
  library.innerHTML=libraryMarkup({workspace,filter,title:filterTitle(),...viewOptions},{button,iconButton});
  library.scrollTop=top;
  for(const canvas of library.querySelectorAll('canvas')) libraryObserver.observe(canvas);
}

function paintLibraryPreview(canvas) {
  const book=workspace.notebooks.find(item=>item.id===canvas.dataset.libraryBook);
  const p=book?.pages.find(item=>item.id===canvas.dataset.libraryPage);
  if(!p) return;
  thumbnail(canvas,p,220,154);
}

function paintHeader() {
  const tabs=$('document-tabs'), left=tabs.scrollLeft;
  tabs.innerHTML=`<button type="button" class="library-tab ${view==='library'?'active':''}" data-action="library-tab"
    ${view==='library'?'aria-current="page"':''}>${icon('bookshelf',17)}<span>Library</span></button>
    ${openTabs.map(id=>workspace.notebooks.find(book=>book.id===id&&!book.trashed)).filter(Boolean).map(book=>{
      const active=view==='editor'&&book===notebook;
      return `<div class="document-tab ${active?'active':''}">
        <button type="button" class="tab-title" data-action="notebook:${book.id}" title="${esc(book.title)}" ${active?'aria-current="page"':''}>
          ${icon(DOCUMENTS[kindOf(book)].icon,16)}<span>${esc(book.title)}</span></button>
        ${iconButton('close-tab:'+book.id,'close','Close tab '+book.title,{css:'tab-close',size:14})}
      </div>`;
    }).join('')}`;
  tabs.scrollLeft=left;
  tabs.querySelector('.document-tab.active')?.scrollIntoView({block:'nearest',inline:'nearest'});
  $('library-toggle').innerHTML=icon('library',18);
  $('library-toggle').setAttribute('aria-expanded',String(view==='editor'?editorLibraryOpen:libraryOpen));
  $('search-open').innerHTML=icon('search',18);
  $('appearance-open').innerHTML=icon(document.documentElement.dataset.theme==='dark'?'moon':'sun',18);
  $('help-open').innerHTML=icon('help',18);
  $('export-open').innerHTML=icon('export',16)+'<span>Export</span>';
  $('export-open').hidden=view!=='editor';
}

function undoStack() {
  if(!history.has(page.id)) history.set(page.id,{undo:[],redo:[]});
  return history.get(page.id);
}

function replaceElements(elements,appended=null) {
  const stack=undoStack();
  // Completed elements are immutable, so history can share unchanged strokes.
  stack.undo.push(page.elements);
  if(stack.undo.length>45) stack.undo.shift();
  stack.redo.length=0;
  sceneAppend=appended?{previous:page.elements,next:elements,items:appended}:null;
  page.elements=elements;
  commitElements();
}

function appendElements(items) {
  replaceElements([...page.elements,...items],items);
}

function commitElements() {
  notebook.updatedAt=Date.now();
  persist([],true);
  renderToolHistory();
  schedulePreviews(true);
  schedulePaint();
}

function renderToolHistory() {
  const stack=undoStack();
  const undo=$('toolbar').querySelector('[data-action=undo]');
  const redo=$('toolbar').querySelector('[data-action=redo]');
  if(undo) undo.disabled=!stack.undo.length;
  if(redo) redo.disabled=!stack.redo.length;
}

function renderToolbar() {
  const setting=TOOL_SETTINGS[tool];
  const visualColor=color=>darkPaper(page)?darkInk(color,hexColor(page.backgroundColor)??undefined):color;
  const activeName=TOOL_LIST.find(([id])=>id===tool)?.[1];
  const slots=[...customColors];
  if(setting?.color&&!Object.hasOwn(SWATCHES,setting.color)&&!slots.includes(setting.color)) slots.push(setting.color);
  const palette=setting?.color?`<div class="tool-group palette">
    ${[...Object.entries(SWATCHES),...slots.map(color=>[color,'Custom '+color.toUpperCase()])].map(([color,name])=>`<button type="button" class="swatch ${color===setting.color?'active':''}" title="${name}" aria-label="${name}"
      aria-pressed="${color===setting.color}" data-action="color:${color}" style="--swatch:${visualColor(color)}"><span></span></button>`).join('')}
    ${iconButton('palette-add','plus','Add custom color',{size:15})}
    ${customColors.length?iconButton('palette-menu','more','Manage custom colors',{size:15}):''}
  </div>`:'';
  const toolButton=([id,label,key])=>iconButton('tool:'+id,id,label,{active:tool===id,shortcut:key});
  const instruments=TOOL_LIST.filter(([id])=>id!=='sticky'||page.board);
  $('toolbar').innerHTML=`<div class="tool-group view-tools">
    ${iconButton('pages-toggle','pages',pagesOpen?'Hide thumbnails':'Show thumbnails',{active:pagesOpen})}
    ${iconButton('undo','undo','Undo',{shortcut:'Ctrl+Z'})}
    ${iconButton('redo','redo','Redo',{shortcut:'Ctrl+Shift+Z'})}
  </div>
  <div class="tool-group drawing-tools">${instruments.filter(([id])=>['pen','marker','eraser','lasso','hand'].includes(id)).map(toolButton).join('')}</div>
  <div class="tool-group insert-tools">${instruments.filter(([id])=>['shape','text','image','sticky'].includes(id)).map(toolButton).join('')}</div>
  <div class="tool-group document-tools">
    ${page.board?button('board-style','template','Background','toolbar-add'):''}
    ${button('add-page','plus',page.board?'Board':'Page','toolbar-add')}
    ${iconButton('notebook-menu:'+notebook.id,'more','Document options',{size:17})}
  </div>`;
  $('tool-options').innerHTML=`<span class="tool-caption">${icon(tool,15)}${esc(activeName)}</span>
    ${tool==='lasso'?`<div class="lasso-modes" aria-label="Selection mode">
      ${Object.entries(LASSO_MODES).map(([id,label])=>`<button type="button" class="button" data-action="lasso-mode:${id}"
        aria-pressed="${lassoMode===id}">${icon(id==='freehand'?'lasso':'rectangle',15)}${label}</button>`).join('')}
      </div>`:''}
    ${tool==='pen'?`<div class="tool-group">${button('pen-settings','settings',PENS[TOOL_SETTINGS.pen.profile].short,'pen-profile-button')}</div>`:''}
  ${palette}${setting?`<div class="tool-group">${tool==='shape'?button('shape-menu',null,SHAPES[setting.mode],'size-button'):''}
    <button type="button" class="button size-button" data-action="size-menu" aria-label="Tool width or font size" title="Tool width or font size">
    <span class="size-dot" style="width:${Math.max(4,Math.min(15,setting.size))}px;height:${Math.max(4,Math.min(15,setting.size))}px"></span>${setting.size}${icon('down',12)}</button></div>`:''}`;
  sheet.dataset.tool=tool;
  renderToolHistory();
}

function renderStatus() {
  const index=notebook.pages.indexOf(page);
  const middle=page.board?`<div class="status-page board-status">${icon('board',16)}<span>${esc(page.title)}</span>
    <small>Hold Space to pan</small></div>`:`<div class="status-page">${iconButton('previous','left','Previous page',{disabled:index===0,size:15})}
    <span>Page ${index+1} of ${notebook.pages.length}</span>
    ${iconButton('next','right','Next page',{disabled:index===notebook.pages.length-1,size:15})}</div>`;
  $('status').innerHTML=`<div class="status-part">${icon('saved',17)}<span id="save-label" aria-live="polite"></span></div>
    ${middle}<div class="zoom-cluster">${page.board?iconButton('minimap-toggle','board','Toggle minimap',{active:minimapOpen,size:15}):''}
    ${iconButton('zoom-out','minus','Zoom out',{size:15})}
    <button class="button zoom-value" id="zoom-label" data-action="zoom-menu" title="Zoom settings"></button>
    ${iconButton('zoom-in','plus','Zoom in',{size:15})}</div>`;
  paintSaveStatus();
  paintZoom();
}

function renderPages() {
  const panel=$('pages-panel');
  const oldScroll=panel.querySelector('.pages-scroller')?.scrollTop??0;
  thumbObserver.disconnect();
  panel.hidden=!pagesOpen;
  const noun=page.board?'board':'page';
  panel.innerHTML=`<div class="pages-header"><b>${page.board?'Boards':'Pages'}</b>${iconButton('add-page','plus','Add '+noun,{size:17})}</div>
    <div class="pages-scroller">
      ${notebook.pages.map((p,i)=>`<div class="page-row ${p===page?'active':''} ${p.marked?'marked':''}">
        <button type="button" class="page-hit" data-action="page:${p.id}" ${p===page?'aria-current="page"':''}>
          <canvas class="thumbnail ${p.board?'board-thumbnail':''}" width="160" height="204" data-page-id="${p.id}" aria-hidden="true"></canvas>
          <span class="page-title"><span class="page-num">${i+1}</span><span class="clip">${esc(p.title)}</span>${p.marked?icon('flag',12):''}</span>
        </button>${iconButton('page-menu:'+p.id,'more','Options for '+p.title,{css:'page-menu',size:16})}
      </div>`).join('')}
    </div>`;
  const scroller=panel.querySelector('.pages-scroller');
  scroller.scrollTop=oldScroll;
  if(pagesOpen) {
    for(const thumbnail of scroller.querySelectorAll('canvas')) thumbObserver.observe(thumbnail);
    const active=scroller.querySelector('.page-row.active');
    if(active&&(active.offsetTop<oldScroll||active.offsetTop+active.offsetHeight>oldScroll+scroller.clientHeight)) {
      active.scrollIntoView({block:'nearest'});
    }
  }
}

function drawThumbnail(canvas) {
  const p=notebook?.pages.find(item=>item.id===canvas.dataset.pageId);
  if(!p) return;
  thumbnail(canvas,p,160,204);
}

function thumbnail(canvas,p,maxWidth,maxHeight) {
  const dark=darkPaper(p);
  if(p.board) {
    const height=Math.min(maxHeight,maxWidth*.68);
    canvas.width=maxWidth;
    canvas.height=Math.round(height);
    const bounds=contentBounds(p.elements)??{left:-400,right:400,top:-260,bottom:260};
    const camera=cameraAt(bounds,maxWidth,height,9,1,.000001);
    renderBoard(canvas,p,{camera,width:maxWidth,height,hidePattern:true,dark});
    return;
  }
  const s=Math.min(maxWidth/p.width,maxHeight/p.height);
  canvas.width=Math.max(1,Math.round(p.width*s));
  canvas.height=Math.max(1,Math.round(p.height*s));
  const background=thumbnailBackgrounds.get(canvas);
  renderSurface(canvas,p,{background:background?.image,dark});
  if(p.pdf&&!background) {
    const request={image:null};
    thumbnailBackgrounds.set(canvas,request);
    pdfBackground(p,.28).then(image=>{
      request.image=image;
      if(canvas.isConnected) renderSurface(canvas,p,{background:image});
    }).catch(()=>{});
  }
}

function repaintThumbnail() {
  if(!pagesOpen) return;
  const canvas=$('pages-panel').querySelector(`canvas[data-page-id="${page.id}"]`);
  if(canvas) drawThumbnail(canvas);
}

function schedulePreviews(thumbnail=false) {
  if(thumbnail) previewPage=page;
  clearTimeout(previewTimer);
  previewTimer=setTimeout(()=>{
    if(view!=='editor') { previewPage=null; return; }
    if(pointer||boardTouches.size||mapDrag) { schedulePreviews(); return; }
    if(previewPage===page) repaintThumbnail();
    previewPage=null;
    if(page.board&&minimapOpen) {
      minimapCamera=null;
      schedulePaint();
    }
  },230);
}

function paintZoom() {
  if($('zoom-label')) $('zoom-label').textContent=(scale<.1?Number((scale*100).toFixed(1)):Math.round(scale*100))+'%';
}

function sizeSheet() {
  if(view!=='editor'||!page) return;
  const padding=desk.clientWidth<500?28:62;
  const fit=Math.max(.15,(desk.clientWidth-padding)/page.width);
  scale=page.board?page.camera.zoom:zoom==='fit'?Math.min(3,fit):zoom??Math.min(1,fit);
  const width=page.board?Math.max(1,desk.clientWidth):Math.round(page.width*scale);
  const height=page.board?Math.max(1,desk.clientHeight):Math.round(page.height*scale);
  const dpr=Math.min(devicePixelRatio||1,2.25,3600/Math.max(width,height));
  sheet.style.width=width+'px';
  sheet.style.height=height+'px';
  const w=Math.max(1,Math.round(width*dpr)),h=Math.max(1,Math.round(height*dpr));
  if(sheet.width!==w||sheet.height!==h) {
    sheet.width=sheetBase.width=w;
    sheet.height=sheetBase.height=h;
    paintedScene=null;
    overlayVisible=false;
  }
  $('sheet-frame').classList.toggle('oversize',!page.board&&width>desk.clientWidth-20);
  paintZoom();
  schedulePaint();
}

function schedulePaint() {
  if(frame) return;
  frame=requestAnimationFrame(()=>{
    frame=0;
    if(view!=='editor'||!page) return;
    paintEditor();
  });
}

function paintEditor() {
  const width=sheet.clientWidth,height=sheet.clientHeight;
  if(!width||!height) return;
  const dark=darkPaper(page), camera=page.board?page.camera:null;
  const elements=pointer?.remaining??page.elements;
  const options={dark,camera,width,height,background:activeBackground,zoom:scale};
  const renderLayer=page.board?renderBoard:renderSurface;
  const sameSurface=paintedScene?.page===page&&paintedScene.camera===camera&&paintedScene.width===width
    &&paintedScene.height===height&&paintedScene.dark===dark&&paintedScene.paper===page.paper
    &&paintedScene.color===page.backgroundColor&&paintedScene.background===activeBackground;
  if(!sameSurface||paintedScene.elements!==elements) {
    const append=sameSurface&&sceneAppend?.previous===paintedScene.elements&&sceneAppend.next===elements;
    renderLayer(sheetBase,page,{...options,layer:append?'append':'base',elements:append?sceneAppend.items:elements});
    paintedScene={page,camera,width,height,dark,paper:page.paper,color:page.backgroundColor,background:activeBackground,elements};
  }
  sceneAppend=null;
  const floating=pointer?.transform;
  const selecting=pointer?.type==='box';
  const selectionPath=pointer?.type==='lasso'?pointer.points:null;
  const box=selecting?boxFromPoints(pointer.start,pointer.last):floating?transformedBounds(pointer.box,floating):selectionBounds();
  const hasOverlay=Boolean(pointer?.draft||floating||box||selectionPath);
  if(hasOverlay||overlayVisible) {
    renderLayer(sheet,page,{...options,layer:'overlay',draft:pointer?.draft,floating,selection:box,selecting,selectionPath});
    overlayVisible=hasOverlay;
  }
  if(page.board&&minimapOpen) paintMinimap(width,height,dark);
  paintSelectionControls(box,width,height);
}

function paintSelectionControls(box,width,height) {
  const actions=$('selection-tools'), handle=$('selection-handle');
  actions.hidden=!selection.size||!box||Boolean(pointer)||tool!=='lasso';
  handle.hidden=actions.hidden;
  if(actions.hidden) return;
  actions.querySelector('[data-action="selection-colors"]').disabled=!page.elements.some(item=>selection.has(item.id)&&elementColor(item));
  const screen=(x,y)=>page.board?project({x,y},page.camera,width,height):{x:x*scale,y:y*scale};
  const a=screen(box.left,box.top),b=screen(box.right,box.bottom);
  actions.style.left=Math.max(2,Math.min(width-actions.offsetWidth-2,a.x))+'px';
  actions.style.top=Math.max(2,Math.min(height-34,a.y-37))+'px';
  handle.hidden=b.x<0||b.x>width+10||b.y<0||b.y>height+10;
  if(!handle.hidden) {
    handle.style.left=Math.min(width-5,b.x)+'px';
    handle.style.top=Math.min(height-5,b.y)+'px';
  }
}

function chooseBackground() {
  const revision=++backgroundRequest;
  activeBackground=backgrounds.get(page.id)??null;
  if(!page.pdf||activeBackground) return;
  const origin=page;
  pdfBackground(page).then(image=>{
    if(revision!==backgroundRequest||page!==origin) return;
    backgrounds.clear();
    backgrounds.set(origin.id,image);
    activeBackground=image;
    schedulePaint();
  }).catch(()=>{
    if(revision===backgroundRequest) toast('This PDF page could not be rendered.');
  });
}

function render() {
  paintHeader();
  sidebar();
  const editing=view==='editor';
  $('app').dataset.view=editing?'editor':'library';
  $('workbench').hidden=!editing;
  $('editor').hidden=!editing;
  $('library-view').hidden=editing;
  desk.classList.toggle('is-board',Boolean(editing&&page.board));
  $('minimap').hidden=!(editing&&page.board&&minimapOpen);
  if(editing) {
    paintedScene=null;
    minimapCamera=null;
    libraryObserver.disconnect();
    sheet.setAttribute('aria-label',page.board?'Writable infinite whiteboard':'Writable notebook page');
    renderToolbar();
    renderStatus();
    renderPages();
    sizeSheet();
  } else {
    $('pages-panel').hidden=true;
    thumbObserver.disconnect();
    renderLibrary();
  }
}

function switchPage(p,{remember=true}={}) {
  if(!p) return;
  cancelPointer();
  boardTouches.clear();
  touchGesture=null;
  mapDrag=null;
  page=p;
  if(tool==='sticky'&&!page.board) tool='pen';
  notebook.pageId=p.id;
  selection.clear();
  chooseBackground();
  desk.scrollTop=0;
  desk.scrollLeft=0;
  render();
  if(remember) persist();
}

function openNotebook(bookId,pageId) {
  const book=workspace.notebooks.find(item=>item.id===bookId&&!item.trashed);
  if(!book) return;
  if(view==='editor'&&book===notebook&&(!pageId||page.id===pageId)) return;
  if(!openTabs.includes(book.id)) openTabs.push(book.id);
  view='editor';
  editorLibraryOpen=false;
  notebook=book;
  notebook.openedAt=Date.now();
  workspace.activeId=book.id;
  if(isCompact.matches) { libraryOpen=false; pagesOpen=false; }
  switchPage(book.pages.find(p=>p.id===(pageId??book.pageId))??book.pages[0]);
}

function closeTab(id) {
  const index=openTabs.indexOf(id);
  if(index<0) return;
  openTabs.splice(index,1);
  if(view==='editor'&&notebook.id===id) {
    const neighbor=openTabs[index]??openTabs[index-1];
    if(neighbor) openNotebook(neighbor);
    else showLibrary(filter);
  } else paintHeader();
}

function showLibrary(key) {
  cancelPointer();
  boardTouches.clear();
  touchGesture=null;
  mapDrag=null;
  view='library';
  if(key!==filter) viewOptions.type='all';
  filter=key;
  if(isCompact.matches) libraryOpen=false;
  render();
}

function setCamera(camera) {
  if(!page?.board) return;
  page.camera=camera;
  scale=camera.zoom;
  paintZoom();
  schedulePaint();
  if(minimapOpen) schedulePreviews();
  clearTimeout(cameraTimer);
  cameraTimer=setTimeout(()=>{ cameraTimer=0; persist(); },240);
}

function fitBoard() {
  const bounds=contentBounds(page.elements);
  setCamera(bounds?cameraAt(bounds,sheet.clientWidth,sheet.clientHeight,52,2):{x:0,y:0,zoom:1});
}

function zoomBoard(zoom,point={x:sheet.clientWidth/2,y:sheet.clientHeight/2}) {
  setCamera(zoomAround(page.camera,point,zoom,sheet.clientWidth,sheet.clientHeight));
}

function paintMinimap(sheetWidth,sheetHeight,dark) {
  if(minimapCamera&&minimapViewport?.overview===minimapCamera&&minimapViewport.camera===page.camera
    &&minimapViewport.width===sheetWidth&&minimapViewport.height===sheetHeight) return;
  const canvas=$('minimap-preview'), width=canvas.width, height=canvas.height;
  const visible=viewportBounds(page.camera,sheetWidth,sheetHeight);
  if(!minimapCamera) {
    const content=contentBounds(page.elements);
    const bounds=content?{
      left:Math.min(visible.left,content.left),top:Math.min(visible.top,content.top),
      right:Math.max(visible.right,content.right),bottom:Math.max(visible.bottom,content.bottom)
    }:visible;
    minimapCamera=mapDrag?.camera??cameraAt(bounds,width,height,17,1,.000001);
    renderBoard(canvas,page,{camera:minimapCamera,width,height,hidePattern:true,dark});
  }
  const a=project({x:visible.left,y:visible.top},minimapCamera,width,height);
  const b=project({x:visible.right,y:visible.bottom},minimapCamera,width,height);
  const rect=$('minimap-viewport').style;
  rect.left=a.x/width*100+'%';
  rect.top=a.y/height*100+'%';
  rect.width=(b.x-a.x)/width*100+'%';
  rect.height=(b.y-a.y)/height*100+'%';
  minimapViewport={overview:minimapCamera,camera:page.camera,width:sheetWidth,height:sheetHeight};
}

function miniPoint(event) {
  const canvas=$('minimap-preview'), bounds=canvas.getBoundingClientRect();
  return unproject({x:(event.clientX-bounds.left)*canvas.width/bounds.width,y:(event.clientY-bounds.top)*canvas.height/bounds.height},
    mapDrag.camera,canvas.width,canvas.height);
}

function panFromMinimap(event) {
  if(!mapDrag||event.pointerId!==mapDrag.id||!page?.board) return;
  setCamera({...miniPoint(event),zoom:page.camera.zoom});
}

function screenPoint(event,bounds=sheet.getBoundingClientRect()) {
  return {x:event.clientX-bounds.left,y:event.clientY-bounds.top};
}

function touchAnchor() {
  const [a,b]=boardTouches.values();
  return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}:{...a,distance:1};
}

function resetTouchGesture() {
  if(!boardTouches.size) { touchGesture=null; return; }
  const anchor=touchAnchor();
  touchGesture={anchor,camera:page.camera};
}

function moveBoardTouch(event) {
  if(!boardTouches.has(event.pointerId)||!touchGesture) return false;
  boardTouches.set(event.pointerId,screenPoint(event));
  const current=touchAnchor();
  const {anchor,camera}=touchGesture;
  const width=sheet.clientWidth,height=sheet.clientHeight;
  const next=zoomAround(camera,anchor,camera.zoom*current.distance/anchor.distance,width,height);
  setCamera({x:next.x+(anchor.x-current.x)/next.zoom,y:next.y+(anchor.y-current.y)/next.zoom,zoom:next.zoom});
  return true;
}

function selectionBounds() {
  if(!selection.size) return null;
  const bounds=contentBounds(page.elements.filter(item=>selection.has(item.id)));
  return bounds?selectionOutline(bounds):null;
}

function selectionOutline({left,top,right,bottom}) {
  const padding=7/scale;
  return {left:left-padding,top:top-padding,right:right+padding,bottom:bottom+padding};
}

function transformedBounds(box,{x,y,dx,dy,factor}) {
  return selectionOutline({left:x+(box.left-x)*factor+dx,top:y+(box.top-y)*factor+dy,
    right:x+(box.right-x)*factor+dx,bottom:y+(box.bottom-y)*factor+dy});
}

function applySelectionTransform(transform) {
  if(transform.factor===1&&!transform.dx&&!transform.dy) return;
  replaceElements(page.elements.map(item=>selection.has(item.id)?transformedElement(item,transform):item));
}

function startTransform(base,type) {
  const items=page.elements.filter(item=>selection.has(item.id));
  const box=contentBounds(items);
  if(!box) return;
  pointer={...base,type,box,remaining:page.elements.filter(item=>!selection.has(item.id)),
    transform:{items,x:box.left,y:box.top,dx:0,dy:0,factor:1}};
  if(type==='resize') pointer.limits=selectionScaleLimits(items);
}

function startResize(event) {
  if(pointer||dialog.open||event.button!==0||!selection.size) return;
  event.preventDefault();
  closeMenu();
  const point=pointFrom(event);
  startTransform({id:event.pointerId,pointerType:event.pointerType,start:point,last:point},'resize');
  if(pointer) sheet.setPointerCapture(event.pointerId);
  schedulePaint();
}

function resizeSelection(value) {
  if(!selection.size) return;
  const items=page.elements.filter(item=>selection.has(item.id));
  const box=contentBounds(items);
  if(!box) return;
  const {min,max}=selectionScaleLimits(items);
  applySelectionTransform({x:box.left,y:box.top,dx:0,dy:0,factor:Math.max(min,Math.min(max,value))});
}

function pointFrom(event,bounds=sheet.getBoundingClientRect()) {
  const position=page.board?unproject(screenPoint(event,bounds),page.camera,bounds.width,bounds.height):
    {x:Math.max(0,Math.min(page.width,(event.clientX-bounds.left)*page.width/bounds.width)),
      y:Math.max(0,Math.min(page.height,(event.clientY-bounds.top)*page.height/bounds.height))};
  return {...position,p:event.pointerType==='pen'?event.pressure||.035:.5,tiltX:event.tiltX??0,tiltY:event.tiltY??0};
}

function startPointer(event) {
  if(pointer?.pointerType==='touch'&&event.pointerType==='pen') cancelPointer();
  if(pointer||dialog.open) return;
  if(page.board&&event.pointerType==='touch') {
    event.preventDefault();
    boardTouches.set(event.pointerId,screenPoint(event));
    sheet.setPointerCapture(event.pointerId);
    resetTouchGesture();
    return;
  }
  const stylusEraser=event.pointerType==='pen'&&(event.button===5||(event.buttons&32));
  if(event.button!==0&&event.button!==1&&!stylusEraser) return;
  if(boardTouches.size) {
    if(event.pointerType!=='pen') return;
    boardTouches.clear();
    touchGesture=null;
  }
  event.preventDefault();
  closeMenu();
  const point=pointFrom(event);
  const instrument=stylusEraser?'eraser':(spacePan||event.button===1)?'hand':tool;
  if(instrument==='text') {
    const existing=page.elements.findLast(item=>item.kind==='text'&&hitElement(item,point,3));
    textDialog(point,existing);
    return;
  }
  if(instrument==='sticky') {
    const existing=page.elements.findLast(item=>item.kind==='sticky'&&hitElement(item,point));
    stickyDialog(point,existing);
    return;
  }
  if(instrument==='image') { placeImage(point); return; }
  const base={id:event.pointerId,pointerType:event.pointerType,start:point,last:point};
  if(instrument==='hand') {
    pointer={...base,type:'pan',clientX:event.clientX,clientY:event.clientY,scrollX:desk.scrollLeft,scrollY:desk.scrollTop,camera:page.camera};
    sheet.classList.add('panning');
  }
  if(instrument==='pen'||instrument==='marker') {
    const {color,size:w,profile}=TOOL_SETTINGS[instrument];
    pointer={...base,type:'stroke',draft:{id:uid(),kind:instrument,color,w,points:[point],profile,...penOptions[profile]}};
  }
  if(instrument==='shape') {
    const {color,size:w,mode}=TOOL_SETTINGS.shape;
    pointer={...base,type:'shape',draft:{id:uid(),kind:'shape',mode,color,w,x:point.x,y:point.y,x2:point.x,y2:point.y}};
  }
  if(instrument==='eraser') {
    pointer={...base,type:'erase',remaining:page.elements};
    erase(point,point);
  }
  if(instrument==='lasso') {
    const bounds=selectionBounds();
    if(bounds&&intersects(bounds,boxFromPoints(point,point))) startTransform(base,'move');
    else {
      selection.clear();
      pointer=lassoMode==='freehand'?{...base,type:'lasso',points:[point],travel:0}:{...base,type:'box'};
    }
  }
  if(pointer) sheet.setPointerCapture(event.pointerId);
  schedulePaint();
}

function erase(from,to) {
  const radius=TOOL_SETTINGS.eraser.size/2;
  const area=boxFromPoints(from,to,radius);
  const dx=to.x-from.x,dy=to.y-from.y;
  const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/(radius*.9)));
  const samples=Array.from({length:steps},(_,i)=>({x:from.x+dx*(i+1)/steps,y:from.y+dy*(i+1)/steps}));
  const retained=pointer.remaining.filter(item=>!intersects(area,elementBounds(item))||!samples.some(point=>hitElement(item,point,radius)));
  if(retained.length!==pointer.remaining.length) pointer.remaining=retained;
}

function movePointer(event) {
  if(moveBoardTouch(event)) return;
  if(!pointer||pointer.id!==event.pointerId) return;
  if(pointer.type==='pan') {
    const dx=pointer.clientX-event.clientX,dy=pointer.clientY-event.clientY;
    if(page.board) {
      const camera=pointer.camera;
      setCamera({x:camera.x+dx/camera.zoom,y:camera.y+dy/camera.zoom,zoom:camera.zoom});
    } else {
      desk.scrollLeft=pointer.scrollX+dx;
      desk.scrollTop=pointer.scrollY+dy;
    }
    return;
  }
  const bounds=sheet.getBoundingClientRect();
  const point=pointFrom(event,bounds);
  if(pointer.type==='stroke') {
    const samples=event.getCoalescedEvents?.()??[];
    for(const sample of samples.length?samples:[event]) {
      const next=pointFrom(sample,bounds), previous=pointer.draft.points.at(-1);
      if(Math.hypot(next.x-previous.x,next.y-previous.y)<.16/Math.max(.2,scale)) continue;
      if(event.type==='pointerup'&&event.pointerType==='pen'&&sample.pressure===0) next.p=previous.p;
      pointer.draft.points.push(next);
    }
  }
  if(pointer.type==='shape') {
    pointer.draft.x2=point.x;
    pointer.draft.y2=point.y;
    if(event.shiftKey&&['rectangle','ellipse'].includes(pointer.draft.mode)) {
      const dx=point.x-pointer.start.x,dy=point.y-pointer.start.y,size=Math.max(Math.abs(dx),Math.abs(dy));
      pointer.draft.x2=pointer.start.x+size*(Math.sign(dx)||1);
      pointer.draft.y2=pointer.start.y+size*(Math.sign(dy)||1);
    }
  }
  if(pointer.type==='lasso') {
    const samples=event.getCoalescedEvents?.()??[];
    for(const sample of samples.length?samples:[event]) {
      const next=pointFrom(sample,bounds),previous=pointer.points.at(-1);
      const distance=Math.hypot(next.x-previous.x,next.y-previous.y)*scale;
      if(distance>=2) {
        pointer.points.push(next);
        pointer.travel+=distance;
      }
    }
  }
  if(pointer.type==='move') {
    pointer.transform.dx=point.x-pointer.start.x;
    pointer.transform.dy=point.y-pointer.start.y;
  }
  if(pointer.type==='resize') {
    const {start,box,limits}=pointer;
    const width=Math.max((box.right-box.left),12/scale),height=Math.max((box.bottom-box.top),12/scale);
    const delta=((point.x-start.x)*width+(point.y-start.y)*height)/(width*width+height*height);
    pointer.transform.factor=Math.max(limits.min,Math.min(limits.max,1+delta));
  }
  if(pointer.type==='erase') erase(pointer.last,point);
  pointer.last=point;
  schedulePaint();
}

function finishPointer(event) {
  if(boardTouches.delete(event.pointerId)) { resetTouchGesture(); return; }
  if(!pointer||pointer.id!==event.pointerId) return;
  if(pointer.type!=='pan') movePointer(event);
  const completed=pointer;
  pointer=null;
  sheet.classList.remove('panning');
  if(completed.type==='stroke'||(completed.type==='shape'&&Math.hypot(completed.last.x-completed.start.x,completed.last.y-completed.start.y)>3)) {
    appendElements([completed.draft]);
  }
  if(completed.type==='box'||completed.type==='lasso') {
    const distance=completed.type==='lasso'?completed.travel:
      Math.hypot(completed.last.x-completed.start.x,completed.last.y-completed.start.y)*scale;
    if(distance<4) {
      const item=page.elements.findLast(item=>hitElement(item,completed.last,6/scale));
      if(item) selection.add(item.id);
    } else if(completed.type==='lasso') {
      const region=lassoRegion(completed.points);
      if(region) for(const item of page.elements) if(lassoHits(item,region)) selection.add(item.id);
    } else {
      const area=boxFromPoints(completed.start,completed.last);
      for(const item of page.elements) if(intersects(area,elementBounds(item))) selection.add(item.id);
    }
  }
  if(completed.type==='erase'&&completed.remaining!==page.elements) replaceElements(completed.remaining);
  if(completed.transform) applySelectionTransform(completed.transform);
  schedulePaint();
}

function cancelPointer() {
  if(!pointer) return;
  const {id}=pointer;
  pointer=null;
  sheet.classList.remove('panning');
  if(sheet.hasPointerCapture(id)) sheet.releasePointerCapture(id);
  schedulePaint();
}

function changeTool(next) {
  cancelPointer();
  if(next==='image') {
    tool='image';
    selection.clear();
    renderToolbar();
    schedulePaint();
    placeImage(null);
    return;
  }
  tool=next;
  if(next!=='lasso') selection.clear();
  renderToolbar();
  schedulePaint();
}

function traverseHistory(direction) {
  cancelPointer();
  const stack=undoStack(), from=stack[direction], to=stack[direction==='undo'?'redo':'undo'];
  if(!from.length) return;
  to.push(page.elements);
  page.elements=from.pop();
  selection.clear();
  commitElements();
}

function copySelection() {
  if(!selection.size) return;
  clipboard=clone(page.elements.filter(item=>selection.has(item.id)));
  toast('Selection copied');
}

function pasteSelection() {
  if(!clipboard.length) return;
  const copies=clone(clipboard);
  selection.clear();
  const bounds=contentBounds(copies);
  const inView=page.board&&intersects(bounds,viewportBounds(page.camera,sheet.clientWidth,sheet.clientHeight));
  const dx=page.board&&!inView?page.camera.x-(bounds.left+bounds.right)/2:17;
  const dy=page.board&&!inView?page.camera.y-(bounds.top+bounds.bottom)/2:17;
  for(const item of copies) {
    item.id=uid();
    translateElement(item,dx,dy);
    selection.add(item.id);
  }
  tool='lasso';
  appendElements(copies);
  renderToolbar();
}

function removeSelection() {
  if(!selection.size) return;
  replaceElements(page.elements.filter(item=>!selection.has(item.id)));
  selection.clear();
  schedulePaint();
}

function elementColor(item) {
  return item.kind==='sticky'?item.fill:item.color;
}

function saveCustomColors() {
  try { localStorage.setItem('papertrail.custom-colors',JSON.stringify(customColors)); } catch {}
}

function useToolColor(color) {
  TOOL_SETTINGS[tool].color=color;
  if(tool==='pen') savePenPreferences();
  renderToolbar();
}

function customColorDialog(previous=null) {
  const title=previous?'Edit custom color':'Add custom color';
  modal(title,`<label>Color<input class="color-field" type="color" name="color" value="${previous??TOOL_SETTINGS[tool].color}" autofocus></label>
    ${previous?button('palette-remove:'+previous,'trash','Remove color','danger'):''}`,
  {label:previous?'Save color':'Add color',action:data=>{
    const color=hexColor(data.get('color'));
    if(!color) return false;
    if(previous!==color) {
      const position=previous?customColors.indexOf(previous):customColors.length;
      if(previous) customColors.splice(position,1);
      if(!Object.hasOwn(SWATCHES,color)&&!customColors.includes(color)) customColors.splice(position,0,color);
      if(previous) {
        for(const settings of Object.values(TOOL_SETTINGS)) if(settings.color===previous) settings.color=color;
        savePenPreferences();
      }
      saveCustomColors();
    }
    useToolColor(color);
  }});
}

function removeCustomColor(color) {
  customColors=customColors.filter(slot=>slot!==color);
  const defaults={pen:'#302b43',marker:'#f4c851',shape:'#7658c4',text:'#302b43'};
  for(const [instrument,original] of Object.entries(defaults)) {
    if(TOOL_SETTINGS[instrument].color===color) TOOL_SETTINGS[instrument].color=original;
  }
  savePenPreferences();
  saveCustomColors();
  dialog.close();
  renderToolbar();
}

function selectionColorMenu(anchor) {
  const colors=new Set(page.elements.filter(item=>selection.has(item.id)).map(elementColor).filter(Boolean));
  const extra=customColors.filter(color=>!Object.hasOwn(SELECTION_COLORS,color));
  showMenu(anchor,[
    ...[...Object.entries(SELECTION_COLORS),...extra.map(color=>[color,'Custom '+color.toUpperCase()])].map(([color,label])=>option('selection-color:'+color,label,null,{
      swatch:color,checked:colors.size===1&&colors.has(color)
    })),
    null,option('selection-custom','Custom color…','color')
  ]);
}

function recolorSelection(value) {
  const color=hexColor(value);
  if(!color) return;
  const changed=page.elements.map(item=>{
    if(!selection.has(item.id)||!elementColor(item)) return item;
    if(elementColor(item)===color&&(item.kind!=='shape'||!item.fill||item.fill===color)) return item;
    if(item.kind==='sticky') return {...item,fill:color};
    return {...item,color,...(item.kind==='shape'&&item.fill?{fill:color}:{})};
  });
  if(changed.some((item,index)=>item!==page.elements[index])) replaceElements(changed);
}

function selectionColorDialog() {
  const item=page.elements.find(item=>selection.has(item.id)&&elementColor(item));
  if(!item) return;
  const color=hexColor(elementColor(item))??TOOL_SETTINGS.pen.color;
  modal('Selection color',`<label>Color<input class="color-field" type="color" name="color" value="${color}" autofocus></label>`,
    {label:'Apply color',action:data=>recolorSelection(data.get('color'))});
}

function zoomTo(next) {
  if(page.board) {
    if(next==='fit') fitBoard();
    else zoomBoard(next);
    return;
  }
  const current=scale;
  const {scrollTop,scrollLeft}=desk;
  zoom=next;
  sizeSheet();
  if(current!==scale) {
    desk.scrollTop=scrollTop*scale/current;
    desk.scrollLeft=scrollLeft*scale/current;
  }
}

function zoomBy(direction) {
  const steps=page.board?BOARD_ZOOMS:ZOOM_STEPS;
  const levels=direction>0?steps:steps.toReversed();
  const next=levels.find(value=>direction*(value-scale)>.001);
  if(next) zoomTo(next);
}

function showMenu(anchor,items) {
  const same=anchor===menuAnchor&&!menu.hidden;
  closeMenu();
  if(same) return;
  menuAnchor=anchor;
  anchor.setAttribute('aria-expanded','true');
  anchor.closest('.page-row')?.classList.add('menu-open');
  menu.innerHTML=items.map(item=>item?`<button type="button" data-action="${item.action}" class="${item.danger?'danger':''}"
    ${item.disabled?'disabled':''} ${item.checked===undefined?'':`aria-pressed="${item.checked}"`}>
    ${item.swatch?`<i class="menu-swatch" style="--swatch:${item.swatch}"></i>`:item.icon?icon(item.icon,16):''}
    <span>${esc(item.label)}</span>${item.checked?icon('check',15):''}</button>`:'<div class="menu-line"></div>').join('');
  menu.hidden=false;
  const rect=anchor.getBoundingClientRect(), width=menu.offsetWidth,height=menu.offsetHeight;
  let left=Math.min(innerWidth-width-8,rect.left);
  if(left<8) left=8;
  let top=rect.bottom+5;
  if(top+height>innerHeight-8) top=rect.top-height-5;
  menu.style.left=left+'px';
  menu.style.top=Math.max(8,top)+'px';
  menu.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
}

function closeMenu(restore=false) {
  if(menu.hidden) return;
  menu.hidden=true;
  menuAnchor?.removeAttribute('aria-expanded');
  menuAnchor?.closest('.page-row')?.classList.remove('menu-open');
  if(restore) menuAnchor?.focus({preventScroll:true});
  menuAnchor=null;
}

const option=(action,label,icon,extra)=>({action,label,icon,...extra});

function pageMenu(anchor,p) {
  const i=notebook.pages.indexOf(p);
  const noun=p.board?'board':'page';
  showMenu(anchor,[
    option('rename-page:'+p.id,'Rename '+noun,'text'),
    option('mark-page:'+p.id,p.marked?'Remove bookmark':'Bookmark '+noun,'flag'),
    !p.pdf?option('paper-page:'+p.id,p.board?'Change background':'Change paper','template'):null,
    option('duplicate-page:'+p.id,'Duplicate '+noun,'copy'),null,
    option('move-page-up:'+p.id,'Move '+noun+' up','up',{disabled:i===0}),
    option('move-page-down:'+p.id,'Move '+noun+' down','down',{disabled:i===notebook.pages.length-1}),null,
    option('delete-page:'+p.id,'Delete '+noun,'trash',{danger:true,disabled:notebook.pages.length===1})
  ].filter((item,i,array)=>item||array[i-1]));
}

function notebookMenu(anchor,book) {
  if(book.trashed) {
    showMenu(anchor,[option('restore:'+book.id,'Restore document','undo'),
      option('purge:'+book.id,'Delete permanently','trash',{danger:true})]);
    return;
  }
  showMenu(anchor,[
    option('edit-notebook:'+book.id,book.kind==='board'?'Whiteboard settings':'Document settings',DOCUMENTS[kindOf(book)].icon),
    option('favorite:'+book.id,book.favorite?'Remove from favorites':'Add to favorites','star'),
    option('move-notebook:'+book.id,'Move to folder','folder'),null,
    option('backup:'+book.id,'Export editable backup','export'),
    option('trash:'+book.id,'Move to trash','trash',{danger:true})
  ]);
}

function modal(title,body,{label,action,danger=false,wide=false}={}) {
  closeMenu();
  if(dialog.open) dialog.close();
  openDialogAction=action;
  dialog.classList.toggle('wide-dialog',wide);
  dialog.innerHTML=`<form class="dialog-inner"><div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2>
    ${iconButton('dialog-close','close','Close dialog',{size:17})}</div>${body}
    ${action?`<div class="dialog-actions">${button('dialog-close',null,'Cancel')}
    <button type="submit" class="button ${danger?'danger':'primary'}">${esc(label??'Save')}</button></div>`:''}</form>`;
  dialog.setAttribute('aria-labelledby','dialog-title');
  dialog.showModal();
  const first=dialog.querySelector('[autofocus]');
  first?.focus();
  if(first instanceof HTMLInputElement&&first.type==='text') first.select();
}

function input(name,value='',max=120) {
  return `<input autofocus required name="${name}" type="text" value="${esc(value)}" maxlength="${max}">`;
}

function options(choices,current) {
  return Object.entries(choices).map(([id,label])=>`<option value="${id}" ${current===id?'selected':''}>${esc(label)}</option>`).join('');
}

function currentFolder() {
  return filter.startsWith('folder-')?filter.slice(7):'';
}

function addDocument(book) {
  workspace.notebooks.push(book);
  openNotebook(book.id);
}

function notebookDialog(book) {
  let cover=book?.cover??COVERS[0];
  const imported=kindOf(book??{pages:[]})==='pdf';
  modal(book&&kindOf(book)!=='notebook'?'Document settings':book?'Notebook settings':'New notebook',
  `<label>${book&&kindOf(book)!=='notebook'?'Document':'Notebook'} name${input('title',book?.title??'')}</label>
    ${imported?'':`<label>Default paper<select name="paper">${options(PAPER,book?.paper??'dot')}</select></label>
      <div class="field-grid"><label>Page size<select name="size">${options({classic:'Classic',a4:'A4',letter:'US Letter',compact:'Compact'},book?.size??'classic')}</select></label>
      <label>Orientation<select name="orientation">${options({portrait:'Portrait',landscape:'Landscape'},book?.orientation??'portrait')}</select></label></div>`}
    <span class="field-label">Cover</span><div class="cover-list">
    ${COVERS.map((color,i)=>`<button type="button" class="swatch ${cover===color?'active':''}" data-cover="${color}" aria-pressed="${cover===color}"
      aria-label="${['Violet','Teal','Clay','Blue','Gold','Plum'][i]}" style="--swatch:${color}"><span></span></button>`).join('')}</div>`,
  {label:book?'Save':'Create notebook',action:data=>{
    const title=String(data.get('title')).trim();
    if(!title) { toast('Enter a notebook name.'); return false; }
    const paper=data.get('paper')??book?.paper??'dot';
    const requested=data.get('size');
    const size=Object.hasOwn(PAPER_SIZES,requested)?requested:'classic';
    const orientation=data.get('orientation')==='landscape'?'landscape':'portrait';
    if(book) { Object.assign(book,{title,paper,cover,size,orientation,updatedAt:Date.now()}); persist(); render(); }
    else addDocument(makeNotebook(title,paper,cover,currentFolder(),size,orientation));
  }});
  for(const swatch of dialog.querySelectorAll('[data-cover]')) swatch.addEventListener('click',()=>{
    cover=swatch.dataset.cover;
    for(const option of dialog.querySelectorAll('[data-cover]')) {
      const selected=option.dataset.cover===cover;
      option.classList.toggle('active',selected);
      option.setAttribute('aria-pressed',String(selected));
    }
  });
}

function boardStyleFields(paper,background,defaults=false) {
  const color=hexColor(background);
  const preset=color?(Object.hasOwn(BOARD_COLORS,color)?color:'custom'):'auto';
  return `<div class="field-grid">
      <label>${defaults?'Default pattern':'Pattern'}<select name="paper">${options(BOARD_BACKGROUNDS,paper)}</select></label>
      <label>${defaults?'Default background color':'Background color'}<select name="boardColorMode">${options(BOARD_COLORS,preset)}</select></label>
    </div><label data-board-custom ${preset==='custom'?'':'hidden'}>Custom background color
      <input class="color-field" type="color" name="boardCustomColor" value="${color??'#fcfbfe'}"></label>`;
}

function selectedBoardColor(data) {
  const mode=data.get('boardColorMode');
  return hexColor(mode==='custom'?data.get('boardCustomColor'):mode);
}

function boardStyleDialog(p) {
  modal('Board background',boardStyleFields(p.paper,p.backgroundColor),
    {action:data=>{
      Object.assign(p,{paper:data.get('paper'),backgroundColor:selectedBoardColor(data)});
      notebook.updatedAt=Date.now();
      persist();
      renderToolbar();
      renderPages();
      schedulePaint();
    }});
}

function boardDialog(book) {
  modal(book?'Whiteboard settings':'New whiteboard',`<label>Whiteboard name${input('title',book?.title??'Untitled whiteboard')}</label>
    ${boardStyleFields(book?.paper??'dot',book?.backgroundColor,Boolean(book))}
    ${book?'':`<fieldset class="template-field"><legend>Starting layout</legend><div class="template-grid">
      ${Object.entries(BOARD_TEMPLATES).map(([id,title])=>`<label class="template-choice">
        <input type="radio" name="template" value="${id}" ${id==='blank'?'checked':''}>
        <span class="template-art ${id}" aria-hidden="true"><i></i><i></i><i></i></span>
        <span>${title}</span></label>`).join('')}</div></fieldset>`}`,
  {label:book?'Save':'Create whiteboard',wide:!book,action:data=>{
    const title=String(data.get('title')).trim();
    if(!title) { toast('Enter a whiteboard name.'); return false; }
    const paper=data.get('paper'),backgroundColor=selectedBoardColor(data);
    if(book) { Object.assign(book,{title,paper,backgroundColor,updatedAt:Date.now()}); persist(); render(); }
    else {
      const template=data.get('template');
      addDocument(makeWhiteboard(title,paper,currentFolder(),template,backgroundColor));
      if(template!=='blank') fitBoard();
    }
  }});
}

function quickNote() {
  let number=1;
  const titles=new Set(workspace.notebooks.filter(book=>!book.trashed).map(book=>book.title));
  while(titles.has(number===1?'Quick note':`Quick note ${number}`)) number++;
  const created=makeNotebook(number===1?'Quick note':`Quick note ${number}`,'ruled',DOCUMENTS.quick.color,currentFolder());
  created.kind='quick';
  created.pages[0].title='Quick note';
  addDocument(created);
}

function folderDialog() {
  modal('New folder',`<label>Folder name${input('title')}</label>`,{label:'Create folder',action:data=>{
    const title=String(data.get('title')).trim();
    if(!title) { toast('Enter a folder name.'); return false; }
    const created={id:uid(),title};
    workspace.folders.push(created);
    persist();
    showLibrary('folder-'+created.id);
  }});
}

function moveNotebookDialog(book) {
  modal('Move document',`<label>Folder<select name="folder" autofocus><option value="">No folder</option>
    ${workspace.folders.map(folder=>`<option value="${folder.id}" ${book.folder===folder.id?'selected':''}>${esc(folder.title)}</option>`).join('')}
    </select></label>`,{label:'Move document',action:data=>{
    book.folder=data.get('folder');
    persist();
    render();
  }});
}

function addPageDialog() {
  const board=notebook.kind==='board';
  const name=board?'Board':'Page';
  modal('Add '+name.toLowerCase(),`<label>${name} name${input('title',`${name} ${notebook.pages.length+1}`)}</label>
    ${board?boardStyleFields(notebook.paper,notebook.backgroundColor):
      `<label>Paper<select name="paper">${options(PAPER,notebook.paper)}</select></label>`}`,
  {label:'Add '+name.toLowerCase(),action:data=>{
    const title=String(data.get('title')).trim();
    if(!title) { toast('Enter a '+name.toLowerCase()+' name.'); return false; }
    if(notebook.pages.length>=300) { toast('This document already has 300 '+name.toLowerCase()+'s.'); return false; }
    const paper=data.get('paper');
    const created=board?makeBoardPage(title,paper,'blank',selectedBoardColor(data)):makeNotebookPage(notebook,title,paper);
    notebook.pages.splice(notebook.pages.indexOf(page)+1,0,created);
    notebook.updatedAt=Date.now();
    switchPage(created);
  }});
}

function textDialog(point,item) {
  const {color,size,font}=TOOL_SETTINGS.text;
  modal(item?'Edit text':'Add text',`<label>Text<textarea name="value" maxlength="2900" required autofocus>${esc(item?.value??'')}</textarea></label>
    <label>Style<select name="font"><option value="sans" ${(item?.font??font)==='sans'?'selected':''}>Typed</option>
    <option value="hand" ${(item?.font??font)==='hand'?'selected':''}>Handwritten</option></select></label>`,
  {label:item?'Update text':'Add text',action:data=>{
    const value=String(data.get('value')).trim();
    if(!value) { toast('Enter some text.'); return false; }
    const chosenFont=data.get('font');
    TOOL_SETTINGS.text.font=chosenFont;
    if(item) replaceElements(page.elements.map(entry=>entry===item?{...item,value,font:chosenFont}:entry));
    else {
      const x=page.board?point.x:Math.max(0,Math.min(point.x,page.width*.86));
      const y=page.board?point.y:Math.max(0,Math.min(point.y,page.height-size));
      appendElements([{id:uid(),kind:'text',x,y,maxWidth:page.board?410:Math.max(1,page.width-x-12),value,size,color,font:chosenFont}]);
    }
  }});
}

function stickyDialog(point,item) {
  const fillColor=item?.fill??lastStickyColor;
  const colors=Object.hasOwn(STICKY_COLORS,fillColor)?STICKY_COLORS:{...STICKY_COLORS,[fillColor]:'Custom'};
  modal(item?'Edit sticky note':'New sticky note',`<label>Note<textarea name="value" maxlength="1200" required autofocus>${esc(item?.value??'')}</textarea></label>
    <label>Color<select name="fill">${options(colors,fillColor)}</select></label>`,
  {label:item?'Update note':'Add note',action:data=>{
    const value=String(data.get('value')).trim();
    if(!value) { toast('Enter some text for the note.'); return false; }
    const fill=data.get('fill');
    lastStickyColor=fill;
    const note=item?{...item,value,fill}:sticky(point.x,point.y,value,fill);
    note.height=Math.min(30_000,stickyHeight(note));
    if(item) replaceElements(page.elements.map(entry=>entry===item?note:entry));
    else appendElements([note]);
  }});
}

function savePenPreferences() {
  try { localStorage.setItem('papertrail.pen',JSON.stringify({active:TOOL_SETTINGS.pen,profiles:penOptions})); }
  catch {}
}

function loadPenPreferences() {
  try {
    const saved=JSON.parse(localStorage.getItem('papertrail.pen'));
    if(!saved) return;
    const {active,profiles}=saved;
    if(Object.hasOwn(PENS,active?.profile)) TOOL_SETTINGS.pen.profile=active.profile;
    if(hexColor(active?.color)) TOOL_SETTINGS.pen.color=hexColor(active.color);
    if(Number.isFinite(active?.size)&&active.size>=1&&active.size<=28) TOOL_SETTINGS.pen.size=active.size;
    for(const [profile,settings] of Object.entries(penOptions)) {
      for(const key of Object.keys(settings)) {
        const value=profiles?.[profile]?.[key];
        if(Number.isFinite(value)&&value>=0&&value<=100) settings[key]=value;
      }
    }
  }catch {}
}

function penSettingsDialog() {
  let selected=TOOL_SETTINGS.pen.profile;
  const pending=clone(penOptions);
  modal('Pen settings',`<div class="pen-grid" aria-label="Pen style">
    ${Object.entries(PENS).map(([id,profile])=>`<button type="button" class="pen-choice" data-profile="${id}" aria-pressed="false">
      <canvas width="170" height="61" aria-hidden="true"></canvas><b>${profile.label}</b><small>${profile.description}</small></button>`).join('')}
    </div><div class="pen-controls">
    ${[['sensitivity','Pressure response'],['sharpness','Tip sharpness'],['smoothing','Stroke stabilization']].map(([name,label])=>
      `<label class="pen-slider"><span>${label}<output aria-hidden="true" data-value="${name}"></output></span>
      <input type="range" name="${name}" aria-label="${label}" min="0" max="100"></label>`).join('')}</div>`,
  {label:'Use pen',wide:true,action:()=>{
    Object.assign(penOptions,pending);
    TOOL_SETTINGS.pen.profile=selected;
    savePenPreferences();
    renderToolbar();
  }});
  const choices=[...dialog.querySelectorAll('[data-profile]')],sliders=[...dialog.querySelectorAll('input[type=range]')];
  function update() {
    for(const choice of choices) {
      const profile=choice.dataset.profile;
      choice.setAttribute('aria-pressed',String(profile===selected));
      const color=TOOL_SETTINGS.pen.color;
      drawPenPreview(choice.querySelector('canvas'),profile,pending[profile],document.documentElement.dataset.theme==='dark'?darkInk(color):color);
    }
    for(const slider of sliders) {
      slider.value=pending[selected][slider.name];
      slider.disabled=selected==='ball'&&slider.name!=='smoothing';
      slider.setAttribute('aria-valuetext',slider.value+'%');
      dialog.querySelector(`[data-value="${slider.name}"]`).textContent=slider.value+'%';
    }
  }
  for(const choice of choices) choice.addEventListener('click',()=>{ selected=choice.dataset.profile; update(); });
  for(const slider of sliders) slider.addEventListener('input',()=>{
    pending[selected][slider.name]=Number(slider.value);
    update();
  });
  update();
}

function searchDialog() {
  modal('Search workspace',`<label>Search<input type="search" id="query" placeholder="Document, board, page, or text" autofocus></label>
    <div id="search-results" class="search-results" aria-live="polite"></div>`);
  const query=$('query'), results=$('search-results');
  function resultsFor(value) {
    const q=value.toLocaleLowerCase().trim();
    const found=[];
    for(const book of workspace.notebooks) {
      if(book.trashed) continue;
      if(!q||book.title.toLocaleLowerCase().includes(q)) found.push({book,title:book.title,detail:DOCUMENTS[kindOf(book)].label});
      if(!q) continue;
      for(const p of book.pages) {
        const match=[p.title,...p.elements.filter(item=>item.kind==='text'||item.kind==='sticky').map(item=>item.value),p.searchText??'']
          .find(text=>text.toLocaleLowerCase().includes(q));
        if(match==null) continue;
        const offset=Math.max(0,match.toLocaleLowerCase().indexOf(q)-22);
        found.push({book,p,title:p.title,detail:book.title+(match===p.title?'':' · '+match.slice(offset,offset+95))});
      }
    }
    results.innerHTML=found.length?found.slice(0,75).map(({book,p,title,detail})=>`<button type="button" class="search-result"
      data-action="result:${book.id}:${p?.id??''}">${icon(DOCUMENTS[kindOf(book)].icon,17)}<span><b>${esc(title)}</b><small>${esc(detail)}</small></span></button>`).join(''):
      '<p>No matches found.</p>';
  }
  query.addEventListener('input',()=>resultsFor(query.value));
  query.addEventListener('keydown',event=>{
    if(event.key==='Enter') { event.preventDefault(); results.querySelector('button')?.click(); }
    if(event.key==='ArrowDown') { event.preventDefault(); results.querySelector('button')?.focus(); }
  });
  resultsFor('');
}

function helpDialog() {
  const rows=[['Search','Ctrl / Cmd + K'],['Undo','Ctrl / Cmd + Z'],['Redo','Ctrl / Cmd + Shift + Z'],
    ['Copy or paste selection','Ctrl / Cmd + C or V'],['Delete selection','Delete'],['Previous or next page','Page Up / Page Down'],
    ['Pan while using another tool','Hold Space'],['Zoom around pointer','Ctrl / Cmd + scroll'],
    ...TOOL_LIST.map(([,name,key])=>[name,key])];
  modal('Keyboard shortcuts',`<dl class="shortcut-list">${rows.map(([action,key])=>`<dt>${action}</dt><dd><kbd>${key}</kbd></dd>`).join('')}</dl>`);
}

function findUnusedPDFs(pages) {
  const used=new Set(workspace.notebooks.flatMap(book=>book.pages.map(p=>p.pdf?.id)));
  return [...new Set(pages.map(p=>p.pdf?.id).filter(id=>id&&!used.has(id)))];
}

function handlePageAction(action,p) {
  if(!p) return;
  const pages=notebook.pages,i=pages.indexOf(p);
  const name=p.board?'Board':'Page';
  const noun=name.toLowerCase();
  if(action==='rename-page') {
    modal('Rename '+noun,`<label>${name} name${input('title',p.title)}</label>`,{action:data=>{
      const title=String(data.get('title')).trim();
      if(!title) return false;
      p.title=title;
      notebook.updatedAt=Date.now();
      persist();
      renderPages();
      renderStatus();
    }});
  }
  if(action==='mark-page') {
    p.marked=!p.marked;
    persist();
    renderPages();
    toast(p.marked?name+' bookmarked':'Bookmark removed');
  }
  if(action==='paper-page') {
    if(p.board) { boardStyleDialog(p); return; }
    modal('Change paper',`<label>Paper<select name="paper" autofocus>${options(PAPER,p.paper)}</select></label>`,{action:data=>{
      p.paper=data.get('paper');
      notebook.updatedAt=Date.now();
      persist();
      renderPages();
      schedulePaint();
    }});
  }
  if(action==='duplicate-page') {
    if(pages.length>=300) { toast('This document already has 300 '+noun+'s.'); return; }
    const next={...clone(p),id:uid(),title:(p.title+' copy').slice(0,120)};
    pages.splice(i+1,0,next);
    notebook.updatedAt=Date.now();
    switchPage(next);
  }
  if(action==='move-page-up'||action==='move-page-down') {
    const target=i+(action==='move-page-up'?-1:1);
    if(target<0||target>=pages.length) return;
    [pages[target],pages[i]]=[pages[i],pages[target]];
    notebook.updatedAt=Date.now();
    persist();
    renderPages();
    renderStatus();
  }
  if(action==='delete-page'&&pages.length>1) {
    modal('Delete '+noun,`<p>Delete “${esc(p.title)}” from this document?</p>`,{label:'Delete '+noun,danger:true,action:()=>{
      pages.splice(i,1);
      notebook.updatedAt=Date.now();
      history.delete(p.id);
      if(p===page) switchPage(pages[Math.min(i,pages.length-1)],{remember:false});
      else { renderPages(); renderStatus(); }
      persist(findUnusedPDFs([p]));
    }});
  }
}

function handleNotebookAction(action,book) {
  if(!book) return;
  if(action==='edit-notebook') book.kind==='board'?boardDialog(book):notebookDialog(book);
  if(action==='move-notebook') moveNotebookDialog(book);
  if(action==='favorite') {
    book.favorite=!book.favorite;
    persist();
    render();
    toast(book.favorite?'Added to favorites':'Removed from favorites');
  }
  if(action==='backup') prepareExport('backup',book);
  if(action==='trash') {
    book.trashed=true;
    const tab=openTabs.indexOf(book.id);
    if(tab>=0) openTabs.splice(tab,1);
    if(workspace.activeId===book.id) workspace.activeId=null;
    persist();
    if(view==='editor'&&book===notebook) showLibrary('all');
    else render();
    toast('Document moved to trash');
  }
  if(action==='restore') {
    book.trashed=false;
    persist();
    render();
    toast('Document restored');
  }
  if(action==='purge') {
    modal('Delete permanently',`<p>Delete “${esc(book.title)}” and all of its contents permanently?</p>`,{label:'Delete document',danger:true,action:()=>{
      workspace.notebooks.splice(workspace.notebooks.indexOf(book),1);
      for(const p of book.pages) history.delete(p.id);
      persist(findUnusedPDFs(book.pages));
      render();
      toast('Document deleted');
    }});
  }
}

function progress(label,index,total) {
  toast(`${label} ${index} of ${total}…`,0);
}

let fileAction=false;
async function readImport(file) {
  if(!file||fileAction) return;
  fileAction=true;
  try {
    let imported;
    toast('Opening file…',0);
    if(/\.papertrail-library$/i.test(file.name)) {
      const library=await importLibrary(file);
      workspace.folders.push(...library.folders);
      workspace.notebooks.push(...library.notebooks);
      workspace.activeId??=library.activeId;
      persist();
      showLibrary('all');
      toast('Library imported');
      return;
    }
    if(/\.papertrail$/i.test(file.name)) imported=await importNotebook(file);
    else if(/\.pdf$/i.test(file.name)||file.type==='application/pdf') {
      imported=makeNotebook(file.name.replace(/\.pdf$/i,'').trim().slice(0,120)||'Imported PDF','blank',COVERS[3]);
      imported.pages=await importPDF(file,(index,total)=>progress('Importing page',index,total));
    } else throw new Error('Choose a PDF or an editable notebook backup.');
    addDocument(imported);
    toast('Document imported');
  } catch(error) {
    toast(error.name==='PasswordException'?'This PDF requires a password. Unlock it before importing.':error.message||'Could not import this file.');
  } finally { fileAction=false; }
}

async function exportOldLibrary() {
  if(!isLegacy||fileAction) return;
  fileAction=true;
  try {
    toast('Preparing library backup…',0);
    await saveQueue;
    await exportLibrary(workspace);
    toast('Library backup ready');
  } catch(error) {
    toast(error.message||'Could not export the library.');
  } finally { fileAction=false; }
}

async function prepareExport(format,book=notebook) {
  if(fileAction||!book) return;
  cancelPointer();
  const p=page?clone(page):null;
  const copy=clone(book);
  fileAction=true;
  try {
    toast('Preparing export…',0);
    if(format==='pdf') await exportPDF(copy,(index,total)=>progress('Exporting page',index,total));
    if(format==='png') await exportPNG(p);
    if(format==='backup') await exportNotebook(copy);
    toast('Export ready');
  } catch(error) { toast(error.message||'Could not export this file.'); }
  finally { fileAction=false; }
}

function placeImage(point) {
  imagePlacement={point,p:page};
  $('insert-image').click();
}

function invoke(button) {
  const [action,id,sub]=button.dataset.action.split(':');
  const book=workspace.notebooks.find(item=>item.id===id);
  const p=notebook?.pages.find(item=>item.id===id);
  if(!['new-menu','size-menu','shape-menu','zoom-menu','page-menu','notebook-menu','selection-colors','palette-menu'].includes(action)) closeMenu();
  switch(action) {
    case 'filter': showLibrary(id); break;
    case 'library-tab': showLibrary(filter); break;
    case 'close-tab': closeTab(id); break;
    case 'theme': changeAppearance(id); break;
    case 'notebook': openNotebook(id); break;
    case 'result': dialog.close(); openNotebook(id,sub||undefined); break;
    case 'new-menu': showMenu(button,[
      option('new-notebook','New notebook','notebooks'),option('new-board','New whiteboard','board'),
      option('quick-note','Quick note','quick'),null,option('new-folder','New folder','folder'),option('import','Import file','import')
    ]); break;
    case 'new-notebook': notebookDialog(); break;
    case 'new-board': boardDialog(); break;
    case 'quick-note': quickNote(); break;
    case 'new-folder': folderDialog(); break;
    case 'type': viewOptions.type=id; renderLibrary(); break;
    case 'layout': viewOptions.layout=id; renderLibrary(); break;
    case 'import': $('import-file').click(); break;
    case 'legacy-export': exportOldLibrary(); break;
    case 'notebook-menu': if(book) notebookMenu(button,book); break;
    case 'edit-notebook': case 'move-notebook': case 'favorite': case 'trash': case 'restore': case 'purge': case 'backup':
      handleNotebookAction(action,book); break;
    case 'page': switchPage(p); break;
    case 'previous': switchPage(notebook.pages[notebook.pages.indexOf(page)-1]); break;
    case 'next': switchPage(notebook.pages[notebook.pages.indexOf(page)+1]); break;
    case 'add-page': addPageDialog(); break;
    case 'board-style': boardStyleDialog(page); break;
    case 'page-menu': if(p) pageMenu(button,p); break;
    case 'rename-page': case 'mark-page': case 'paper-page': case 'duplicate-page': case 'move-page-up': case 'move-page-down': case 'delete-page':
      handlePageAction(action,p); break;
    case 'pages-toggle': pagesOpen=!pagesOpen; renderToolbar(); renderPages(); sizeSheet(); break;
    case 'tool': if(id==='pen'&&tool==='pen') penSettingsDialog(); else changeTool(id); break;
    case 'pen-settings': penSettingsDialog(); break;
    case 'lasso-mode':
      if(!Object.hasOwn(LASSO_MODES,id)) break;
      lassoMode=id;
      try { localStorage.setItem('papertrail.lasso-mode',id); } catch {}
      renderToolbar();
      break;
    case 'undo': case 'redo': traverseHistory(action); break;
    case 'color': useToolColor(id); break;
    case 'palette-add': customColorDialog(); break;
    case 'palette-menu': showMenu(button,customColors.map(color=>option('palette-edit:'+color,'Edit '+color.toUpperCase(),null,{swatch:color}))); break;
    case 'palette-edit': if(customColors.includes(id)) customColorDialog(id); break;
    case 'palette-remove': if(customColors.includes(id)) removeCustomColor(id); break;
    case 'size-menu': {
      const sizes={pen:[1,2,3,4,5,8,12,18,28],marker:[12,18,25,32,42],eraser:[8,15,24,36,52],
        shape:[1,2,3,5,8],text:[14,18,25,30,38,48,60]}[tool];
      showMenu(button,sizes.map(size=>option('size:'+size,size+' px',TOOL_SETTINGS[tool].size===size?'check':null)));
      break;
    }
    case 'shape-menu': showMenu(button,Object.entries(SHAPES).map(([mode,label])=>option('mode:'+mode,label,
      TOOL_SETTINGS.shape.mode===mode?'check':null))); break;
    case 'size':
      TOOL_SETTINGS[tool].size=Number(id);
      if(tool==='pen') savePenPreferences();
      renderToolbar();
      break;
    case 'mode': TOOL_SETTINGS.shape.mode=id; renderToolbar(); break;
    case 'zoom-out': zoomBy(-1); break;
    case 'zoom-in': zoomBy(1); break;
    case 'zoom-menu': showMenu(button,[option('zoom:fit',page.board?'Fit content':'Fit width','fit'),
      ...(page.board?[.1,.25,.5,.75,1,2,4]:[.5,.75,1,1.25,1.5,2])
        .map(value=>option('zoom:'+value,Math.round(value*100)+'%',Math.abs(scale-value)<.005?'check':null))]); break;
    case 'zoom': zoomTo(id==='fit'?'fit':Number(id)); break;
    case 'fit-board': fitBoard(); break;
    case 'center-board': setCamera({x:0,y:0,zoom:1}); break;
    case 'minimap-toggle':
      minimapOpen=!minimapOpen;
      $('minimap').hidden=!minimapOpen;
      minimapCamera=null;
      renderStatus();
      schedulePaint();
      break;
    case 'help-shortcuts': helpDialog(); break;
    case 'help-about':
      modal('About Slant',`<p>Copyright © 2026 fur6i</p>
        <p>Slant is an independent Windows app released under the MIT License. Third-party components have their own licenses.</p>
        <p>Slant stores your documents and preferences on this device. Microsoft Edge WebView2 and Defender SmartScreen send diagnostic or security information to Microsoft under its privacy terms.</p>
        <p>See the app’s <strong>licenses</strong> folder for the full license, privacy details, and third-party notices.</p>`);
      break;
    case 'dialog-close': dialog.close(); break;
    case 'export': prepareExport(id); break;
    case 'selection-copy': copySelection(); break;
    case 'selection-colors': selectionColorMenu(button); break;
    case 'selection-color': recolorSelection(id); break;
    case 'selection-custom': selectionColorDialog(); break;
    case 'selection-resize': resizeSelection(Number(id)); break;
    case 'selection-delete': removeSelection(); break;
  }
}

$('home').addEventListener('click',()=>showLibrary('all'));
$('library-toggle').addEventListener('click',()=>{
  if(view==='editor') editorLibraryOpen=!editorLibraryOpen;
  else libraryOpen=!libraryOpen;
  const show=view==='editor'?editorLibraryOpen:libraryOpen;
  $('library-panel').hidden=!show;
  $('library-toggle').setAttribute('aria-expanded',String(show));
  sizeSheet();
});
$('search-open').addEventListener('click',searchDialog);
$('appearance-open').addEventListener('click',event=>showMenu(event.currentTarget,[
  ...Object.entries(THEMES).map(([id,[label,glyph]])=>option('theme:'+id,label,glyph,{checked:appearance.theme===id})),
  null,option('theme:paper','Dark paper and whiteboards','page',{checked:appearance.darkPaper})
]));
systemDark.addEventListener('change',()=>{ if(appearance.theme==='system') applyAppearance(); });
$('help-open').addEventListener('click',event=>showMenu(event.currentTarget,[
  option('help-shortcuts','Keyboard shortcuts'),option('help-about','About Slant')
]));
$('export-open').addEventListener('click',event=>showMenu(event.currentTarget,[
  option('export:pdf','Document as PDF','page'),option('export:png',page.board?'Current board as PNG':'Current page as PNG','image'),
  option('export:backup','Editable notebook backup','notebooks')
]));
$('selection-tools').innerHTML=button('selection-colors','color','Color','selection-color-button')+
  iconButton('selection-resize:.8','minus','Shrink selection',{size:16})+
  iconButton('selection-resize:1.25','plus','Enlarge selection',{size:16})+
  iconButton('selection-copy','copy','Copy selection',{size:16})+
  iconButton('selection-delete','trash','Delete selection',{size:16});
$('minimap-controls').innerHTML=`<span>Canvas map</span>${iconButton('center-board','target','Reset canvas view',{size:14})}
  ${iconButton('fit-board','fit','Fit whiteboard content',{size:14})}`;

$('library-view').addEventListener('change',event=>{
  if(event.target.id==='library-sort') {
    viewOptions.sort=event.target.value;
    renderLibrary();
    $('library-sort').focus();
  }
});

document.addEventListener('click',event=>{
  const target=event.target.closest('[data-action]');
  if(target&&!target.disabled&&workspace) invoke(target);
});
document.addEventListener('pointerdown',event=>{
  if(!menu.hidden&&!menu.contains(event.target)&&!menuAnchor?.contains(event.target)) closeMenu();
});
window.addEventListener('resize',()=>closeMenu());
dialog.addEventListener('submit',event=>{
  event.preventDefault();
  if(openDialogAction&&openDialogAction(new FormData(event.target))!==false) dialog.close();
});
dialog.addEventListener('click',event=>{ if(event.target===dialog) dialog.close(); });
dialog.addEventListener('change',event=>{
  if(event.target.name==='boardColorMode') {
    dialog.querySelector('[data-board-custom]').hidden=event.target.value!=='custom';
  }
});
$('import-file').addEventListener('change',event=>{
  const file=event.target.files[0];
  event.target.value='';
  readImport(file);
});
$('insert-image').addEventListener('change',async event=>{
  const file=event.target.files[0], placement=imagePlacement;
  event.target.value='';
  imagePlacement=null;
  if(!file||!placement) return;
  try {
    const item=await readImage(file,placement.p,placement.point);
    if(placement.p!==page||view!=='editor') { toast('Return to that page before adding an image.'); return; }
    changeTool('lasso');
    selection=new Set([item.id]);
    appendElements([item]);
  } catch { toast('Could not open this image.'); }
});

for(const type of ['dragover','drop']) document.addEventListener(type,event=>{
  if(!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  if(type==='drop') readImport(event.dataTransfer.files[0]);
});

sheet.addEventListener('pointerdown',startPointer);
$('selection-handle').addEventListener('pointerdown',startResize);
sheet.addEventListener('pointermove',movePointer);
sheet.addEventListener('pointerup',finishPointer);
for(const type of ['pointercancel','lostpointercapture']) sheet.addEventListener(type,event=>{
  if(boardTouches.delete(event.pointerId)) resetTouchGesture();
  if(pointer?.id===event.pointerId) cancelPointer();
});
sheet.addEventListener('contextmenu',event=>event.preventDefault());
$('minimap-preview').addEventListener('pointerdown',event=>{
  if(!minimapCamera||event.button!==0) return;
  mapDrag={id:event.pointerId,camera:minimapCamera};
  event.currentTarget.setPointerCapture(event.pointerId);
  panFromMinimap(event);
});
$('minimap-preview').addEventListener('pointermove',panFromMinimap);
for(const type of ['pointerup','pointercancel','lostpointercapture']) $('minimap-preview').addEventListener(type,()=>{
  mapDrag=null;
  schedulePaint();
});
$('minimap-preview').addEventListener('dblclick',fitBoard);
desk.addEventListener('wheel',event=>{
  if(page.board) {
    event.preventDefault();
    const factor=event.deltaMode===1?16:event.deltaMode===2?sheet.clientHeight:1;
    const dx=event.deltaX*factor,dy=event.deltaY*factor;
    if(event.ctrlKey||event.metaKey) {
      zoomBoard(scale*Math.exp(-dy*.003),screenPoint(event));
    }else{
      const horizontal=event.shiftKey&&Math.abs(dx)<1;
      setCamera({x:page.camera.x+(horizontal?dy:dx)/scale,y:page.camera.y+(horizontal?0:dy)/scale,zoom:scale});
    }
    return;
  }
  if(!event.ctrlKey&&!event.metaKey) return;
  event.preventDefault();
  zoomTo(Math.max(.25,Math.min(3,scale*Math.exp(-event.deltaY*.004))));
},{passive:false});
new ResizeObserver(sizeSheet).observe(desk);
isCompact.addEventListener('change',event=>{
  libraryOpen=!event.matches;
  pagesOpen=!event.matches;
  minimapOpen=!event.matches;
  render();
});

document.addEventListener('keydown',event=>{
  const {key}=event;
  if(!menu.hidden) {
    if(key==='Escape') { event.preventDefault(); closeMenu(true); }
    if(key==='ArrowDown'||key==='ArrowUp') {
      event.preventDefault();
      const items=[...menu.querySelectorAll('button:not(:disabled)')];
      const next=items.indexOf(document.activeElement)+(key==='ArrowDown'?1:-1);
      items[(next+items.length)%items.length]?.focus();
    }
    if(key!=='Tab') return;
    closeMenu(true);
  }
  if(dialog.open||event.target.closest('input,textarea,select,[contenteditable]')) return;
  const command=event.ctrlKey||event.metaKey;
  const lower=key.toLowerCase();
  if(command&&lower==='k') { event.preventDefault(); searchDialog(); return; }
  if(view!=='editor'||event.altKey) return;
  if(event.code==='Space'&&!command&&!(event.target instanceof HTMLButtonElement)) {
    event.preventDefault();
    spacePan=true;
    sheet.classList.add('space-pan');
    return;
  }
  if(command) {
    if(lower==='z'||lower==='y') {
      event.preventDefault();
      traverseHistory(event.shiftKey||lower==='y'?'redo':'undo');
    }
    if(lower==='c'&&selection.size) { event.preventDefault(); copySelection(); }
    if(lower==='v'&&clipboard.length) { event.preventDefault(); pasteSelection(); }
    return;
  }
  const toolKey=TOOL_LIST.find(([, ,shortcut])=>shortcut===key.toUpperCase());
  if(toolKey&&(toolKey[0]!=='sticky'||page.board)) { event.preventDefault(); changeTool(toolKey[0]); }
  if(key==='Delete'&&selection.size) { event.preventDefault(); removeSelection(); }
  if(key==='Escape') { cancelPointer(); selection.clear(); schedulePaint(); }
  if(key==='PageUp'||key==='PageDown') {
    event.preventDefault();
    switchPage(notebook.pages[notebook.pages.indexOf(page)+(key==='PageDown'?1:-1)]);
  }
});

function releaseSpace() {
  spacePan=false;
  sheet.classList.remove('space-pan');
}
document.addEventListener('keyup',event=>{ if(event.code==='Space') releaseSpace(); });
window.addEventListener('blur',releaseSpace);
function savePendingCamera() {
  if(cameraTimer) {
    clearTimeout(cameraTimer);
    cameraTimer=0;
    persist();
  }
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden) { savePendingCamera(); flushSave(); }
});

onImageReady(()=>{
  paintedScene=null;
  minimapCamera=null;
  schedulePaint();
  if(view==='editor'&&pagesOpen) {
    for(const canvas of $('pages-panel').querySelectorAll('canvas')) {
      if(canvas.getBoundingClientRect().top<innerHeight) drawThumbnail(canvas);
    }
  }
  if(view==='library') {
    for(const canvas of $('library-view').querySelectorAll('canvas')) {
      if(canvas.getBoundingClientRect().top<innerHeight) paintLibraryPreview(canvas);
    }
  }
});

loadAppearance();
try {
  const saved=localStorage.getItem('papertrail.lasso-mode');
  if(Object.hasOwn(LASSO_MODES,saved)) lassoMode=saved;
} catch {}
try {
  const saved=JSON.parse(localStorage.getItem('papertrail.custom-colors'));
  if(Array.isArray(saved)) customColors=[...new Set(saved.map(hexColor).filter(color=>color&&!Object.hasOwn(SWATCHES,color)))];
} catch {}
try {
  workspace=await loadWorkspace();
  storedRevision=workspace.revision??0;
}
catch {
  workspace=emptyWorkspace();
  storageReady=false;
  saveStatus='offline';
  toast('Local storage is unavailable. Export backups to keep your changes.',0);
}
notebook=workspace.notebooks.find(book=>book.id===workspace.activeId&&!book.trashed);
minimapOpen=!isCompact.matches;
loadPenPreferences();
showLibrary('all');

const desktopHost=globalThis.chrome?.webview;
desktopHost?.addEventListener('message',async event=>{
  if(event.data!=='flush-save') return;
  let revision;
  do {
    savePendingCamera();
    revision=saveRevision;
    await flushSave();
  } while(revision!==saveRevision);
  desktopHost.postMessage(saveStatus==='saved'?'save-complete':'save-incomplete');
});
desktopHost?.postMessage('editor-ready');

Promise.all([document.fonts.load('600 28px Caveat'),document.fonts.load('750 28px Caveat'),document.fonts.load('650 13px Inter')]).then(()=>{
  if(view==='editor') {
    paintedScene=null;
    minimapCamera=null;
    schedulePaint();
    renderPages();
  }
  if(view==='library') renderLibrary();
}).catch(()=>{});
