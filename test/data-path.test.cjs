const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {resolveDataDir}=require('../electron/data-path.cjs');
const base={isPackaged:true,root:'/Applications',appData:'/Users/another-user/Library/Application Support',exists:()=>false};
test('a new Mac install writes under that user Application Support, not beside the app',()=>{assert.equal(resolveDataDir(base),'/Users/another-user/Library/Application Support/Maruta TODO');});
test('a quarantined/translocated bundle still uses writable per-user data',()=>{assert.equal(resolveDataDir({...base,root:'/private/var/folders/example/AppTranslocation/random/d'}),'/Users/another-user/Library/Application Support/Maruta TODO');});
test('an existing portable SQLite DB keeps its old path and is not moved or replaced',()=>{const expected='/Applications/Michi Data/michi.sqlite';const calls=[];assert.equal(resolveDataDir({...base,exists:p=>(calls.push(p),p===expected)}),'/Applications/Michi Data');assert.deepEqual(calls,[expected]);});
test('development and explicit test overrides remain isolated from installed user data',()=>{assert.equal(resolveDataDir({...base,isPackaged:false,root:'/source/maruta'}),'/source/maruta/Michi Data');assert.equal(resolveDataDir({...base,override:'/tmp/maruta-test'}),'/tmp/maruta-test');assert.equal(resolveDataDir({...base,override:'test-data'}),path.resolve('test-data'));});
