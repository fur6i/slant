import { BOARD_BACKGROUNDS, clone, COVERS, hexColor, PAPER, PAPER_SIZES, readPDF, storePDFs, uid, variant } from './model.js';
import { BOARD_MAX_ZOOM, BOARD_MIN_ZOOM } from './board.js';
import { contentBounds, imageFor, renderBoard, renderSurface } from './ink.js';
import { PENS } from './pens.js';

const pdfDocuments=new Map();
const pdfBitmaps=new Map();
let renderer;
let writer;

async function pdfRenderer() {
  renderer ??= import('/vendor/pdf.mjs').then(pdfjs => {
    pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdf.worker.mjs';
    return pdfjs;
  });
  return renderer;
}

async function openPDF(bytes) {
  const pdfjs=await pdfRenderer();
  return pdfjs.getDocument({
    data:bytes.slice(0), cMapUrl:'/vendor/cmaps/', cMapPacked:true, standardFontDataUrl:'/vendor/standard_fonts/',
    wasmUrl:'/vendor/wasm/', isEvalSupported:false
  }).promise;
}

function getPDF(id) {
  if(!pdfDocuments.has(id)) {
    const pending=readPDF(id).then(bytes=>{
      if(!bytes) throw new Error('The original PDF is missing.');
      return openPDF(bytes);
    });
    pdfDocuments.set(id,pending);
    pending.catch(()=>pdfDocuments.delete(id));
  }
  return pdfDocuments.get(id);
}

export function pdfBackground(page, quality=1.3) {
  if(!page.pdf) return Promise.resolve(null);
  const {id,index}=page.pdf;
  const key=`${id}/${index}/${quality}`;
  if(pdfBitmaps.has(key)) {
    const cached=pdfBitmaps.get(key);
    pdfBitmaps.delete(key);
    pdfBitmaps.set(key,cached);
    return cached;
  }
  const pending=(async()=>{
    const document=await getPDF(id);
    const source=await document.getPage(index);
    const view=source.getViewport({scale:1});
    const scale=Math.min(page.width*quality/view.width,2600/Math.max(view.width,view.height));
    const viewport=source.getViewport({scale});
    const canvas=window.document.createElement('canvas');
    canvas.width=Math.max(1,Math.ceil(viewport.width));
    canvas.height=Math.max(1,Math.ceil(viewport.height));
    await source.render({canvas,viewport}).promise;
    return canvas;
  })();
  pdfBitmaps.set(key,pending);
  pending.catch(()=>pdfBitmaps.delete(key));
  if(pdfBitmaps.size>10) pdfBitmaps.delete(pdfBitmaps.keys().next().value);
  return pending;
}

export async function importPDF(file, progress) {
  if(file.size>100*1024*1024) throw new Error('Choose a PDF under 100 MB.');
  const id=uid();
  const bytes=await file.arrayBuffer();
  const pdf=await openPDF(bytes);
  try {
    if(pdf.numPages>300) throw new Error('Choose a PDF with 300 pages or fewer.');
    const pages=[];
    for(let index=1;index<=pdf.numPages;index++) {
      progress(index,pdf.numPages);
      const page=await pdf.getPage(index);
      const view=page.getViewport({scale:1});
      const scale=Math.min(760/view.width,1800/view.height);
      const model=variant(`Page ${index}`,'blank',Math.max(1,view.width*scale),Math.max(1,view.height*scale));
      model.pdf={id,index,originalWidth:view.width,originalHeight:view.height};
      try {
        const content=await page.getTextContent();
        model.searchText=content.items.map(item=>item.str ?? '').join(' ').slice(0,50_000);
      } catch { model.searchText=''; }
      pages.push(model);
    }
    await storePDFs([[id,bytes]]);
    return pages;
  } finally {
    await pdf.destroy();
  }
}

export function download(data,name,type) {
  const url=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}));
  const link=document.createElement('a');
  link.href=url;
  link.download=name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_') || 'Slant';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

export function canvasBlob(canvas) {
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Could not render the image.')),'image/png'));
}

