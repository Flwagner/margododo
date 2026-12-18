const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');

function encodeString(value){
  const bytes=Buffer.from(value,'utf8');
  const head=Buffer.alloc(2);
  head.writeUInt16BE(bytes.length);
  return Buffer.concat([head,bytes]);
}
function encodeLength(length){
  const out=[];
  do{
    let digit=length%128;
    length=Math.floor(length/128);
    if(length>0) digit|=128;
    out.push(digit);
  }while(length>0);
  return Buffer.from(out);
}
function frame(type,flags,body){
  return Buffer.concat([Buffer.from([(type<<4)|flags]),encodeLength(body.length),body]);
}
function readFrames(buffer){
  const frames=[];
  let offset=0;
  while(offset+2<=buffer.length){
    let multiplier=1, length=0, index=offset+1, byte;
    do{
      if(index>=buffer.length) return {frames,consumed:offset};
      byte=buffer[index++];
      length+=(byte&127)*multiplier;
      multiplier*=128;
    }while(byte&128);
    if(index+length>buffer.length) return {frames,consumed:offset};
    frames.push({type:buffer[offset]>>4,body:buffer.subarray(index,index+length)});
    offset=index+length;
  }
  return {frames,consumed:offset};
}

function harness(mode='remote'){
  let now=1000000, nextId=0;
  const timers=new Map(), sockets=[], publications=[], commands=[], alerts=[], subscriptions=[];
  class Events {
    constructor(){ this.listeners=new Map(); }
    addEventListener(type,callback){
      if(!this.listeners.has(type)) this.listeners.set(type,new Set());
      this.listeners.get(type).add(callback);
    }
    removeEventListener(type,callback){ this.listeners.get(type)?.delete(callback); }
    emit(type){ for(const callback of this.listeners.get(type) || []) callback(); }
  }
  // Minimal in-memory MQTT broker speaking over a fake WebSocket.
  class FakeSocket {
    constructor(url,protocols){
      this.url=url;
      this.protocols=protocols;
      this.readyState=0;
      this.closed=false;
      this.muted=false;
      sockets.push(this);
    }
    open(){
      this.readyState=1;
      if(this.onopen) this.onopen();
    }
    close(){
      this.readyState=3;
      this.closed=true;
    }
    fail(){
      this.readyState=3;
      this.closed=true;
      if(this.onclose) this.onclose({code:1006});
    }
    receive(bytes){
      if(this.readyState!==1 || !this.onmessage) return;
      this.onmessage({data:new Uint8Array(bytes).buffer});
    }
    deliver(topic,payload){
      const text=typeof payload==='string' ? payload : JSON.stringify(payload);
      this.receive(frame(3,0,Buffer.concat([encodeString(topic),Buffer.from(text,'utf8')])));
    }
    send(data){
      const buffer=Buffer.from(data);
      const {frames}=readFrames(buffer);
      const responses=[];
      for(const packet of frames){
        if(packet.type===1){
          responses.push(frame(2,0,Buffer.from([0,0])));
        }else if(packet.type===8){
          let offset=2;
          while(offset<packet.body.length){
            const length=packet.body.readUInt16BE(offset);
            subscriptions.push(packet.body.subarray(offset+2,offset+2+length).toString());
            offset+=2+length+1;
          }
          responses.push(frame(9,0,Buffer.concat([packet.body.subarray(0,2),Buffer.from([0])])));
        }else if(packet.type===12){
          if(!this.muted) responses.push(frame(13,0,Buffer.alloc(0)));
        }else if(packet.type===3){
          const topicLength=packet.body.readUInt16BE(0);
          const topic=packet.body.subarray(2,2+topicLength).toString();
          const payload=packet.body.subarray(2+topicLength).toString();
          publications.push(Object.assign({topic,url:this.url},JSON.parse(payload)));
        }
      }
      if(responses.length && !this.muted) this.receive(Buffer.concat(responses));
    }
  }
  const window=new Events(), document=new Events();
  window.WebSocket=FakeSocket;
  document.visibilityState='visible';
  const schedule=(callback,delay,interval=false)=>{
    const id=++nextId;
    timers.set(id,{callback,at:now+delay,interval:interval ? delay : 0});
    return id;
  };
  const context={window,document,WebSocket:FakeSocket,TextEncoder,TextDecoder,
    crypto:{randomUUID:()=>String(++nextId)},Date:{now:()=>now},
    setTimeout:(fn,ms)=>schedule(fn,ms),clearTimeout:id=>timers.delete(id),
    setInterval:(fn,ms)=>schedule(fn,ms,true),clearInterval:id=>timers.delete(id)
  };
  vm.runInNewContext(readFileSync(require.resolve('../mqtt.js'),'utf8'),context);
  vm.runInNewContext(readFileSync(require.resolve('../remote.js'),'utf8'),context);
  const state={playing:false,autoEnabled:false,infinite:false,durationMs:60000,endTime:0};
  const bridge=new window.MargododoRemote({getState:()=>state,onChange:()=>{},
    onCommand:async(...args)=>commands.push(args),
    onAlert:alert=>alerts.push(alert)});
  bridge.start(mode);
  function tick(ms){
    const end=now+ms;
    while(true){
      const next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next) break;
      const [id,timer]=next;
      now=timer.at;
      if(timer.interval) timer.at+=timer.interval;
      else timers.delete(id);
      timer.callback();
    }
    now=end;
  }
  function advance(ms){ tick(ms); }
  function reply(source=sockets.at(-1),sender='local',extra){
    source.deliver('margododo/state',Object.assign({version:1,id:String(++nextId),sender,sentAt:now,kind:'state',
      state,sequence:1},extra,{replyTo:bridge.pending?.id,recipient:bridge.session}));
  }
  return {bridge,sockets,publications,commands,alerts,subscriptions,window,document,timers,state,tick,advance,reply,
    now:()=>now,flush:async()=>{ for(let i=0;i<30;i++) await Promise.resolve(); }};
}

