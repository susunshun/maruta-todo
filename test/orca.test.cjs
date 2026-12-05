'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {sessionId}=require('../electron/orca.cjs');
test('Orca chat and terminal identifiers round-trip, with or without the clipboard prefix',()=>{
  for(const id of ['61010473-69b6-48e9-8496-0f0d7618e3e1','codex_e4ed59ee_0358_4a97_be08_e5c752f3610b']){
    assert.equal(sessionId(id),id);
    assert.equal(sessionId(' orca_session_id:'+id+' '),id);
  }
  for(const value of [null,'','--help','id with spaces'])assert.throws(()=>sessionId(value));
});
