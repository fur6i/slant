export const PAPER = { blank: 'Blank', dot: 'Dotted', ruled: 'Ruled', grid: 'Grid', cornell: 'Cornell' };
export const COVERS = ['#795ad2', '#479a88', '#c96d59', '#5877bf', '#d3a64d', '#7b627c'];
export const PAPER_SIZES = { classic:[760,980], a4:[794,1123], letter:[816,1056], compact:[600,800] };
export const BOARD_BACKGROUNDS = { dot:'Dotted', grid:'Grid', blank:'Blank' };
export const BOARD_COLORS = { auto:'Follow appearance', '#fcfbfe':'Paper', '#272624':'Charcoal',
  '#f2e5cf':'Parchment', '#dae7f1':'Ice blue', '#24453f':'Green chalkboard', custom:'Custom color' };
export const BOARD_TEMPLATES = { blank:'Empty board', brainstorm:'Mind map', tasks:'Task board' };
export const STICKY_COLORS = { '#f9e5a4':'Butter', '#dcd0ff':'Lilac', '#bce6d7':'Mint', '#fed2ca':'Peach', '#c9e1fa':'Sky' };
export const uid = () => crypto.randomUUID();
export const clone = value => structuredClone(value);
export const variant = (title, paper = 'dot', width = 760, height = 980) => ({
  id: uid(), title, paper, width, height, elements: [], pdf: null, marked: false
});

export function makeNotebook(title, paper = 'dot', cover = COVERS[0], folder = '', size = 'classic', orientation = 'portrait') {
  const book={id:uid(),kind:'notebook',title,cover,folder,paper,size,orientation,updatedAt:Date.now(),
    pages:[],pageId:null,favorite:false,trashed:false};
  book.pages.push(makeNotebookPage(book,'Untitled page',paper));
  return book;
}

export function makeNotebookPage(book,title,paper) {
  const [width,height]=PAPER_SIZES[book.size]??PAPER_SIZES.classic;
  return book.orientation==='landscape'?variant(title,paper,height,width):variant(title,paper,width,height);
}

export function kindOf(book) {
  if(book.kind==='board'||book.kind==='quick') return book.kind;
  return book.pages.some(page=>page.pdf)?'pdf':'notebook';
}

export function hexColor(value) {
  return typeof value==='string'&&/^#[a-f0-9]{6}$/i.test(value)?value.toLowerCase():null;
}

export function makeBoardPage(title,paper,template='blank',backgroundColor=null) {
  const page={...variant(title,paper),board:true,backgroundColor:hexColor(backgroundColor),camera:{x:0,y:0,zoom:1}};
  if(template==='brainstorm') {
    page.elements=[
      t(-118,-144,'One big idea',51,ink,{weight:750}),
      path([[-110,-92],[-30,-95],[39,-94],[113,-96]],'#9e82e4',3.5),
      shape('arrow',-37,-65,-212,42,'#9a85c1',2.5),
      shape('arrow',-3,-64,-3,43,'#9a85c1',2.5),
      shape('arrow',33,-65,216,42,'#9a85c1',2.5),
      sticky(-312,55,'What do we know?','#dcd0ff',200,83),
      sticky(-101,55,'What could we try?','#bce6d7',200,83),
      sticky(110,55,'What comes next?','#f9e5a4',200,83)
    ];
  }
  if(template==='tasks') {
    const labels=[['To do','#dcd0ff','Add a task'],['In progress','#c9e1fa','Move a note here'],['Done','#bce6d7','Review your work']];
    page.elements=labels.flatMap(([label,color,example],i)=>{
      const x=-348+i*238;
      return [shape('rectangle',x,-138,x+220,150,'#ded5ed',1.2,'#faf8fe'),
        t(x+16,-117,label,26,ink,{font:'sans',weight:650}),sticky(x+14,-58,example,color,192,76)];
    });
  }
  return page;
}

export function makeWhiteboard(title, paper='dot', folder='', template='blank', backgroundColor=null) {
  const book=makeNotebook(title,paper,COVERS[1],folder);
  book.kind='board';
  book.backgroundColor=hexColor(backgroundColor);
  book.pages=[makeBoardPage('Board 1',paper,template,book.backgroundColor)];
  return book;
}

export function sticky(x,y,value,fill,width=210,height=105) {
  return {id:uid(),kind:'sticky',x,y,value,fill,width,height};
}

