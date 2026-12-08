import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const account = 'maruta-todo-release';
const publicKey = 'lkIzewBCjSn9DwZouitqLPn1HNu72olrWvkLTCNCuas=';
const feedName = `appcast-mac-${process.arch}.xml`;

function unpack(temp, name, url, digest) {
  const archive = path.join(temp, name + '.tar');
  execFileSync('/usr/bin/curl', ['--fail', '--location', '--retry', '2', '--silent', '--show-error', url, '-o', archive]);
  if (createHash('sha256').update(fs.readFileSync(archive)).digest('hex') !== digest) {
    throw new Error(name + ' のチェックサムが一致しません。');
  }
  const directory = path.join(temp, name);
  fs.mkdirSync(directory);
  execFileSync('/usr/bin/tar', ['-xf', archive, '-C', directory]);
  return directory;
}

export function prepareSparkle({temp, target, appDir, info, updateRepository}) {
  const sdk = unpack(temp, 'sparkle', 'https://github.com/sparkle-project/Sparkle/releases/download/2.10.1/Sparkle-2.10.1.tar.xz',
    '1a856d2a9edb8e628de88121d7be04cf0e2167f8641650b78fca00b14244cf27');
  const headers = unpack(temp, 'headers', 'https://registry.npmjs.org/node-api-headers/-/node-api-headers-1.9.0.tgz',
    '6cbfac49542194ae2c8f1dee5fa2dc00d66bec9cbf3b59e3a4e5f16d14eb0d19');
  const tools = path.join(sdk, 'bin');
  const installedKey = execFileSync(path.join(tools, 'generate_keys'), ['--account', account, '-p'], {encoding:'utf8'}).trim();
  if (installedKey !== publicKey) throw new Error('配布用の Sparkle 署名鍵をキーチェーンで確認してください。');
  execFileSync('/usr/bin/ditto', [path.join(sdk, 'Sparkle.framework'), path.join(target, 'Contents/Frameworks/Sparkle.framework')]);
  execFileSync('/usr/bin/xcrun', ['clang', '-bundle', '-fobjc-arc', '-mmacosx-version-min=13.0', '-undefined', 'dynamic_lookup',
    '-I', path.join(headers, 'package/include'), '-F', sdk, '-framework', 'Cocoa', '-framework', 'Sparkle',
    '-Wl,-rpath,@executable_path/../Frameworks', 'native/updates/updater.m', '-o', path.join(appDir, 'electron/sparkle.node')], {stdio:'inherit'});
  fs.copyFileSync(path.join(sdk, 'LICENSE'), path.join(appDir, 'Sparkle-LICENSE'));
  fs.copyFileSync(path.join(headers, 'package/LICENSE'), path.join(appDir, 'Node-API-Headers-LICENSE'));
  for (const [key, type, value] of [
    ['SUFeedURL', 'string', `https://github.com/${updateRepository}/releases/latest/download/${feedName}`],
    ['SUPublicEDKey', 'string', publicKey],
    ['SUEnableAutomaticChecks', 'bool', 'YES'],
    ['SUVerifyUpdateBeforeExtraction', 'bool', 'YES'],
    ['SURequireSignedFeed', 'bool', 'YES']
  ]) execFileSync('/usr/bin/plutil', ['-insert', key, '-' + type, value, info]);
  return tools;
}

export function generateFeed({tools, archives, updateRepository, version}) {
  const file = path.join(archives, feedName);
  execFileSync(path.join(tools, 'generate_appcast'), ['--account', account, '--maximum-deltas', '0',
    '--download-url-prefix', `https://github.com/${updateRepository}/releases/download/v${version}/`, '-o', file, archives], {stdio:'inherit'});
  return file;
}
