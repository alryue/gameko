'use strict';
const $=id=>document.getElementById(id);
const ZODIAC_ANIMALS=[{id:'01_mouse',name:'쥐'},{id:'02_ox',name:'소'},{id:'03_tiger',name:'호랑이'},{id:'04_rabbit',name:'토끼'},{id:'05_dragon',name:'용'},{id:'06_snake',name:'뱀'},{id:'07_horse',name:'말'},{id:'08_sheep',name:'양'},{id:'09_monkey',name:'원숭이'},{id:'10_rooster',name:'닭'},{id:'11_dog',name:'개'},{id:'12_pig',name:'돼지'}];
const ZODIAC_TEAM_ORDER=[3,2,4,0,8]; // 홍련=토끼, 청랑=호랑이, 황금=용, 자운=쥐, 비취=원숭이
function zodiacForTeam(t){
  const order=Number(String(t?.id||'P0').slice(1));
  const ix=Number.isFinite(order)?Math.max(0,order):0;
  return ZODIAC_ANIMALS[state?.mode==='team'?ZODIAC_TEAM_ORDER[ix%5]:ix%12];
}
function zodiacUrl(animal){return '/assets/zodiac/zodiac_'+animal.id+'.webp';}
function zodiacAvatar(animal,extra=''){return `<img src="${zodiacUrl(animal)}" class="zodiac-avatar ${extra}" alt="${animal.name} 캐릭터" loading="lazy" draggable="false">`;}
function numberTag(n){return `<span class="zodiac-number" aria-label="${n}번 말">${n}</span>`;}
function tagWidth(num){return Math.min(62,Math.max(22,16+String(num).length*9));}
function svgNumberTag(x,y,num,color){
  const w=tagWidth(num),label=String(num);
  return `<g class="zodiac-board-label" pointer-events="none"><rect x="${x-w/2}" y="${y}" width="${w}" height="17" rx="7" fill="${color}" stroke="#fff4d4" stroke-width="1.9"/><text x="${x}" y="${y+9}" class="zodiac-board-label-text">${label}</text></g>`;
}

const escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const NODES={};
for(let i=1;i<=5;i++)NODES['P'+i]={x:520,y:520-i*92};
for(let i=6;i<=10;i++)NODES['P'+i]={x:520-(i-5)*92,y:60};
for(let i=11;i<=15;i++)NODES['P'+i]={x:60,y:60+(i-10)*92};
for(let i=16;i<=20;i++)NODES['P'+i]={x:60+(i-15)*92,y:520};
Object.assign(NODES,{A1:{x:443,y:137},A2:{x:367,y:213},B1:{x:137,y:137},B2:{x:213,y:213},C1:{x:137,y:443},C2:{x:213,y:367},E1:{x:367,y:367},E2:{x:443,y:443},X:{x:290,y:290}});
const TIERS={silver:'실버',gold:'골드',prismatic:'프리즘',secret:'??? · 비밀'};
let session=null,state=null,augments=[],augmentMap={},events=null,selectedRollId=null,selectedPieceIndex=null,mode='solo',busy=false,rolling=false,catalogTier='all',toastTimer,settingsDirty=false,clockSkew=0,chosenAugmentId=null,lastDraftKey="",inspectedTeamId=null,rareSeenForRoom=new Set(),rareTimer=null,secretSeenForRoom=new Set(),secretTimer=null;
function toast(message){const el=$('toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),3600);}
async function api(endpoint,body){const opt=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{};const r=await fetch(endpoint,opt);let data;try{data=await r.json();}catch(_){throw Error('서버 응답을 읽을 수 없어요.');}if(!r.ok)throw Error(data.error||'요청 처리에 실패했어요.');return data;}
function persistSession(record){session=record;sessionStorage.setItem('yut-session',JSON.stringify(record));localStorage.setItem('yut-recent-session',JSON.stringify(record));}
function localOwner(next){return next?.players?.find(x=>x.id===next?.turn?.playerId)?.name||'';}
function syncPlayEffects(previous,next){
 if(!previous||previous.code!==next.code)return;
 if(next.status==='playing'&&next.turn&&previous.turn?.startedAt!==next.turn.startedAt&&next.turn.playerId===next.me){toast('🎲 내 차례예요! 윷을 던져 주세요.');PlayFX.turn();}
 const newerThrow=next.lastRoll&&next.lastRoll.seq!==previous.lastRoll?.seq;
 if(newerThrow){PlayFX.reveal(next.lastRoll.name,next.lastRoll.faces,next.lastRoll.playerName);}
 if(previous.turn?.startedAt!==next.turn?.startedAt)selectedPieceIndex=null;
 // Augments are chosen by the server; announce only newly acquired visible cards.
 for(const team of next.teams||[]){const old=previous.teams?.find(t=>t.id===team.id);if(!old)continue;const fresh=(team.augments||[]).filter(id=>id!=='hidden'&&!(old.augments||[]).includes(id));
  if(fresh.length){const card=augmentMap[fresh[0]];if(card)PlayFX.augment(card,team.name,'증강 획득');return;}
 }
 // Also visualize activated tactics and passive augments named in recent battle logs.
 const seen=new Set((previous.logs||[]).map(l=>`${l.at}:${l.msg}`));
 const added=(next.logs||[]).filter(l=>!seen.has(`${l.at}:${l.msg}`));
 for(const log of added.slice().reverse()){if(!/[✦✨⚡🪞⛓️🔒🌀⚖️]/u.test(log.msg)&&!log.msg.includes('발동')&&!log.msg.includes('전설의 한 수'))continue;const found=augments.find(x=>log.msg.includes(x.name));if(found){PlayFX.augment(found,'특수 능력','효과 발동');break;}}
}
function clearSession(){PlayFX.cancel();if(rareTimer)clearTimeout(rareTimer);$('rareEventOverlay').classList.add('hidden');$('secretRevealOverlay').classList.add('hidden');rareSeenForRoom.clear();secretSeenForRoom.clear();session=null;sessionStorage.removeItem('yut-session');localStorage.removeItem('yut-recent-session');if(events){events.close();events=null;}state=null;showHome();}
function isMine(){return state?.turn?.playerId===state?.me&&state.status==='playing';}
function canMove(){const team=myTeam();return isMine()||(state?.status==='playing'&&state?.mode==='team'&&state?.turn?.teamId===team?.id&&(team?.augments?.includes('n05')||team?.copiedAugments?.some(x=>x.id==='n05')));}
function myPlayer(){return state?.players.find(p=>p.id===state.me);}
function myTeam(){return state?.teams.find(t=>t.id===myPlayer()?.teamId);}
function currentPlayer(){return state?.players.find(p=>p.id===state?.turn?.playerId);}
function teamOfPlayer(id){const player=state.players.find(p=>p.id===id);return state.teams.find(t=>t.id===player?.teamId);}
function showHome(){$('rareEventOverlay').classList.add('hidden');$('secretRevealOverlay').classList.add('hidden');$('homeView').classList.remove('hidden');$('roomView').classList.add('hidden');$('draftOverlay').classList.add('hidden');$('winOverlay').classList.add('hidden');}
async function connect(){try{const data=await api(`/api/state?room=${encodeURIComponent(session.code)}&token=${encodeURIComponent(session.token)}`);state=data.state;clockSkew=(state.serverNow||Date.now())-Date.now();render();syncRareEvent();syncSecretReveal();}catch(e){clearSession();toast(e.message);return;}
 if(events)events.close();events=new EventSource(`/api/events?room=${encodeURIComponent(session.code)}&token=${encodeURIComponent(session.token)}`);
 events.addEventListener('state',event=>{try{const next=JSON.parse(event.data);if(state?.code!==next.code){selectedRollId=null;selectedPieceIndex=null;}const prev=state;state=next;clockSkew=(state.serverNow||Date.now())-Date.now();render();syncRareEvent();syncSecretReveal();syncPlayEffects(prev,next);}catch(e){console.error('수신 상태 오류',e);}});
 events.onerror=()=>{if(session&&state) {$('phaseText').textContent='서버 연결 확인 중…';}};
}
async function enter(type){if(busy)return;const name=$('nickname').value.trim();const code=$('roomCode').value.trim().toUpperCase();if(name.length<2||name.length>14){toast('닉네임을 2~14자로 입력해 주세요.');$('nickname').focus();return;}
 if(type==='join'&&!code){toast('친구에게 받은 방 코드를 입력해 주세요.');$('roomCode').focus();return;}
 busy=true;$('createBtn').disabled=true;$('joinBtn').disabled=true;
 try{const result=await api('/api/'+(type==='create'?'create':'join'),{name,code,mode});persistSession({code:result.code,token:result.token});localStorage.setItem('yut-nickname',name);const url=new URL(location.href);url.searchParams.set('room',result.code);history.replaceState(null,'',url);await connect();toast(type==='create'?'새 방을 만들었어요!':'방에 입장했어요!');}
 catch(e){toast(e.message);}finally{busy=false;$('createBtn').disabled=false;$('joinBtn').disabled=false;}}
async function action(type,payload={}){if(busy||!session)return;busy=true;try{await api('/api/action',{code:session.code,token:session.token,type,payload});return true;}catch(e){toast(e.message);return false;}finally{busy=false;}}
function render(){if(!state)return;$('homeView').classList.add('hidden');$('roomView').classList.remove('hidden');$('roomCodeDisplay').textContent=state.code;
 const peopleCount=state.players.length;const game=state.status!=='lobby';$('roomHeadline').textContent=game?'전장이 열렸습니다':'전장 대기실';$('roomHint').textContent=game?`${state.mode==='team'?'2인 팀전':'개인전'} · ${peopleCount}명 참가 · ${state.round}라운드`:'친구들과 같은 서버에 접속하고 방 코드를 공유하세요.';
 $('leaveBtn').classList.toggle('hidden',game);$('lobbyView').classList.toggle('hidden',game);$('gameView').classList.toggle('hidden',!game);if(!game){renderLobby();$('draftOverlay').classList.add('hidden');$('winOverlay').classList.add('hidden');return;}
 renderGame();renderDraft();renderWin();}
function renderLobby(){const mine=myPlayer();$('memberCount').textContent=`${state.players.length}/10`;$('modeBadge').textContent=state.mode==='team'?'⚔ 2인 팀전':'♟ 개인전';
 $('lobbyWaiting').classList.toggle('hidden',state.players.length>=10);
 $('lobbyWaitingTitle').textContent=state.mode==='team'?'동료와 팀을 완성하세요':'함께할 동료를 기다리는 중';
 $('lobbyWaitingHint').textContent=state.mode==='team'?'각 팀을 2명씩 구성하면 대결을 시작할 수 있어요.':'방 코드를 친구에게 보내고 참가자를 모아보세요.';
 $('lobbySeats').innerHTML=Array.from({length:10},(_,i)=>`<span class="waiting-seat ${i<state.players.length?'filled':''}" title="${i<state.players.length?'참가 중':'대기 중'}"></span>`).join('');
 $('lobbyPlayers').innerHTML=state.players.map((p,pi)=>`<div class="lobby-person"><div class="avatar zodiac-lobby-avatar">${zodiacAvatar(ZODIAC_ANIMALS[state.mode==='team'?ZODIAC_TEAM_ORDER[p.teamIndex%5]:pi%12])}</div><div class="person-details"><b>${escapeHtml(p.name)}${p.isHost?'<span class="host-tag">방장</span>':''}</b><small class="${p.online?'online-indicator':'offline-indicator'}">${p.online?'● 접속 중':'○ 연결 대기'}${p.id===state.me?' · 나':''}</small></div>${mine?.isHost&&p.id!==state.me?`<button class="kick-btn" data-kick="${p.id}">내보내기</button>`:''}</div>`).join('');
 $('teamLobby').classList.toggle('hidden',state.mode!=='team');
 if(state.mode==='team'){$('teamLobby').innerHTML=['홍련','청랑','황금','자운','비취'].map((name,i)=>{const colors=['#ff667e','#56b5ff','#f7bd5d','#b38afa','#59d7a9'];const people=state.players.filter(p=>p.teamIndex===i);const selected=mine?.teamIndex===i;return `<div class="team-slot ${selected?'mine':''}" style="--team-color:${colors[i]}"><h4>${zodiacAvatar(ZODIAC_ANIMALS[ZODIAC_TEAM_ORDER[i]],'team-animal')}${i+1}팀 · ${name} <small>${people.length}/2</small></h4><div class="slot-person">${people[0]?escapeHtml(people[0].name):'<span class="slot-empty">빈자리</span>'}</div><div class="slot-person">${people[1]?escapeHtml(people[1].name):'<span class="slot-empty">빈자리</span>'}</div><button class="join-team" data-team="${i}" ${people.length>=2&&!selected?'disabled':''}>${selected?'✓ 내 팀':people.length>=2?'정원 마감':'이 팀 선택'}</button></div>`}).join('');}
 const isHost=!!mine?.isHost,counts=Array.from({length:5},(_,i)=>state.players.filter(p=>p.teamIndex===i).length);const fullTeams=counts.filter(x=>x===2).length;
 $('startConditions').innerHTML=state.mode==='solo'?`<p>♟ <strong>개인전</strong> · 각각 말 4개 사용</p><p>👥 현재 <strong>${state.players.length}명</strong> (2~10명 필요)</p><p>✨ 매 증강 라운드마다 개인별 카드 선택</p>`:`<p>⚔ <strong>2인 1팀</strong> · 팀당 말 4개 공유</p><p>👥 현재 <strong>${state.players.length}명</strong> · 완성된 팀 <strong>${fullTeams}개</strong></p><p>✓ 모든 참가 팀을 2명으로 맞춰야 시작할 수 있어요.</p>`;
 const settings=state.settings||{draftSeconds:45,rerolls:1,nakRate:2};
 if(!settingsDirty){$('settingSeconds').value=String(settings.draftSeconds);$('settingRerolls').value=String(settings.rerolls);$('settingNakRate').value=String(settings.nakRate??2);}
 $('settingSeconds').disabled=!isHost;$('settingRerolls').disabled=!isHost;$('settingNakRate').disabled=!isHost;
 $('saveSettingsBtn').classList.toggle('hidden',!isHost);$('saveSettingsBtn').disabled=!settingsDirty;
 $('settingsSummary').textContent=`현재 규칙: ${settings.draftSeconds}초 · 새로고침 ${settings.rerolls}회 · 낙 ${settings.nakRate??2}%${state.mode==='team'?' (팀 공용)':''}`;
 const allowed=isHost&&(state.mode==='solo'?state.players.length>=2:fullTeams>=2&&counts.every(n=>n!==1));$('startBtn').disabled=!allowed;$('startBtn').textContent=isHost?'⚔ 대결 시작하기':'👑 방장 시작 대기 중';$('startHelp').textContent=isHost?'최소 인원과 팀 구성이 맞으면 시작할 수 있어요.':'방장이 게임을 시작하면 자동으로 전장에 들어갑니다.';
}
function renderRareHistory(){
 const history=state?.rareEventHistory||[];
 $('rareHistory').innerHTML=history.length?'<div class="rare-history-label">🌠 돌발 이벤트 기록</div>'+history.slice(0,4).map(e=>`<div class="rare-history-row"><span>${escapeHtml(e.emoji)}</span><div><strong>${escapeHtml(e.name)}</strong><small>${escapeHtml(e.round)}라운드 · ${escapeHtml(e.teamName)} 진영</small></div></div>`).join(''):'<div class="rare-history-empty">🌠 돌발 이벤트는 2라운드부터 0.5%의 확률로 등장해요.</div>';
}
function syncRareEvent(){
 const ev=state?.rareEvent;
 if(!ev||!state||state.status==='lobby')return;
 const key=`${state.code}:${ev.id}`;
 if(rareSeenForRoom.has(key))return;
 rareSeenForRoom.add(key);
 // Old event on reconnect is still preserved in the history; avoid popping an old dialog.
 if(Date.now()-ev.at>12000)return;
 $('rareEventSymbol').textContent=ev.emoji;
 $('rareEventName').textContent=ev.name;
 $('rareEventTeam').textContent=`${ev.round}라운드 · ${ev.teamName} 진영에서 발동`;
 $('rareEventDescription').textContent=ev.detail;
 $('rareEventOverlay').classList.remove('hidden');
 if(rareTimer)clearTimeout(rareTimer);
 rareTimer=setTimeout(()=>{$('rareEventOverlay').classList.add('hidden');},7500);
}
function syncSecretReveal(){
 const ev=state?.secretOutcome;
 if(!ev||!state||state.status==='lobby')return;
 const key=`${state.code}:${ev.id}`;
 if(secretSeenForRoom.has(key))return;
 secretSeenForRoom.add(key);
 // Historical results stay in the inspector; only fresh results open this dialog.
 if(Date.now()-ev.at>12000)return;
 $('secretRevealIcon').innerHTML=augmentImage(augmentMap[ev.augmentId],'secret-reveal-image');
 $('secretRevealTitle').textContent=ev.result==='eliminated'?'즉시 탈락':ev.result==='jackpot'?'운명의 대역전':'운명의 대가';
 $('secretRevealTeam').textContent=`${ev.teamName} 진영 · ${ev.name}`;
 $('secretRevealDetail').textContent=ev.detail;
 $('secretRevealOverlay').dataset.result=ev.result;
 $('secretRevealOverlay').classList.remove('hidden');
 if(secretTimer)clearTimeout(secretTimer);
 secretTimer=setTimeout(()=>$('secretRevealOverlay').classList.add('hidden'),7800);
}
function moveOption(){return state?.moveOptions?.[selectedRollId]?.[selectedPieceIndex]||null;}
function updateMovementPanel(){
 const preview=moveOption(),can=canMove()&&preview&&selectedRollId!==null;
 const item=state?.turn?.queue?.find(r=>r.id===selectedRollId);
 const from=preview?.source===null?'출발 대기':preview?.source||'?',to=preview?.done?'🏁 골인':preview?.node===null?'출발 대기':preview?.node||'?';
 $('movementPreview').innerHTML=can?`<strong>${zodiacForTeam(myTeam()).name} · 말 ${selectedPieceIndex+1}</strong> <span>${escapeHtml(from)} → ${escapeHtml(to)}</span><small>${escapeHtml(item?.name||'')} · ${preview.steps>0?'+':''}${preview.steps}칸${preview.group?.length>1?` · 업은 말 ${preview.group.length}개 함께 이동`:''}</small>`:'윷 결과를 고른 뒤 이동할 말을 선택해 주세요. 말판에 예상 도착 위치가 표시돼요.';
 $('confirmMoveBtn').disabled=!can||busy;
 $('confirmMoveBtn').textContent=can?`말 ${selectedPieceIndex+1} · ${to}로 이동 확정`:'말을 선택해 주세요';
 $('movementConsole').classList.toggle('ready',!!can);
}
function selectPiece(index){
 if(!canMove()||selectedRollId===null||!state?.moveOptions?.[selectedRollId]?.[index])return;
 selectedPieceIndex=index;renderGame();
}
function renderGame(){renderRareHistory();const active=currentPlayer(),team=active?teamOfPlayer(active.id):null;const itMyTurn=isMine(),mine=myTeam();$('roundText').textContent=`ROUND ${String(state.round).padStart(2,'0')}`;$('turnText').textContent=active?`${active.name}님의 차례`:'증강 선택 시간';$('phaseText').textContent=state.status==='draft'?'✧ 진영별 증강 선택 중':state.status==='finished'?'🏆 대결 종료':itMyTurn?'● 내 차례':`● ${escapeHtml(active?.name||'')}님 차례를 기다리는 중`;
 $('scoreboard').innerHTML=state.teams.map(t=>{const members=state.players.filter(p=>p.teamId===t.id).map(p=>p.name).join(' · ');return `<div class="score-card ${t.eliminated?'is-eliminated':''} ${state.turn?.teamId===t.id&&state.status==='playing'?'acting':''}" style="--team-color:${t.color}"><div class="top"><span class="name">${zodiacAvatar(zodiacForTeam(t),'score-animal')} ${escapeHtml(t.name)}${state.mode==='team'?'팀':''}</span><span class="finish">${t.finished} / 4 🏁</span></div><div class="members">${escapeHtml(members)}</div><div class="progress"><span style="width:${t.finished*25}%"></span></div><div class="mini-mods">${t.augments.map(id=>`<span title="${escapeHtml(augmentMap[id]?.name||id)}">${augmentImage(augmentMap[id],'mini-augment-image')}</span>`).join('')||'<span class="muted" style="font-size:10px">증강 선택 전</span>'}</div><button class="score-inspect" type="button" data-inspect-team="${escapeHtml(t.id)}">증강 상세 보기 ↗</button></div>`}).join('');
 $('activeName').textContent=active?active.name:'증강 선택 중';$('activeName').style.color=team?.color||'#ffe1b1';$('actionHint').textContent=state.status==='draft'?'각 진영이 증강을 선택하고 있어요.':state.status==='finished'?'대결이 끝났어요.':itMyTurn?state.turn?.queue?.length?'결과 선택 → 아래 말을 클릭하세요.':'윷을 던져 전장을 움직이세요.':'상대가 윷을 던지고 있어요. 잠시 관전!';
 $('skipBtn').classList.toggle('hidden',!(state.status==='playing'&&myPlayer()?.isHost&&active&&!active.online));$('rollBtn').disabled=!itMyTurn||(state.turn?.throwsRemaining??0)<=0||rolling;$('rollBtn').textContent=itMyTurn?`🎲 윷 던지기 · ${state.turn?.throwsRemaining??0}회 남음`:'다른 플레이어의 차례';$('throwsLeft').textContent=`${state.turn?.throwsRemaining??0}회 남음`;
 const faces=state.turn?.lastFace||[false,true,false,true];$('sticks').innerHTML=faces.map(v=>`<div class="stick ${v?'flat':''}"></div>`).join('');$('sticks').classList.toggle('rolling',rolling);
 $('lastResult').innerHTML=state.turn?.lastResult?`마지막 결과 <strong>${escapeHtml(state.turn.lastResult)}${state.turn.lastResult==='낙'?' · 0칸':''}</strong>`:state.lastRoll?.name==='낙'?'직전 던지기 <strong>낙 · 0칸</strong>':'윷을 던지면 결과가 나타납니다.';
 const rolls=state.turn?.queue||[];if(!rolls.some(r=>r.id===selectedRollId))selectedRollId=rolls[0]?.id??null;
 $('rollQueue').innerHTML=rolls.length?rolls.map(r=>`<button class="result-chip ${selectedRollId===r.id?'active':''}" data-roll="${r.id}" ${!canMove()?'disabled':''}>${escapeHtml(r.name)} <small>${r.steps>0?'+':''}${r.steps}</small></button>`).join(''):'<span class="placeholder">아직 이동할 윷 결과가 없어요.</span>';
 const pieces=mine?.pieces||[];
 if(selectedRollId===null||!canMove()||!pieces[selectedPieceIndex]||['done','dead'].includes(pieces[selectedPieceIndex].node))selectedPieceIndex=null;
 const opts=state.moveOptions?.[selectedRollId]||[];
 const count={waiting:pieces.filter(pc=>pc.node===null).length,field:pieces.filter(pc=>pc.node!==null&&!['done','dead'].includes(pc.node)).length,done:pieces.filter(pc=>pc.node==='done').length,dead:pieces.filter(pc=>pc.node==='dead').length};
 $('pieceCountSummary').textContent=`대기 ${count.waiting} · 이동 중 ${count.field} · 골인 ${count.done}${count.dead?` · 탈락 ${count.dead}`:''}`;
 $('pieceButtons').innerHTML=pieces.length?pieces.map((pc,i)=>{
  const label=pc.node===null?'출발 대기':pc.node==='done'?'골인 완료':pc.node==='dead'?'영구 탈락':pc.node==='X'?'중앙 칸':pc.node.startsWith('P')?pc.node+' 위치':'지름길 '+pc.node;
  const same=pc.node&&pc.node!=='done'&&pc.node!=='dead'?pieces.filter(other=>other.node===pc.node).length:0;
  const eligible=canMove()&&selectedRollId!==null&&!!opts[i];
  const selected=selectedPieceIndex===i;
  const cls=pc.node==='done'?'done':pc.node==='dead'?'dead':pc.node===null?'waiting':'infield';
  return `<button type="button" class="piece-button piece-v42 ${cls} ${selected?'selected':''} ${eligible?'eligible':''}" data-piece="${i}" aria-pressed="${selected}" ${!eligible?'disabled':''} style="--pawn-color:${mine.color}">
  <span class="pawn-image zodiac-pawn" aria-hidden="true">${zodiacAvatar(zodiacForTeam(mine))}${numberTag(i+1)}</span><span class="pawn-desc"><b>${zodiacForTeam(mine).name} · 말 ${i+1}</b><small>${same>1?`업기 ×${same} · `:''}${escapeHtml(label)}</small></span><span class="pawn-state">${selected?'선택됨':pc.node==='done'?'✓':pc.node==='dead'?'×':pc.node===null?'대기':'이동'}</span></button>`;
 }).join(''):'<div class="placeholder">진영을 찾을 수 없어요.</div>';
 updateMovementPanel();
 renderAugmentInspector();renderTactics();
 $('eventLog').innerHTML=state.logs.slice(0,12).map(ev=>`<div class="event"><time>R${ev.round}</time><div>${escapeHtml(ev.msg)}</div></div>`).join('');renderBoard();}
function renderAugmentInspector(){
 const teams=state?.teams||[],mine=myTeam();
 if(!teams.length)return;
 if(!teams.some(t=>t.id===inspectedTeamId))inspectedTeamId=mine?.id||teams[0].id;
 $('augmentTeamTabs').innerHTML=teams.map(t=>`<button type="button" class="augment-team-tab ${t.id===inspectedTeamId?'active':''}" data-inspect-team="${escapeHtml(t.id)}" aria-pressed="${t.id===inspectedTeamId}" style="--team-color:${t.color}"><i></i>${escapeHtml(t.name)}${t.eliminated?' ☠':''}${t.id===mine?.id?' · 나':''} <span>${t.augments.length}</span></button>`).join('');
 const target=teams.find(t=>t.id===inspectedTeamId)||teams[0];
 const selected=target.augments.map(id=>{const a=augmentMap[id],revealed=(target.secretHistory||[]).find(e=>e.augmentId===id);return `<article class="intel-card rarity-${a?.tier||'silver'}"><span class="intel-icon" aria-hidden="true">${a?augmentImage(a,'intel-augment-image'):'🎭'}</span><div class="intel-body"><div class="intel-meta"><span>${TIERS[a?.tier]||'실버'} 증강 ${(target.sealedAugments||[]).some(x=>x.id===id)?'🔒 봉인 중':''}</span></div><h4>${escapeHtml(a?.name|| (id==='hidden'?'가면극으로 봉인됨':id))}</h4><p>${escapeHtml(revealed?.detail||a?.desc||'현재 공개되지 않은 증강입니다.')}</p></div></article>`;}).join('')+(target.copiedAugments||[]).map(x=>`<article class="intel-card rarity-prismatic"><span class="intel-icon">🧬</span><div class="intel-body"><div class="intel-meta">임시 복사 · ${x.expiresRound}R까지</div><h4>${escapeHtml(augmentMap[x.id]?.name||x.id)}</h4><p>${escapeHtml(augmentMap[x.id]?.desc||'')}</p></div></article>`).join('');
 $('augmentInspector').innerHTML=`<div class="inspector-head"><span class="inspector-team-dot" style="background:${target.color}"></span><strong>${escapeHtml(target.name)} ${target.id===mine?.id?'<small>내 진영</small>':'<small>상대 진영</small>'}</strong><span>${target.augments.length}개 보유</span></div>${selected||'<div class="inspector-empty">아직 선택한 증강이 없어요.<br><small>드래프트가 끝나면 이곳에 공개됩니다.</small></div>'}`;
}

const ACTIVE_POWERS=['n06','n07','n11','n14','n15','n16','n17','n18','n19'];
const POWER_LIMITS={n07:2,n11:1,n14:2,n16:2,n17:1,n18:2,n19:1};
const powerTarget={};
const sel=(id,options,choice)=>`<label>${escapeHtml(choice)}<select data-field="${id}">${options.map(o=>`<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('')}</select></label>`;
function renderTactics(){
 const el=$('tacticalPanel');if(!el||!state)return;
 const mine=myTeam(),turnOwner=state.turn?.teamId===mine?.id&&state.status==='playing';
 const optsTeam=state.teams.filter(t=>t.id!==mine?.id&&!t.eliminated).map(t=>({value:t.id,label:t.name}));
 const cards=[];
 const owned=new Set([...(mine?.augments||[]),...(mine?.copiedAugments||[]).map(x=>x.id)]);
 const pending=(state.pendingDilemmas||[]).filter(d=>d.targetTeamId===mine?.id);
 for(const d of pending)cards.push(`<div class="tactical-card"><h4>⚖️ 양자택일 · 20초 안에 결정!</h4><p>상대의 선택 강요를 받았어요. 골라 주세요. 지나면 추가 던지기가 자동 취소됩니다.</p><div class="tactical-controls"><button type="button" class="power-fire" data-dilemma="${escapeHtml(d.id)}" data-choice="back">말 2칸 후퇴</button><button type="button" class="power-fire" data-dilemma="${escapeHtml(d.id)}" data-choice="bonus">다음 차례 추가 던지기 포기</button></div></div>`);
 if(!turnOwner&&cards.length===0){el.innerHTML='<div class="tactical-empty">내 차례가 되면 사용 가능한 전술 능력이 표시돼요.</div>';return;}
 for(const id of ACTIVE_POWERS){if(!owned.has(id))continue;
  const a=augmentMap[id],uses=mine?.charges?.[id]||0,limit=POWER_LIMITS[id],disabled=limit&&uses>=limit;
  if(id==='n06'&&state.round%3!==0)continue;
  if(id==='n06'&&mine?.charges?.[`n06-${state.round}`])continue;
  if(id==='n15'&&mine?.charges?.[`n15-${state.round}`])continue;
  const allNodes=Array.from({length:19},(_,i)=>({value:`P${i+1}`,label:`P${i+1}`}));const anyNode=[...allNodes,...['A1','A2','B1','B2','C1','C2','E1','E2','X'].map(x=>({value:x,label:x==='X'?'중앙 X':x}))];
  let fields='';
  const tar=(k)=>sel(k,optsTeam,'상대 진영');
  if(id==='n06')fields=tar('teamId');
  if(id==='n07')fields=sel('node',[{value:'P5',label:'첫 모서리 P5'},{value:'P10',label:'둘째 모서리 P10'},{value:'P15',label:'셋째 모서리 P15'}],'봉인할 지름길');
  if(id==='n14')fields=sel('rollId',(state.turn?.queue||[]).filter(q=>['도','걸'].includes(q.name)).map(q=>({value:q.id,label:`${q.name} ${q.steps}칸 · #${q.id}`})),'바꿀 윷 결과');
  if(id==='n15')fields=sel('node',anyNode,'금지할 칸');
  if(id==='n16')fields=sel('from',allNodes,'입구')+sel('to',allNodes.slice().reverse(),'출구');
  if(id==='n17'||id==='n18'){
   const selected=powerTarget[id]&&optsTeam.some(x=>x.value===powerTarget[id])?powerTarget[id]:optsTeam[0]?.value;
   const enemy=state.teams.find(t=>t.id===selected);powerTarget[id]=selected;
   const available=(enemy?.augments||[]).filter(x=>augmentMap[x]&&augmentMap[x].tier!=='secret'&&x!==id);
   fields=`<label>상대 진영<select data-power-target="${id}">${optsTeam.map(t=>`<option value="${escapeHtml(t.value)}" ${t.value===selected?'selected':''}>${escapeHtml(t.label)}</option>`).join('')}</select></label>`+sel('augmentId',available.map(x=>({value:x,label:augmentMap[x]?.name||x})),'복사·봉인 대상');
  }
  if(id==='n19')fields=sel('result',['도','개','걸','윷','모'].map(x=>({value:x,label:x})),'다음 윷 결과');
  const noOptions=(id==='n06'&&!optsTeam.length)||(id==='n14'&&!(state.turn?.queue||[]).some(x=>['도','걸'].includes(x.name)))||((id==='n17'||id==='n18')&&!state.teams.find(t=>t.id===powerTarget[id])?.augments.some(x=>augmentMap[x]&&augmentMap[x].tier!=='secret'));
  const x=limit?`<span class="tactic-pill">남은 ${Math.max(0,limit-uses)}회</span>`:`<span class="tactic-pill">전술 효과</span>`;
  cards.push(`<article class="tactical-card" data-power-card="${id}"><h4>${escapeHtml(a?.emoji||'✧')} ${escapeHtml(a?.name||id)}${x}</h4><p>${escapeHtml(a?.desc||'')}</p><div class="tactical-controls">${fields}<button type="button" class="power-fire" data-power="${id}" ${!turnOwner||disabled||noOptions?'disabled':''}>${disabled?'사용 완료':'✧ 전술 발동'}</button></div></article>`);
 }
 el.innerHTML=cards.join('')||'<div class="tactical-empty">아직 수동 발동 전술이 없어요. 이동·보호·시너지 증강은 조건에 따라 자동으로 발동해요.</div>';
}
function renderBoard(){let svg=`<defs><radialGradient id="board-glow"><stop offset="0" stop-color="#b69ad4" stop-opacity=".12"/><stop offset="1" stop-color="#b69ad4" stop-opacity="0"/></radialGradient></defs><circle cx="290" cy="290" r="245" fill="url(#board-glow)"/><path class="path" d="M520 520 L520 60 L60 60 L60 520 Z"/><path class="path diag" d="M520 60 L60 520 M60 60 L520 520"/><circle cx="290" cy="290" r="51" fill="none" stroke="#e9caa3" stroke-opacity=".25" stroke-dasharray="5 8"/><text x="290" y="18" fill="#eac597" font-size="10" text-anchor="middle" letter-spacing="4" font-weight="900">✦ YUT BATTLEFIELD ✦</text>`;
 const terr=state.territory||{};for(const [id,pt] of Object.entries(NODES)){const corner=['P5','P10','P15','P20'].includes(id),center=id==='X',isStart=id==='P20';const rad=center?30:corner?24:17;
 const owner=state.teams.find(t=>t.id===terr[id]&&!t.eliminated);if(owner)svg+=`<circle cx="${pt.x}" cy="${pt.y}" r="${rad+5}" fill="none" stroke="${owner.color}" stroke-width="3" opacity=".75" stroke-dasharray="3 4"/>`;
 svg+=`<circle class="node ${center?'center':corner?'corner':''} ${isStart?'start':''}" cx="${pt.x}" cy="${pt.y}" r="${rad}"/>`;
 const label=center?'✦':id==='P5'?'모':id==='P10'?'뒷모':id==='P15'?'찌모':id==='P20'?'출·도':'';
 if(label)svg+=`<text class="node-label" x="${pt.x}" y="${pt.y+1}" style="font-size:${center?24:id==='P20'?10:12}px">${label}</text>`;
 else svg+=`<circle cx="${pt.x}" cy="${pt.y}" r="4" fill="#dfcfeb" opacity=".43"/>`;
 const tracks=state.teams.filter(t=>!t.eliminated&&t.footprints.includes(id));tracks.slice(0,6).forEach((t,i)=>{svg+=`<circle cx="${pt.x-8+i*3.1}" cy="${pt.y+rad+5}" r="2.2" fill="${t.color}"/>`;});
 const marker=state.powerMarks?.[id];
 if(marker&&(marker.round===state.round||(marker.kind==='ghost'&&marker.round>=state.round-1)))svg+=`<text x="${pt.x+rad-7}" y="${pt.y-rad+6}" font-size="13" text-anchor="middle">${marker.kind==='ghost'?'🐾':'🚫'}</text>`;
 if(state.portal&&state.portal.expiresRound>=state.round&&(state.portal.from===id||state.portal.to===id))svg+=`<circle cx="${pt.x}" cy="${pt.y}" r="${rad+7}" stroke="#be81ed" stroke-width="3" fill="none" stroke-dasharray="4 3"/>`;
 if(state.pathSeal?.expiresRound>=state.round&&state.pathSeal.node===id)svg+=`<text x="${pt.x+rad-7}" y="${pt.y-rad+6}" font-size="14" text-anchor="middle">🔒</text>`;
 }
 const pred=moveOption();if(pred&&canMove()){
  const track=[pred.source===null?'P20':pred.source,...(pred.path||[])].map(id=>NODES[id]).filter(Boolean);
  if(track.length>=2)svg+=`<polyline class="predicted-path" points="${track.map(x=>x.x+','+x.y).join(' ')}"/>`;
  if(pred.node==='done')svg+=`<g class="prediction-win"><circle cx="520" cy="520" r="38"/><text x="520" y="526" text-anchor="middle" fill="#fff0d1" font-size="19">🏁</text></g>`;
  else if(pred.node&&NODES[pred.node]){const target=NODES[pred.node],occupied=state.teams.some(t=>t.pieces.some(pc=>pc.node===pred.node)),labelX=occupied?(target.x>430?target.x-40:target.x+40):target.x,labelY=occupied?target.y+6:target.y-31,anchor=occupied?(target.x>430?"end":"start"):"middle";svg+=`<circle class="predicted-target" cx="${target.x}" cy="${target.y}" r="26"/><text class="predicted-label" x="${labelX}" y="${labelY}" style="text-anchor:${anchor}">도착 예정</text>`;}
 }
 const me=myPlayer();for(const [id,pt] of Object.entries(NODES)){const groups=state.teams.filter(t=>!t.eliminated).map(t=>{const ix=t.pieces.map((pc,j)=>pc.node===id?j:-1).filter(j=>j>=0);return ix.length?{team:t,indices:ix}:null;}).filter(Boolean);
 groups.forEach((g,k)=>{const angle=(k/groups.length)*Math.PI*2-Math.PI/2,shift=groups.length>1?Math.min(43,23+groups.length*2):0,x=pt.x+Math.cos(angle)*shift,y=pt.y+Math.sin(angle)*shift;const own=!!me&&me.teamId===g.team.id,click=own&&canMove()&&selectedRollId!==null;
 const selected=own&&selectedPieceIndex!==null&&g.indices.includes(selectedPieceIndex),active=own&&click;
 const animal=zodiacForTeam(g.team);
 const crowded=groups.length>=7,ratio=crowded?.72:groups.length>=5?.82:1,diam=43*ratio;
 const pawnTop=y-18*ratio;
 const avatarSize=diam;
 const offset=selected?1:0;
 const pieceNum=g.indices[0]+1;
 const nameTagY=pawnTop-15;
 svg+=`<g class="pawn-board zodiac-board-pawn ${own?'pawn-mine':''} ${selected?'pawn-selected':''} ${active?'pawn-available':''}" ${click?`data-index="${g.indices[0]}" role="button" tabindex="0" aria-label="내 ${animal.name} 말 ${pieceNum} 선택"`:''} style="--token-color:${g.team.color}" aria-label="${escapeHtml(g.team.name)} ${animal.name} 말 ${g.indices.map(i=>i+1).join(', ')}"><title>${escapeHtml(g.team.name)} · ${animal.name} 말 ${g.indices.map(i=>i+1).join(', ')}${g.indices.length>1?' (업기 '+g.indices.length+'개)':''}</title><ellipse cx="${x}" cy="${y+15}" rx="${diam*.42}" ry="5" fill="#241710" opacity=".4"/><circle class="zodiac-board-medallion" cx="${x}" cy="${y}" r="${diam*.43}" fill="#fff7e5" stroke="${g.team.color}" stroke-width="${selected?4:3}"/>${selected?`<circle class="pawn-selected-ring" cx="${x}" cy="${y}" r="${diam*.59}"/>`:''}<image href="${zodiacUrl(animal)}" x="${x-avatarSize/2}" y="${pawnTop-offset}" width="${avatarSize}" height="${avatarSize}" preserveAspectRatio="xMidYMid meet" pointer-events="none"/>${svgNumberTag(x,nameTagY,pieceNum,g.team.color)}${g.indices.length>1?`<g pointer-events="none"><rect x="${x+diam*.20}" y="${y+diam*.14}" width="${Math.max(24,14+String(g.indices.length).length*8)}" height="17" rx="8" fill="#24202b" stroke="#f6d89f" stroke-width="1.5"/><text class="piece-count" x="${x+diam*.20+Math.max(24,14+String(g.indices.length).length*8)/2}" y="${y+diam*.14+8}">×${g.indices.length}</text></g>`:''}</g>`;});}
 $('board').innerHTML=svg;}