async function outputCanvas(page,{overlay=false}={}) {
  const canvas=document.createElement('canvas');
  await Promise.all(page.elements.filter(item=>item.kind==='image').map(item=>imageFor(item.src).ready));
  if(page.board) {
    const bounds=contentBounds(page.elements)??{left:-380,right:380,top:-240,bottom:240};
    const width=Math.max(120,bounds.right-bounds.left+80);
    const height=Math.max(120,bounds.bottom-bounds.top+80);
    const scale=Math.min(2,2600/Math.max(width,height));
    canvas.width=Math.max(8,Math.round(width*scale));
    canvas.height=Math.max(8,Math.round(height*scale));
    renderBoard(canvas,page,{width:canvas.width,height:canvas.height,camera:{
      x:(bounds.left+bounds.right)/2,y:(bounds.top+bounds.bottom)/2,zoom:scale
    }});
    return canvas;
  }
  const scale=Math.min(2,2600/Math.max(page.width,page.height));
  canvas.width=Math.max(1,Math.ceil(page.width*scale));
  canvas.height=Math.max(1,Math.ceil(page.height*scale));
  renderSurface(canvas,page,overlay?{transparent:true}:{background:await pdfBackground(page,2)});
  return canvas;
}

export async function exportPNG(page) {
  download(await canvasBlob(await outputCanvas(page)),page.title+'.png');
}

export async function exportPDF(notebook, progress) {
  writer ??= import('/vendor/pdf-lib.mjs');
  const {PDFDocument,degrees}=await writer;
  const pdf=await PDFDocument.create();
  const sources=new Map();
  pdf.setTitle(notebook.title);
  pdf.setCreator('Slant');
  for(const [i,page] of notebook.pages.entries()) {
    progress(i+1,notebook.pages.length);
    if(page.pdf) {
      const {id,index}=page.pdf;
      if(!sources.has(id)) sources.set(id,readPDF(id).then(bytes=>PDFDocument.load(bytes)).catch(()=>null));
      const original=await sources.get(id);
      if(original) {
        const source=await (await getPDF(id)).getPage(index);
        const [x0,y0,x1,y1]=source.view;
        const rotation=(source.rotate%360+360)%360;
        const position={0:[x0,y0],90:[x1,y0],180:[x1,y1],270:[x0,y1]}[rotation];
        if(position) {
          const [output]=await pdf.copyPages(original,[index-1]);
          pdf.addPage(output);
          if(page.elements.length) {
            const image=await pdf.embedPng(await (await canvasBlob(await outputCanvas(page,{overlay:true}))).arrayBuffer());
            const sideways=rotation%180!==0;
            output.drawImage(image,{x:position[0],y:position[1],width:sideways?y1-y0:x1-x0,
              height:sideways?x1-x0:y1-y0,rotate:degrees(rotation)});
          }
          continue;
        }
      }
    }
    const raster=await outputCanvas(page);
    const output=pdf.addPage(page.board?[raster.width*.5,raster.height*.5]:
      [page.pdf?.originalWidth??page.width*.75,page.pdf?.originalHeight??page.height*.75]);
    const {width,height}=output.getSize();
    const image=await pdf.embedPng(await (await canvasBlob(raster)).arrayBuffer());
    output.drawImage(image,{x:0,y:0,width,height});
  }
  download(await pdf.save(),notebook.title+'.pdf','application/pdf');
}

function encode(bytes) {
  const array=new Uint8Array(bytes);
  if(typeof array.toBase64==='function') return array.toBase64();
  const chunks=[];
  for(let offset=0;offset<array.length;offset+=16384) {
    chunks.push(String.fromCharCode(...array.subarray(offset,offset+16384)));
  }
  return btoa(chunks.join(''));
}

function decode(encoded) {
  if(typeof Uint8Array.fromBase64==='function') return Uint8Array.fromBase64(encoded).buffer;
  const binary=atob(encoded);
  const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
  return bytes.buffer;
}

export async function exportNotebook(notebook) {
  const note=clone(notebook);
  const pdfs=await backupPDFs([note]);
  download(JSON.stringify({format:'papertrail',version:1,notebook:note,pdfs}),note.title+'.papertrail','application/json');
}

export async function exportLibrary(workspace) {
  const {notebooks,folders,activeId}=clone(workspace);
  const pdfs=await backupPDFs(notebooks);
  download(JSON.stringify({format:'papertrail-library',version:1,notebooks,folders,activeId,pdfs}),
    'Slant Library.papertrail-library','application/json');
}