test('silent links are replaced on both phones',()=>{
  for(const mode of ['local','remote']){
    const h=harness(mode), first=h.sockets[0];
    first.open();
    if(mode==='remote') h.reply();
    first.muted=true;
    h.tick(91000);
    assert.equal(first.closed,true);
    assert.equal(h.sockets.length,2);
    assert.equal(h.bridge.connected,false);
    h.sockets[1].open();
    assert.equal(h.bridge.connected,true);
    if(mode==='remote'){
      h.reply(h.sockets[1],'reloaded-local',{announce:true});
      assert.equal(h.bridge.peer,'reloaded-local');
      assert.equal(h.bridge.isFresh(),true);
    }
  }
});

test('broker ping responses keep an idle connection alive',()=>{
  const h=harness('local');
  h.sockets[0].open();
  for(let i=0;i<20;i++) h.tick(45000);
  assert.equal(h.sockets.length,1);
  assert.equal(h.bridge.connected,true);
});

test('healthy links are kept and probed at most once on foreground/network events',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  h.reply();
  assert.equal(h.publications.length,1);
  assert.equal(h.publications[0].topic,'margododo/commands');
  h.document.visibilityState='hidden';
  h.document.emit('visibilitychange');
  h.document.visibilityState='visible';
  h.document.emit('visibilitychange');
  h.window.emit('online');
  h.window.emit('pageshow');
  await h.flush();
  assert.equal(h.sockets.length,1);
  // The last state is only seconds old: no extra probe.
  assert.equal(h.publications.length,1);
});

test('closed links retry with capped backoff and ignore obsolete callbacks',()=>{
  const h=harness('local');
  const old=h.sockets[0];
  for(const delay of [2000,4000,8000,16000,30000,30000]){
    h.sockets.at(-1).fail();
    const count=h.sockets.length;
    h.tick(delay-1);
    assert.equal(h.sockets.length,count);
    h.tick(1);
    assert.equal(h.sockets.length,count+1);
  }
  h.sockets.at(-1).open();
  old.fail();
  old.open();
  h.tick(30000);
  assert.equal(h.bridge.connected,true);
  assert.equal(h.sockets.length,7);
});

test('interrupted control commands are never replayed',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  h.reply();
  h.bridge.request('play');
  assert.equal(h.bridge.pending.action,'play');
  h.sockets[0].fail();
  assert.equal(h.bridge.pending,null);
  assert.match(h.bridge.error,/non confirmée/);
  h.tick(2000);
  h.sockets[1].open();
  // A fresh state is still known: the reconnect does not spend a probe.
  assert.equal(h.bridge.pending,null);
  assert.deepEqual(h.publications.map(p=>p.action),['state','play']);
});

