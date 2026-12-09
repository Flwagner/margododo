const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');

// Exercise the real local command handler, including the new remote settings.
const html=readFileSync(require.resolve('../index.html'),'utf8');
const functions=html.slice(
  html.indexOf('  async function executeLocalCommand('),
  html.indexOf('  function dispatchCommand(')
);

function element(value){
  return {value:String(value),textContent:'',disabled:false,
    setAttribute(){},classList:{toggle(){}}};
}

function harness(overrides={}){
  const calls={saved:0,resets:0,meter:0,ui:0,gain:[]};
  const context={
    mode:'local',isStarting:false,monitoringStarting:false,isPlaying:false,
    infiniteMode:false,durationMs:30*60000,volume:0.6,sensitivity:50,
    autoEnabled:false,microphoneAuthorized:true,
    schedulingAuto:false,autoStartsAt:0,AUTO_DELAY_MIN:5,AUTO_DELAY_MAX:30,
    cancelAutoSchedule:()=>false,scheduleAutoMonitoring:async()=>true,
    ctx:{currentTime:1,state:'running'},
    masterVolume:{gain:{setValueAtTime:(value)=>{ calls.gain.push(value); }}},
    durationSlider:element(30),volumeSlider:element(60),sensitivitySlider:element(50),
    volumeValue:element('60 %'),sensitivityValue:element('50 %'),
    saveSettings:()=>calls.saved++,resetDetectionWindow:()=>calls.resets++,
    updateSoundMeter:()=>calls.meter++,updatePresetActive:()=>{},
    updateDurationLabel:()=>{},updateUI:()=>calls.ui++,
    disableAutoMonitoring:()=>{},enableAutoMonitoring:async()=>{},
    startAudio:async()=>true,stopAudio:()=>{},reschedule:()=>{},
    resumeLocalAudio:async()=>true,
    document:{visibilityState:'visible'},
    navigator:{permissions:{query:async()=>({state:'granted'})}},
    ...overrides
  };
  vm.createContext(context);
  vm.runInContext(functions,context);
  return {context,calls};
}

test('a remote volume command applies the percentage to the running audio',async()=>{
  const h=harness();
  await h.context.executeLocalCommand('volume',35,true);
  assert.equal(h.context.volume,0.35);
  assert.equal(h.context.volumeSlider.value,'35');
  assert.equal(h.context.volumeValue.textContent,'35 %');
  assert.deepEqual(h.calls.gain,[0.35]);
  assert.equal(h.calls.saved,1);
  assert.equal(h.calls.ui,1);
});

test('a remote sensitivity command resets the detection window and republishes',async()=>{
  const h=harness();
  await h.context.executeLocalCommand('sensitivity',20,true);
  assert.equal(h.context.sensitivity,20);
  assert.equal(h.context.sensitivitySlider.value,'20');
  assert.equal(h.context.sensitivityValue.textContent,'20 %');
  assert.equal(h.calls.resets,1);
  assert.equal(h.calls.meter,1);
  assert.equal(h.calls.saved,1);
  assert.equal(h.calls.ui,1);
});

test('settings commands are validated before touching the local state',async()=>{
  for(const value of [101,-1,50.5,'50',null]){
    for(const action of ['volume','sensitivity']){
      const h=harness();
      await assert.rejects(h.context.executeLocalCommand(action,value,true),
        new RegExp(action==='volume' ? 'Volume invalide' : 'Sensibilité invalide'),
        action+' '+JSON.stringify(value));
      assert.equal(h.context.volume,0.6,action+' volume unchanged');
      assert.equal(h.context.sensitivity,50,action+' sensitivity unchanged');
      assert.equal(h.calls.saved,0);
      assert.equal(h.calls.ui,0);
    }
  }
});

test('settings commands also work from the local phone',async()=>{
  const h=harness({volume:0.2,sensitivity:80});
  await h.context.executeLocalCommand('volume',90,false);
  await h.context.executeLocalCommand('sensitivity',10,false);
  assert.equal(h.context.volume,0.9);
  assert.equal(h.context.sensitivity,10);
  assert.deepEqual(h.calls.gain,[0.9]);
});

test('unknown commands still report an error',async()=>{
  const h=harness();
  await assert.rejects(h.context.executeLocalCommand('unknown',null,true),/Commande inconnue/);
});

test('a scheduled surveillance command forwards the delay and local prompting right',async()=>{
  const calls=[];
  const h=harness({scheduleAutoMonitoring:async(minutes,allowPrompt)=>{
    calls.push([minutes,allowPrompt]);
    h.context.autoStartsAt=Date.now()+minutes*60000;
  }});
  await h.context.executeLocalCommand('auto',{delayMinutes:15},false);
  await h.context.executeLocalCommand('auto',{delayMinutes:10},true);
  assert.deepEqual(calls,[[15,true],[10,false]]);
  assert.equal(h.calls.ui,2);
});

test('a delayed surveillance rejects invalid delays before scheduling',async()=>{
  let scheduled=0;
  const h=harness({scheduleAutoMonitoring:async()=>{ scheduled++; return true; }});
  for(const value of [{delayMinutes:0},{delayMinutes:1},{delayMinutes:31},{delayMinutes:1.5},{delayMinutes:'15'},{}]){
    await assert.rejects(h.context.executeLocalCommand('auto',value,true),/Délai invalide|Commande de surveillance invalide/);
  }
  assert.equal(scheduled,0);
});

test('stopping a delayed surveillance cancels it instead of disabling listening',async()=>{
  const messages=[];
  const h=harness({autoEnabled:false,autoStartsAt:Date.now()+600000,
    cancelAutoSchedule:message=>{ messages.push(message); h.context.autoStartsAt=0; return true; }});
  await h.context.executeLocalCommand('auto',false,true);
  assert.match(messages[0],/annulé/);
  assert.equal(h.calls.ui,1);
});

test('switching to infinite duration cancels a pending delayed start',async()=>{
  const messages=[];
  const h=harness({autoStartsAt:Date.now()+600000,
    cancelAutoSchedule:message=>{ messages.push(message); return true; }});
  await h.context.executeLocalCommand('duration',{infinite:true,minutes:30},false);
  assert.match(messages[0],/durée finie/);
  assert.equal(h.context.infiniteMode,true);
});
