import { icon } from './icons.js';
import { escapeHTML as esc, kindOf } from './model.js';

export const DOCUMENTS = {
  notebook:{label:'Notebook',icon:'notebooks',color:'#795ad2'},
  quick:{label:'Quick note',icon:'quick',color:'#c48c3d'},
  board:{label:'Whiteboard',icon:'board',color:'#479a88'},
  pdf:{label:'PDF',icon:'page',color:'#5877bf'}
};

const FILTERS = { all:'All',notebook:'Notebooks',quick:'Quick notes',board:'Whiteboards',pdf:'PDFs' };
const CREATORS = [
  ['new-notebook','notebooks','Notebook'],
  ['new-board','board','Whiteboard'],
  ['quick-note','quick','Quick note'],
  ['import','import','Import file']
];

function pickPage(book) {
  return book.pages.find(page=>page.id===book.pageId)??book.pages[0];
}

function describe(book) {
  const kind=kindOf(book);
  const count=book.pages.length;
  const unit=kind==='board'?'board':'page';
  return `${DOCUMENTS[kind].label} · ${count} ${unit}${count===1?'':'s'}`;
}

export function libraryMarkup({workspace,filter,type,sort,layout,title}, {button,iconButton}) {
  const books=workspace.notebooks.filter(book=>{
    if(filter==='trash') return book.trashed;
    if(book.trashed) return false;
    if(filter==='recent') return Boolean(book.openedAt||book.id===workspace.activeId);
    if(filter==='favorites') return book.favorite;
    if(filter.startsWith('folder-')) return filter==='folder-'+book.folder;
    return true;
  });
  if(sort==='name') books.sort((a,b)=>a.title.localeCompare(b.title));
  else if(sort==='type') books.sort((a,b)=>kindOf(a).localeCompare(kindOf(b))||a.title.localeCompare(b.title));
  else if(filter==='recent') books.sort((a,b)=>(b.openedAt??0)-(a.openedAt??0));
  else books.sort((a,b)=>(b.updatedAt??0)-(a.updatedAt??0));
  const cards=filter==='marked'?books.flatMap(book=>book.pages.filter(p=>p.marked).map(p=>({book,p}))):
    books.filter(book=>type==='all'||filter==='trash'||kindOf(book)===type).map(book=>({book}));
  let results;
  if(!cards.length) {
    const [label,detail]={
      favorites:['No favorites yet','Star a document from its options menu to keep it here.'],
      recent:['No recently opened documents','Open a notebook or whiteboard to find it here.'],
      marked:['No bookmarked pages','Bookmark a page or board to return to it from here.'],
      trash:['Trash is empty','Deleted documents appear here until restored or removed.']
    }[filter]??(type==='all'?['No documents here yet','Start a document or bring in a PDF.']:['No matching documents','Choose another document type.']);
    results=`<div class="empty">${icon(filter==='trash'?'trash':filter==='favorites'?'star':filter==='marked'?'flag':'notebooks',27)}
      <strong>${label}</strong><p>${detail}</p>
      ${type!=='all'&&filter!=='trash'?button('type:all',null,'Show all documents'):''}</div>`;
  } else {
    results=`<div class="book-grid ${layout==='list'?'list-layout':''}">${cards.map(({book,p})=>{
      const kind=kindOf(book);
      const preview=p??pickPage(book);
      const label=p?.title??book.title;
      return `<article class="book-card ${kind}" style="--cover:${book.cover}">
        <button type="button" class="book-open" data-action="${p?`result:${book.id}:${p.id}`:`notebook:${book.id}`}"
          ${book.trashed?'disabled':''}>
          <span class="book-preview"><canvas width="156" height="114" data-library-book="${book.id}"
            data-library-page="${preview.id}" aria-hidden="true"></canvas>
            <span class="preview-type">${icon(p?'flag':DOCUMENTS[kind].icon,13)}</span></span>
          <span class="book-details"><b class="book-name">${esc(label)}</b>
            <small class="book-info">${esc(p?book.title:describe(book))}</small></span></button>
        ${p?'':iconButton('notebook-menu:'+book.id,'more','Options for '+book.title,{css:'book-more',size:16})}</article>`;
    }).join('')}</div>`;
  }
  const rootFolders=filter==='all'&&type==='all'?workspace.folders:[];
  const folders=rootFolders.length?`<section class="folder-shelf" aria-labelledby="folder-heading">
    <h2 id="folder-heading">Folders</h2><div class="folder-grid">${rootFolders.map(folder=>{
      const count=books.filter(book=>book.folder===folder.id).length;
      return `<button type="button" class="folder-tile" data-action="filter:folder-${folder.id}">
        ${icon('folder',24)}<span><b>${esc(folder.title)}</b><small>${count} ${count===1?'document':'documents'}</small></span></button>`;
    }).join('')}</div></section>`:'';
  return `<div class="workspace-inner">
    <section class="document-section" aria-labelledby="document-heading">
      <div class="document-head"><h1 id="document-heading">${esc(title)}</h1>
        ${['marked','trash'].includes(filter)?'':button('new-menu','plus','New','primary new-document')}</div>
      <div class="document-bar">
        ${['marked','trash'].includes(filter)?'':`<div class="filter-tabs" aria-label="Document type">
          ${Object.entries(FILTERS).map(([id,label])=>`<button type="button" data-action="type:${id}"
            aria-pressed="${id===type}" class="${id===type?'active':''}">${label}</button>`).join('')}</div>`}
        <div class="document-controls"><label class="library-sort"><span class="sr-only">Sort documents</span>
        <select id="library-sort"><option value="updated" ${sort==='updated'?'selected':''}>${filter==='recent'?'Last opened':'Last edited'}</option>
          <option value="name" ${sort==='name'?'selected':''}>Name</option><option value="type" ${sort==='type'?'selected':''}>Type</option></select>
        </label><div class="layout-options" aria-label="Document layout">
          ${iconButton('layout:grid','grid','Grid view',{active:layout==='grid',size:17})}
          ${iconButton('layout:list','list','List view',{active:layout==='list',size:17})}</div></div></div>
      ${['marked','trash'].includes(filter)?'':`<div class="document-actions" aria-label="Create or import">
        ${CREATORS.map(([action,glyph,label])=>button(action,glyph,label,'document-action')).join('')}
      </div>`}
      ${folders}${results}<footer class="library-count">${cards.length} ${filter==='marked'?(cards.length===1?'page':'pages'):(cards.length===1?'document':'documents')}</footer>
    </section></div>`;
}
