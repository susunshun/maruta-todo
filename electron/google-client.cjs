'use strict';
const fs=require('node:fs'),path=require('node:path');
const {clientFromJSON}=require('./google-auth.cjs');
// The app publisher supplies one desktop OAuth client. End users only sign in.
function loadGoogleClient({directory=__dirname,env=process.env}={}){
 const explicit=env.MARUTA_GOOGLE_OAUTH_CLIENT_FILE;
 const file=explicit||path.join(directory,'google-oauth-client.json');
 if(!explicit&&!fs.existsSync(file))return null;
 try{if(fs.statSync(file).size>100000)throw new Error();return clientFromJSON(JSON.parse(fs.readFileSync(file,'utf8')));}
 catch{throw new Error('アプリ側のGoogleログイン設定を読み取れません。デスクトップアプリ用のOAuthクライアント設定を確認してください。');}
}
module.exports={loadGoogleClient};