// One shared icon atlas replaces 74 individual image requests.
// Positions are generated from the original images; cards, catalog and battle panels share it.
const AUGMENT_ICON_POS={"g01":[0.0,0.0],"g02":[11.1111111,0.0],"g03":[22.2222222,0.0],"g04":[33.3333333,0.0],"g05":[44.4444444,0.0],"g06":[55.5555556,0.0],"g07":[66.6666667,0.0],"g08":[77.7777778,0.0],"g09":[88.8888889,0.0],"g10":[100.0,0.0],"g11":[0.0,14.2857143],"g12":[11.1111111,14.2857143],"g13":[22.2222222,14.2857143],"g14":[33.3333333,14.2857143],"g15":[44.4444444,14.2857143],"n01":[55.5555556,14.2857143],"n02":[66.6666667,14.2857143],"n03":[77.7777778,14.2857143],"n04":[88.8888889,14.2857143],"n05":[100.0,14.2857143],"n06":[0.0,28.5714286],"n07":[11.1111111,28.5714286],"n08":[22.2222222,28.5714286],"n09":[33.3333333,28.5714286],"n10":[44.4444444,28.5714286],"n11":[55.5555556,28.5714286],"n12":[66.6666667,28.5714286],"n13":[77.7777778,28.5714286],"n14":[88.8888889,28.5714286],"n15":[100.0,28.5714286],"n16":[0.0,42.8571429],"n17":[11.1111111,42.8571429],"n18":[22.2222222,42.8571429],"n19":[33.3333333,42.8571429],"n20":[44.4444444,42.8571429],"p01":[55.5555556,42.8571429],"p02":[66.6666667,42.8571429],"p03":[77.7777778,42.8571429],"p04":[88.8888889,42.8571429],"p05":[100.0,42.8571429],"p06":[0.0,57.1428571],"p07":[11.1111111,57.1428571],"p08":[22.2222222,57.1428571],"p09":[33.3333333,57.1428571],"p10":[44.4444444,57.1428571],"s01":[55.5555556,57.1428571],"s02":[66.6666667,57.1428571],"s03":[77.7777778,57.1428571],"s04":[88.8888889,57.1428571],"s05":[100.0,57.1428571],"s06":[0.0,71.4285714],"s07":[11.1111111,71.4285714],"s08":[22.2222222,71.4285714],"s09":[33.3333333,71.4285714],"s10":[44.4444444,71.4285714],"s11":[55.5555556,71.4285714],"s12":[66.6666667,71.4285714],"s13":[77.7777778,71.4285714],"s14":[88.8888889,71.4285714],"s15":[100.0,71.4285714],"s16":[0.0,85.7142857],"s17":[11.1111111,85.7142857],"s18":[22.2222222,85.7142857],"s19":[33.3333333,85.7142857],"s20":[44.4444444,85.7142857],"s21":[55.5555556,85.7142857],"s22":[66.6666667,85.7142857],"s23":[77.7777778,85.7142857],"s24":[88.8888889,85.7142857],"s25":[100.0,85.7142857],"secret_locked":[0.0,100.0],"x01":[11.1111111,100.0],"x02":[22.2222222,100.0],"x03":[33.3333333,100.0]};
function augmentImage(a, className='augment-image', sealed=false){
 const id=String(a?.id||'').replace(/[^a-z0-9]/g,'');
 const key=(sealed && a?.tier==='secret')?'secret_locked':id;
 const pos=AUGMENT_ICON_POS[key];
 if(!pos)return `<span class="${className} augment-atlas-tile" aria-hidden="true"></span>`;
 return `<span class="${className} augment-atlas-tile" aria-hidden="true" style="background-position:${pos[0]}% ${pos[1]}%"></span>`;
}
function augmentArt(a){
 return augmentImage(a,'draft-illustration',a?.tier==='secret');
}

