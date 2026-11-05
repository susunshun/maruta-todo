'use strict';
const fs=require('node:fs');
const path=require('node:path');
// New packaged installs use a writable, per-user location. Existing portable DBs
// keep their original location so updating the app cannot silently hide tasks.
function resolveDataDir({isPackaged,root,appData,override,exists=fs.existsSync}){
 if(override)return path.resolve(override);
 const legacy=path.join(root,'Michi Data');
 if(!isPackaged||exists(path.join(legacy,'michi.sqlite')))return legacy;
 return path.join(appData,'Maruta TODO');
}
module.exports={resolveDataDir};
