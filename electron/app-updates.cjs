'use strict';
const {app, autoUpdater, dialog, Menu, MenuItem} = require('electron');

function installAppUpdates(repository) {
  let busy = false;
  let downloaded = false;
  let manual = false;
  let prompting = false;
  const url = `https://update.electronjs.org/${repository}/darwin-${process.arch}/${app.getVersion()}`;

  function finish() {
    busy = false;
    item.enabled = true;
    item.label = downloaded ? '再起動して更新…' : 'アップデートを確認…';
  }

  async function promptRestart() {
    if (prompting) return;
    prompting = true;
    try {
      const {response} = await dialog.showMessageBox({
        message: 'Maruta TODO の更新をダウンロードしました。',
        detail: '作業を保存してから再起動してください。',
        buttons: ['再起動して更新', 'あとで'], defaultId: 1, cancelId: 1
      });
      if (response === 0) autoUpdater.quitAndInstall();
    } finally {
      prompting = false;
    }
  }

  function failed(error) {
    finish();
    if (manual) dialog.showMessageBox({type: 'warning', message: 'アップデートを確認できませんでした。', detail: error.message});
    else console.warn('Maruta TODO のアップデートを確認できませんでした。');
  }

  async function check(interactive) {
    if (downloaded) return promptRestart();
    if (busy) return;
    busy = true;
    manual = interactive;
    item.enabled = false;
    item.label = 'アップデートを確認中…';
    try {
      autoUpdater.setFeedURL({url});
      autoUpdater.checkForUpdates();
    } catch (error) {
      failed(error);
    }
  }

  function latest() {
    finish();
    if (manual) dialog.showMessageBox({message: 'お使いの Maruta TODO は最新です。', detail: app.getVersion()});
  }

  const menu = Menu.getApplicationMenu();
  const item = new MenuItem({label: 'アップデートを確認…', click: () => check(true)});
  menu.items[0].submenu.insert(1, item);
  Menu.setApplicationMenu(menu);
  autoUpdater.on('error', failed);
  autoUpdater.on('update-not-available', latest);
  autoUpdater.on('update-available', () => { item.label = 'アップデートをダウンロード中…'; });
  autoUpdater.on('update-downloaded', () => {
    downloaded = true;
    finish();
    promptRestart();
  });
  check(false);
}

module.exports = {installAppUpdates};
