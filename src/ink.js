import { viewportBounds } from './board.js';
import { hexColor } from './model.js';
import { drawStroke, forgetOutline, strokeWidth } from './pens.js';

const bitmaps = new Map();
const strokeBounds = new WeakMap();
const measuring = document.createElement('canvas').getContext('2d');
const darkColors=new Map();
const darkPage='#2d2c2a';
const darkBoard='#272624';
let onBitmap = () => {};

function rgb(hex) {
  return [1,3,5].map(position=>Number.parseInt(hex.slice(position,position+2),16));
}

function luminance(channels) {
  return channels.map(channel=>{
    const value=channel/255;
    return value<=.04045?value/12.92:((value+.055)/1.055)**2.4;
  }).reduce((sum,value,i)=>sum+value*[.2126,.7152,.0722][i],0);
}

export function darkInk(color,background=darkPage) {
  if(!/^#[0-9a-f]{6}$/i.test(color)) return color;
  const key=color+'/'+background;
  const cached=darkColors.get(key);
  if(cached) return cached;
  const channels=rgb(color);
  const minimum=(luminance(rgb(background))+.05)*4.5-.05;
  let chosen=channels;
  if(color.toLowerCase()==='#302b43'||channels.every(channel=>channel===channels[0]&&channel<=32)) chosen=[255,255,255];
  else {
    for(let mix=.125;luminance(chosen)<minimum&&mix<=1;mix+=.125) {
      chosen=channels.map(channel=>Math.round(channel+(255-channel)*mix));
    }
  }
  const result='#'+chosen.map(channel=>channel.toString(16).padStart(2,'0')).join('');
  if(darkColors.size>=256) darkColors.clear();
  darkColors.set(key,result);
  return result;
}

export function boardUsesDarkInk(page,fallback) {
  const color=hexColor(page.backgroundColor);
  return color?luminance(rgb(color))<.179:fallback;
}

export function onImageReady(callback) {
  onBitmap = callback;
}

export function imageFor(src) {
  if (!bitmaps.has(src)) {
    const image = new Image();
    const ready = new Promise(resolve => {
      image.onload = () => { resolve(image); onBitmap(); };
      image.onerror = () => resolve(null);
    });
    bitmaps.set(src,{ image,ready });
    image.src = src;
  }
  return bitmaps.get(src);
}

function setTextStyle(ctx, item) {
  ctx.font = `${item.weight ?? 600} ${item.size}px ${item.font === 'hand' ? 'Caveat, "Segoe Print", cursive' : 'Inter, Arial, sans-serif'}`;
  ctx.textBaseline = 'alphabetic';
}

function textLines(ctx,item) {
  const lines=item.value.split('\n');
  if(!item.maxWidth) return lines;
  const wrapped=[];
  for(const line of lines) {
    let current='';
    for(const word of line.split(/\s+/)) {
      const candidate=current?current+' '+word:word;
      if(current&&ctx.measureText(candidate).width>item.maxWidth) {
        wrapped.push(current);
        current=word;
      } else current=candidate;
      if(ctx.measureText(current).width>item.maxWidth) {
        let portion='';
        for(const glyph of current) {
          if(portion&&ctx.measureText(portion+glyph).width>item.maxWidth) { wrapped.push(portion); portion=''; }
          portion+=glyph;
        }
        current=portion;
      }
    }
    wrapped.push(current);
  }
  return wrapped;
}

function drawPaper(ctx,page,dark) {
  const {width,height,paper} = page;
  ctx.fillStyle = dark?darkPage:'#fff';
  ctx.fillRect(0,0,width,height);
  if (paper === 'dot') {
    ctx.fillStyle = dark?'#57534e':'#dad3e4';
    ctx.beginPath();
    for(let x=21;x<width-10;x+=20) {
      for(let y=21;y<height-10;y+=20) {
        ctx.moveTo(x+.88,y);
        ctx.arc(x,y,.88,0,Math.PI*2);
      }
    }
    ctx.fill();
  }
  if (['ruled','grid','cornell'].includes(paper)) {
    const grid = paper==='grid';
    const step=grid?23:31;
    ctx.strokeStyle=dark?'#4c4943':grid?'#e6dfee':'#e5ddeb';
    ctx.lineWidth=.85;
    ctx.beginPath();
    for(let y=grid?23:62;y<height-14;y+=step) {
      ctx.moveTo(grid?0:31,y+.5);
      ctx.lineTo(grid?width:width-31,y+.5);
    }
    if(grid) {
      for(let x=23;x<width-12;x+=step) {
        ctx.moveTo(x+.5,0);
        ctx.lineTo(x+.5,height);
      }
    }
    ctx.stroke();
    if(paper==='cornell') {
      ctx.strokeStyle=dark?'#837365':'#cbb6df';
      ctx.beginPath();
      ctx.moveTo(width*.26,62);
      ctx.lineTo(width*.26,height*.82);
      ctx.moveTo(31,height*.82);
      ctx.lineTo(width-31,height*.82);
      ctx.stroke();
    }
  }
}

function drawShape(ctx,item,color,dark) {
  const {x,y,x2,y2,w,mode,fill}=item;
  ctx.strokeStyle=color;
  ctx.lineWidth=w;
  ctx.lineCap='round';
  ctx.lineJoin='round';
  ctx.beginPath();
  if(mode==='rectangle') ctx.rect(x,y,x2-x,y2-y);
  else if(mode==='ellipse') ctx.ellipse((x+x2)/2,(y+y2)/2,Math.max(.5,Math.abs(x2-x)/2),Math.max(.5,Math.abs(y2-y)/2),0,0,Math.PI*2);
  else {
    ctx.moveTo(x,y);
    ctx.lineTo(x2,y2);
    if(mode==='arrow') {
      const length=Math.hypot(x2-x,y2-y);
      const side=Math.min(item.arrowSize??14,length*.46);
      const angle=Math.atan2(y2-y,x2-x);
      for(const turn of [-.55,.55]) {
        ctx.moveTo(x2,y2);
        ctx.lineTo(x2-side*Math.cos(angle+turn),y2-side*Math.sin(angle+turn));
      }
    }
  }
  if(fill) {
    ctx.fillStyle=fill;
    if(dark) ctx.globalAlpha=.24;
    ctx.fill();
    ctx.globalAlpha=1;
  }
  ctx.stroke();
}

function stickyText(item) {
  return {size:17,font:'sans',weight:550,maxWidth:item.width/(item.textScale??1)-28,value:item.value};
}

export function stickyHeight(item) {
  const text=stickyText(item);
  setTextStyle(measuring,text);
  return Math.max(92,textLines(measuring,text).length*22+32)*(item.textScale??1);
}

function drawSticky(ctx,item) {
  ctx.translate(item.x,item.y);
  const scale=item.textScale??1,width=item.width/scale,height=item.height/scale;
  ctx.scale(scale,scale);
  ctx.fillStyle='#47365e14';
  ctx.beginPath();
  ctx.roundRect(1,3,width,height,8);
  ctx.fill();
  ctx.fillStyle=item.fill;
  ctx.beginPath();
  ctx.roundRect(0,0,width,height,8);
  ctx.fill();
  ctx.clip();
  const text=stickyText(item);
  setTextStyle(ctx,text);
  ctx.fillStyle='#342941';
  for(const [i,line] of textLines(ctx,text).entries()) ctx.fillText(line,14,32+i*22);
}

function drawElement(ctx,item,dark,background) {
  ctx.save();
  const color=dark?darkInk(item.color,background):item.color;
  if(item.kind==='pen'||item.kind==='marker') drawStroke(ctx,item,color,dark&&color==='#ffffff');
  if(item.kind==='shape') drawShape(ctx,item,color,dark);
  if(item.kind==='sticky') drawSticky(ctx,item);
  if(item.kind==='text') {
    setTextStyle(ctx,item);
    ctx.translate(item.x,item.y);
    if(item.rotation) ctx.rotate(item.rotation);
    ctx.fillStyle=color;
    for(const [i,line] of textLines(ctx,item).entries()) ctx.fillText(line,0,item.size*.83+i*item.size*1.22);
  }
  if(item.kind==='image') {
    const {image}=imageFor(item.src);
    if(image.complete&&image.naturalWidth) ctx.drawImage(image,item.x,item.y,item.width,item.height);
  }
  ctx.restore();
}

export function renderSurface(canvas,page,options={}) {
  const ctx=canvas.getContext('2d');
  ctx.setTransform(canvas.width/page.width,0,0,canvas.height/page.height,0,0);
  if(options.layer!=='append') ctx.clearRect(0,0,page.width,page.height);
  if(options.layer!=='overlay'&&options.layer!=='append') {
    if(!options.transparent) drawPaper(ctx,page,options.dark);
    if(options.background) ctx.drawImage(options.background,0,0,page.width,page.height);
  }
  drawScene(ctx,page,options);
}

function drawScene(ctx,page,options,visible=null) {
  if(options.layer!=='overlay') {
    for(const item of options.elements??page.elements) {
      if(!visible||intersects(elementBounds(item),visible)) drawElement(ctx,item,options.dark,options.inkSurface);
    }
  }
  if(options.floating) {
    const {items,x,y,dx,dy,factor}=options.floating;
    ctx.save();
    ctx.translate(x+dx,y+dy);
    ctx.scale(factor,factor);
    ctx.translate(-x,-y);
    for(const item of items) drawElement(ctx,item,options.dark,options.inkSurface);
    ctx.restore();
  }
  if(options.draft) drawElement(ctx,options.draft,options.dark,options.inkSurface);
  if(options.selection||options.selectionPath) {
    ctx.save();
    ctx.fillStyle='#ba735d2b';
    ctx.strokeStyle=options.dark?'#efa989':'#94523b';
    const zoom=options.camera?.zoom??options.zoom??1;
    ctx.lineWidth=1.4/zoom;
    ctx.setLineDash([5/zoom,4/zoom]);
    if(options.selectionPath) {
      ctx.beginPath();
      const points=options.selectionPath,first=points[0];
      ctx.moveTo(first.x,first.y);
      for(let i=1;i<points.length;i++) ctx.lineTo(points[i].x,points[i].y);
      ctx.closePath();
      ctx.fill('evenodd');
      ctx.stroke();
    } else {
      const {left,top,right,bottom}=options.selection;
      if(options.selecting) ctx.fillRect(left,top,right-left,bottom-top);
      ctx.strokeRect(left,top,right-left,bottom-top);
    }
    ctx.restore();
  }
}

export function renderBoard(canvas,page,options) {
  const {camera,width,height}=options;
  const custom=hexColor(page.backgroundColor);
  const dark=boardUsesDarkInk(page,options.dark);
  const background=custom??(dark?darkBoard:'#fcfbfe');
  const ctx=canvas.getContext('2d');
  ctx.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
  const drawBackground=options.layer!=='overlay'&&options.layer!=='append';
  if(drawBackground) {
    ctx.fillStyle=background;
    ctx.fillRect(0,0,width,height);
  } else if(options.layer==='overlay') ctx.clearRect(0,0,width,height);
  const visible=viewportBounds(camera,width,height);
  if(drawBackground&&page.paper!=='blank'&&!options.hidePattern) {
    const step=24*2**Math.round(Math.log2(1/camera.zoom));
    const startX=Math.floor(visible.left/step)*step;
    const startY=Math.floor(visible.top/step)*step;
    const dx=step*camera.zoom;
    const x0=(startX-camera.x)*camera.zoom+width/2;
    const y0=(startY-camera.y)*camera.zoom+height/2;
    ctx.beginPath();
    if(page.paper==='grid') {
      ctx.strokeStyle=custom?(dark?'#ffffff22':'#251f1a22'):(dark?'#44413b':'#e6deee');
      ctx.lineWidth=1;
      for(let x=x0;x<width;x+=dx){ ctx.moveTo(x,0); ctx.lineTo(x,height); }
      for(let y=y0;y<height;y+=dx){ ctx.moveTo(0,y); ctx.lineTo(width,y); }
      ctx.stroke();
    } else {
      ctx.fillStyle=custom?(dark?'#ffffff33':'#251f1a28'):(dark?'#514c45':'#d5cce3');
      for(let x=x0;x<width;x+=dx) {
        for(let y=y0;y<height;y+=dx) { ctx.moveTo(x+.9,y); ctx.arc(x,y,.9,0,Math.PI*2); }
      }
      ctx.fill();
    }
  }
  ctx.translate(width/2,height/2);
  ctx.scale(camera.zoom,camera.zoom);
  ctx.translate(-camera.x,-camera.y);
  const buffer=48/camera.zoom;
  drawScene(ctx,page,{...options,dark,inkSurface:background},
    {left:visible.left-buffer,top:visible.top-buffer,right:visible.right+buffer,bottom:visible.bottom+buffer});
}

export function boxFromPoints(a,b,padding=0) {
  return {left:Math.min(a.x,b.x)-padding,top:Math.min(a.y,b.y)-padding,
    right:Math.max(a.x,b.x)+padding,bottom:Math.max(a.y,b.y)+padding};
}

export function elementBounds(item) {
  if(item.kind==='shape') {
    const bounds=boxFromPoints(item,{x:item.x2,y:item.y2},item.w/2);
    if(item.mode==='arrow') {
      const angle=Math.atan2(item.y2-item.y,item.x2-item.x);
      const side=Math.min(item.arrowSize??14,Math.hypot(item.x2-item.x,item.y2-item.y)*.46);
      for(const offset of [-.55,.55]) {
        const x=item.x2-side*Math.cos(angle+offset),y=item.y2-side*Math.sin(angle+offset);
        bounds.left=Math.min(bounds.left,x-item.w/2); bounds.right=Math.max(bounds.right,x+item.w/2);
        bounds.top=Math.min(bounds.top,y-item.w/2); bounds.bottom=Math.max(bounds.bottom,y+item.w/2);
      }
    }
    return bounds;
  }
  if(item.kind==='image'||item.kind==='sticky') return boxFromPoints(item,{x:item.x+item.width,y:item.y+item.height});
  if(item.kind==='text') {
    setTextStyle(measuring,item);
    const lines=textLines(measuring,item);
    const width=Math.max(...lines.map(line=>measuring.measureText(line).width),2);
    const height=item.size*lines.length*1.22;
    return {left:item.x-2,top:item.y,right:item.x+width+2,bottom:item.y+height+Math.abs(item.rotation??0)*width};
  }
  const cached=strokeBounds.get(item);
  if(cached) return cached;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const point of item.points) {
    const radius=strokeWidth(item,point)/2;
    left=Math.min(left,point.x-radius); top=Math.min(top,point.y-radius);
    right=Math.max(right,point.x+radius); bottom=Math.max(bottom,point.y+radius);
  }
  const bounds={left,top,right,bottom};
  strokeBounds.set(item,bounds);
  return bounds;
}

