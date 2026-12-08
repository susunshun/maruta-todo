import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
const require=createRequire(import.meta.url);
if(process.platform!=='darwin')throw new Error('Macで実行してください。');
const metadata=JSON.parse(fs.readFileSync('package.json','utf8'));
const distribution = process.argv.includes('--release');
const updateRepository = distribution ? (process.env.MARUTA_PUBLIC_UPDATE_REPO ?? 'susunshun/maruta-todo') : undefined;
if (distribution && (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(updateRepository ?? '') || ['.', '..'].includes(updateRepository.split('/')[1]))) {
  throw new Error('MARUTA_PUBLIC_UPDATE_REPO に公開配布先を owner/repo 形式で指定してください。');
}

const electronBinary=require('electron');
const sourceBundle=path.resolve(electronBinary,'../../..');
const target=path.resolve('release/Maruta TODO.app');
if(fs.existsSync(target))throw new Error('release/Maruta TODO.app がすでにあります。別の場所へ移してから実行してください。');
fs.mkdirSync('release',{recursive:true});fs.cpSync(sourceBundle,target,{recursive:true,verbatimSymlinks:true});
const appDir=path.join(target,'Contents/Resources/app');fs.mkdirSync(appDir,{recursive:true});
fs.copyFileSync('THIRD-PARTY-NOTICES.txt',path.join(appDir,'THIRD-PARTY-NOTICES.txt'));
// Only ship executable application sources from electron/. Local credentials live alongside them during development.
fs.mkdirSync(path.join(appDir,'electron'));
fs.cpSync('electron/refinement-workspace',path.join(appDir,'electron/refinement-workspace'),{recursive:true});
fs.copyFileSync('electron/secretary-agent.md',path.join(appDir,'electron','secretary-agent.md'));
for (const entry of fs.readdirSync('electron', {withFileTypes:true})) {
  if (entry.isFile() && /\.(cjs|sh)$/.test(entry.name)) {
    fs.copyFileSync(path.join('electron',entry.name),path.join(appDir,'electron',entry.name));
  }
}
for (const name of ['app.js','app.css','index.html','maruta-log.svg','Maruta Pets.app']) {
  fs.cpSync(path.join('dist',name),path.join(appDir,'dist',name),{recursive:true});
}
const sqlRoot=path.dirname(path.dirname(require.resolve('sql.js')));
fs.cpSync(sqlRoot,path.join(appDir,'node_modules/sql.js'),{recursive:true});
fs.writeFileSync(path.join(appDir,'package.json'),JSON.stringify({name:metadata.name,version:metadata.version,main:'electron/main.cjs',sparkleUpdates:distribution}));
fs.renameSync(path.join(target,'Contents/MacOS/Electron'),path.join(target,'Contents/MacOS/Maruta'));
fs.copyFileSync('assets/Maruta.icns',path.join(target,'Contents/Resources/Maruta.icns'));
const info=path.join(target,'Contents/Info.plist');
execFileSync('/usr/bin/python3',['-c',`import plistlib,sys\np=sys.argv[1]\nwith open(p,'rb') as f: d=plistlib.load(f)\nd.update(CFBundleIconFile='Maruta.icns',CFBundleExecutable='Maruta',CFBundleName='Maruta TODO',CFBundleDisplayName='Maruta TODO',CFBundleIdentifier='local.michi.todo.prototype',CFBundleShortVersionString=sys.argv[2],CFBundleVersion=sys.argv[2],NSHumanReadableCopyright='Maruta TODO prototype')\nwith open(p,'wb') as f: plistlib.dump(d,f)`,info,metadata.version]);
if (distribution) {
  const run = (program, args) => execFileSync(program, args, {stdio: 'inherit'});
  const base = path.resolve('release', `Maruta-TODO-v${metadata.version}-mac-${process.arch}`);
  const zip = base + '.zip';
  const dmg = base + '.dmg';
  if ([zip, dmg].some(file => fs.existsSync(file))) throw new Error('同名の配布ファイルがすでに存在します。');
  const temp = fs.mkdtempSync(path.resolve('release', '.sparkle-'));
  try {
    const {prepareSparkle, generateFeed} = await import('./sparkle.mjs');
    const tools = prepareSparkle({temp, target, appDir, info, updateRepository});
    run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', target]);
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', target]);
    const archives = path.join(temp, 'archives');
    fs.mkdirSync(archives);
    const update = path.join(archives, path.basename(zip));
    run('/usr/bin/ditto', ['-c', '-k', '--keepParent', target, update]);
    const feed = generateFeed({tools, archives, updateRepository, version: metadata.version});
    const disk = path.join(temp, 'installer.dmg');
    const contents = path.join(temp, 'installer');
    fs.mkdirSync(contents);
    run('/usr/bin/ditto', [target, path.join(contents, path.basename(target))]);
    fs.symlinkSync('/Applications', path.join(contents, 'Applications'));
    run('/usr/bin/hdiutil', ['create', '-volname', 'Maruta TODO', '-srcfolder', contents, '-format', 'UDZO', disk]);
    fs.renameSync(feed, path.join('release', path.basename(feed)));
    fs.renameSync(update, zip);
    fs.renameSync(disk, dmg);
  } finally {
    fs.rmSync(temp, {recursive: true, force: true});
  }
} else {
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', target], {stdio: 'inherit'});
}
console.log(target);
