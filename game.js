'use strict';
const crypto=require('node:crypto');
const {AUGMENTS,SECRET_AUGMENTS,ALL_AUGMENTS,BY_ID}=require('./augments');
const COLORS=['#ff667e','#56b5ff','#f7bd5d','#b38afa','#59d7a9','#ff94ca','#a1da63','#f18d58','#5ed4dc','#9c9bff'];
const TEAM_NAMES=['홍련','청랑','황금','자운','비취'];
const DRAFT_ROUNDS=[1,4,7,10,13];
// Per normal card slot, before the independent 20% mystery replacement.
// From the opening draft, gold (5%) and prismatic (1%) can appear.
const TIER_ODDS=Object.freeze({
 1:Object.freeze([.94,.05,.01]),
 4:Object.freeze([.63,.35,.02]),
 7:Object.freeze([.23,.52,.25]),
 10:Object.freeze([.12,.43,.45]),
 13:Object.freeze([0,.20,.80])
});
const DEFAULT_SETTINGS=Object.freeze({draftSeconds:45,rerolls:1,nakRate:2});
const NAK_RATE_OPTIONS=[0,2,3,5];
const TEAM_ONLY_AUGMENTS=new Set(['n05','n13','n20']);
const DRAFT_TIME_OPTIONS=[15,30,45,60,90,120];
const REROLL_OPTIONS=[0,1,2,3,5];
// One mystery slot appears in 20% of full three-card offers, including rerolls.
const SECRET_OFFER_CHANCE=0.20;
// 0.5% chance per throw, from round 2 onward; at most one rare event per entire room per round.
const RARE_EVENT_CHANCE=0.005;
const RARE_EVENTS=Object.freeze([
 {id:'goblin',emoji:'👺',name:'도깨비의 장난',detail:'이번 윷 결과의 이동 칸 수가 +2칸 늘어납니다.',kind:'stepPlus'},
 {id:'pouch',emoji:'🧧',name:'수상한 복주머니',detail:'현재 차례에 윷을 한 번 더 던질 수 있습니다.',kind:'extraThrow'},
 {id:'wind',emoji:'🍃',name:'갑작스러운 역풍',detail:'이번 윷 결과의 이동 칸 수가 -1칸 줄어듭니다. (최소 1칸)',kind:'stepMinus'},
 {id:'moon',emoji:'🌙',name:'보름달의 가호',detail:'현재 진영의 다음 차례에 윷 던지기 +1회가 추가됩니다.',kind:'nextThrow'},
 {id:'festival',emoji:'🏮',name:'한밤의 대동제',detail:'모든 진영이 각자의 다음 차례에 윷 던지기 +1회를 받습니다.',kind:'allNext'},
 {id:'meteor',emoji:'☄️',name:'별똥별의 길',detail:'이번 윷 결과의 이동 칸 수가 +3칸 늘어납니다.',kind:'stepPlusThree'},
 {id:'rainbow',emoji:'🌈',name:'일곱 빛깔 행운',detail:'이번 윷 결과 이동 +1칸과 현재 차례 던지기 +1회를 얻습니다.',kind:'doubleLuck'},
 {id:'sharing',emoji:'🤝',name:'흥겨운 나눔',detail:'현재 진영을 제외한 모든 진영이 다음 차례에 윷 던지기 +1회를 받습니다.',kind:'othersNext'},
]);
function getSettings(room){return {...DEFAULT_SETTINGS,...room.settings};}
function updateSettings(room,p,settings){
 if(room.status!=='lobby'||p.id!==room.hostId)fail('대기실에서 방장만 증강 설정을 바꿀 수 있어요.');
 const draftSeconds=Number(settings?.draftSeconds),rerolls=Number(settings?.rerolls),nakRate=Number(settings?.nakRate??getSettings(room).nakRate);
 if(!DRAFT_TIME_OPTIONS.includes(draftSeconds))fail('선택 시간은 15·30·45·60·90·120초 중에서 골라 주세요.');
 if(!REROLL_OPTIONS.includes(rerolls))fail('새로고침은 0·1·2·3·5회 중에서 골라 주세요.');
 if(!NAK_RATE_OPTIONS.includes(nakRate))fail('낙 확률은 끔·2%·3%·5% 중에서 골라 주세요.');
 room.settings={draftSeconds,rerolls,nakRate};log(room,`⚙️ 증강 ${draftSeconds}초 · 새로고침 ${rerolls}회 · 낙 ${nakRate}%로 설정했어요.`);
}

const NODES={};
for(let i=1;i<=5;i++)NODES['P'+i]={x:520,y:520-i*92};
for(let i=6;i<=10;i++)NODES['P'+i]={x:520-(i-5)*92,y:60};
for(let i=11;i<=15;i++)NODES['P'+i]={x:60,y:60+(i-10)*92};
for(let i=16;i<=20;i++)NODES['P'+i]={x:60+(i-15)*92,y:520};
Object.assign(NODES,{A1:{x:443,y:137},A2:{x:367,y:213},B1:{x:137,y:137},B2:{x:213,y:213},C1:{x:137,y:443},C2:{x:213,y:367},E1:{x:367,y:367},E2:{x:443,y:443},X:{x:290,y:290}});
const OUTER=Array.from({length:20},(_,i)=>'P'+(i+1));
const TRACKS={outer:OUTER,mo:[...OUTER.slice(0,5),'A1','A2','X','E1','E2','P20'],north:[...OUTER.slice(0,10),'B1','B2','X','E1','E2','P20'],south:[...OUTER.slice(0,15),'C1','C2','X','E1','E2','P20']};
const CORNERS=['P5','P10','P15'];
const makePiece=()=>({node:null,route:'outer',idx:-1});
const fail=(message)=>{const e=new Error(message);e.status=400;throw e;};
const validateName=(s)=>{const n=String(s??'').trim();if(n.length<2||n.length>14||/[\x00-\x1f<>]/.test(n))fail('닉네임은 2~14자여야 합니다.');return n;};
function newPlayer(name,teamIndex=0){return {id:crypto.randomUUID(),token:crypto.randomBytes(20).toString('hex'),name:validateName(name),teamIndex,teamId:null,joined:Date.now()};}
function createRoom(code,mode,name){if(!['solo','team'].includes(mode))fail('개인전 또는 팀전을 선택하세요.');const host=newPlayer(name);const room={code,mode,hostId:host.id,players:[host],status:'lobby',settings:{...DEFAULT_SETTINGS},teams:{},teamOrder:[],round:1,cursor:0,turnSerial:0,turn:null,draft:null,territory:{},logs:[],winner:null,createdAt:Date.now(),lastActive:Date.now()};log(room,`${host.name}님이 방을 만들었어요.`);return room;}
function addPlayer(room,name){if(room.status!=='lobby')fail('이미 시작한 방에는 새로 참가할 수 없어요.');if(room.players.length>=10)fail('최대 10명까지 입장할 수 있어요.');const n=validateName(name);if(room.players.some(x=>x.name.toLowerCase()===n.toLowerCase()))fail('이미 사용 중인 닉네임이에요.');let ix=0;if(room.mode==='team'){const counts=Array.from({length:5},(_,i)=>room.players.filter(p=>p.teamIndex===i).length);ix=counts.findIndex(x=>x<2);if(ix<0)fail('모든 팀이 가득 찼어요.')}const p=newPlayer(n,ix);room.players.push(p);log(room,`${n}님이 입장했어요.`);return p;}
function auth(room,token){const p=room.players.find(p=>p.token===token);if(!p)fail('인증 정보가 맞지 않아요. 다시 입장해 주세요.');return p;}
function chooseTeam(room,p,ix){if(room.status!=='lobby'||room.mode!=='team')fail('대기실 팀전에서만 팀을 고를 수 있어요.');if(!Number.isInteger(ix)||ix<0||ix>4)fail('팀 번호가 올바르지 않아요.');if(room.players.filter(x=>x.teamIndex===ix).length>=2&&p.teamIndex!==ix)fail('해당 팀은 2명이 꽉 찼어요.');p.teamIndex=ix;log(room,`${p.name}님이 ${TEAM_NAMES[ix]}팀으로 이동했어요.`);}
function kick(room,p,id){if(room.status!=='lobby'||p.id!==room.hostId)fail('방장만 대기실에서 내보낼 수 있어요.');if(id===p.id)fail('자신은 내보낼 수 없어요.');const target=room.players.find(x=>x.id===id);if(!target)fail('참가자를 찾을 수 없어요.');room.players=room.players.filter(x=>x.id!==id);log(room,`${target.name}님이 대기실에서 나갔어요.`);}
function teamFor(room,p){return room.teams[p.teamId];}
function has(t,id){
 const round=t._currentRound||1;
 if((t.seals||[]).some(e=>e.id===id&&e.expiresRound>=round))return false;
 return t.augments.includes(id)||(t.copies||[]).some(e=>e.id===id&&e.expiresRound>=round);
}
function alivePieces(t){return t.pieces.filter(pc=>pc.node!=='dead');}
function trackIndex(node){return OUTER.indexOf(node);}
function effectiveFamily(a){
 if(!a)return 'other';
 const n=a.name;
 if(/이동|질풍|발걸음|선봉|기마|바람|마|차|순간이동|워프|폭주|빙판|바닥|지름길|사다리/.test(n))return 'speed';
 if(/방어|결계|철벽|부활|반사|캐슬링|보호|수호/.test(n))return 'defense';
 if(/잡기|사냥|포격|포위|체커|금지|포식자|유령/.test(n))return 'attack';
 if(/행운|모의|윷|도미노|포커|마작|축복|운명|별|선택|계약/.test(n))return 'luck';
 return 'strategy';
}
function behind(room,t){
 const score=x=>x.pieces.reduce((sum,pc)=>sum+(pc.node==='done'?100:pc.node==='dead'?0:pc.node===null?0:Math.max(0,pc.idx+1)),0);
 const my=score(t);return room.teamOrder.some(id=>id!==t.id&&!room.teams[id].eliminated&&score(room.teams[id])>my);
}
function moveBack(pc,n){
 const m=computeMove(pc,-n);Object.assign(pc,{node:m.node,idx:m.idx,route:m.route});
}
function refreshRound(room){for(const t of Object.values(room.teams))t._currentRound=room.round;}

