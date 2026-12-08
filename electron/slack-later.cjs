'use strict';
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');

const {channelNameOf}=require('./slack.cjs');
const {isDeepStrictEqual}=require('node:util');

const INTERVAL_MS=5*60*1000;
const SAMPLE_ITEMS=[
  {key:'sample-1',title:'週次ミーティングの議題を整理する',body:'金曜日の定例までに議題をまとめる。'},
  {key:'sample-2',title:'オンボーディング資料を確認する',body:'初日の案内とチェックリストを見直す。'},
  {key:'sample-3',title:'来週の作業を見積もる',body:'各作業の所要時間を確認する。'},
];

class SlackLaterFeed {
  constructor(file,fetch,onChange,{intervalMs=INTERVAL_MS,homeAutoRefresh=true}={}){
    this.file=file;
    this.fetch=fetch;
    this.onChange=onChange;
    this.intervalMs=intervalMs;
    this.homeAutoRefresh=homeAutoRefresh;
    this.snapshot=null;
    this.source=null;
    this.enabled=false;
    this.sampleUpdatedAt=null;
    try{
      const saved=JSON.parse(fs.readFileSync(file,'utf8'));
      if(Array.isArray(saved.snapshot?.items))this.snapshot={
        ...saved.snapshot,items:saved.snapshot.items.map(item=>item.channelName?{...item,channelName:channelNameOf(item)}:item)
      };
      if(['mcp','instructions','command'].includes(saved.source?.method))this.source=saved.source;
      this.enabled=Boolean(this.source&&saved.enabled);
    }catch{}
  }
  state(){
    return {
      ...(this.snapshot??{items:SAMPLE_ITEMS,updatedAt:this.sampleUpdatedAt,hasMore:false}),
      homeAutoRefresh:this.homeAutoRefresh,sample:!this.snapshot,configured:Boolean(this.source),enabled:this.enabled,
      busy:Boolean(this.pending),error:this.error??null,intervalMs:this.intervalMs
    };
  }
  item(key){
    const items=this.snapshot?.items??SAMPLE_ITEMS;
    const item=items.find(candidate=>candidate.key===key);
    if(!item)throw new Error('Slack Laterの一覧が更新されました。項目を選び直してください。');
    return item;
  }
  save(){
    const temp=this.file+'.'+randomUUID()+'.tmp';
    try{
      fs.writeFileSync(temp,JSON.stringify({snapshot:this.snapshot,source:this.source,enabled:this.enabled}),{mode:0o600});
      fs.renameSync(temp,this.file);
    }finally{fs.rmSync(temp,{force:true});}
  }
  persist(){
    try{this.save();}catch{this.error='Slack Laterの一覧・更新設定をこのMacに保存できませんでした。';}
  }
  publish(){this.onChange(this.state());}
  start(){this.running=true;this.schedule();}
  stop(){this.running=false;clearTimeout(this.timer);}
  pause(value){this.paused=value;this.schedule();}
  setHomeAutoRefresh(enabled){
    this.homeAutoRefresh=enabled;
    this.schedule();
    this.publish();
  }
  schedule(){
    clearTimeout(this.timer);
    if(this.running&&this.homeAutoRefresh&&this.enabled&&this.source&&!this.pending&&!this.paused){
      this.timer=setTimeout(()=>this.refresh().catch(()=>{}),this.intervalMs);
    }
  }
  setEnabled(value){
    if(!this.source)throw new Error('Slack設定から一覧を一度取得してください。');
    this.enabled=value===true;
    this.error=null;
    this.persist();
    this.schedule();
    this.publish();
    return this.state();
  }
  async latest(){
    await this.pending?.catch(()=>{});
    return this.liveResult??null;
  }
  async loadMore(){
    if(this.source?.method!=='mcp'||!this.snapshot?.hasMore)return;
    if(!this.liveResult)await this.refresh();
    if(this.liveResult?.hasMore)await this.refresh(this.source,this.liveResult.page+1);
  }
  disconnectMcp(){
    if(this.source?.method!=='mcp')return;
    this.source=null;
    this.enabled=false;
    if(this.snapshot)this.snapshot={...this.snapshot,hasMore:false};
    this.error=null;
    this.persist();
    this.schedule();
    this.publish();
  }
  async refresh(source=this.source,page=1){
    if(this.pending)throw new Error('Slack Laterを取得中です。完了後にもう一度お試しください。');
    if(!source){
      if(this.snapshot)throw new Error('Slack設定から取得方法を設定してください。');
      this.sampleUpdatedAt=new Date().toISOString();
      this.publish();
      return this.state();
    }
    if(page!==1&&(!this.liveResult||this.source?.method!=='mcp'||page!==this.liveResult.page+1))
      throw new Error('一覧を最初から取得し直してください。');
    this.error=null;
    const request=Promise.resolve().then(()=>this.fetch(source,page));
    this.pending=request;
    this.schedule();
    this.publish();
    try{
      const result=await request;
      // A partial refresh may omit metadata even when the saved message is unchanged.
      const knownNames=new Map();
      if(isDeepStrictEqual(source,this.source)){
        for(const item of this.snapshot?.items??[]){
          if(item.channelName)knownNames.set(item.permalink||item.key,item.channelName);
        }
      }
      const refreshed=result.items.map(item=>{
        const name=item.channelName||knownNames.get(item.permalink||item.key);
        return name?{...item,channelName:name}:item;
      });
      const items=page===1?refreshed:[...this.snapshot.items,...refreshed];
      if(!this.source)this.enabled=true;
      this.source=source;
      this.liveResult={...result,items,skipped:page===1?result.skipped:(this.liveResult.skipped+result.skipped)};
      this.snapshot={items,hasMore:result.hasMore,updatedAt:new Date().toISOString()};
      this.persist();
      return {...result,items:refreshed};
    }catch(error){
      this.error=error.message;
      throw error;
    }finally{
      this.pending=null;
      this.schedule();
      this.publish();
    }
  }
}

module.exports={SlackLaterFeed};