export function lassoHits(item,region) {
  const bounds=elementBounds(item);
  if(!intersects(bounds,region.bounds)) return false;
  if(item.points) return region.hitsPath(item.points);
  if(item.kind==='shape'&&['line','arrow'].includes(item.mode)) {
    const tip={x:item.x2,y:item.y2};
    const shaft=region.hitsPath([item,tip]);
    if(shaft||item.mode==='line') return shaft;
    const angle=Math.atan2(item.y2-item.y,item.x2-item.x);
    const length=Math.min(item.arrowSize??14,Math.hypot(item.x2-item.x,item.y2-item.y)*.46);
    return [-.55,.55].some(offset=>region.hitsPath([tip,
      {x:tip.x-length*Math.cos(angle+offset),y:tip.y-length*Math.sin(angle+offset)}]));
  }
  if(item.kind==='shape'&&item.mode==='ellipse') {
    const x=(item.x+item.x2)/2,y=(item.y+item.y2)/2;
    const rx=Math.max(.5,Math.abs(item.x2-item.x)/2),ry=Math.max(.5,Math.abs(item.y2-item.y)/2);
    const outline=Array.from({length:32},(_,i)=>{
      const angle=Math.PI*i/16;
      return {x:x+Math.cos(angle)*rx,y:y+Math.sin(angle)*ry};
    });
    const inside=((region.origin.x-x)/rx)**2+((region.origin.y-y)/ry)**2<=1;
    return region.hitsPath(outline,true)||Boolean(item.fill&&inside);
  }
  const {left,top,right,bottom}=bounds;
  const outline=[{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}];
  return region.hitsPath(outline,true)||((item.kind!=='shape'||item.fill)&&intersects(bounds,boxFromPoints(region.origin,region.origin)));
}