function isUsed(room,key){return !!room.turn?.flags[key];}
function use(room,key){room.turn.flags[key]=true;}
function log(room,msg){room.logs.unshift({at:Date.now(),round:room.round,msg});room.logs=room.logs.slice(0,70);}
function teamLabel(t){return t.name+'팀';}
function begin(room,p){if(room.status!=='lobby'||p.id!==room.hostId)fail('방장만 게임을 시작할 수 있어요.');if(room.players.length<2)fail('최소 2명이 있어야 시작할 수 있어요.');if(room.mode==='team'){
 const counts=Array.from({length:5},(_,i)=>room.players.filter(x=>x.teamIndex===i).length);
 if(counts.some(n=>n===1))fail('팀전은 참가한 모든 팀이 정확히 2명이 되어야 해요.');
 if(counts.filter(n=>n===2).length<2)fail('팀전은 최소 2개 팀(4명)이 필요해요.');
}
room.players.forEach((x,i)=>{x.teamId=room.mode==='team'?`T${x.teamIndex}`:`P${i}`;});
room.teams={};room.teamOrder=[];
for(const p2 of room.players){if(room.teams[p2.teamId]){room.teams[p2.teamId].members.push(p2.id);continue;}
 const ix=room.mode==='team'?p2.teamIndex:room.players.indexOf(p2);const name=room.mode==='team'?TEAM_NAMES[ix]:p2.name;
 const t={id:p2.teamId,name,color:COLORS[ix],members:[p2.id],pieces:Array.from({length:4},makePiece),augments:[],secretHistory:[],secretModifier:0,eliminated:false,tosses:0,captures:0,throws:0,footprints:[],corners:[],pendingBonus:0,once:{},_currentRound:1,copies:[],seals:[],charges:{},lastControl:{},defenseSerial:-1,defenseCount:0};
 room.teams[t.id]=t;room.teamOrder.push(t.id);
}
room.status='draft';room.round=1;room.cursor=0;room.powerMarks={};room.portal=null;room.pathSeal=null;room.pendingDilemmas=[];room.reverseRound=0;room.reverseNextRound=false;room.winner=null;room.turn=null;room.rollSerial=0;room.lastRoll=null;room.territory={};room.rareEvents=[];room.lastRareEvent=null;room.lastRareRound=0;
log(room,`대결 시작! ${room.teamOrder.length}개 진영이 윷의 전장에 들어왔어요.`);createDraft(room);
}
function sampleOffer(t,round,avoid=[],tierPattern=null,mode='solo'){
 const owned=new Set(t.augments),seen=new Set(avoid),out=[];
 const ratios=TIER_ODDS[round]||TIER_ODDS[13];
 for(let k=0;k<3;k++){
  // Mystery rarity does not persist after reroll. Silver/gold/prismatic slots do.
  let tier=tierPattern?.[k]==='secret'?null:tierPattern?.[k];
  if(!tier){const r=Math.random();tier=r<ratios[0]?'silver':r<ratios[0]+ratios[1]?'gold':'prismatic';}
  const poolFor=(sameTier,unseen)=>AUGMENTS.filter(a=>(mode==='team'||!TEAM_ONLY_AUGMENTS.has(a.id))&&(!sameTier||a.tier===tier)&&!owned.has(a.id)&&!out.includes(a.id)&&(!unseen||!seen.has(a.id)));
  const pool=poolFor(true,true).length?poolFor(true,true):poolFor(true,false).length?poolFor(true,false):poolFor(false,true).length?poolFor(false,true):poolFor(false,false);
  if(pool.length)out.push(pool[crypto.randomInt(pool.length)].id);
 }
 // The entire 3-card set, not each individual card, gets one 20% chance.
 // Secret cards a team already owns never reappear.
 const secrets=SECRET_AUGMENTS.filter(a=>!owned.has(a.id));
 if(out.length===3&&secrets.length&&Math.random()<SECRET_OFFER_CHANCE){
  const fresh=secrets.filter(a=>!seen.has(a.id));
  const pool=fresh.length?fresh:secrets;
  out[crypto.randomInt(3)]=pool[crypto.randomInt(pool.length)].id;
 }
 return out;
}
function createDraft(room){refreshRound(room);resolveDilemmas(room,Date.now(),true);const offers={},seen={},rerollsLeft={};const settings=getSettings(room);
 for(const id of room.teamOrder.filter(id=>!room.teams[id].eliminated)){offers[id]=sampleOffer(room.teams[id],room.round,[],null,room.mode);seen[id]=offers[id].slice();rerollsLeft[id]=settings.rerolls;}
 const startedAt=Date.now();room.draft={stage:room.round,offers,seen,rerollsLeft,picked:{},startedAt,expiresAt:startedAt+settings.draftSeconds*1000};room.status='draft';
 log(room,`✨ ${room.round}라운드 증강 선택 시작! 제한시간 ${settings.draftSeconds}초 · 새로고침 ${settings.rerolls}회`);
}
function rerollAugments(room,p){
 if(room.status!=='draft'||!room.draft)fail('증강 선택 중에만 새로고침할 수 있어요.');
 const d=room.draft,t=teamFor(room,p);if(d.picked[t.id])fail('이미 증강을 선택한 진영은 새로고침할 수 없어요.');
 if(Date.now()>=d.expiresAt){resolveDraftTimeout(room);fail('증강 선택 시간이 종료되었어요.');}
 if((d.rerollsLeft[t.id]??0)<=0)fail('이번 증강 선택의 새로고침 횟수를 모두 사용했어요.');
 if(t.eliminated)fail('탈락한 진영은 증강을 새로고침할 수 없어요.');
 const old=d.offers[t.id],pattern=old.map(id=>BY_ID[id]?.tier);
 const seen=d.seen[t.id]||old.slice();const next=sampleOffer(t,room.round,seen,pattern,room.mode);
 // 일반 카드의 등급은 유지하고, ??? 슬롯은 독립 20% 확률로 다시 결정
 d.offers[t.id]=next;d.seen[t.id]=[...new Set([...seen,...next])];d.rerollsLeft[t.id]--;
 log(room,`🔄 ${teamLabel(t)} 증강 새로고침 (남은 횟수 ${d.rerollsLeft[t.id]}회)`);
}
function resolveDraftTimeout(room,now=Date.now()){
 if(room.status!=='draft'||!room.draft||now<room.draft.expiresAt)return false;
 const pending=room.teamOrder.filter(id=>!room.teams[id].eliminated&&!room.draft.picked[id]);
 for(const id of pending){
  if(room.status!=='draft'||!room.draft)break;
  const player=room.players.find(p=>p.teamId===id),list=room.draft.offers[id]||[];
  const safe=list.filter(card=>BY_ID[card]?.tier!=='secret');
  if(player&&safe.length)chooseAugment(room,player,safe[crypto.randomInt(safe.length)],true);
 }
 if(pending.length)log(room,`⌛ 제한시간 종료 · ${pending.length}개 진영 자동 선택 완료`);
 return true;
}
function leaveLobby(room,p){if(room.status!=='lobby')fail('진행 중인 게임에서는 나갈 수 없어요. 브라우저를 닫으면 재접속할 수 있어요.');room.players=room.players.filter(x=>x.id!==p.id);if(room.hostId===p.id)room.hostId=room.players[0]?.id||null;log(room,`${p.name}님이 나갔어요.`);}
function autoDraft(room,p,online){if(room.status!=='draft'||room.hostId!==p.id)fail('방장만 진행 중인 증강 선택을 정리할 수 있어요.');const remaining=room.teamOrder.filter(id=>!room.teams[id].eliminated&&!room.draft.picked[id]);if(!remaining.length)return;const active=remaining.some(id=>room.teams[id].members.some(memberId=>online[memberId]));if(active&&Date.now()<room.draft.expiresAt)fail('접속 중인 참가자가 있어요. 남은 선택 시간이 끝나면 서버가 자동 선택해요.');const choices=remaining.map(id=>({id,card:room.draft.offers[id].filter(x=>BY_ID[x].tier!=='secret')[0]}));for(const {id,card} of choices){if(room.status!=='draft')break;const member=room.players.find(x=>x.teamId===id);if(card)chooseAugment(room,member,card,true);}log(room,`⏩ 방장이 남은 진영 ${choices.length}개의 증강을 자동 선택했습니다.`);}
function skipTurn(room,p,online){if(room.status!=='playing'||p.id!==room.hostId)fail('진행 중인 게임의 방장만 차례를 넘길 수 있어요.');const target=room.turn.playerId;if(online[target])fail('현재 차례의 플레이어가 접속 중이에요.');if(Date.now()-room.turn.startedAt<15000)fail('접속이 끊긴 플레이어의 차례는 15초 후 넘길 수 있어요.');log(room,`⏩ 방장이 연결이 끊긴 플레이어의 차례를 넘겼습니다.`);advance(room);}
function survivingTeams(room){return room.teamOrder.filter(id=>!room.teams[id].eliminated);}
function lastStanding(room){const alive=survivingTeams(room);if(alive.length!==1)return false;room.winner=alive[0];room.status='finished';room.draft=null;room.turn=null;log(room,`🏆 ${teamLabel(room.teams[alive[0]])} 마지막 생존 진영 우승!`);return true;}
function chooseSecretOutcome(id,forcedRoll){
 const roll=forcedRoll===undefined?crypto.randomInt(100):forcedRoll;
 if(!Number.isInteger(roll)||roll<0||roll>99)fail('잘못된 확률 판정값입니다.');
 if(id==='x01')return roll<25?'jackpot':'curse';
 if(id==='x02')return roll<45?'jackpot':'curse';
 if(id==='x03')return roll<10?'jackpot':roll<70?'curse':'eliminated';
 fail('존재하지 않는 비밀 증강입니다.');
}
function applySecretAugment(room,t,id,forcedRoll){
 const result=chooseSecretOutcome(id,forcedRoll);let description='',kind=result;
 if(id==='x01'){
  if(result==='jackpot'){
   for(const pc of t.pieces.filter(pc=>pc.node!=='done').slice(0,3))Object.assign(pc,{node:'done',idx:-1});
   description='천운! 말 3개가 즉시 골인했습니다.';
  }else{t.secretModifier=(t.secretModifier||0)-2;description='봉인이 깨졌습니다. 앞으로 모든 전진 이동 -2칸 (최소 1칸).';}
 }else if(id==='x02'){
  if(result==='jackpot'){t.secretModifier=(t.secretModifier||0)+3;description='천칭이 기울었습니다! 앞으로 모든 전진 이동 +3칸.';}
  else {t.secretModifier=(t.secretModifier||0)-2;description='저주의 저울! 앞으로 모든 전진 이동 -2칸 (최소 1칸).';}
 }else if(id==='x03'){
  if(result==='jackpot'){t.pieces.forEach(pc=>Object.assign(pc,{node:'done',idx:-1}));description='기적의 제비! 4개 말을 모두 골인시키고 즉시 우승했습니다!';}
  else if(result==='curse'){t.secretModifier=(t.secretModifier||0)-3;description='파멸의 저주! 앞으로 모든 전진 이동 -3칸 (최소 1칸).';}
  else {t.eliminated=true;description='죽음의 제비! 팀 전체가 즉시 탈락해 관전으로 전환됩니다.';}
 }
 const outcome={id:`${room.round}-${room.secretSeq=(room.secretSeq||0)+1}`,augmentId:id,teamId:t.id,teamName:t.name,round:room.round,emoji:BY_ID[id].emoji,name:BY_ID[id].name,result:kind,detail:description,at:Date.now()};
 t.secretHistory??=[];t.secretHistory.push(outcome);room.lastSecretOutcome=outcome;room.secretHistory??=[];room.secretHistory.unshift(outcome);room.secretHistory=room.secretHistory.slice(0,20);
 log(room,`❓ ${teamLabel(t)}의 비밀 증강 공개 · ${description}`);
 if(t.eliminated){lastStanding(room);}else if(t.pieces.every(pc=>pc.node==='done'||pc.node==='dead')&&t.pieces.some(pc=>pc.node==='done')){finishCheck(room,t);}
 return outcome;
}
function chooseAugment(room,p,id,automatic=false){if(room.status!=='draft')fail('현재 증강 선택 시간이 아니에요.');
 if(!automatic&&Date.now()>=room.draft.expiresAt){resolveDraftTimeout(room);fail('증강 선택 시간이 종료되었어요.');}
 const t=teamFor(room,p);if(t.eliminated)fail('탈락한 진영은 증강을 선택할 수 없어요.');
 if(room.draft.picked[t.id])fail('우리 팀은 이미 카드를 선택했어요.');if(!room.draft.offers[t.id]?.includes(id))fail('현재 선택 가능한 카드가 아니에요.');
 if(has(t,id))fail('이미 이 진영이 선택한 증강은 중복해서 획득할 수 없어요.');
 if(automatic&&BY_ID[id]?.tier==='secret')fail('비밀 증강은 직접 선택해야만 획득할 수 있어요.');
 t.augments.push(id);room.draft.picked[t.id]=id;
 if(id==='n03'){const obscured=t.augments.find(a=>a!==id&&BY_ID[a]?.tier!=='secret');if(obscured){t.hiddenAugment=obscured;t.hiddenThrough=room.round+2;}}
 else if(has(t,'n03')&&!t.hiddenAugment&&BY_ID[id]?.tier!=='secret'){t.hiddenAugment=id;t.hiddenThrough=room.round+2;}

 log(room,`${automatic?'⌛ 자동 선택 · ':''}${teamLabel(t)}이(가) ${BY_ID[id].emoji} ${BY_ID[id].name} 획득!`);
 if(BY_ID[id].tier==='secret')applySecretAugment(room,t,id);
 if(room.status==='finished')return;
 if(survivingTeams(room).every(x=>room.draft.picked[x])){room.status='playing';room.draft=null;startTurn(room);}
}
function startTurn(room){
 if(lastStanding(room))return;refreshRound(room);
 for(let guard=0;guard<room.players.length;guard++){
  if(!room.teams[room.players[room.cursor].teamId].eliminated)break;
  room.cursor=(room.cursor+(room.reverseRound===room.round?-1:1)+room.players.length)%room.players.length;
 }
 const player=room.players[room.cursor];const t=room.teams[player.teamId];
 room.turnSerial++;t.noBonusThisTurn=!!t.noBonusNext;t.noBonusNext=false;room.turn={playerId:player.id,teamId:t.id,throwsRemaining:Math.min(8,1+(t.noBonusThisTurn?0:t.pendingBonus)),queue:[],flags:{},rollNames:[],lastFace:[false,true,false,true],lastResult:null,rollSeq:0,startedAt:Date.now()};
 if(t.pendingBonus){log(room,t.noBonusThisTurn?'⚖️ 추가 던지기 취소':`🎭 ${teamLabel(t)} 추가 던지기 ${t.pendingBonus}회`);t.pendingBonus=0;}
 room.status='playing';log(room,`🎲 ${room.round}라운드 · ${player.name}님의 차례`);
}
function advance(room){
 if(room.status!=='playing'||lastStanding(room))return;
 for(let guard=0;guard<room.players.length+1;guard++){
  const reverse=room.reverseRound===room.round;
  const atEnd=reverse?room.cursor===0:room.cursor===room.players.length-1;
  if(atEnd){
   room.round++;room.powerMarks=Object.fromEntries(Object.entries(room.powerMarks||{}).filter(([n,m])=>m.kind==='ghost'&&m.round>=room.round-1));
   room.reverseRound=room.reverseNextRound?room.round:0;
   room.reverseNextRound=false;
   room.cursor=room.reverseRound===room.round?room.players.length-1:0;
   refreshRound(room);resolveDilemmas(room,Date.now(),true);
   if(DRAFT_ROUNDS.includes(room.round)){createDraft(room);return;}
  }else room.cursor+=(reverse?-1:1);
  if(!room.teams[room.players[room.cursor].teamId].eliminated){startTurn(room);return;}
 }
}
function turnFor(room,p,allowPartner=false){
 if(room.status!=='playing'||!room.turn)fail('진행 중인 차례가 아니에요.');
 const active=room.teams[room.turn.teamId];
 if(room.turn.playerId!==p.id && !(allowPartner&&room.mode==='team'&&p.teamId===room.turn.teamId&&has(active,'n05')))
 fail('지금은 내 차례가 아니에요.');
 return room.turn;
}
function addThrows(room,n,reason){const t=room.teams[room.turn.teamId];if(t?.noBonusThisTurn){log(room,'⚖️ 양자택일로 추가 던지기 취소');return;}room.turn.throwsRemaining=Math.min(8,room.turn.throwsRemaining+n);if(reason)log(room,`✨ ${reason} · 던지기 +${n}`);}
function rollInfo(faces){const n=faces.filter(Boolean).length;const back=n===1&&faces[0];return {name:back?'빽도':(['모','도','개','걸','윷'][n]),steps:back?-1:n===0?5:n};}
function recordRoll(room,p,name,faces,steps){room.rollSerial=(room.rollSerial||0)+1;room.lastRoll={seq:room.rollSerial,playerId:p.id,playerName:p.name,name,faces,steps,at:Date.now()};}
function roll(room,p,testOptions={}){const turn=turnFor(room,p);if(turn.throwsRemaining<=0)fail('남은 던지기가 없어요.');const t=teamFor(room,p);turn.throwsRemaining--;t.tosses++;
 // 낙: 던지기만 소모하고, 이동할 윷 결과를 추가하지 않습니다. 보장된 결과(전설의 한 수, 양자 윷)는 보호합니다.
 const guaranteed=!!t.nextForcedRoll||(has(t,'p01')&&turn.rollNames.length===0);
 const nakRate=getSettings(room).nakRate;
 const isNak=!guaranteed&&(testOptions.forceNak===true||(testOptions.forceNak!==false&&nakRate>0&&crypto.randomInt(100)<nakRate));
 if(isNak){
  turn.rollSeq++;turn.lastFace=[false,false,false,false];turn.lastResult='낙';
  recordRoll(room,p,'낙',null,0);log(room,`💥 ${p.name}님 낙! 0칸 · 이번 던지기는 무효`);
  if(turn.throwsRemaining<=0&&!turn.queue.length)advance(room);
  return {name:'낙',steps:0,nak:true};
 }
 let faces=Array.from({length:4},()=>Math.random()<.5);let info=rollInfo(faces);const wasForced=!!t.nextForcedRoll;
 if(t.nextForcedRoll){const kind=t.nextForcedRoll;t.nextForcedRoll=null;
  const map={도:[false,true,false,false],개:[false,true,true,false],걸:[false,true,true,true],윷:[true,true,true,true],모:[false,false,false,false]};
  faces=map[kind];info={name:kind,steps:{도:1,개:2,걸:3,윷:4,모:5}[kind]};
  log(room,`✨ 전설의 한 수! ${kind} 결과 확정`);
 }
 if(!wasForced&&has(t,'p01')&&turn.rollNames.length===0){faces=[true,true,true,true];info=rollInfo(faces);log(room,'⚡ 양자 윷 발동! 윷 확정');}
 else if(!wasForced&&has(t,'s10')&&t.tosses%5===0){faces=[true,true,true,true];info=rollInfo(faces);log(room,'🍀 운명의 손길 발동!');}
 if(info.name==='도'&&has(t,'s09')&&!isUsed(room,'fire')){info={...info,name:'걸',steps:3};faces=[true,true,true,false];use(room,'fire');log(room,'🔥 도깨비 불: 도 → 걸');}
 if(info.name==='빽도'&&has(t,'s11')&&!isUsed(room,'back')){info={...info,name:'도',steps:1};faces=[false,true,false,false];use(room,'back');log(room,'↩️ 역전의 빽도: 빽도 → 도');}
 if((info.name==='도'||info.name==='개')&&has(t,'g11')&&!isUsed(room,'dice')){info.steps+=2;use(room,'dice');log(room,'🎲 주사위 조작: 이동력 +2');}
 const prev=turn.rollNames.at(-1);turn.rollNames.push(info.name);turn.rollSeq++;
 if(info.name==='윷'||info.name==='모')addThrows(room,1);
 if(info.name==='모'&&has(t,'s08')&&!isUsed(room,'mo')){use(room,'mo');addThrows(room,1,'모의 은총');}
 if(info.name==='모'&&has(t,'p07')&&!isUsed(room,'meteor')){use(room,'meteor');addThrows(room,2,'유성 폭풍');}
 if(prev===info.name&&has(t,'s18')&&!isUsed(room,'domino')){use(room,'domino');addThrows(room,1,'도미노');}
 if(prev===info.name&&has(t,'g10')&&!isUsed(room,'poker')){use(room,'poker');addThrows(room,2,'포커 투페어');}
 if(new Set(turn.rollNames).size>=3&&has(t,'g15')&&!isUsed(room,'mahjong')){use(room,'mahjong');addThrows(room,2,'마작 삼색');}
 if(turn.rollNames.includes('윷')&&turn.rollNames.includes('모')&&has(t,'p10')&&!isUsed(room,'royal')){use(room,'royal');addThrows(room,3,'로열 플러시');}
 const item={id:turn.rollSeq,name:info.name,steps:info.steps};turn.queue.push(item);turn.lastFace=faces;turn.lastResult=info.name;recordRoll(room,p,info.name,faces,info.steps);log(room,`${p.name}님 → ${info.name} (${info.steps>0?'+':''}${info.steps}칸)`);
 // Server-side random draw: 1/200 per roll, limited to one hit per round across all players.
 if(room.round>=2&&room.lastRareRound!==room.round&&crypto.randomInt(200)===0)triggerRareEvent(room,item);
 return item;}