test('unanswered requests trigger one state recovery, not a replay of the action',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  h.reply();
  h.bridge.request('stop');
  h.tick(10000);
  assert.equal(h.bridge.pending,null);
  assert.equal(h.bridge.isFresh(),false);
  h.tick(30000);
  h.sockets[1].open();
  await h.flush();
  assert.deepEqual(h.publications.map(p=>p.action),['state','stop','state']);
});

test('closing removes lifecycle listeners and all recovery timers',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  h.tick(10000);
  h.sockets[0].fail();
  h.bridge.close();
  h.window.emit('online');
  h.window.emit('pageshow');
  h.document.emit('visibilitychange');
  h.tick(600000);
  assert.equal(h.sockets.length,1);
  assert.equal(h.timers.size,0);
});

test('local commands remain deduplicated across transport reconnections',async()=>{
  const h=harness('local');
  h.sockets[0].open();
  await h.flush();
  const command={version:1,id:'command',sender:'remote',sentAt:h.now(),
    kind:'command',action:'play',target:h.bridge.session};
  h.sockets[0].deliver('margododo/commands',command);
  await h.flush();
  h.sockets[0].fail();
  h.tick(2000);
  h.sockets[1].open();
  h.sockets[1].deliver('margododo/commands',command);
  await h.flush();
  assert.equal(h.commands.length,1);
});

test('remote mode never publishes a periodic state request',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  h.reply();
  h.advance(2*60*1000);
  await h.flush();
  assert.equal(h.publications.length,1);
  assert.equal(h.bridge.isFresh(),true);
});

test('local heartbeat publishes at most one state per minute of silence',async()=>{
  const h=harness('local');
  h.sockets[0].open();
  h.tick(300);
  await h.flush();
  assert.equal(h.publications.length,1);
  assert.equal(h.publications[0].topic,'margododo/state');
  h.advance(30*1000);
  await h.flush();
  assert.equal(h.publications.length,1);
  h.advance(31*1000);
  await h.flush();
  assert.equal(h.publications.length,2);
  h.advance(60*1000);
  await h.flush();
  assert.equal(h.publications.length,3);
});

test('local republishes its state on every reconnect',async()=>{
  const h=harness('local');
  h.sockets[0].open();
  h.tick(300);
  await h.flush();
  assert.equal(h.publications.length,1);
  h.bridge.connect();
  h.sockets[1].open();
  h.tick(300);
  await h.flush();
  assert.equal(h.publications.length,2);
  h.bridge.connect();
  h.sockets[2].open();
  h.tick(300);
  await h.flush();
  assert.equal(h.publications.length,3);
});

test('unanswered probes back off but keep retrying until forced',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  assert.equal(h.publications.length,1);
  h.advance(10000);
  await h.flush();
  h.bridge.maybeProbe();
  await h.flush();
  assert.equal(h.publications.length,1);
  h.advance(5000);
  h.bridge.maybeProbe();
  await h.flush();
  assert.equal(h.publications.length,2);
  h.advance(10000);
  await h.flush();
  h.advance(15000);
  h.bridge.maybeProbe();
  await h.flush();
  assert.equal(h.publications.length,3);
  h.advance(10000);
  await h.flush();
  h.advance(30000);
  h.bridge.maybeProbe();
  await h.flush();
  assert.equal(h.publications.length,4);
  h.advance(10000);
  await h.flush();
  h.advance(30000);
  h.bridge.maybeProbe();
  await h.flush();
  assert.equal(h.publications.length,5);
  h.advance(10000);
  await h.flush();
  h.bridge.maybeProbe(true);
  await h.flush();
  assert.equal(h.publications.length,6);
});

test('a state announced after a Local reload replaces the known peer',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  h.reply();
  assert.equal(h.bridge.peer,'local');
  h.reply(h.sockets[0],'other-local',{announce:true,sequence:1});
  assert.equal(h.bridge.peer,'other-local');
});

test('a short blip younger than the probe threshold does not probe, a real outage catches up once',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  h.reply();
  assert.equal(h.publications.length,1);
  h.sockets[0].fail();
  h.tick(2000);
  h.sockets[1].open();
  await h.flush();
  assert.equal(h.publications.length,1);
  h.reply(h.sockets[1],'local',{sequence:2});
  h.sockets[1].muted=true;
  h.tick(91000);
  assert.equal(h.sockets.length,3);
  h.sockets[2].open();
  await h.flush();
  assert.equal(h.publications.length,2);
});

