import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {transformSync} from '@babel/core';
const require=createRequire(import.meta.url);
const root=path.resolve('.');
const reactRoot=path.dirname(require.resolve('react/package.json'));
const domRoot=path.dirname(require.resolve('react-dom/package.json'));
const schedulerRoot=path.dirname(createRequire(path.join(domRoot,'client.js')).resolve('scheduler/package.json'));
const aliases={react:path.join(reactRoot,'cjs/react.production.js'),'react/jsx-runtime':path.join(reactRoot,'cjs/react-jsx-runtime.production.js'),'react-dom':path.join(domRoot,'cjs/react-dom.production.js'),'react-dom/client':path.join(domRoot,'cjs/react-dom-client.production.js'),scheduler:path.join(schedulerRoot,'cjs/scheduler.production.js')};
// 小さな固定依存グラフをCommonJSモジュールとしてまとめる。出力からOSやNode APIへはアクセスできない。
const modules=[],ids=new Map();
function collect(file,entry=false){
 file=fs.realpathSync(file);if(ids.has(file))return ids.get(file);
 const id=modules.length;ids.set(file,id);modules.push(null);
 let source=fs.readFileSync(file,'utf8');
 if(file.endsWith('.jsx')){source=source.replace("import './style.css';",'');source=transformSync(source,{filename:file,envName:'production',babelrc:false,configFile:false,presets:[['@babel/preset-react',{runtime:'classic',development:false}]],plugins:['@babel/plugin-transform-modules-commonjs']}).code;}
 source=source.replace(/process\.env\.NODE_ENV/g,'"production"');
 const deps={};for(const match of source.matchAll(/\brequire\(["']([^"']+)["']\)/g)){const spec=match[1];if(!(spec in deps))deps[spec]=collect(aliases[spec]??createRequire(file).resolve(spec));}
 modules[id]=`[function(require,module,exports){\n${source}\n},${JSON.stringify(deps)}]`;return id;
}
collect(path.join(root,'src/main.jsx'),true);
fs.mkdirSync('dist',{recursive:true});
fs.writeFileSync('dist/app.js',`(()=>{'use strict';const modules=[${modules.join(',\n')}],cache={};function load(id){if(cache[id])return cache[id].exports;const [fn,deps]=modules[id],module={exports:{}};cache[id]=module;fn(spec=>{if(!(spec in deps))throw new Error('Unknown bundled module');return load(deps[spec]);},module,module.exports);return module.exports;}load(0);})();`);
fs.copyFileSync('assets/maruta-log.svg','dist/maruta-log.svg');
fs.copyFileSync('src/style.css','dist/app.css');fs.copyFileSync('src/index.html','dist/index.html');
if(process.platform==='darwin')execFileSync('/bin/sh',['native/pets/build.sh'],{stdio:'inherit'});
console.log(`Maruta TODO renderer built (${modules.length} bundled modules).`);
