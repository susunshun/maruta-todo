#!/usr/bin/python3
"""Offline CLI fixture: never contacts Orca or sends messages."""
import json,os,sys,time
f=json.load(open(os.environ['MARUTA_READ_FIXTURE']))
a=sys.argv[1:];cmd=a[:2];rows=f['sessions'];bots=[r for r in rows if r.get('bot')];result=None
if cmd==['agent','list']:
 result={'agents':[dict(kind='chat',orcaSessionId=r['id'],state=r.get('state','done'),title=r['title'],worktreeId='fixture::'+r['id'],workspace='Test',paneKey='pane:'+r['id'],updatedAt=r['time'],lastAssistantMessage=r['body']) for r in rows]}
elif cmd==['bot','list']:result={'bots':[{'name':'Fixture Bot','paused':False}]}
elif cmd==['bot','chats']:
 if len(a)>2 and a[2]=='open':
  if not f.get('fail'):result={'bot':'Fixture Bot','chatId':a[3],'sessionId':a[3],'focused':True}
 else:result={'chats':[{'id':bot['id'],'title':bot['title'],'lastActivityAt':bot['time'],'lastSaid':bot['body']} for bot in bots]}
elif cmd==['bot','work']:result={'items':[]}
elif cmd==['agent','read']:
 id=a[2].removeprefix('orca_session_id:');r=next(r for r in rows if r['id']==id)
 if f.get('delay'):time.sleep(f['delay'])
 result={'orcaSessionId':'wrong' if f.get('stale') else id,'entries':[{'kind':'message','role':'user','text':r['context']},{'kind':'message','role':'assistant','text':r['body']}],'state':r.get('state','done')}
elif cmd==['agent','show']:
 id=a[2].removeprefix('orca_session_id:');r=next(r for r in rows if r['id']==id)
 result={'orcaSessionId':id,'places':[{'kind':'chat','state':'done','worktreeId':'fixture::'+id,'paneKey':'pane:'+id}]}
elif cmd==['worktree','activate']:
 if not f.get('fail'):result={'worktreeId':a[a.index('--worktree')+1].removeprefix('id:'),'activated':True}
print(json.dumps({'ok':result is not None,'result':result} if result is not None else {'ok':False,'error':{'code':'fixture_failure'}}))
sys.exit(0 if result is not None else 1)
