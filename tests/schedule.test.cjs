const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');

// Exercise the real scheduling functions with a simulated clock and timers.
const html=readFileSync(require.resolve('../index.html'),'utf8');
const source=html.slice(
  html.indexOf('  function autoDelayLabel(){'),
  html.indexOf('  async function enableAutoMonitoring(){')
);

function harness({permission='granted',permissionSupported=true,allowCapture=true}={}){
  let now=1000000;
  let nextId=0;
  let captureAllowed=allowCapture;
  const timers=new Map();
  const calls={ui:0,wake:0,capture:0,stopped:0,enable:0};
  const ctx={state:'running',resume:async()=>{}};
  const context={
    mode:'local',autoEnabled:false,autoStartsAt:0,autoStartTimer:null,
    autoDelayMinutes:15,schedulingAuto:false,lastAutoCountdown:'',autoStatus:'',
    microphoneAuthorized:permission==='granted',infiniteMode:false,ctx,
    AUTO_DELAY_MIN:5,AUTO_DELAY_MAX:30,AUTO_DELAY_STEP:5,
    navigator:{
      permissions:permissionSupported
        ? {query:async()=>({state:permission})} : undefined,
      mediaDevices:{getUserMedia:async()=>{
        calls.capture++;
        if(!captureAllowed) throw Object.assign(new Error('Permission denied'),{name:'NotAllowedError'});
        return {getTracks:()=>[{stop:()=>calls.stopped++}]};
      }}
    },
    ensureAudioContext:()=>true,
    updateUI:()=>calls.ui++,
    requestWakeLock:()=>calls.wake++,
    enableAutoMonitoring:async()=>{ calls.enable++; context.autoEnabled=true; },
    Date:{now:()=>now},
    setTimeout:(fn,ms)=>{
      const id=++nextId;
      timers.set(id,{at:now+ms,ms,fn,interval:false});
      return id;
    },
    clearTimeout:id=>timers.delete(id),
    setInterval:(fn,ms)=>{
      const id=++nextId;
      timers.set(id,{at:now+ms,ms,fn,interval:true});
      return id;
    },
    clearInterval:id=>timers.delete(id)
  };
  vm.createContext(context);
  vm.runInContext(source,context);
  function advance(ms){
    const end=now+ms;
    while(true){
      const next=[...timers].filter(([,timer])=>timer.at<=end)
        .sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next) break;
      const [id,timer]=next;
      now=timer.at;
      if(timer.interval) timer.at+=timer.interval;
      else timers.delete(id);
      timer.fn();
    }
    now=end;
  }
  return {context,calls,timers,advance,now:()=>now};
}

test('scheduling a delayed start keeps monitoring off until the deadline',async()=>{
  const h=harness();
  await h.context.scheduleAutoMonitoring(15,true);
  assert.equal(h.context.autoStartsAt,h.now()+15*60000);
  assert.equal(h.context.autoEnabled,false);
  assert.equal(h.context.schedulingAuto,false);
  assert.match(h.context.autoStatus,/15 min/);
  assert.equal(h.calls.wake,1);
  assert.equal(h.calls.enable,0);
  assert.equal(h.timers.size,1);
});

test('the surveillance starts automatically when the delay elapses',async()=>{
  const h=harness();
  await h.context.scheduleAutoMonitoring(5,true);
  h.advance(5*60000);
  assert.equal(h.calls.enable,1);
  assert.equal(h.context.autoEnabled,true);
  assert.equal(h.context.autoStartsAt,0);
  assert.equal(h.context.autoStartTimer,null);
  assert.equal(h.timers.size,0);
});

test('the countdown is refreshed while waiting',async()=>{
  const h=harness();
  await h.context.scheduleAutoMonitoring(10,true);
  const uiCalls=h.calls.ui;
  h.advance(5*60000);
  assert.match(h.context.autoStatus,/5 min/);
  assert.ok(h.calls.ui>uiCalls);
});

test('cancelling removes the timer and never starts monitoring',async()=>{
  const h=harness();
  await h.context.scheduleAutoMonitoring(10,true);
  assert.equal(h.context.cancelAutoSchedule('Annulé.'),true);
  assert.equal(h.context.autoStartsAt,0);
  assert.equal(h.context.autoStatus,'Annulé.');
  assert.equal(h.timers.size,0);
  h.advance(60*60000);
  assert.equal(h.calls.enable,0);
});

test('the delay is clamped to 5–30 minutes in 5 minute steps',()=>{
  const h=harness();
  assert.equal(h.context.clampAutoDelay(1),5);
  assert.equal(h.context.clampAutoDelay(5),5);
  assert.equal(h.context.clampAutoDelay(12),10);
  assert.equal(h.context.clampAutoDelay(13),15);
  assert.equal(h.context.clampAutoDelay(60),30);
  assert.equal(h.context.clampAutoDelay(NaN),5);
});

test('infinite playback refuses any delayed surveillance',async()=>{
  const h=harness();
  h.context.infiniteMode=true;
  await assert.rejects(h.context.scheduleAutoMonitoring(10,true),/durée finie/);
  assert.equal(h.context.autoStartsAt,0);
  assert.equal(h.timers.size,0);
});

test('a local scheduling requests and immediately releases the microphone',async()=>{
  const h=harness({permission:'prompt'});
  await h.context.scheduleAutoMonitoring(15,true);
  assert.equal(h.calls.capture,1);
  assert.equal(h.calls.stopped,1);
  assert.equal(h.context.microphoneAuthorized,true);
  assert.ok(h.context.autoStartsAt>0);
});

test('a remote scheduling never prompts and requires prepared permission',async()=>{
  const h=harness({permission:'prompt'});
  await assert.rejects(h.context.scheduleAutoMonitoring(15,false),/Préparer ce téléphone/);
  assert.equal(h.calls.capture,0);
  assert.equal(h.context.autoStartsAt,0);
});

test('a refused microphone leaves no pending schedule',async()=>{
  const h=harness({permission:'prompt',allowCapture:false});
  await assert.rejects(h.context.scheduleAutoMonitoring(15,true),/microphone refusé/);
  assert.equal(h.context.autoStartsAt,0);
  assert.equal(h.context.schedulingAuto,false);
  assert.equal(h.timers.size,0);
});