async function backupPDFs(notebooks) {
  const ids=new Set(notebooks.flatMap(note=>note.pages.map(page=>page.pdf?.id)).filter(Boolean));
  const pdfs=Object.create(null);
  for(const id of ids) {
    const bytes=await readPDF(id);
    if(!bytes) throw new Error('The original PDF is missing.');
    pdfs[id]=encode(bytes);
  }
  return pdfs;
}

const color=value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);
const text=value=>typeof value==='string'&&value.length<=100_000;
const number=value=>Number.isFinite(value)&&Math.abs(value)<=1e5;
const coordinate=value=>Number.isFinite(value)&&Math.abs(value)<=1e10;
const percentage=value=>value===undefined||(Number.isFinite(value)&&value>=0&&value<=100);

function validateElement(item) {
  if(!item||typeof item!=='object') return false;
  if(item.kind==='sticky') return [item.x,item.y].every(coordinate)&&[item.width,item.height].every(number)
    &&item.width>=39.999&&item.height>=23.999&&item.width<=2000.001&&item.height<=30_000.001&&text(item.value)&&color(item.fill)
    &&(item.textScale===undefined||(number(item.textScale)&&item.textScale>0&&item.width/item.textScale>28));
  if(item.kind==='image') {
    return [item.x,item.y].every(coordinate)&&[item.width,item.height].every(number)&&item.width>0&&item.height>0
      && typeof item.src==='string' && /^data:image\/(png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/.test(item.src);
  }
  if(!color(item.color)) return false;
  if(item.kind==='text') return [item.x,item.y].every(coordinate)&&number(item.size)&&item.size>0&&text(item.value)
    && (item.rotation===undefined||number(item.rotation))&&(item.weight===undefined||number(item.weight))
    && (item.maxWidth===undefined||(number(item.maxWidth)&&item.maxWidth>0));
  if(item.kind==='shape') return [item.x,item.y,item.x2,item.y2].every(coordinate)&&number(item.w)&&item.w>0
    && ['rectangle','ellipse','line','arrow'].includes(item.mode)&&(item.fill==null||color(item.fill))
    &&(item.arrowSize===undefined||(Number.isFinite(item.arrowSize)&&item.arrowSize>0));
  return ['pen','marker'].includes(item.kind)&&number(item.w)&&item.w>0
    && (item.profile===undefined||Object.hasOwn(PENS,item.profile))&&[item.sharpness,item.sensitivity,item.smoothing].every(percentage)
    && Array.isArray(item.points)&&item.points.length>0
    && item.points.every(point=>point&&[point.x,point.y].every(coordinate)&&Number.isFinite(point.p)&&point.p>=0&&point.p<=1
      &&[point.tiltX,point.tiltY].every(value=>value===undefined||(Number.isFinite(value)&&Math.abs(value)<=90)));
}

export async function importNotebook(file) {
  if(file.size>160*1024*1024) throw new Error('Choose a backup under 160 MB.');
  const data=JSON.parse(await file.text());
  if(data?.format!=='papertrail'||data.version!==1||!data.pdfs||typeof data.pdfs!=='object')
    throw new Error('This file is not a supported notebook backup.');
  const attachments=new Map();
  const notebook=restoreNotebook(data.notebook,data.pdfs,attachments);
  await saveAttachments(attachments);
  return notebook;
}

export async function importLibrary(file) {
  if(file.size>500*1024*1024) throw new Error('Choose a library backup under 500 MB.');
  const data=JSON.parse(await file.text());
  if(data?.format!=='papertrail-library'||data.version!==1||!Array.isArray(data.notebooks)||!Array.isArray(data.folders)
    ||!data.pdfs||typeof data.pdfs!=='object') throw new Error('This file is not a supported library backup.');
  const attachments=new Map(), folderIds=new Map();
  const folders=data.folders.map(folder=>{
    if(!folder||typeof folder.id!=='string'||!text(folder.title)||folderIds.has(folder.id)) throw new Error('A folder is invalid.');
    const id=uid();
    folderIds.set(folder.id,id);
    return {id,title:folder.title.slice(0,120)};
  });
  let activeId=null;
  const notebooks=data.notebooks.map(source=>{
    const book=restoreNotebook(source,data.pdfs,attachments);
    book.folder=folderIds.get(source.folder)??'';
    book.trashed=Boolean(source.trashed);
    book.updatedAt=Number.isFinite(source.updatedAt)?source.updatedAt:0;
    if(Number.isFinite(source.openedAt)) book.openedAt=source.openedAt;
    if(source.id===data.activeId&&!book.trashed) activeId=book.id;
    return book;
  });
  await saveAttachments(attachments);
  return {notebooks,folders,activeId};
}

function saveAttachments(attachments) {
  return storePDFs([...attachments.values()].map(asset=>[asset.id,asset.bytes]));
}

function restoreNotebook(source,pdfs,attachments) {
  if(!source||!text(source.title)||!Array.isArray(source.pages)||!source.pages.length||source.pages.length>300)
    throw new Error('A document in the backup is invalid.');
  const pages=[];
  const kind=['board','quick'].includes(source.kind)?source.kind:'notebook';
  let pageId=null;
  for(const page of source.pages) {
    if(!page||!text(page.title)||!Object.hasOwn(kind==='board'?BOARD_BACKGROUNDS:PAPER,page.paper)||![page.width,page.height].every(n=>number(n)&&n>=1&&n<=2500)
      ||!Array.isArray(page.elements)||!page.elements.every(validateElement)) throw new Error('A notebook page is invalid.');
    let pdf=null;
    if(page.pdf) {
      const {id,index,originalWidth,originalHeight}=page.pdf;
      if(typeof id!=='string'||!Object.hasOwn(pdfs,id)||typeof pdfs[id]!=='string'||!Number.isInteger(index)||index<1||index>300
        ||![originalWidth,originalHeight].every(n=>number(n)&&n>0)) throw new Error('A PDF attachment is invalid.');
      if(!attachments.has(id)) attachments.set(id,{id:uid(),bytes:decode(pdfs[id])});
      pdf={id:attachments.get(id).id,index,originalWidth,originalHeight};
    }
    const rebuilt={...variant(page.title.slice(0,120),page.paper,page.width,page.height),pdf,
      elements:page.elements.map(item=>({...item,id:uid()})),marked:Boolean(page.marked),
      searchText:text(page.searchText)?page.searchText:''};
    if(kind==='board') {
      const camera=page.camera;
      rebuilt.board=true;
      rebuilt.backgroundColor=hexColor(page.backgroundColor);
      rebuilt.camera=camera&&[camera.x,camera.y].every(coordinate)&&camera.zoom>=BOARD_MIN_ZOOM&&camera.zoom<=BOARD_MAX_ZOOM
        ?{x:camera.x,y:camera.y,zoom:camera.zoom}:{x:0,y:0,zoom:1};
    }
    if(page.id===source.pageId) pageId=rebuilt.id;
    pages.push(rebuilt);
  }
  return {id:uid(),kind,title:source.title.slice(0,120),paper:Object.hasOwn(kind==='board'?BOARD_BACKGROUNDS:PAPER,source.paper)?source.paper:'dot',
    ...(kind==='board'?{backgroundColor:hexColor(source.backgroundColor)}:{}),
    size:Object.hasOwn(PAPER_SIZES,source.size)?source.size:'classic',orientation:source.orientation==='landscape'?'landscape':'portrait',
    cover:color(source.cover)?source.cover:COVERS[0],pages,pageId,folder:'',updatedAt:Date.now(),favorite:Boolean(source.favorite),trashed:false};
}

export async function readImage(file,page,point) {
  const bitmap=await createImageBitmap(file);
  try {
    const scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    const ratio=Math.min(1,page.width*.55/canvas.width,page.height*.45/canvas.height);
    const width=canvas.width*ratio,height=canvas.height*ratio;
    if(page.board) return {id:uid(),kind:'image',src:canvas.toDataURL('image/png'),width,height,
      x:point?.x??page.camera.x-width/2,y:point?.y??page.camera.y-height/2};
    return {id:uid(),kind:'image',src:canvas.toDataURL('image/png'),width,height,
      x:Math.max(0,Math.min(page.width-width,point?.x??(page.width-width)/2)),
      y:Math.max(0,Math.min(page.height-height,point?.y??(page.height-height)/2))};
  } finally { bitmap.close(); }
}