export function contentBounds(elements) {
  let result=null;
  for(const item of elements) {
    const bounds=elementBounds(item);
    if(!result) { result={...bounds}; continue; }
    result.left=Math.min(result.left,bounds.left);
    result.top=Math.min(result.top,bounds.top);
    result.right=Math.max(result.right,bounds.right);
    result.bottom=Math.max(result.bottom,bounds.bottom);
  }
  return result;
}

export function intersects(a,b) {
  return a.left<=b.right&&a.right>=b.left&&a.top<=b.bottom&&a.bottom>=b.top;
}

function segmentDistance(p,a,b) {
  const dx=b.x-a.x,dy=b.y-a.y;
  const length2=dx*dx+dy*dy;
  const scale=length2?Math.min(1,Math.max(0,((p.x-a.x)*dx+(p.y-a.y)*dy)/length2)):0;
  return Math.hypot(p.x-a.x-scale*dx,p.y-a.y-scale*dy);
}

export function hitElement(item,p,radius=0) {
  if (!intersects(elementBounds(item),boxFromPoints(p,p,radius))) return false;
  if(item.kind==='pen'||item.kind==='marker') {
    return item.points.some((point,i)=>segmentDistance(p,point,item.points[i+1]??point)<=radius+strokeWidth(item,point)/2);
  }
  if(item.kind==='shape'&&['line','arrow'].includes(item.mode)) {
    return segmentDistance(p,item,{x:item.x2,y:item.y2})<=radius+item.w;
  }
  return true;
}

