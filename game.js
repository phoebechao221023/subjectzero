'use strict';

const { narration, jingxiaVoice, cyrusVoice } = voiceTracks;
const narrationKey = text => text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'');
let voiceSequence = 0;
function playVoice(tracks,onComplete){
  const sequence = ++voiceSequence;
  voice.pause();
  voice.onended = voice.onerror = null;
  let index = 0;
  const playNext = () => {
    if(sequence !== voiceSequence) return;
    if(index >= tracks.length){
      voice.onended = voice.onerror = null;
      onComplete?.();
      return;
    }
    voice.src = playableVoiceSource(tracks[index++]);
    let advanced = false;
    const advance = () => {
      if(sequence !== voiceSequence || advanced) return;
      advanced = true;
      playNext();
    };
    voice.onended = voice.onerror = advance;
    voice.play().catch(advance);
  };
  playNext();
}
const $ = id => document.getElementById(id);
const music = new Audio();
const voice = new Audio();
const buttonSound = new Audio('assets/audio/button.wav');
buttonSound.preload = 'auto';
const clickBuffers = new WeakMap();
let clickContext;
function buttonBuffer(context) {
  if (clickBuffers.has(context)) return clickBuffers.get(context);
  const sampleRate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.ceil(sampleRate * .13), sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate;
    const attack = Math.min(1, t / .002);
    const body = .29 * Math.sin(2 * Math.PI * 680 * t) * Math.exp(-t / .027);
    const tick = .15 * Math.sin(2 * Math.PI * 1550 * t) * Math.exp(-t / .013);
    samples[i] = attack * (body + tick) * Math.min(1, (samples.length - i - 1) / 120);
  }
  clickBuffers.set(context, buffer);
  return buffer;
}
function playFallbackClick() {
  buttonSound.currentTime = 0;
  buttonSound.play().catch(()=>{});
}
function playButtonSound() {
  try {
    if (!audioContext && appleTouchDevice) enableMobileMixer();
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) {
      playFallbackClick();
      return;
    }
    const context = audioContext || (clickContext ??= new Context());
    const source = context.createBufferSource();
    source.buffer = buttonBuffer(context);
    source.connect(context.destination);
    source.onended = () => source.disconnect();
    if (context.state !== 'running') context.resume().catch(playFallbackClick);
    source.start();
  } catch {
    playFallbackClick();
  }
}
music.preload = 'none';
music.loop = true;
music.src = 'assets/audio/background.mp3';
const volumeStore = 'subject-zero-volume-mix';
const defaults = {voice:80,music:15,narrator:55,jingxia:85,cyrus:100};
const volumes = {...defaults};
try {
  const saved = localStorage.getItem(volumeStore);
  const priorVoice = JSON.parse(localStorage.getItem('subject-zero-volumes') || '{}')?.voice;
  const preferences = saved ? JSON.parse(saved) : {voice:priorVoice};
  for(const key of Object.keys(defaults)){
    const value=preferences?.[key];
    if(Number.isFinite(value)) volumes[key]=Math.max(0,Math.min(100,value));
  }
} catch {}
const speakerChannels = {[N]:'narrator',[Y]:'jingxia',[C]:'cyrus'};
let voiceChannel = 'narrator';
const gainControls = new Map();
const voiceUrls = new Map();
let audioContext;
let mixerInitialized = false;
const appleTouchDevice = /iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function setTrackVolume(player, level) {
  const gain = gainControls.get(player);
  if (gain) gain.gain.value = level;
  else {
    try { player.volume = level; } catch {}
  }
}

function updateVoiceGain() {
  setTrackVolume(voice, volumes.voice / 100 * volumes[voiceChannel] / 100);
}

function playableVoiceSource(track) {
  if (!gainControls.has(voice) || !track.startsWith('data:audio/mpeg;base64,')) return track;
  if (!voiceUrls.has(track)) {
    const encoded = track.slice('data:audio/mpeg;base64,'.length);
    const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    voiceUrls.set(track, URL.createObjectURL(new Blob([bytes], {type: 'audio/mpeg'})));
  }
  return voiceUrls.get(track);
}

function resumeAudio() {
  if (audioContext && audioContext.state !== 'running') audioContext.resume().catch(()=>{});
}

