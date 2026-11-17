'use strict';
const {randomUUID}=require('node:crypto');
const {text,validateProposal}=require('./validation.cjs');
const {CodexClient,discoverCodex}=require('./codex.cjs');
function demoOutput(message,selected,tasks,lanes=[{id:'todo',name:'TODO',is_done:0},{id:'done',name:'DONE',is_done:1}],scopeTaskId=null) {
  const empty={taskId:null,parentId:null,title:null,notes:null,dueDate:null,estimateMinutes:null,priority:null,status:null};
  const defaultStatus=lanes.find(l=>!l.is_done)?.id;
  const destination=[...lanes].sort((a,b)=>b.name.length-a.name.length).find(l=>message.toLowerCase().includes(l.name.toLowerCase()));
  if(destination&&/移動|変更|にして|にする/.test(message)){
    if(selected?.parent_id)return {message:'サブタスクにはステータスを設定しません。内容や進め方を相談できます。',operations:[]};
    if(!selected)return {message:'移動したいタスクを一覧から選んでください。これは固定ルールのデモです。',operations:[]};
    return {message:`「${selected.title}」を「${destination.name}」へ移動する案です。これは固定ルールのデモです。`,operations:[{...empty,type:'update_task',taskId:selected.id,status:destination.id}]};
  }
  if(/分解|細分|小さ|ステップ|分け/.test(message)){
    if(!selected)return {message:'細分化したいタスクを一覧から選んでください。実際のCodex接続では、条件を相談しながら具体的な作業に分けられます。',operations:[]};
    const titles=['完了の条件を決める','必要な情報を集める','最初の作業を30分進める'];
    const existing=new Set(tasks.filter(t=>t.parent_id===selected.id).map(t=>t.title));
    return {message:`「${selected.title}」を、始めやすい3つのステップに分けました。期限は未指定のままにしています。反映する項目を選んでください。\n\nこれは固定ルールによるデモです。設定からCodexモードに切り替えるとAIに相談できます。`,operations:titles.filter(t=>!existing.has(t)).map((title,i)=>({...empty,type:'create_task',parentId:selected.id,title,estimateMinutes:[10,15,30][i],priority:'normal',status:defaultStatus}))};
  }
  if(/追加|作成/.test(message)){const quoted=message.match(/[「『"]([^」』"]+)[」』"]/);return {message:'新しいタスクの追加案を作りました。内容を確認して反映できます。\n\nデモモードでは固定ルールで動作します。',operations:[{...empty,type:'create_task',parentId:scopeTaskId,title:(quoted?.[1]??'相談内容を整理して次の行動を決める').slice(0,300),priority:'normal',status:defaultStatus}]};}
  return {message:selected?`「${selected.title}」について整理してみましょう。\n\n・どこまで進めば完了ですか？\n・いつまでに終えたいですか？\n・今日は何分くらい使えますか？\n\n「30分以内の作業に分けて」と送ると、細分化の操作を試せます。これはデモの回答です。`:'まずは気になっていることをタスクに追加するか、一覧からタスクを選んで相談してみましょう。\n\nデモでは「タスクを追加」「小さな作業に分けて」を試せます。',operations:[]};
}
class ChatService {
  constructor(store,cwd,emit,clientFactory=options=>new CodexClient(options)) {this.store=store;this.cwd=cwd;this.emit=emit;this.clientFactory=clientFactory;this.client=null;this.active=null;}
  getClient() {const settings=this.store.settings();const executable=settings.codexPath||discoverCodex();if(!this.client||this.client.executable!==executable){this.client?.stop();this.client=this.clientFactory({executable,cwd:this.cwd});}return this.client;}
  async check(){if(this.active)throw new Error('相談が終わってから接続確認を行ってください。');return this.getClient().check();}
  start(input) {
    if(this.active)throw new Error('相談を実行中です。完了を待つか中断してください。');
    const message=text(input.text,'相談内容',8000),settings=this.store.settings(),mode=settings.mode??'demo';
    const scopeTaskId=input.scopeTaskId??null;
    const conversation=this.store.conversation(input.projectId,mode,scopeTaskId),all=this.store.scopeTasks(input.projectId,scopeTaskId),lanes=this.store.lanes(input.projectId),laneVersion=this.store.one('SELECT lane_version FROM projects WHERE id=?',[input.projectId]).lane_version;
    if(all.length>200)throw new Error('このプロトタイプは1つの相談範囲につき200タスクまでのAI相談に対応しています。');
    const selectedId=input.taskId??scopeTaskId;
    const selected=selectedId?all.find(t=>t.id===selectedId):null;
    if(selectedId&&!selected)throw new Error('相談対象のタスクが見つかりません。');
    const id=randomUUID(),controller=new AbortController();this.active={id,controller,projectId:input.projectId,scopeTaskId};
    try{this.store.createRun(id,conversation.id,message);}catch(error){this.active=null;throw error;}
    const event=e=>this.emit({...e,runId:id,projectId:input.projectId,scopeTaskId});
    this.perform({id,controller,conversation,all,lanes,laneVersion,selected,message,mode,settings,event,scopeTaskId}).catch(()=>{});
    return {runId:id};
  }
  async perform({id,controller,conversation,all,lanes,laneVersion,selected,message,mode,settings,event,scopeTaskId}) {
    event({type:'progress',text:mode==='demo'?'デモの変更案を準備しています…':'Codexに接続しています…'});
    try {
      let output;
      if(mode==='demo'){
        await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,600);controller.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(new Error('相談を中断しました。タスクは変更していません。'));},{once:true});});
        output=demoOutput(message,selected,all,lanes,scopeTaskId);
      } else {
        const history=this.store.all('SELECT role,body FROM messages WHERE conversation_id=? ORDER BY rowid DESC LIMIT 12',[conversation.id]).reverse();
        const prompt=JSON.stringify({consultationScope:scopeTaskId?{type:'task',rootTaskId:scopeTaskId,rule:'新規タスクは必ずこのタスクまたはその子孫のサブタスクとして作成する。parentId未指定ならrootTaskIdを使う。更新はtasks内だけ。parentContextは参考情報で変更対象ではない。'}:{type:'project'},parentContext:this.store.parentContext(conversation.project_id,scopeTaskId),availableStatuses:lanes.map(l=>({id:l.id,name:l.name,isDone:Boolean(l.is_done)})),subtaskPolicy:'サブタスクはステータスを持たない。parentIdのあるcreate_taskと既存サブタスクのupdate_taskではstatus=null。ステータスだけの変更は提案しない。',userMessage:message,selectedTaskId:selected?.id??null,today:new Date().toLocaleDateString('sv-SE'),timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,tasks:all.map(t=>({id:t.id,parentId:t.parent_id,title:t.title,notes:t.notes,dueDate:t.due_date,estimateMinutes:t.estimate_minutes,priority:t.priority,...(t.parent_id?{done:Boolean(t.subtask_done)}:{status:t.status})})),recentHistory:history},null,2);
        output=await this.getClient().run({threadId:conversation.thread_id,model:settings.model||undefined,prompt,onThread:threadId=>this.store.setThread(conversation.id,threadId),onEvent:event,signal:controller.signal,statusIds:lanes.map(l=>l.id)});
      }
      if(controller.signal.aborted)throw new Error('相談を中断しました。タスクは変更していません。');
      validateProposal(output,all,this.store.statusIds(conversation.project_id),{scopeTaskId});this.store.finishRun(id,conversation,output,all,'completed',laneVersion);event({type:'completed'});
    } catch(error) {
      try{this.store.finishRun(id,conversation,{message:error.message},all,controller.signal.aborted?'interrupted':'failed');}catch{}
      event({type:'failed',text:error.message});
    } finally {if(this.active?.id===id)this.active=null;event({type:'idle'});}
  }
  cancel(id) {if(this.active&&this.active.id===id){this.active.controller.abort();if(this.client&&!this.client.active)this.client.stop(new Error('相談を中断しました。'));}}
  stop(){this.active?.controller.abort();this.client?.stop();}
}
module.exports={ChatService,demoOutput};