export function translateElement(item,dx,dy) {
  if(item.points) {
    for(const point of item.points) { point.x+=dx; point.y+=dy; }
    forgetOutline(item);
    strokeBounds.delete(item);
  } else {
    item.x+=dx;
    item.y+=dy;
    if(item.kind==='shape') { item.x2+=dx; item.y2+=dy; }
  }
}

export function selectionScaleLimits(items) {
  let min=.1,max=12;
  const limit=(value,lower,upper)=>{
    if(value>0) { min=Math.max(min,lower/value); max=Math.min(max,upper/value); }
  };
  for(const item of items) {
    if(item.kind==='sticky') {
      limit(item.width,40,2000);
      limit(item.height,24,30_000);
    } else if(item.kind==='image') {
      limit(item.width,.01,1e5);
      limit(item.height,.01,1e5);
    } else if(item.kind==='text') {
      limit(item.size,.1,1e5);
      limit(item.maxWidth,.01,1e5);
    } else limit(item.w,.01,1e5);
  }
  return {min:Math.min(1,min),max:Math.max(1,max)};
}

export function transformedElement(item,{x,y,dx,dy,factor}) {
  const moveX=value=>x+(value-x)*factor+dx,moveY=value=>y+(value-y)*factor+dy;
  if(item.points) return {...item,w:item.w*factor,
    points:item.points.map(point=>({...point,x:moveX(point.x),y:moveY(point.y)}))};
  const next={...item,x:moveX(item.x),y:moveY(item.y)};
  if(item.kind==='shape') {
    Object.assign(next,{x2:moveX(item.x2),y2:moveY(item.y2),w:item.w*factor});
    if(item.mode==='arrow'&&factor!==1) next.arrowSize=(item.arrowSize??14)*factor;
  }
  if(item.kind==='text') {
    next.size*=factor;
    if(item.maxWidth) next.maxWidth*=factor;
  }
  if(item.kind==='image'||item.kind==='sticky') {
    next.width*=factor;
    next.height*=factor;
    if(item.kind==='sticky'&&factor!==1) next.textScale=(item.textScale??1)*factor;
  }
  return next;
}