function draftRemainingMs(){if(!state||state.status!=='draft'||!state.draft)return 0;return Math.max(0,(state.draft.expiresAt||0)-(Date.now()+clockSkew));}
function updateDraftClock(){
 if(!state||state.status!=='draft')return;
 const ms=draftRemainingMs(),sec=Math.ceil(ms/1000),min=Math.floor(sec/60);const txt=`${String(min).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;
 $('draftTime').textContent=txt;
 const full=(state.settings?.draftSeconds||45)*1000;
 $('draftTimeFill').style.width=`${Math.min(100,100*ms/full)}%`;
 $('draftCountdown').classList.toggle('urgent',sec<=10);
 $('rerollBtn').disabled=ms<=0||!!state.draft.minePicked||(state.draft.rerollsLeft||0)<=0;
 $('confirmAugmentBtn').disabled=ms<=0||!!state.draft.minePicked||!chosenAugmentId;
 document.querySelectorAll('#draftCards [data-augment]').forEach(btn=>btn.disabled=ms<=0);
}
function renderDraft(){
 const show=state.status==='draft';$('draftOverlay').classList.toggle('hidden',!show);if(!show){lastDraftKey='';chosenAugmentId=null;return;}
 const d=state.draft,picked=d?.selectedTeams?.length||0,total=d?.totalTeams||0,mine=myTeam();
 $('draftOverline').textContent=`${state.round}라운드 · 증강 드래프트`;
 $('draftHeadline').textContent=d.mineEliminated?'탈락했습니다 · 남은 경기를 관전하세요':d.minePicked?'다른 진영의 선택을 기다리고 있어요':'운명을 바꿀 증강을 선택하세요!';
 $('draftDescription').textContent=d.mineEliminated?'이번 진영은 탈락해 더 이상 증강을 선택하지 않습니다.':d.minePicked?'우리 진영의 선택이 완료됐어요.':`세 가지 증강 중 하나를 선택합니다.${state.mode==='team'?' · 팀원 누구나 선택 가능':''}`;
 $('draftProgress').textContent=`${picked} / ${total}개 진영 선택 완료`;
 $('rerollBtn').classList.toggle('hidden',!!d.minePicked);
 $('confirmAugmentBtn').classList.toggle('hidden',!!d.minePicked);
 $('rerollCount').textContent=`${d.rerollsLeft??0}회 남음`;
 const offers=d.offers||[],key=`${state.round}:${offers.join('|')}:${d.minePicked}`;
 if(lastDraftKey!==key){lastDraftKey=key;chosenAugmentId=d.minePicked?null:offers[Math.min(1,offers.length-1)]||null;}
 $('draftCards').innerHTML=d.minePicked?`<div class="draft-wait">${d.mineEliminated?'☠️ 우리 진영은 탈락했습니다.':'✓ 우리 진영은 증강을 선택했어요.'}<br><small>다른 플레이어의 선택을 기다리는 중…</small></div>`:offers.map(id=>{
  const a=augmentMap[id];return `<button type="button" class="draft-option rarity-${a?.tier||'silver'} ${id===chosenAugmentId?'selected':''}" data-augment="${escapeHtml(id)}" aria-pressed="${id===chosenAugmentId}"><span class="rarity">${a?.tier==='secret'?'☠':'✦'} ${TIERS[a?.tier]||'실버'}</span><span class="big-emoji" aria-hidden="true">${augmentArt(a)}</span><h3>${escapeHtml(a?.name|| (id==='hidden'?'가면극으로 봉인됨':id))}</h3><span class="card-divider">❖</span><p>${escapeHtml(a?.desc||'')}</p><span class="pick">${id===chosenAugmentId?'✓ 선택한 카드':'카드를 눌러 선택'}</span></button>`;
 }).join('');
 $('confirmAugmentBtn').textContent=augmentMap[chosenAugmentId]?.tier==='secret'?'⚠ 위험한 ??? 선택 확정':'✓ 이 증강 선택하기';
 $('draftPips').textContent=d.minePicked?'◆':offers.map(id=>id===chosenAugmentId?'◆':'◇').join(' ');
 updateDraftClock();
}
function renderWin(){const won=state.status==='finished';$('winOverlay').classList.toggle('hidden',!won);if(!won)return;const winner=state.teams.find(t=>t.id===state.winner);$('winTitle').textContent=`${winner?.name||'진영'}${state.mode==='team'?'팀':''} 승리!`;$('winDescription').textContent=winner?.pieces?.every(pc=>pc.node==='done'||pc.node==='dead')?`남아 있는 말을 모두 골인했습니다! 최종 ${state.round}라운드 · 잡은 말 ${winner?.captures||0}개`:`비밀 증강의 승부가 결정되었습니다. ${state.round}라운드 · 마지막 생존 진영 우승!`;}
let guideReturnFocus=null;
function openAugmentGuide(){
 guideReturnFocus=document.activeElement;
 $('augmentGuideOverlay').classList.remove('hidden');
 document.body.classList.add('guide-open');
 $('closeAugmentGuide').focus();
}
function closeAugmentGuide(focusEntry=false){
 $('augmentGuideOverlay').classList.add('hidden');
 document.body.classList.remove('guide-open');
 if(focusEntry&&(!$('homeView').classList.contains('hidden'))) $('nickname').focus();
 else if(guideReturnFocus&&guideReturnFocus.isConnected)guideReturnFocus.focus();
 guideReturnFocus=null;
}
function showCatalog(){$('catalogOverlay').classList.remove('hidden');renderCatalog();} 
function renderCatalog(){$('catalogCards').innerHTML=augments.filter(a=>catalogTier==='all'||a.tier===catalogTier).map(a=>`<div class="catalog-card rarity-${a.tier}"><div class="top"><span>${augmentImage(a,'catalog-augment-image',a.tier==='secret')}</span><small>${TIERS[a.tier]}</small></div><h3>${escapeHtml(a.name)}</h3><p>${escapeHtml(a.desc)}</p></div>`).join('');document.querySelectorAll('[data-tier]').forEach(b=>b.classList.toggle('active',b.dataset.tier===catalogTier));}
function wire(){document.querySelectorAll('[data-mode]').forEach(btn=>btn.addEventListener('click',()=>{mode=btn.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('active',x===btn));}));$('createBtn').addEventListener('click',()=>enter('create'));$('joinBtn').addEventListener('click',()=>enter('join'));$('roomCode').addEventListener('input',e=>e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,''));
 $('copyBtn').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(state.code);toast('방 코드 '+state.code+' 복사 완료!');}catch(e){toast('방 코드는 '+state.code+' 입니다. 친구에게 알려 주세요.');}});
 $('leaveBtn').addEventListener('click',async()=>{if(state?.status==='lobby'&&confirm('이 대기실에서 나갈까요?')){const ok=await action('leave');if(ok){clearSession();history.replaceState(null,'',location.pathname);toast('대기실에서 나왔어요.');}}});
 $('rerollBtn').addEventListener('click',()=>{if(state?.status==='draft'&&!state.draft.minePicked&&draftRemainingMs()>0)action('reroll');});
 $('confirmAugmentBtn').addEventListener('click',()=>{if(state?.status==='draft'&&!state.draft.minePicked&&chosenAugmentId&&draftRemainingMs()>0){const secret=augmentMap[chosenAugmentId]?.tier==='secret';if(secret&&!confirm('⚠ ??? 비밀 증강은 큰 손해나 즉시 탈락 위험이 있습니다. 선택하면 되돌릴 수 없어요. 그래도 선택할까요?'))return;action('augment',{id:chosenAugmentId});}});
 for(const id of ['settingSeconds','settingRerolls','settingNakRate'])$(id).addEventListener('change',()=>{settingsDirty=true;$('saveSettingsBtn').disabled=false;});
 $('saveSettingsBtn').addEventListener('click',async()=>{const draftSeconds=Number($('settingSeconds').value),rerolls=Number($('settingRerolls').value),nakRate=Number($('settingNakRate').value);const ok=await action('settings',{draftSeconds,rerolls,nakRate});if(ok){settingsDirty=false;toast('증강 규칙을 저장했어요.');if(state?.status==='lobby')renderLobby();}});
 $('skipBtn').addEventListener('click',()=>action('skip'));
 $('startBtn').addEventListener('click',()=>action('start'));$('lobbyPlayers').addEventListener('click',e=>{const b=e.target.closest('[data-kick]');if(b&&confirm('이 참가자를 대기실에서 내보낼까요?'))action('kick',{id:b.dataset.kick});});$('teamLobby').addEventListener('click',e=>{const b=e.target.closest('[data-team]');if(b)action('team',{index:Number(b.dataset.team)});});
 $('rollBtn').addEventListener('click',async()=>{if(!isMine()||busy||rolling||!state?.turn?.throwsRemaining)return;rolling=true;PlayFX.begin(currentPlayer()?.name||'');$('sticks').classList.add('rolling');const ok=await action('roll');if(!ok)PlayFX.cancel();rolling=false;$('sticks').classList.remove('rolling');if(state)renderGame();});
 $('augmentTeamTabs').addEventListener('click',e=>{const b=e.target.closest('[data-inspect-team]');if(b&&state){inspectedTeamId=b.dataset.inspectTeam;renderAugmentInspector();}});
 $('scoreboard').addEventListener('click',e=>{const b=e.target.closest('[data-inspect-team]');if(b&&state){inspectedTeamId=b.dataset.inspectTeam;renderAugmentInspector();$('augmentInspector').scrollIntoView({behavior:'smooth',block:'nearest'});}});
 $('rollQueue').addEventListener('click',e=>{const b=e.target.closest('[data-roll]');if(b){selectedRollId=Number(b.dataset.roll);selectedPieceIndex=null;renderGame();}});
 const triggerMove=index=>selectPiece(index);
 $('confirmMoveBtn').addEventListener('click',async()=>{const ix=selectedPieceIndex,rollId=selectedRollId;if(ix===null||!moveOption()||!canMove())return;const ok=await action('move',{index:ix,rollId});if(ok){selectedPieceIndex=null;selectedRollId=null;}});
 $('tacticalPanel').addEventListener('change',e=>{const t=e.target.closest('[data-power-target]');if(t){powerTarget[t.dataset.powerTarget]=t.value;renderTactics();}});
 $('tacticalPanel').addEventListener('click',e=>{const dilemma=e.target.closest('[data-dilemma]');if(dilemma){action('dilemma',{id:dilemma.dataset.dilemma,choice:dilemma.dataset.choice});return;}const btn=e.target.closest('[data-power]');if(!btn||btn.disabled)return;const card=btn.closest('[data-power-card]');const args={id:btn.dataset.power};card.querySelectorAll('select[data-field]').forEach(s=>args[s.dataset.field]=s.value);if(card.querySelector('[data-power-target]'))args.teamId=card.querySelector('[data-power-target]').value;action('power',args);});
 $('pieceButtons').addEventListener('click',e=>{const b=e.target.closest('[data-piece]');if(b)triggerMove(Number(b.dataset.piece));});$('board').addEventListener('click',e=>{const b=e.target.closest('[data-index]');if(b)triggerMove(Number(b.dataset.index));});$('board').addEventListener('keydown',e=>{const b=e.target.closest('[data-index]');if(b&&(e.key==='Enter'||e.key===' ')){e.preventDefault();triggerMove(Number(b.dataset.index));}});
 $('draftCards').addEventListener('click',e=>{const b=e.target.closest('[data-augment]');if(b&&!b.disabled){chosenAugmentId=b.dataset.augment;renderDraft();}});
 $('openAugmentGuide').addEventListener('click',openAugmentGuide);
 $('secretRevealDismiss').addEventListener('click',()=>{$('secretRevealOverlay').classList.add('hidden');if(secretTimer)clearTimeout(secretTimer);});
 $('rareEventDismiss').addEventListener('click',()=>{$('rareEventOverlay').classList.add('hidden');if(rareTimer)clearTimeout(rareTimer);});
 $('closeAugmentGuide').addEventListener('click',()=>closeAugmentGuide());
 $('guideGotIt').addEventListener('click',()=>closeAugmentGuide(true));
 $('guideOpenCatalog').addEventListener('click',()=>{closeAugmentGuide();showCatalog();});
 $('augmentGuideOverlay').addEventListener('click',e=>{if(e.target===$('augmentGuideOverlay'))closeAugmentGuide();});
 $('augmentGuideOverlay').addEventListener('keydown',e=>{
  if(e.key!=='Tab')return;
  const focusable=Array.from($('augmentGuideOverlay').querySelectorAll('button:not(:disabled),a[href]'));
  if(!focusable.length)return;
  if(e.shiftKey&&document.activeElement===focusable[0]){e.preventDefault();focusable[focusable.length-1].focus();}
  else if(!e.shiftKey&&document.activeElement===focusable[focusable.length-1]){e.preventDefault();focusable[0].focus();}
 });
 $('catalogBtn').addEventListener('click',showCatalog);$('openCatalogFromGame').addEventListener('click',showCatalog);$('winCatalogBtn').addEventListener('click',showCatalog);$('closeCatalog').addEventListener('click',()=>{$('catalogOverlay').classList.add('hidden');});$('catalogOverlay').addEventListener('click',e=>{if(e.target===$('catalogOverlay'))$('catalogOverlay').classList.add('hidden');});
 $('catalogOverlay').querySelector('.catalog-filters').addEventListener('click',e=>{const b=e.target.closest('[data-tier]');if(b){catalogTier=b.dataset.tier;renderCatalog();}});
 $('rulesBtn').addEventListener('click',()=>{$('rulesOverlay').classList.remove('hidden');});$('closeRules').addEventListener('click',()=>{$('rulesOverlay').classList.add('hidden');});$('rulesOverlay').addEventListener('click',e=>{if(e.target===$('rulesOverlay'))$('rulesOverlay').classList.add('hidden');});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('secretRevealOverlay').classList.contains('hidden')){$('secretRevealOverlay').classList.add('hidden');return;}if(!$('rareEventOverlay').classList.contains('hidden')){$('rareEventOverlay').classList.add('hidden');return;}if(!$('augmentGuideOverlay').classList.contains('hidden')){closeAugmentGuide();return;}$('catalogOverlay').classList.add('hidden');$('rulesOverlay').classList.add('hidden');}if(e.code==='Space'&&!e.repeat&&!e.target.closest('button,input')&&isMine()&&(state.turn?.throwsRemaining||0)>0){e.preventDefault();$('rollBtn').click();}});
}
async function boot(){wire();PlayFX.init();document.querySelector('.board-surface')?.appendChild($('throwArena'));try{const data=await api('/api/augments');augments=data.augments;augmentMap=Object.fromEntries(augments.map(a=>[a.id,a]));}catch(e){toast('증강 데이터를 불러오지 못했습니다.');}
 $('nickname').value=localStorage.getItem('yut-nickname')||'';const params=new URLSearchParams(location.search);if(params.get('room'))$('roomCode').value=params.get('room').toUpperCase();try{session=JSON.parse(sessionStorage.getItem('yut-session')||localStorage.getItem('yut-recent-session')||'null');}catch(_){session=null;}
 if(session?.code&&session?.token)await connect();else showHome();}
setInterval(updateDraftClock,200);
boot();