function triggerRareEvent(room,item,forcedId=null){
 if(room.status!=='playing'||!room.turn||room.round<2||room.lastRareRound===room.round)return null;
 // Natural roll only: the caller (roll) checks the rare random chance. Forced ID is for deterministic tests.
 const eligible=RARE_EVENTS.filter(e=>item.steps>0||!['stepPlus','stepMinus','stepPlusThree','doubleLuck'].includes(e.kind));
 const ev=forcedId?eligible.find(e=>e.id===forcedId):eligible[crypto.randomInt(eligible.length)];
 if(!ev)return null;
 const t=room.teams[room.turn.teamId];
 switch(ev.kind){
  case 'stepPlus':item.steps+=2;break;
  case 'extraThrow':addThrows(room,1);break;
  case 'stepMinus':item.steps=Math.max(1,item.steps-1);break;
  case 'nextThrow':t.pendingBonus=Math.min(3,(t.pendingBonus||0)+1);break;
  case 'allNext':for(const team of Object.values(room.teams))team.pendingBonus=Math.min(3,(team.pendingBonus||0)+1);break;
  case 'stepPlusThree':item.steps+=3;break;
  case 'doubleLuck':item.steps++;addThrows(room,1);break;
  case 'othersNext':for(const team of Object.values(room.teams))if(team.id!==t.id)team.pendingBonus=Math.min(3,(team.pendingBonus||0)+1);break;
 }
 const hit={id:crypto.randomUUID(),eventId:ev.id,emoji:ev.emoji,name:ev.name,detail:ev.detail,round:room.round,teamId:t.id,teamName:t.name,at:Date.now()};
 room.lastRareRound=room.round;room.lastRareEvent=hit;room.rareEvents=[hit,...(room.rareEvents||[])].slice(0,10);
 log(room,`🌠 돌발 이벤트 발생! ${ev.emoji} ${ev.name} · ${teamLabel(t)} — ${ev.detail}`);
 return hit;
}
function computeMove(pc,steps){let route=pc.route||'outer',idx=pc.idx;if(pc.node===null){route='outer';idx=steps<0?0:steps-1;}else idx+=steps;
 if(idx<0)return {node:null,route:'outer',idx:-1,done:false};
 if(idx>=TRACKS[route].length)return {node:'done',route,idx:TRACKS[route].length,done:true};
 const node=TRACKS[route][idx];if(route==='outer'&&node==='P5'){route='mo';idx=4;}else if(route==='outer'&&node==='P10'){route='north';idx=9;}else if(route==='outer'&&node==='P15'){route='south';idx=14;}
 return {node,route,idx,done:false};}
