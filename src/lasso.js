function boundsOf(points) {
  const bounds={left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity};
  for(const {x,y} of points) {
    bounds.left=Math.min(bounds.left,x);
    bounds.top=Math.min(bounds.top,y);
    bounds.right=Math.max(bounds.right,x);
    bounds.bottom=Math.max(bounds.bottom,y);
  }
  return bounds;
}

function overlaps(a,b) {
  return a.left<=b.right&&b.left<=a.right&&a.top<=b.bottom&&b.top<=a.bottom;
}

function orientation(a,b,p) {
  const dx=b.x-a.x,dy=b.y-a.y;
  const cross=dx*(p.y-a.y)-dy*(p.x-a.x);
  return Math.abs(cross)<=1e-7*Math.hypot(dx,dy)?0:Math.sign(cross);
}

function onSegment(p,a,b) {
  return orientation(a,b,p)===0&&p.x>=Math.min(a.x,b.x)&&p.x<=Math.max(a.x,b.x)
    &&p.y>=Math.min(a.y,b.y)&&p.y<=Math.max(a.y,b.y);
}

function crosses(a,b,c,d) {
  const ac=orientation(a,b,c),ad=orientation(a,b,d);
  const ca=orientation(c,d,a),cb=orientation(c,d,b);
  return (ac*ad<0&&ca*cb<0)||onSegment(a,c,d)||onSegment(b,c,d)||onSegment(c,a,b)||onSegment(d,a,b);
}

export function lassoRegion(points) {
  if(points.length<3) return null;
  const origin=points[0], direction=points.find(p=>p.x!==origin.x||p.y!==origin.y);
  if(!direction||!points.some(point=>orientation(origin,direction,point)!==0)) return null;
  const bounds=boundsOf(points);
  const edges=points.map((a,i)=>{
    const b=points[(i+1)%points.length];
    return {a,b,bounds:boundsOf([a,b])};
  });
  function contains(point) {
    if(point.x<bounds.left||point.x>bounds.right||point.y<bounds.top||point.y>bounds.bottom) return false;
    let inside=false;
    for(const {a,b} of edges) {
      if(onSegment(point,a,b)) return true;
      if((a.y>point.y)!==(b.y>point.y)&&point.x<a.x+(b.x-a.x)*(point.y-a.y)/(b.y-a.y)) inside=!inside;
    }
    return inside;
  }
  function hitsPath(path,closed=false) {
    if(path.some(contains)) return true;
    const segments=closed?path.length:path.length-1;
    for(let i=0;i<segments;i++) {
      const a=path[i],b=path[(i+1)%path.length],segment=boundsOf([a,b]);
      if(!overlaps(bounds,segment)) continue;
      if(edges.some(edge=>overlaps(edge.bounds,segment)&&crosses(a,b,edge.a,edge.b))) return true;
    }
    return false;
  }
  return {origin,bounds,contains,hitsPath};
}
