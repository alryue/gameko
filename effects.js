/* v0.4.1 · presentation only. All rolls, powers and movement are server-authoritative. */
'use strict';
const PlayFX=(()=>{
 let sound=localStorage.getItem('yut-fx-sound')!=='off';
 let audio=null,throwStart=0, pendingFace=null,playId=0,finishTimer=null,hideTimer=null,fxTimer=null;
 const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const el=id=>document.getElementById(id);
 function soundButton(){const button=el('toggleSound');if(!button)return;button.textContent=sound?'🔊 효과음 켜짐':'🔇 효과음 꺼짐';button.setAttribute('aria-pressed',String(sound));}
 function toggle(){sound=!sound;localStorage.setItem('yut-fx-sound',sound?'on':'off');soundButton();if(sound)ensureAudio();}
 function ensureAudio(){if(!sound)return null;try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return null;audio??=new Audio();if(audio.state==='suspended')audio.resume().catch(()=>{});return audio;}catch{return null;}}
 function tap(when=0,tone=160,volume=.19){const ctx=ensureAudio();if(!ctx)return;
   const at=ctx.currentTime+Math.max(0,when),len=.14,osc=ctx.createOscillator(),gain=ctx.createGain();
   osc.type='triangle';osc.frequency.setValueAtTime(tone,at);osc.frequency.exponentialRampToValueAtTime(Math.max(45,tone*.43),at+len);
   gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(volume,at+.005);gain.gain.exponentialRampToValueAtTime(.0001,at+len);
   osc.connect(gain);gain.connect(ctx.destination);osc.start(at);osc.stop(at+len+.01);
   // Short filtered transient approximates a carved wooden yut stick hitting a board.
   const buf=ctx.createBuffer(1,Math.floor(ctx.sampleRate*.055),ctx.sampleRate),d=buf.getChannelData(0);
   for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.exp(-i/(ctx.sampleRate*.009));
   const noise=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),ng=ctx.createGain();noise.buffer=buf;filter.type='bandpass';filter.frequency.value=800;filter.Q.value=.75;ng.gain.value=volume*.85;
   noise.connect(filter);filter.connect(ng);ng.connect(ctx.destination);noise.start(at);noise.stop(at+.055);
 }
 function flourish(tier){if(!sound)return;const ctx=ensureAudio();if(!ctx)return;const scale=tier==='secret'?[170,120,88]:tier==='prismatic'?[370,560,740]:tier==='gold'?[300,390,495]:[250,310];scale.forEach((hz,i)=>tap(i*.095,hz,tier==='secret'?.075:.045));}
 function begin(owner=''){clearTimeout(finishTimer);clearTimeout(hideTimer);playId++;throwStart=Date.now();pendingFace=null;
  el('throwKicker').textContent=owner?`${owner} · 운명의 던지기`:'운명의 윷 던지기';el('throwResultLabel').textContent='윷가락이 굴러갑니다…';el('throwSubline').textContent='결과는 서버에서 결정돼요';
  el('throwArena').classList.remove('hidden','throw-landed','throw-nak');el('throwArena').classList.add('throw-rolling');
  if(!reduced()){tap(0,200,.11);tap(.15,135,.15);tap(.34,105,.20);tap(.51,155,.10);}return playId;
 }
 function reveal(result,faces,owner=''){if(el('throwArena').classList.contains('hidden'))begin(owner);const cur=playId;
  const delay=reduced()?120:Math.max(0,1000-(Date.now()-throwStart));
  const frame=Array.isArray(faces)?faces:[false,true,false,true];
  finishTimer=setTimeout(()=>{if(cur!==playId)return;el('throwArena').classList.remove('throw-rolling');el('throwArena').classList.toggle('throw-nak',result==='낙');el('throwArena').classList.add('throw-landed');
   document.querySelectorAll('#throwWood [data-throw-stick]').forEach((x,i)=>x.classList.toggle('back',!!frame[i]));
   el('throwResultLabel').textContent=result==='낙'?'낙 · 0칸':`${result} !`;el('throwSubline').textContent=result==='낙'?'던지기 실패 · 이동하지 않아요':['윷','모'].includes(result)?'✦ 추가 던지기 획득!':'운명이 말판에 새겨졌습니다';
   tap(0,result==='낙'?62:90,.18);if(['윷','모'].includes(result)){tap(.10,425,.08);tap(.20,590,.06);}
   hideTimer=setTimeout(()=>{if(cur!==playId)return;el('throwArena').classList.add('hidden');el('throwArena').classList.remove('throw-landed');},reduced()?550:1080);
  },delay);
 }
 function cancel(){playId++;clearTimeout(finishTimer);clearTimeout(hideTimer);el('throwArena')?.classList.add('hidden');el('throwArena')?.classList.remove('throw-rolling','throw-landed');}
 function augment(a,owner,verb='획득'){if(!a)return;const panel=el('augmentFx');if(!panel)return;
  clearTimeout(fxTimer);const tier=a.tier||'silver';panel.dataset.tier=tier;
  el('augmentFxKicker').textContent=tier==='secret'?'??? · 운명이 열립니다':tier==='prismatic'?'✦ 전설의 증강':tier==='gold'?'✧ 황금의 증강':'✦ 증강 효과';
  el('augmentFxName').textContent=a.name;el('augmentFxDetail').textContent=`${owner||'진영'} · ${verb}`;
  el('augmentFxIcon').innerHTML=augmentImage(a,'fx-augment-image');
  panel.classList.remove('hidden');panel.classList.remove('fx-in');void panel.offsetWidth;panel.classList.add('fx-in');flourish(tier);
  fxTimer=setTimeout(()=>panel.classList.add('hidden'),reduced()?1000:2450);
 }
 function turn(){tap(0,235,.05);}
 function init(){soundButton();el('toggleSound')?.addEventListener('click',toggle);}
 return {begin,reveal,cancel,augment,turn,init,get isRunning(){return !el('throwArena')?.classList.contains('hidden')}};
})();