function groupAt(t,pc){if(pc.node===null||pc.node==='done'||pc.node==='dead')return [t.pieces.indexOf(pc)];return t.pieces.map((x,i)=>x.node===pc.node?i:-1).filter(i=>i>=0);}
function pathEnemy(room,team,pc,steps){if(steps<=0)return false;const track=TRACKS[pc.route||'outer'];const first=pc.node===null?0:pc.idx+1;return track.slice(first,first+steps).some(node=>room.teamOrder.some(id=>id!==team.id&&room.teams[id].pieces.some(x=>x.node===node)));}
function previewMove(room,p,index,rollId){const turn=room.turn,t=teamFor(room,p),pc=t.pieces[index],item=turn.queue.find(x=>x.id===rollId);if(!pc||['done','dead'].includes(pc.node)||!item)return null;
 const group=groupAt(t,pc);let steps=item.steps;const effects=[];
 if(steps>0){
  if(has(t,'s01')&&!isUsed(room,'speed')){steps++;effects.push('speed');}
  if(has(t,'n04')&&!isUsed(room,'slide')){steps++;effects.push('slide');}
  if(has(t,'n08'))steps+=2;
  if(has(t,'n09')&&behind(room,t))steps+=2;
  if(has(t,'n12'))steps++;
  if(has(t,'n20')&&!isUsed(room,'secretCombo')&&new Set(t.augments.filter(a=>a!=='n20'&&BY_ID[a]?.tier!=='secret').map(a=>effectiveFamily(BY_ID[a]))).size>=2){steps++;effects.push('secretCombo');}

  if(has(t,'s02')&&pc.node===null)steps++;
  if(has(t,'s03')&&group.length>=2)steps++;
  if(has(t,'s13')&&pc.node===null&&['도','개'].includes(item.name))steps++;
  if(has(t,'s14')&&item.name==='걸'&&!isUsed(room,'horse')){steps+=2;effects.push('horse');}
  if(has(t,'s15')&&CORNERS.includes(pc.node)&&!isUsed(room,'elephant')){steps++;effects.push('elephant');}
  if(has(t,'g01')&&['도','개'].includes(item.name)&&!isUsed(room,'chariot')){steps+=3;effects.push('chariot');}
  if(has(t,'g03')&&item.name==='걸'&&!isUsed(room,'knight')){steps+=3;effects.push('knight');}
  if(has(t,'g04')&&!isUsed(room,'queen')){steps+=2;effects.push('queen');}
  if(has(t,'g02')&&!isUsed(room,'cannon')&&pathEnemy(room,t,pc,steps)){steps+=2;effects.push('cannon');}
  if(has(t,'s16')&&!isUsed(room,'checkers')&&pathEnemy(room,t,pc,steps)){steps++;effects.push('checkers');}
 }
 if(steps>0&&t.secretModifier){const before=steps;steps=Math.max(1,steps+t.secretModifier);effects.push('secret');}
 let target=computeMove(pc,steps);
 if(['P8','P18'].includes(target.node)&&has(t,'s17')&&!isUsed(room,'ladder')){steps+=2;target=computeMove(pc,steps);effects.push('ladder');}
 if(target.node==='X'&&has(t,'g12')&&!isUsed(room,'warp')){target={node:'P20',route:target.route,idx:TRACKS[target.route].length-1,done:false,warped:true};effects.push('warp');}
 if(target.node&&target.node!=='done'&&room.pathSeal?.expiresRound>=room.round&&room.pathSeal.node===target.node&&target.route!=='outer'){
  const ix=trackIndex(target.node);if(ix>=0){target={node:target.node,route:'outer',idx:ix,done:false};}
 }
 if(target.node&&room.powerMarks?.[target.node]?.kind==='forbidden'&&room.powerMarks[target.node].teamId!==t.id&&room.powerMarks[target.node].round===room.round&&steps>0){steps++;target=computeMove(pc,steps);effects.push('forbidden');}
 if(target.node&&room.powerMarks?.[target.node]?.kind==='ghost'&&room.powerMarks[target.node].teamId!==t.id&&steps>1){const ghostAt=target.node;steps--;target=computeMove(pc,steps);effects.push('ghost');target.ghostAt=ghostAt;}
 if(target.node&&room.portal&&room.portal.teamId===t.id&&room.portal.expiresRound>=room.round&&room.portal.from===target.node){target={node:room.portal.to,route:'outer',idx:trackIndex(room.portal.to),done:false,ported:true};effects.push('portal');}

 return {...target,group,steps,source:pc.node,roll:item,effects};}