const ink = '#302b43';
const lavender = '#7658c4';
const green = '#418d82';
const t = (x,y,value,size=27,color=ink,opts={}) => ({
  id:uid(), kind:'text', x,y,value,size,color,font:'hand', ...opts
});
const shape = (mode,x,y,x2,y2,color=lavender,w=2,fill=null) => ({
  id:uid(),kind:'shape',mode,x,y,x2,y2,color,w,fill
});
const path = (points,color=lavender,w=2.7,kind='pen') => ({
  id:uid(),kind,color,w,points:points.map(([x,y])=>({x,y,p:.5}))
});
export function emptyWorkspace() {
  return {version:1,notebooks:[],folders:[],activeId:null};
}

// Match the exact old samples so a user notebook with the same title is kept.
const legacySamples={
  'Product Design':[0,'Work','c355666cd791110c90e7bc257014ea95e66acdc6e18791b7888961d95983e8d5'],
  'Study Notes':[1,'Personal','b5d47cdc9a1bdba310f451cddb09d63d75f44c7a226a6fee281d7f70b5c4c834'],
  'Daily Journal':[1,'Personal','a1357772fdd48ea4c005713cf2abbec3ee072b3d9015ff4b4b4a92655a4dfca6']
};

export async function removeLegacySamples(workspace) {
  const sampleFolders=new Set();
  const notebooks=[];
  for(const book of workspace.notebooks) {
    const sample=Object.hasOwn(legacySamples,book.title)?legacySamples[book.title]:null;
    const sampleFolder=sample?workspace.folders[sample[0]]:null;
    if(sample&&kindOf(book)==='notebook'&&(book.size??'classic')==='classic'&&(book.orientation??'portrait')==='portrait'
      &&Object.keys(book).every(key=>['id','kind','title','cover','folder','paper','size','orientation','updatedAt',
        'openedAt','pages','pageId','favorite','trashed'].includes(key))
      &&sampleFolder?.title===sample[1]&&sampleFolder.id===book.folder) {
      const {title,cover,paper,favorite,pages}=book;
      const canonical=JSON.stringify({title,cover,paper,favorite,pages},(key,value)=>{
        if(key==='id') return undefined;
        if(value&&typeof value==='object'&&!Array.isArray(value)) {
          return Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]]));
        }
        return value;
      });
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));
      const hex=Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
      if(hex===sample[2]) {
        sampleFolders.add(book.folder);
        continue;
      }
    }
    notebooks.push(book);
  }
  if(notebooks.length===workspace.notebooks.length) return workspace;
  const used=new Set(notebooks.map(book=>book.folder));
  return {...workspace,notebooks,folders:workspace.folders.filter(folder=>!sampleFolders.has(folder.id)||used.has(folder.id)),
    activeId:notebooks.some(book=>book.id===workspace.activeId)?workspace.activeId:null};
}

let database;
function openDatabase() {
  database ??= new Promise((resolve,reject) => {
    const request = indexedDB.open('papertrail',1);
    request.onupgradeneeded = () => request.result.createObjectStore('workspace');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

export async function loadWorkspace() {
  const db=await openDatabase();
  const saved=await new Promise((resolve,reject) => {
    const request=db.transaction('workspace').objectStore('workspace').get('library');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  return saved?removeLegacySamples(saved):emptyWorkspace();
}

export async function saveWorkspace(workspace, previousRevision, removedPDFs=[]) {
  const db=await openDatabase();
  return new Promise((resolve,reject) => {
    const transaction=db.transaction('workspace','readwrite');
    const store=transaction.objectStore('workspace');
    const request=store.get('library');
    let conflict=null;
    request.onsuccess=()=>{
      if((request.result?.revision??0)!==previousRevision) {
        conflict=new Error('Another window changed the workspace.');
        conflict.name='RevisionConflict';
        transaction.abort();
        return;
      }
      store.put({...workspace,revision:previousRevision+1},'library');
      for(const id of removedPDFs) store.delete('pdf/'+id);
    };
    transaction.oncomplete=()=>resolve(previousRevision+1);
    transaction.onabort=()=>reject(conflict??transaction.error??new Error('Saving was interrupted.'));
  });
}

export async function readPDF(id) {
  const db=await openDatabase();
  return new Promise((resolve,reject) => {
    const request=db.transaction('workspace').objectStore('workspace').get('pdf/'+id);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

export async function storePDFs(entries) {
  const db=await openDatabase();
  return new Promise((resolve,reject) => {
    const transaction=db.transaction('workspace','readwrite');
    for(const [id,bytes] of entries) transaction.objectStore('workspace').put(bytes,'pdf/'+id);
    transaction.oncomplete=()=>resolve();
    transaction.onabort=()=>reject(transaction.error);
  });
}

export function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[char]);
}