test('freshness lasts three minutes',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  h.reply();
  h.advance(2*60*1000+59000);
  assert.equal(h.bridge.isFresh(),true);
  h.advance(2000);
  assert.equal(h.bridge.isFresh(),false);
});

test('remote receives volume and sensitivity with the local state',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  h.reply(undefined,'local',{state:Object.assign({},h.state,{volume:72,sensitivity:18})});
  assert.equal(h.bridge.state.volume,72);
  assert.equal(h.bridge.state.sensitivity,18);
});

test('an older local state without settings is still accepted',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  h.reply();
  assert.equal(h.bridge.state.volume,undefined);
  assert.equal(h.bridge.state.sensitivity,undefined);
  assert.equal(h.bridge.isFresh(),true);
});

test('a scheduled start timestamp is carried by the local state',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  const startsAt=h.now()+15*60*1000;
  h.reply(undefined,'local',{state:Object.assign({},h.state,{autoStartsAt:startsAt})});
  assert.equal(h.bridge.state.autoStartsAt,startsAt);
  assert.equal(h.bridge.state.autoEnabled,false);
});

test('out-of-range or non-integer settings are rejected',async()=>{
  for(const bad of [{volume:101},{volume:-1},{volume:50.5},{volume:'50'},
    {sensitivity:101},{sensitivity:-1},{sensitivity:50.5},{sensitivity:null}]){
    const h=harness();
    h.sockets[0].open();
    await h.flush();
    h.reply(undefined,'local',{state:Object.assign({},h.state,bad)});
    assert.equal(h.bridge.state,null,JSON.stringify(bad));
  }
});

test('remote subscribes to state and alerts, local only to commands',()=>{
  const remote=harness('remote');
  remote.sockets[0].open();
  assert.deepEqual(remote.subscriptions,['margododo/state','margododo/alerts']);
  const local=harness('local');
  local.sockets[0].open();
  assert.deepEqual(local.subscriptions,['margododo/commands']);
  assert.deepEqual(remote.publications.map(p=>p.action),['state']);
});

test('local publishes cry alerts with the playback duration',async()=>{
  const h=harness('local');
  h.sockets[0].open();
  await h.flush();
  h.bridge.alert(30);
  await h.flush();
  const alert=h.publications.at(-1);
  assert.equal(alert.topic,'margododo/alerts');
  assert.equal(alert.kind,'alert');
  assert.equal(alert.event,'cry');
  assert.equal(alert.minutes,30);
  h.bridge.alert(0);
  await h.flush();
  assert.equal(h.publications.at(-1).minutes,null);
});

test('remote shows a cry alert from its local peer once',async()=>{
  const h=harness('remote');
  h.sockets[0].open();
  await h.flush();
  h.reply();
  const alert={version:1,id:'alert-1',sender:'local',sentAt:h.now(),kind:'alert',event:'cry',minutes:30};
  h.sockets[0].deliver('margododo/alerts',alert);
  h.sockets[0].deliver('margododo/alerts',alert);
  assert.equal(JSON.stringify(h.alerts),JSON.stringify([{event:'cry',minutes:30}]));
  h.sockets[0].deliver('margododo/alerts',Object.assign({},alert,{id:'alert-2',sender:'other'}));
  assert.equal(h.alerts.length,1);
  h.sockets[0].deliver('margododo/alerts',Object.assign({},alert,{id:'alert-3',sentAt:h.now()-20000}));
  assert.equal(h.alerts.length,1);
  h.sockets[0].deliver('margododo/alerts',Object.assign({},alert,{id:'alert-4',sender:'local',event:'other'}));
  assert.equal(h.alerts.length,1);
  h.sockets[0].deliver('margododo/alerts',Object.assign({},alert,{id:'alert-5',sender:'local',minutes:999}));
  assert.equal(JSON.stringify(h.alerts.at(-1)),JSON.stringify({event:'cry',minutes:null}));
});

test('volume and sensitivity commands carry an integer percentage',async()=>{
  const h=harness();
  h.sockets[0].open();
  await h.flush();
  h.reply();
  h.bridge.request('volume',72);
  assert.equal(h.publications.at(-1).action,'volume');
  assert.equal(h.publications.at(-1).value,72);
  h.reply();
  h.bridge.request('sensitivity',18);
  assert.equal(h.publications.at(-1).action,'sensitivity');
  assert.equal(h.publications.at(-1).value,18);
});