function ownPiecesOnNode(room,teamId,node){return room.teams[teamId].pieces.map((pc,i)=>pc.node===node?i:-1).filter(i=>i>=0);}
function finishCheck(room,t){if(t.pieces.every(pc=>pc.node==='done'||pc.node==='dead')&&t.pieces.some(pc=>pc.node==='done')){room.winner=t.id;room.status='finished';log(room,`🏆 ${teamLabel(t)} 승리! 이동 가능한 말을 모두 골인했습니다!`);return true;}return false;}
function captureIndices(room,byTeam,other,ids,reason){if(!ids.length)return 0;let revived=false;for(const i of ids){const pc=other.pieces[i];if(has(other,'n02')&&!other.once.reflectSaved){other.once.reflectSaved=true;moveBack(pc,3);log(room,`🪞 ${teamLabel(other)} 반사신경! 말 1개가 3칸 후퇴해 살아남았어요.`);}
 else if(has(other,'p09')&&other.once.phoenixRound!==room.round&&!revived){other.once.phoenixRound=room.round;pc.node='P10';pc.route='north';pc.idx=9;revived=true;log(room,`🔥 ${teamLabel(other)} 불사조 부활! 말 하나가 P10으로 귀환`);}
 else if(has(other,'g14')&&other.once.castleRound!==room.round&&!revived){other.once.castleRound=room.round;pc.node='P1';pc.route='outer';pc.idx=0;revived=true;log(room,`♔ ${teamLabel(other)} 캐슬링 발동! 말 하나가 P1에서 살아남음`);}
 else if(has(other,'n08')){pc.node='dead';pc.route='outer';pc.idx=-1;log(room,`📜 ${teamLabel(other)} 파국의 계약! 말 1개 영구 탈락`);}
 else {pc.node=null;pc.route='outer';pc.idx=-1;}
 if(has(other,'n13')&&other.members.length===2&&pc.lastControllerId&&pc.lastControllerId!==room.turn.playerId)other.pendingBonus=Math.min(3,(other.pendingBonus||0)+1);}
 if(other.pieces.every(x=>x.node==='dead')){other.eliminated=true;log(room,`☠️ ${teamLabel(other)} 모든 말 탈락 · 관전 전환`);}
 if(has(other,'s25'))other.pendingBonus=1;byTeam.captures+=ids.length;addThrows(room,1);log(room,`⚔️ ${teamLabel(byTeam)} ${reason}: ${teamLabel(other)} 말 ${ids.length}개 잡기!`);
 if(has(byTeam,'s04')&&!isUsed(room,'hunter')){use(room,'hunter');addThrows(room,1,'사냥꾼');}
 if(has(byTeam,'s22')&&ids.length>=2&&!isUsed(room,'othello')){use(room,'othello');addThrows(room,1,'오셀로 뒤집기');}
 if(has(byTeam,'g09')&&ids.length>=2&&!isUsed(room,'flip')){use(room,'flip');addThrows(room,2,'오셀로 대역전');}
 if(has(byTeam,'p05')&&!isUsed(room,'checkmate')){const wait=byTeam.pieces.find(x=>x.node===null);if(wait){wait.node='P5';wait.route='mo';wait.idx=4;use(room,'checkmate');log(room,'♚ 체크메이트! 대기 말 하나가 P5로 소환');}}
 return ids.length;}
