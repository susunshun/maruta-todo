'use strict';
const {Menu, MenuItem, dialog} = require('electron');

function installAppUpdates() {
  let updater;
  function start() {
    updater = require('./sparkle.node');
  }
  try {
    start();
  } catch (error) {
    console.error('Sparkle の初期化に失敗しました。', error.message);
  }
  const menu = Menu.getApplicationMenu();
  menu.items[0].submenu.insert(1, new MenuItem({
    label: 'アップデートを確認…',
    click() {
      try {
        if (!updater) start();
        updater.checkForUpdates();
      } catch (error) {
        dialog.showErrorBox('アップデートを確認できませんでした', error.message);
      }
    }
  }));
  Menu.setApplicationMenu(menu);
}

module.exports = {installAppUpdates};