function enableMobileMixer() {
  if (!mixerInitialized && (appleTouchDevice || Math.abs(music.volume - volumes.music / 100) > .01)) {
    mixerInitialized = true;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      try {
        audioContext = new AudioContextClass();
        for (const player of [music, voice]) {
          const gain = audioContext.createGain();
          audioContext.createMediaElementSource(player).connect(gain);
          gain.connect(audioContext.destination);
          gainControls.set(player,gain);
          try { player.volume = 1; } catch {}
        }
      } catch {}
      setTrackVolume(music,volumes.music/100);
      updateVoiceGain();
    }
  }
  resumeAudio();
}
for(const key of Object.keys(defaults)){
  const input = $(key+'Volume');
  function update(){
    volumes[key]=Number(input.value);
    if(key==='music') setTrackVolume(music,volumes.music/100);
    else updateVoiceGain();
    $(key+'Value').textContent=volumes[key]+'%';
  }
  input.value=volumes[key];
  update();
  input.oninput=()=>{
    update();
    try {localStorage.setItem(volumeStore,JSON.stringify(volumes));} catch {}
  };
}
let day, points, busy, memories;
let textTimer, autoTimer, nextLine, textFinished;
let autoEnabled = false;
let audioFinished = true;
let voicedLine = false;
let thanksTimer;
let fadeToEndingTimer;
let continuationTimer;
function hidePortraits(){
  $('cast').dataset.speaker = '';
  for(const id of ['director','subject']){
    $(id).classList.add('unseen');
    $(id).classList.remove('dim');
  }
}
function scheduleAuto(){
  clearTimeout(autoTimer);
  if(!autoEnabled || !nextLine || busy || typing || !audioFinished
      || $('settingsDialog').open || !$('dayTransition').hidden) return;
  autoTimer = setTimeout(advanceDialogue,voicedLine?220:750);
}
function advanceDialogue(){
  if(busy || !nextLine || !$('dayTransition').hidden || $('settingsDialog').open) return;
  if(typing){finishLine();return;}
  clearTimeout(autoTimer);
  busy = true;
  const next = nextLine;
  nextLine = null;
  next();
}
$('auto').onclick=()=>{
  autoEnabled=!autoEnabled;
  $('auto').setAttribute('aria-pressed',String(autoEnabled));
  $('auto').textContent=autoEnabled?'自動：開':'自動：關';
  scheduleAuto();
};
let dayCardTimer;
let dayFadeTimer;
const dayNames = ['第一','第二','第三','第四','第五','第六','第七'];
function closeDayCard(){
  clearTimeout(dayCardTimer);
  clearTimeout(dayFadeTimer);
  $('dayTransition').hidden = true;
  $('dayTransition').classList.remove('leaving');
  $('dialoguePanel').inert = false;
}
function advanceDay(){
  if(!$('dayTransition').hidden) return;
  voice.pause();
  finishLine();
  $('dialoguePanel').inert = true;
  $('transitionDay').textContent = dayNames[day+1]+'天';
  $('transitionTitle').textContent = days[day+1]?.title ?? '解除封閉';
  $('dayTransition').hidden = false;
  $('skipTransition').focus({preventScroll:true});
  dayCardTimer = setTimeout(()=>enterNextDay(false),1150);
}
function enterNextDay(skip){
  if($('dayTransition').hidden) return;
  clearTimeout(dayCardTimer);
  const alreadyLeaving = $('dayTransition').classList.contains('leaving');
  if(!alreadyLeaving){
    $('dayTransition').classList.add('leaving');
    day++;
    startDay();
  }
  const finish = () => {
    closeDayCard();
    scheduleAuto();
  };
  if(skip) finish();
  else dayFadeTimer = setTimeout(finish,360);
}
let typing = false;
let textFields = [];
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh-Hant') : null;
function finishLine(){
  clearInterval(textTimer);
  typing = false;
  for(const [node,line] of textFields) node.textContent = line;
  textFields = [];
  const done = textFinished;
  textFinished = null;
  done?.();
}
function typeText(fields,done,{instant=false}={}){
  textFields = fields;
  textFinished = done;
  const characters = fields.flatMap(([node,line])=>{
    node.textContent = '';
    return (segmenter ? Array.from(segmenter.segment(line),part=>part.segment) : Array.from(line))
      .map(character=>[node,character]);
  });
  if(instant || !characters.length || matchMedia('(prefers-reduced-motion: reduce)').matches){
    finishLine();
    return;
  }
  let index = 0;
  typing = true;
  const tick = ()=>{
    const [node,character] = characters[index++];
    node.textContent += character;
    if(index===characters.length) finishLine();
  };
  tick();
  if(typing) textTimer=setInterval(tick,32);
}
function reset(){
  closeDayCard();
  cleanChoices();
  clearTimeout(thanksTimer);
  clearTimeout(fadeToEndingTimer);
  clearTimeout(continuationTimer);
  $('endingFade').hidden=true;
  $('continuation').hidden=true;
  playVoice([]);
  hidePortraits();
  day=0;
  points=0;
  memories=new Set();
  $('ending').hidden=true;
  $('thanksScreen').hidden=true;
  $('auto').hidden=false;
  $('game').classList.remove('ended');
  startDay();
}
function cleanChoices(){
  nextLine=null;
  clearTimeout(autoTimer);
  textFinished=null;
  finishLine();
  busy=false;
  $('choices').replaceChildren();
}
const speechTracks = {[N]:narration,[Y]:jingxiaVoice,[C]:cyrusVoice};
function render(who,line,{next=null,options=[],instant=false,silent=false}={}){
  cleanChoices();
  nextLine=next;
  $('speaker').textContent=who;
  $('cast').dataset.speaker = who===Y ? 'director' : who===C ? 'subject' : '';
  $('line').setAttribute('aria-label',line);
  if(who===Y) $('director').classList.remove('unseen');
  if(who===C) $('subject').classList.remove('unseen');
  $('director').classList.toggle('dim',who===C);
  $('subject').classList.toggle('dim',who===Y);
  const recorded = silent ? null : speechTracks[who]?.[narrationKey(line)];
  voicedLine=Boolean(recorded);
  audioFinished=!voicedLine;
  voiceChannel=speakerChannels[who] ?? 'narrator';
  updateVoiceGain();
  typeText([[$('lineText'),line]],scheduleAuto,{instant});
  playVoice(recorded?[recorded]:[],()=>{
    audioFinished=true;
    scheduleAuto();
  });
  $('choices').append(...options.map(([label,action])=>{
    const button=document.createElement('button');
    button.textContent=label;
    button.onclick=()=>{
      if(busy) return;
      busy=true;
      action();
    };
    return button;
  }));
}
function say(lines,next){
  if(!lines.length){next();return;}
  const [[who,line],...rest]=lines;
  render(who,line,{next:()=>say(rest,next)});
}
function startDay(){
  hidePortraits();
  $('stage').classList.toggle('lab',day>0);
  if(day===days.length){
    $('day').textContent = '第七天　｜　解除封閉';
    say([[N,'早上八點。門鎖響了一聲，收容室內側的燈熄了。'],[C,'余暻夏。你還在外面嗎？'],[Y,'我在。'],[N,'門向兩側滑開。收容室裡的人沒有立即走出來。他先看了一眼暻夏手上的東西。']], fadeToEnding);
    return;
  }
  const current = days[day];
  $('day').textContent = dayNames[day]+'天　｜　'+current.title;
  const callback = day === 1 && memories.has('name')
    ? [[Y,'早，賽勒斯。'],[C,'你回去練過啊？'],[Y,'沒有。只記了一遍。']]
    : day === 2 && memories.has('water')
    ? [[N,'昨天的紙杯倒扣在窗邊。賽勒斯見他進來，順手把杯口翻了回來。'],[C,'你坐你的。我渴了會自己問。']]
    : day === 3 && memories.has('tray')
    ? [[Y,'我查過門口的紀錄。第三次響鈴之後，有人改過通話設定。我把值班這側接回來了。'],[C,'所以昨晚我只敲一次，你就進來了。']]
    : day === 5 && memories.has('notice')
    ? [[C,'通知上只有一條路，你數到的卻有五扇門。'],[Y,'東側那扇通往公共走廊。門外有窗。'],[C,'我想去那裡。']]
    : [];
  if(day===0){opening();return;}
  say([...current.intro,...callback],()=>playScene(0));
}
function opening(){
  render(N,'地下三樓，晚間 11:47。走廊只剩最裡面那盞燈還亮著。',{next:()=>{
    say([
      [N,'皮鞋踩過磁磚，腳步聲沿著空走廊傳出去，到了最裡面才折回來。'],
      [N,'腳步在門前停住。觀察室裡有人，通話器卻一直亮著待機燈。']
    ],()=>{
      $('stage').classList.add('lab');
      say(days[0].intro,()=>playScene(0));
    });
  }});
}
function playScene(index){
  const current = days[day];
  const scene = current.scenes[index];
  if(!scene){
    say(current.close,()=>render(N,'今日照護紀錄已完成。',{next:advanceDay}));
    return;
  }
  render(N,scene.prompt,{silent:true,instant:true,options:scene.options.map(([label,value,lines,memory])=>[label,()=>{
    points += value;
    if(memory) memories.add(memory);
    say(lines,()=>playScene(index+1));
  }])});
}
function fadeToEnding(){
  cleanChoices();
  playVoice([]);
  $('auto').hidden=true;
  $('endingFade').hidden=false;
  const duration=matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1550;
  fadeToEndingTimer=setTimeout(()=>{
    reveal();
    $('endingFade').hidden=true;
  },duration);
}
function reveal(){
  cleanChoices();
  const maximum = days.reduce((total,current)=> total+current.scenes.reduce((score,scene)=>score+Math.max(...scene.options.map(option=>option[1])),0),0);
  const score = Math.round(100*points/maximum);
  const index = score >= endings[2].min ? 2 : score >= endings[1].min ? 1 : 0;
  const ending = endings[index];
  $('game').classList.add('ended');
  $('ending').hidden = false;
  $('auto').hidden=true;
  const rank = ['壞結局','普通結局','好結局'][index];
  $('resultCard').setAttribute('aria-label',rank+'：'+ending.title);
  const callback = index===2 && memories.has('signature')
    ? ' 觀察室桌上還擺著他們一起寫過的交接單，名字朝上。'
    : index===1 && memories.has('notice')
    ? ' 賽勒斯帶走了那張複印的通知，沿著暻夏說過的方向走到窗邊。'
    : '';
  let finishedAudio = false;
  let finishedText = false;
  const complete = ()=>{
    if(finishedAudio && finishedText) thanksTimer=setTimeout(showContinuation,850);
  };
  voiceChannel='narrator';
  updateVoiceGain();
  typeText([
    [$('resultScore'),'最終好感度　'+score+' / 100'],
    [$('resultRank'),rank],
    [$('resultTitle'),ending.title],
    [$('resultStory'),ending.story+callback]
  ],()=>{finishedText=true;complete();});
  playVoice([ending.story,callback].map(text=>narration[narrationKey(text)]).filter(Boolean),
    ()=>{finishedAudio=true;complete();});
}
function showContinuation(){
  $('ending').hidden=true;
  $('continuation').hidden=false;
  continuationTimer=setTimeout(showThanks,1650);
}
function showThanks(){
  $('continuation').hidden=true;
  $('thanksScreen').hidden=false;
  $('backToTitle').focus({preventScroll:true});
}
$('backToTitle').onclick=()=>{
  playVoice([]);
  $('thanksScreen').hidden=true;
  $('titleScreen').hidden=false;
  $('game').classList.remove('ended');
  $('game').classList.add('atTitle');
  $('stage').classList.remove('lab');
  hidePortraits();
  $('auto').hidden=true;
  music.pause();
  music.currentTime=0;
  $('startGame').focus({preventScroll:true});
};
$('skipTransition').onclick=()=>enterNextDay(true);
function startGame(){
  enableMobileMixer();
  if(music.paused) music.play().catch(()=>{});
  $('titleScreen').hidden=true;
  $('game').classList.remove('atTitle');
  reset();
  $('game').focus({preventScroll:true});
}
$('startGame').onclick=startGame;
document.addEventListener('click',event=>{
  resumeAudio();
  const control = event.target.closest('button:not(:disabled), summary');
  const dialogueTap = !event.target.closest('button, input, dialog')
    && $('game').contains(event.target)
    && $('titleScreen').hidden && $('thanksScreen').hidden && $('dayTransition').hidden
    && (nextLine || (!$('ending').hidden && typing));
  if (control || dialogueTap) playButtonSound();
},true);
document.addEventListener('visibilitychange',()=>{if(!document.hidden) resumeAudio();});
$('settings').onclick=()=>{
  clearTimeout(autoTimer);
  $('settingsDialog').showModal();
};
$('settingsDialog').addEventListener('close',scheduleAuto);
$('closeSettings').onclick=()=>$('settingsDialog').close();
$('restart').onclick=()=>{$('settingsDialog').close();startGame();};
$('game').addEventListener('click',event=>{
  if(event.target.closest('button,input,dialog') || !$('titleScreen').hidden || !$('thanksScreen').hidden) return;
  if(!$('ending').hidden){finishLine();return;}
  advanceDialogue();
});
document.addEventListener('keydown',event=>{
  if(!$('titleScreen').hidden || !$('thanksScreen').hidden || $('settingsDialog').open || !$('dayTransition').hidden || event.target.closest('button,input') || event.repeat) return;
  if(event.key==='Enter'||event.key===' '){
    event.preventDefault();
    if (nextLine || (!$('ending').hidden && typing)) playButtonSound();
    if(!$('ending').hidden)finishLine();
    else advanceDialogue();
  } else if(/^[1-3]$/.test(event.key)){
    $('choices').querySelectorAll('button')[Number(event.key)-1]?.click();
  }
});