function doCapturesAt(room,byTeam,node,reason){let total=0;for(const id of room.teamOrder){if(id===byTeam.id)continue;const target=room.teams[id],ids=ownPiecesOnNode(room,id,node);if(ids.length)total+=captureIndices(room,byTeam,target,ids,reason);}return total;}
function neighborNode(node){const pt=NODES[node];if(!pt)return [];return Object.entries(NODES).filter(([id,p])=>id!==node&&Math.hypot(p.x-pt.x,p.y-pt.y)<110).map(([id])=>id);}
function enemyNear(room,t,node,mode){if(!NODES[node])return null;const a=NODES[node];const eligible=mode==='line'?Object.entries(NODES).filter(([id,pt])=>id!==node&&(Math.abs(pt.x-a.x)<1||Math.abs(pt.y-a.y)<1)).map(([id])=>id):neighborNode(node);
 for(const n of eligible)for(const id of room.teamOrder)if(id!==t.id&&ownPiecesOnNode(room,id,n).length)return {node:n,id};return null;}
function longestOuterRun(footprints){const set=new Set(footprints);let longest=0,run=0;for(let i=1;i<=20;i++){if(set.has('P'+i)){run++;longest=Math.max(longest,run);}else run=0;}return longest;}
function afterLanding(room,t,node,source,groupSize,allies,roll){const turn=room.turn;
 if(has(t,'s06')&&CORNERS.includes(node)&&!isUsed(room,'corner')){use(room,'corner');addThrows(room,1,'지름길 탐색가');}
 if(has(t,'g05')&&CORNERS.includes(node)&&!isUsed(room,'rook')){use(room,'rook');addThrows(room,1,'체스 룩');}
 if(has(t,'s07')&&node==='X'&&!isUsed(room,'center')){use(room,'center');addThrows(room,1,'별의 축복');}
 if(allies>0&&has(t,'s12')&&!isUsed(room,'twins')){use(room,'twins');addThrows(room,1,'찰떡 궁합');}
 if(has(t,'s23')&&CORNERS.includes(node)&&!t.corners.includes(node)){t.corners.push(node);if(t.corners.length===3&&!t.once.bingo){t.once.bingo=true;addThrows(room,2,'빙고 완성');}}
 const wasMine=room.territory[node]===t.id;
 if((has(t,'s20')||has(t,'g06')||has(t,'p04')||has(t,'p08'))&&node){room.territory[node]=t.id;}
 if(has(t,'p08')&&wasMine&&!isUsed(room,'monopoly')){use(room,'monopoly');addThrows(room,1,'모노폴리 통행료');}
 const owned=Object.values(room.territory).filter(id=>id===t.id).length;
 if(has(t,'g06')&&owned>0&&owned%3===0&&!isUsed(room,'influence')&&!wasMine){use(room,'influence');addThrows(room,1,'바둑 세력 확장');}
 if(/^P\d+$/.test(node)&&!t.footprints.includes(node))t.footprints.push(node);
 const len=longestOuterRun(t.footprints);
 if(len>=3&&has(t,'s19')&&!isUsed(room,'omok3')){use(room,'omok3');addThrows(room,1,'오목 삼목');}
 if(len>=4&&has(t,'g08')&&!isUsed(room,'omok4')){use(room,'omok4');addThrows(room,2,'오목 사목');}
 if(len>=5&&has(t,'p03')&&!t.once.omok5){const standby=t.pieces.find(pc=>pc.node===null);if(standby){standby.node='done';standby.idx=-1;t.once.omok5=true;log(room,'💎 오목 오목 완성! 대기 말 하나가 즉시 골인');}}
 if(node==='X'&&has(t,'p02')&&!isUsed(room,'blackhole')){use(room,'blackhole');let count=0;for(const near of neighborNode('X'))count+=doCapturesAt(room,t,near,'블랙홀');if(count)log(room,`🕳️ 블랙홀로 ${count}개 말 흡수!`);}
 if(node&&has(t,'g07')&&!isUsed(room,'siege')){const target=enemyNear(room,t,node,'near');if(target){use(room,'siege');captureIndices(room,t,room.teams[target.id],ownPiecesOnNode(room,target.id,target.node),'바둑 포위');}}
 if(node&&has(t,'p06')&&!isUsed(room,'storm')){const target=enemyNear(room,t,node,'line');if(target){use(room,'storm');captureIndices(room,t,room.teams[target.id],ownPiecesOnNode(room,target.id,target.node),'장기 포격 진형');}}
}
function move(room,p,index,rollId){const turn=turnFor(room,p,true),t=teamFor(room,p),item=turn.queue.find(x=>x.id===rollId);if(!item)fail('선택한 윷 결과가 없어요.');if(!Number.isInteger(index)||index<0||index>=4)fail('말 번호가 올바르지 않아요.');
 const r=previewMove(room,p,index,rollId);if(!r)fail('이미 골인한 말은 움직일 수 없어요.');
 if(has(t,'n12')&&r.node&&r.node!=='done'&&t.pieces.some((pc,j)=>!r.group.includes(j)&&pc.node===r.node))fail('폭주 중에는 다른 내 말과 업을 수 없어요. 다른 말을 선택해 주세요.');
 turn.queue=turn.queue.filter(x=>x.id!==rollId);
 const source=t.pieces[index],before=source.node;
 for(const effect of r.effects)use(room,effect);
 const blockedTeams=room.teamOrder.filter(id=>id!==t.id&&r.node&&r.node!=='done'&&ownPiecesOnNode(room,id,r.node).length);
 const reflecting=blockedTeams.find(id=>{const other=room.teams[id];return has(other,'n10')&&(other.charges.reflect||0)<2;});
 if(reflecting){const other=room.teams[reflecting];other.charges.reflect=(other.charges.reflect||0)+1;for(const j of r.group)moveBack(t.pieces[j],2);log(room,`🔁 ${teamLabel(other)} 뒤집힌 판! 공격 말이 2칸 후퇴했어요.`);if(turn.throwsRemaining===0&&!turn.queue.length)advance(room);return;}
 const defender=blockedTeams.find(id=>{const team=room.teams[id],limit=has(team,'g13')?2:has(team,'s05')?1:0;if(!limit)return false;if(team.defenseSerial!==room.turnSerial){team.defenseSerial=room.turnSerial;team.defenseCount=0;}if(team.defenseCount>=limit)return false;team.defenseCount++;return true;});
 if(defender){log(room,`🛡️ ${teamLabel(room.teams[defender])} 방어 성공! ${p.name}님의 진입이 막혔어요.`);if(turn.throwsRemaining===0&&!turn.queue.length)advance(room);return;}
 if(r.node&&r.node!=='done'){
 const territoryTeam=room.teams[room.territory[r.node]];
 if(territoryTeam&&territoryTeam.id!==t.id&&has(territoryTeam,'p04')&&territoryTeam.once.trapRound!==room.round){territoryTeam.once.trapRound=room.round;for(const j of r.group){const pc=t.pieces[j];pc.node=null;pc.route='outer';pc.idx=-1;}log(room,`👑 ${teamLabel(territoryTeam)} 바둑의 집 함정! ${teamLabel(t)} 말 ${r.group.length}개가 대기로 돌아갔어요.`);if(turn.throwsRemaining===0&&!turn.queue.length)advance(room);return;}
 }
 if(r.effects.includes('ghost')&&r.ghostAt&&room.powerMarks)delete room.powerMarks[r.ghostAt];
 for(const j of r.group){Object.assign(t.pieces[j],{node:r.node,route:r.route,idx:r.idx,lastControllerId:p.id});}
 if(has(t,'n01')&&!isUsed(room,'ghostPlaced')&&r.node&&r.node!=='done'){
  use(room,'ghostPlaced');room.powerMarks??={};room.powerMarks[r.node]={kind:'ghost',teamId:t.id,round:room.round};log(room,`🐾 ${teamLabel(t)} 유령 발자국 설치 · ${r.node}`);
 }

 if(r.done){log(room,`🏁 ${teamLabel(t)} 말 ${r.group.length}개 골인!`);if(has(t,'s24')&&!isUsed(room,'finish')){use(room,'finish');addThrows(room,1,'귀환의 영광');}}
 else if(r.node===null)log(room,`${p.name}님 말이 대기로 돌아왔어요.`);
 else {const same=t.pieces.filter((pc,j)=>!r.group.includes(j)&&pc.node===r.node).length;
 log(room,`${p.name}님 ${r.steps>0?'+':''}${r.steps}칸 → ${r.node}${r.warped?' (워프!)':''}${same?' · 말 업기':''}`);
 const prevTerritory=room.territory[r.node];let captured=doCapturesAt(room,t,r.node,'착지 공격');
 if(captured&&has(t,'s21')&&prevTerritory===t.id&&!isUsed(room,'badukEat')){use(room,'badukEat');addThrows(room,1,'바둑 따내기');}
 afterLanding(room,t,r.node,before,r.group.length,same,item);
 }
 if(finishCheck(room,t)||room.status==='finished')return;
 if(turn.throwsRemaining<=0&&turn.queue.length===0)advance(room);
}
// All tactical actions are authorized and applied by the server, not by clients.
function activatePower(room,p,id,data={}){
 if(room.status!=='playing')fail('전투 중에만 전술을 사용할 수 있어요.');
 const t=teamFor(room,p);
 if(!t||t.eliminated||!has(t,id))fail('이 증강을 사용할 수 없어요.');
 if(room.turn?.teamId!==t.id)fail('현재 진영 차례에만 전술을 사용할 수 있어요.');
 if(id==='n19'&&t.nextForcedRoll)fail('이미 다음 윷 결과가 지정되어 있어요.');
 const times=t.charges[id]||0;
 const limit={n07:2,n11:1,n14:2,n16:2,n17:1,n18:2,n19:1}[id];
 if(limit&&times>=limit)fail('이 증강의 사용 횟수를 모두 사용했어요.');
 const enemy=room.teams[String(data.teamId||'')];
 const checkEnemy=()=>{if(!enemy||enemy.id===t.id||enemy.eliminated)fail('상대 진영을 골라 주세요.');};
 const checkNode=(node)=>{if(!Object.hasOwn(NODES,node)||node==='P20')fail('유효한 말판 칸을 선택해 주세요.');};
 switch(id){
 case 'n06':{
  if(room.round%3!==0||t.once.dilemmaRound===room.round)fail('양자택일은 3의 배수 라운드마다 한 번만 가능해요.');
  checkEnemy();
  t.once.dilemmaRound=room.round;t.charges[`n06-${room.round}`]=1;
  room.pendingDilemmas??=[];
  room.pendingDilemmas.push({id:crypto.randomUUID(),ownerTeamId:t.id,targetTeamId:enemy.id,expiresAt:Date.now()+20000,round:room.round});
  log(room,`⚖️ ${teamLabel(t)} → ${teamLabel(enemy)} 양자택일! 20초 내 후퇴 또는 추가 던지기 취소 선택`);break;
 }
 case 'n07':{
  const node=String(data.node||'');if(!CORNERS.includes(node))fail('봉쇄할 지름길은 P5·P10·P15 중 하나예요.');
  room.pathSeal={node,teamId:t.id,expiresRound:room.round};
  log(room,`🔒 ${teamLabel(t)} ${node} 지름길 봉쇄 · 이번 라운드`);break;
 }
 case 'n11':room.reverseNextRound=true;log(room,`⏳ ${teamLabel(t)} 운명의 반전! 다음 라운드는 역순 진행`);break;
 case 'n14':{
  const rollId=Number(data.rollId),item=room.turn.queue.find(q=>q.id===rollId);
  if(!item||!['도','걸'].includes(item.name))fail('대기 중인 도 또는 걸 결과를 선택해 주세요.');
  item.name=item.name==='도'?'걸':'도';item.steps=item.name==='도'?1:3;
  log(room,`🎲 ${teamLabel(t)} 윷의 반역! ${item.name} (${item.steps}칸)로 변환`);break;
 }
 case 'n15':{
  const node=String(data.node||'');checkNode(node);
  if(t.once.forbiddenRound===room.round)fail('금지 구역은 라운드당 1번 지정할 수 있어요.');
  t.once.forbiddenRound=room.round;t.charges[`n15-${room.round}`]=1;
  room.powerMarks??={};room.powerMarks[node]={kind:'forbidden',teamId:t.id,round:room.round};
  log(room,`🚫 ${teamLabel(t)} ${node} 금지 구역 · 이번 라운드`);break;
 }
 case 'n16':{
  const from=String(data.from||''),to=String(data.to||'');checkNode(from);checkNode(to);
  if(!from.startsWith('P')||!to.startsWith('P')||from===to)fail('서로 다른 바깥길 두 칸을 선택해 주세요.');
  room.portal={from,to,teamId:t.id,expiresRound:room.round};
  log(room,`🌌 ${teamLabel(t)} 순간이동 문 개방: ${from} → ${to}`);break;
 }
 case 'n17':{
  checkEnemy();const augmentId=String(data.augmentId||'');
  if(!enemy.augments.includes(augmentId)||BY_ID[augmentId]?.tier==='secret'||augmentId==='n17'||!BY_ID[augmentId])fail('복사할 수 있는 상대 일반 증강을 선택해 주세요.');
  if(t.augments.includes(augmentId))fail('이미 보유한 증강은 복사할 필요가 없어요.');
  t.copies??=[];t.copies.push({id:augmentId,expiresRound:room.round+1});
  log(room,`🧬 ${teamLabel(t)} 복사된 재능: ${BY_ID[augmentId].name} · 2라운드`);break;
 }
 case 'n18':{
  checkEnemy();const augmentId=String(data.augmentId||'');
  if(!enemy.augments.includes(augmentId)||BY_ID[augmentId]?.tier==='secret'||augmentId==='n18'||!BY_ID[augmentId])fail('봉인할 수 있는 상대 일반 증강을 선택해 주세요.');
  enemy.seals??=[];enemy.seals.push({id:augmentId,expiresRound:room.round});
  log(room,`⛓️ ${teamLabel(t)} 증강 포식자! ${teamLabel(enemy)}의 ${BY_ID[augmentId].name} 봉인`);break;
 }
 case 'n19':{
  const result=String(data.result||'');if(!['도','개','걸','윷','모'].includes(result))fail('지정할 수 있는 윷 결과가 아니에요.');
  if(room.turn.throwsRemaining<=0)fail('다음 던지기 기회가 없어요.');
  t.nextForcedRoll=result;log(room,`✨ ${teamLabel(t)} 전설의 한 수 준비: 다음 던지기 ${result}`);break;
 }
 default:fail('이 증강은 자동 발동 효과예요.');
 }
 if(limit)t.charges[id]=times+1;
}
function resolveDilemma(room,p,id,choice){
 const arr=room.pendingDilemmas||[];
 const d=arr.find(d=>d.id===id&&d.expiresAt>Date.now());
 if(!d||p.teamId!==d.targetTeamId)fail('선택 가능한 양자택일이 없어요.');
 if(!['back','bonus'].includes(choice))fail('후퇴 또는 추가 던지기 취소를 선택해 주세요.');
 applyDilemma(room,d,choice);
}
function applyDilemma(room,d,choice){
 room.pendingDilemmas=(room.pendingDilemmas||[]).filter(x=>x.id!==d.id);
 const t=room.teams[d.targetTeamId];if(!t||t.eliminated)return;
 if(choice==='back'){
  const candidate=t.pieces.filter(pc=>pc.node!==null&&pc.node!=='done'&&pc.node!=='dead').sort((a,b)=>b.idx-a.idx)[0];
  if(candidate){moveBack(candidate,2);log(room,`⚖️ ${teamLabel(t)} 양자택일: 가장 앞선 말 2칸 후퇴`);}
  else{t.noBonusNext=true;log(room,`⚖️ ${teamLabel(t)} 이동 중인 말이 없어 다음 차례 추가 던지기 취소`);}
 }else {t.noBonusNext=true;log(room,`⚖️ ${teamLabel(t)} 양자택일: 다음 차례 추가 던지기 취소`);}
}
function resolveDilemmas(room,now=Date.now(),force=false){
 let changed=false;for(const d of [...(room.pendingDilemmas||[])]){
  if(force||now>=d.expiresAt){applyDilemma(room,d,'bonus');changed=true;}
 }return changed;
}
function publicState(room,p,online={}){const mine=p.teamId?room.teams[p.teamId]:null;const players=room.players.map((x,i)=>({id:x.id,name:x.name,teamIndex:x.teamIndex,teamId:x.teamId,isHost:x.id===room.hostId,online:!!online[x.id]}));
 const teams=room.teamOrder.map(id=>{const t=room.teams[id];return {id:t.id,name:t.name,color:t.color,members:t.members,pieces:t.pieces,augments:(p.teamId===t.id||!has(t,'n03')||t.hiddenThrough<room.round)?t.augments:t.augments.map(a=>a===t.hiddenAugment?'hidden':a),copiedAugments:(t.copies||[]).filter(e=>e.expiresRound>=room.round),sealedAugments:(t.seals||[]).filter(e=>e.expiresRound>=room.round),charges:t.charges||{},secretHistory:t.secretHistory||[],secretModifier:t.secretModifier||0,eliminated:!!t.eliminated,finished:t.pieces.filter(x=>x.node==='done').length,captures:t.captures,tosses:t.tosses,footprints:t.footprints};});
 const myMoveOptions={};
 if(room.status==='playing'&&room.turn&&mine&&room.turn.teamId===mine.id&&
    (room.turn.playerId===p.id||(room.mode==='team'&&has(mine,'n05')))){
  for(const item of room.turn.queue){
   myMoveOptions[item.id]=mine.pieces.map((pc,index)=>{
    const v=previewMove(room,p,index,item.id);
    if(!v)return null;
    const track=TRACKS[pc.route||'outer']||OUTER;
    const first=pc.node===null?0:pc.idx+1;
    const traversed=v.steps>0?track.slice(first,first+v.steps).filter(Boolean):[];
    if(v.node&&v.node!=='done'&&!traversed.includes(v.node))traversed.push(v.node);
    return {node:v.node,route:v.route,steps:v.steps,source:v.source,group:v.group,path:traversed,done:v.done};
   });
  }
 }
 const result={code:room.code,mode:room.mode,settings:getSettings(room),lastRoll:room.lastRoll||null,moveOptions:myMoveOptions,status:room.status,players,teams,powerMarks:room.powerMarks||{},portal:room.portal||null,pathSeal:room.pathSeal||null,pendingDilemmas:(room.pendingDilemmas||[]).filter(x=>x.expiresAt>Date.now()),round:room.round,me:p.id,hostId:room.hostId,winner:room.winner,serverNow:Date.now(),turn:room.turn,territory:room.territory,rareEvent:room.lastRareEvent||null,rareEventHistory:(room.rareEvents||[]).slice(0,8),secretOutcome:room.lastSecretOutcome||null,secretHistory:(room.secretHistory||[]).slice(0,10),logs:room.logs.slice(0,20),draft:null};
 if(room.draft)result.draft={stage:room.draft.stage,selectedTeams:Object.keys(room.draft.picked),totalTeams:survivingTeams(room).length,expiresAt:room.draft.expiresAt||room.draft.startedAt+getSettings(room).draftSeconds*1000,rerollsLeft:mine?(room.draft.rerollsLeft?.[mine.id]??0):0,offers:mine&&!mine.eliminated&&!room.draft.picked[mine.id]?(room.draft.offers[mine.id]||[]):[],minePicked:mine?(!!room.draft.picked[mine.id]||!!mine.eliminated):false,mineEliminated:!!mine?.eliminated};
 return result;
}
module.exports={TIER_ODDS,AUGMENTS,SECRET_AUGMENTS,ALL_AUGMENTS,BY_ID,SECRET_OFFER_CHANCE,sampleOffer,chooseSecretOutcome,applySecretAugment,survivingTeams,COLORS,TEAM_NAMES,NODES,OUTER,TRACKS,DRAFT_ROUNDS,DEFAULT_SETTINGS,DRAFT_TIME_OPTIONS,REROLL_OPTIONS,NAK_RATE_OPTIONS,TEAM_ONLY_AUGMENTS,RARE_EVENT_CHANCE,RARE_EVENTS,triggerRareEvent,updateSettings,rerollAugments,resolveDraftTimeout,createRoom,addPlayer,auth,chooseTeam,kick,leaveLobby,autoDraft,skipTurn,begin,chooseAugment,roll,move,activatePower,resolveDilemma,resolveDilemmas,publicState,previewMove,computeMove};
