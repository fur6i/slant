export const BOARD_MIN_ZOOM=.025;
export const BOARD_MAX_ZOOM=6;

export function project(point,camera,width,height) {
  return {x:(point.x-camera.x)*camera.zoom+width/2,y:(point.y-camera.y)*camera.zoom+height/2};
}

export function unproject(point,camera,width,height) {
  return {x:camera.x+(point.x-width/2)/camera.zoom,y:camera.y+(point.y-height/2)/camera.zoom};
}

export function viewportBounds(camera,width,height) {
  const a=unproject({x:0,y:0},camera,width,height),b=unproject({x:width,y:height},camera,width,height);
  return {left:a.x,top:a.y,right:b.x,bottom:b.y};
}

export function cameraAt(bounds,width,height,padding=60,maxZoom=BOARD_MAX_ZOOM,minZoom=BOARD_MIN_ZOOM) {
  const fitX=Math.max(1,width-2*padding)/Math.max(1,bounds.right-bounds.left);
  const fitY=Math.max(1,height-2*padding)/Math.max(1,bounds.bottom-bounds.top);
  return {x:(bounds.left+bounds.right)/2,y:(bounds.top+bounds.bottom)/2,zoom:Math.max(minZoom,Math.min(maxZoom,fitX,fitY))};
}

export function zoomAround(camera,point,zoom,width,height) {
  const target=unproject(point,camera,width,height);
  zoom=Math.max(BOARD_MIN_ZOOM,Math.min(BOARD_MAX_ZOOM,zoom));
  return {x:target.x-(point.x-width/2)/zoom,y:target.y-(point.y-height/2)/zoom,zoom};
}
