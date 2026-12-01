export const PENS = {
  fountain:{label:'Fountain pen',short:'Fountain',description:'Variable-width nib',sensitivity:78,sharpness:52,smoothing:38},
  ball:{label:'Ballpoint pen',short:'Ballpoint',description:'Constant-width line',sensitivity:0,sharpness:0,smoothing:32},
  brush:{label:'Brush pen',short:'Brush',description:'Expressive, tapered ink',sensitivity:94,sharpness:76,smoothing:58},
  pencil:{label:'Pencil',short:'Pencil',description:'Soft graphite with tilt shading',sensitivity:65,sharpness:20,smoothing:25}
};

const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
const outlines = new WeakMap();

export function strokeWidth(item,point) {
  if(item.kind==='marker'||item.profile==='ball') return item.w;
  const pressure=clamp(point.p??.5,0,1);
  if(!item.profile) return item.w*(.38+1.24*pressure);
  const sensitivity=(item.sensitivity??PENS[item.profile]?.sensitivity??72)/100;
  let response=.23+1.51*pressure**.78;
  if(item.profile==='brush') response=.075+2.45*pressure**1.34;
  if(item.profile==='pencil') response=.33+1.29*pressure**.85;
  const tilt=item.profile==='pencil'?1+.9*clamp(Math.hypot(point.tiltX??0,point.tiltY??0)/80,0,1):1;
  return item.w*(1+(response-1)*sensitivity)*tilt;
}

function smoothedSamples(points,strength) {
  if(points.length<3) return points;
  return points.map((point,i)=>{
    if(i===0||i===points.length-1) return point;
    const before=points[i-1],after=points[i+1];
    return {
      ...point,
      x:point.x+(before.x+after.x-2*point.x)*strength,
      y:point.y+(before.y+after.y-2*point.y)*strength,
      p:point.p+((before.p+after.p)/2-point.p)*.37
    };
  });
}

function trace(curve,points) {
  for(let i=1;i<points.length-1;i++){
    const a=points[i],b=points[i+1];
    curve.quadraticCurveTo(a.x,a.y,(a.x+b.x)/2,(a.y+b.y)/2);
  }
  curve.lineTo(points.at(-1).x,points.at(-1).y);
}

function createPath(item) {
  const strength=(item.smoothing??42)/100*.34;
  const points=smoothedSamples(item.points,strength);
  const curve=new Path2D();
  if(points.length===1){
    const [a]=points;
    curve.arc(a.x,a.y,Math.max(.1,strokeWidth(item,a)/2),0,Math.PI*2);
    return {curve,fill:true};
  }
  if(item.kind==='marker'||item.profile==='ball'){
    curve.moveTo(points[0].x,points[0].y);
    trace(curve,points);
    return {curve,fill:false};
  }
  const distances=[0];
  for(let i=1;i<points.length;i++) distances.push(distances[i-1]+Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y));
  const length=distances.at(-1);
  const sharpness=(item.sharpness??0)/100;
  const endLength=Math.min(length*.38,Math.max(5,item.w*4.5));
  const left=[],right=[],tangents=[];
  for(const [i,sample] of points.entries()){
    const start=points[Math.max(0,i-1)],end=points[Math.min(i+1,points.length-1)];
    const dx=end.x-start.x,dy=end.y-start.y;
    const distance=Math.hypot(dx,dy);
    const tx=distance>.001?dx/distance:1,ty=distance>.001?dy/distance:0;
    const tail=endLength?Math.min(1,Math.min(distances[i],length-distances[i])/endLength):1;
    let radius=Math.max(.07,strokeWidth(item,sample)/2*(1-sharpness*(1-tail)**2));
    if(item.profile==='fountain') radius*=.76+.24*Math.abs(tx*.72+ty*.69);
    left.push({x:sample.x-ty*radius,y:sample.y+tx*radius});
    right.push({x:sample.x+ty*radius,y:sample.y-tx*radius});
    tangents.push({x:tx*radius*1.25,y:ty*radius*1.25});
  }
  curve.moveTo(left[0].x,left[0].y);
  trace(curve,left);
  const last=right.at(-1),end=tangents.at(-1),finish=left.at(-1);
  curve.bezierCurveTo(finish.x+end.x,finish.y+end.y,last.x+end.x,last.y+end.y,last.x,last.y);
  trace(curve,right.toReversed());
  const first=right[0],begin=tangents[0];
  curve.bezierCurveTo(first.x-begin.x,first.y-begin.y,left[0].x-begin.x,left[0].y-begin.y,left[0].x,left[0].y);
  curve.closePath();
  return {curve,fill:true};
}

export function drawStroke(ctx,item,color=item.color,opaquePencil=false) {
  if(!item.points.length) return;
  let outline=outlines.get(item);
  if(!outline||outline.count!==item.points.length) {
    outline={...createPath(item),count:item.points.length};
    outlines.set(item,outline);
  }
  ctx.globalAlpha=item.kind==='marker' ? .34 : item.profile==='pencil'&&!opaquePencil ? .58 : 1;
  if(outline.fill){
    ctx.fillStyle=color;
    ctx.fill(outline.curve);
  }else{
    ctx.strokeStyle=color;
    ctx.lineWidth=item.w;
    ctx.lineCap='round';
    ctx.lineJoin='round';
    ctx.stroke(outline.curve);
  }
}

export function forgetOutline(item) {
  outlines.delete(item);
}

export function drawPenPreview(canvas,profile,settings,color='#342a4d') {
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.save();
  const points=Array.from({length:71},(_,i)=>{
    const f=i/70;
    return {x:13+(canvas.width-26)*f,y:canvas.height*(.55+.16*Math.sin(f*9.4-.8)),p:.06+.91*Math.sin(Math.PI*f)**1.5};
  });
  drawStroke(ctx,{kind:'pen',profile,w:7,color,points,...settings});
  ctx.restore();
}
