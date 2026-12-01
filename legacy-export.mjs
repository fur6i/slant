import { createServer } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve } from 'node:path';

const root=import.meta.dirname;
const args=process.argv.slice(2);
const portFlag=args.indexOf('--port');
const port=portFlag===-1?4371:Number(args[portFlag+1]);
if(!Number.isInteger(port)||port<1024||port>65535) throw new Error('Choose a port from 1024 to 65535.');
const origin=`http://127.0.0.1:${port}`;

const assets={
  '/':'index.html',
  '/index.html':'index.html',
  '/styles.css':'styles.css',
  '/mark.svg':'mark.svg',
  '/assets/source-sans-3.woff2':'assets/source-sans-3.woff2',
  '/src/app.js':'src/app.js',
  '/src/board.js':'src/board.js',
  '/src/files.js':'src/files.js',
  '/src/icons.js':'src/icons.js',
  '/src/ink.js':'src/ink.js',
  '/src/lasso.js':'src/lasso.js',
  '/src/library.js':'src/library.js',
  '/src/model.js':'src/model.js',
  '/src/pens.js':'src/pens.js',
  '/vendor/pdf.mjs':'node_modules/pdfjs-dist/build/pdf.min.mjs',
  '/vendor/pdf.worker.mjs':'node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
  '/vendor/pdf-lib.mjs':'node_modules/pdf-lib/dist/pdf-lib.esm.min.js',
  '/vendor/inter.woff2':'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  '/vendor/caveat.woff2':'node_modules/@fontsource/caveat/files/caveat-latin-600-normal.woff2',
  '/vendor/caveat-bold.woff2':'node_modules/@fontsource/caveat/files/caveat-latin-700-normal.woff2'
};
const contentTypes={
  '.html':'text/html; charset=utf-8',
  '.css':'text/css; charset=utf-8',
  '.svg':'image/svg+xml',
  '.mjs':'text/javascript; charset=utf-8',
  '.js':'text/javascript; charset=utf-8',
  '.woff2':'font/woff2',
  '.wasm':'application/wasm'
};
if(!existsSync(resolve(root,assets['/vendor/pdf.mjs']))) {
  console.error('Papertrail dependencies are missing. Run pnpm install --frozen-lockfile in this folder.');
  process.exit(1);
}
const headers={
  'Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer'
};
const server=createServer(async(req,res)=>{
  if(req.headers.host!==`127.0.0.1:${port}`&&req.headers.host!==`localhost:${port}`) {
    res.writeHead(403).end();
    return;
  }
  if(!['GET','HEAD'].includes(req.method)) { res.writeHead(405,{Allow:'GET, HEAD'}).end(); return; }
  let pathname;
  try { pathname=new URL(req.url,origin).pathname; }
  catch { res.writeHead(400).end(); return; }
  if(pathname==='/health') { res.writeHead(204,{'X-Papertrail':'1'}).end(); return; }
  const auxiliary=/^\/vendor\/(cmaps|iccs|standard_fonts|wasm)\/([a-z0-9_.+-]+)$/i.exec(pathname);
  const relative=Object.hasOwn(assets,pathname)?assets[pathname]:
    auxiliary&&auxiliary[2]!=='.'&&auxiliary[2]!=='..'?`node_modules/pdfjs-dist/${auxiliary[1]}/${auxiliary[2]}`:null;
  if(!relative) { res.writeHead(404).end(); return; }
  const file=resolve(root,relative);
  try {
    const info=await stat(file);
    if(!info.isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200,{...headers,'Content-Type':contentTypes[extname(pathname)]??contentTypes[extname(file)]??'application/octet-stream',
      'Content-Length':info.size,'Cache-Control':pathname.startsWith('/vendor/')?'public, max-age=86400':'no-cache'});
    if(req.method==='HEAD') res.end();
    else {
      const stream=createReadStream(file);
      stream.on('error',()=>res.destroy());
      res.on('close',()=>stream.destroy());
      stream.pipe(res);
    }
  } catch { res.writeHead(404).end(); }
});

server.on('error',error=>{
  console.error(error.message);
  process.exitCode=1;
});
server.listen(port,'127.0.0.1',()=>{
  console.log(`Open ${origin} in the old browser profile and select Export old library. Press Ctrl+C once the backup is saved.`);
});
