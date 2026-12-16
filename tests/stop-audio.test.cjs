const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');

// Exercise the real stopAudio and disableAutoMonitoring functions with simulated timers.
const html=readFileSync(require.resolve('../index.html'),'utf8');
const source=[
  html.slice(html.indexOf('  function stopAudio('),html.indexOf('  function teardown(){')),
  html.slice(html.indexOf('  function disableAutoMonitoring('),html.indexOf('  function autoDelayLabel(){'))
].join('\n');

function harness({isPlaying=true,autoEnabled=true,withAudio=true}={}){
  const timers=new Map();
  let nextId=0;
  const calls={teardown:0,detection:0,microphone:0,ui:0};
  const gain={cancelScheduledValues(){},setValueAtTime(){},linearRampToValueAtTime(){}};
  const context={
    isPlaying,autoEnabled,autoStatus:'Surveillance active',tickInterval:null,
    lastNotifBody:null,teardownTimer:null,rearmTimeout:null,REARM_DELAY_MS:5000,
    ctx:withAudio ? {currentTime:0} : null,
    noiseSource:withAudio ? {stop(){}} : null,
    envelope:withAudio ? {gain} : null,
    updateBadge(){},setPlaybackState(){},closeNotification(){},
    clearInterval(){},
    clearTimeout(id){timers.delete(id);},
    setTimeout(fn,ms){
      const id=++nextId;
      timers.set(id,{fn,ms});
      return id;
    },
    teardown(){calls.teardown++; context.teardownTimer=null;},
    startDetection(){calls.detection++;},
    cancelAutoSchedule(){},
    stopDetection(){context.rearmTimeout=null;},
    stopMicrophone(){calls.microphone++;},
    updateUI(){calls.ui++;}
  };
  vm.createContext(context);
  vm.runInContext(source,context);
  function runTimers(ms){
    for(const [id,timer] of [...timers]){
      if(timer.ms===ms){
        timers.delete(id);
        timer.fn();
      }
    }
  }
  return {context,calls,timers,runTimers};
}

test('a manual stop also disables active surveillance without scheduling a rearm',()=>{
  const h=harness();
  h.context.stopAudio();
  assert.equal(h.context.isPlaying,false);
  assert.equal(h.context.autoEnabled,false);
  assert.match(h.context.autoStatus,/désactivée/);
  assert.equal(h.calls.microphone,1);
  assert.deepEqual([...h.timers.values()].map(t=>t.ms),[350]);
  assert.equal(h.calls.teardown,0);
  h.runTimers(350);
  assert.equal(h.calls.teardown,1);
});

test('the automatic end of playback keeps surveillance and rearms listening after 5 seconds',()=>{
  const h=harness();
  h.context.stopAudio(true);
  assert.equal(h.context.isPlaying,false);
  assert.equal(h.context.autoEnabled,true);
  assert.match(h.context.autoStatus,/Reprise/);
  assert.equal(h.calls.microphone,0);
  assert.ok([...h.timers.values()].some(t=>t.ms===5000));
  h.runTimers(5000);
  assert.equal(h.calls.detection,1);
  assert.equal(h.context.autoStatus,'Surveillance active');
});
