import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

if (process.platform !== 'win32') throw new Error('Build the Windows application on Windows.');

const root = resolve(import.meta.dirname, '..');
const scratch = join(root, '.papertrail-build');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const output = join(root, 'dist', 'Margine-' + version);
const assets = join(output, 'app');
const sdkVersion = '1.0.3967.48';
const archiveName = `microsoft.web.webview2.${sdkVersion}.nupkg`;
const sdkHash = 'c66357ac7f324ec9bcafe5241706a023b4122d8c22300c31de4b0eb220db689e';
const archive = join(scratch, archiveName);
const sdk = join(scratch, 'webview2-'+sdkVersion);
const compiler = join(process.env.SystemRoot ?? 'C:/Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe');
const modules = join(root, 'node_modules');

function run(file, args) {
  execFileSync(file, args, {cwd:root,stdio:'inherit',windowsHide:true});
}

function copy(from, to) {
  mkdirSync(dirname(to),{recursive:true});
  cpSync(from,to,{recursive:true});
}

if (!existsSync(join(modules,'pdfjs-dist','build','pdf.min.mjs'))) throw new Error('Run pnpm install --frozen-lockfile first.');
if (!existsSync(compiler)) throw new Error('The Windows .NET Framework compiler is required.');

mkdirSync(scratch,{recursive:true});
if (!existsSync(archive)) {
  const url=`https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${sdkVersion}/${archiveName}`;
  run('curl.exe',['--fail','--location','--connect-timeout','12','--max-time','100','--output',archive+'.part',url]);
  renameSync(archive+'.part',archive);
}
if (createHash('sha256').update(readFileSync(archive)).digest('hex')!==sdkHash) throw new Error('The WebView2 SDK archive failed its SHA-256 check.');
mkdirSync(sdk,{recursive:true});
run('tar.exe',['-xf',archive,'-C',sdk]);

for (const file of ['index.html','styles.css','mark.svg','src']) copy(join(root,file),join(assets,file));
copy(join(root,'assets','source-sans-3.woff2'),join(assets,'assets','source-sans-3.woff2'));
const vendor = join(assets,'vendor');
const pdfjs = join(modules,'pdfjs-dist');
for (const directory of ['cmaps','iccs','standard_fonts','wasm']) copy(join(pdfjs,directory),join(vendor,directory));
for (const [to,from] of Object.entries({
  'pdf.mjs':'pdfjs-dist/build/pdf.min.mjs',
  'pdf.worker.mjs':'pdfjs-dist/build/pdf.worker.min.mjs',
  'inter.woff2':'@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'caveat.woff2':'@fontsource/caveat/files/caveat-latin-600-normal.woff2',
  'caveat-bold.woff2':'@fontsource/caveat/files/caveat-latin-700-normal.woff2'
})) copyFileSync(join(modules,from),join(vendor,to));
const pdfLibSource=readFileSync(join(modules,'pdf-lib','dist','pdf-lib.esm.min.js'),'utf8');
const afmNotice='/*! Adobe Core 14 AFM metrics were converted to JSON, compressed, and bundled upstream by afm, @pdf-lib/standard-fonts, and pdf-lib. See licenses/Adobe-Core14-MustRead.html and licenses/THIRD_PARTY_NOTICES.md in the application folder. */';
writeFileSync(join(vendor,'pdf-lib.mjs'),afmNotice+'\n'+pdfLibSource);

for (const name of ['Microsoft.Web.WebView2.Core','Microsoft.Web.WebView2.WinForms'])
  copyFileSync(join(sdk,'lib','net462',name+'.dll'),join(output,name+'.dll'));
copyFileSync(join(sdk,'runtimes','win-x64','native','WebView2Loader.dll'),join(output,'WebView2Loader.dll'));
const notices=join(output,'licenses');
copy(join(root,'licenses'),notices);
for (const file of ['LICENSE','LEGAL.md','THIRD_PARTY_NOTICES.md']) copyFileSync(join(root,file),join(notices,file));
copyFileSync(join(sdk,'LICENSE.txt'),join(notices,'WebView2.txt'));
copyFileSync(join(sdk,'NOTICE.txt'),join(notices,'WebView2-NOTICE.txt'));
copy(join(root,'assets','SourceSans3-OFL.md'),join(notices,'assets','SourceSans3-OFL.md'));
for (const [name,license] of Object.entries({'pdfjs-dist':'LICENSE','pdf-lib':'LICENSE.md','@fontsource-variable/inter':'LICENSE','@fontsource/caveat':'LICENSE'})) {
  copyFileSync(join(modules,name,license),join(notices,name.split('/').at(-1)+'.txt'));
}
const pdfLibModules=dirname(realpathSync(join(modules,'pdf-lib')));
for (const [file,source] of Object.entries({
  'pdf-lib-standard-fonts.txt':'@pdf-lib/standard-fonts/LICENSE.md',
  'pdf-lib-upng.txt':'@pdf-lib/upng/LICENSE',
  'pako.txt':'pako/LICENSE',
  'tslib.txt':'tslib/LICENSE.txt',
  'tslib-CopyrightNotice.txt':'tslib/CopyrightNotice.txt'
})) copyFileSync(join(pdfLibModules,source),join(notices,file));

const exe=join(output,'Margine.exe');
run(compiler,['/nologo','/optimize+','/target:winexe','/platform:x64','/codepage:65001',
  '/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',
  '/reference:'+join(output,'Microsoft.Web.WebView2.Core.dll'),'/reference:'+join(output,'Microsoft.Web.WebView2.WinForms.dll'),
  '/win32manifest:'+join(root,'desktop','Margine.manifest'),'/win32icon:'+join(root,'desktop','Margine.ico'),
  '/out:'+exe,join(root,'desktop','Margine.cs')]);
console.log(exe);
