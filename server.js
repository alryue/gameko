'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const G=require('./game');
const PORT=Number(process.env.PORT)||3210;
let ACTIVE_PORT=PORT;
const MAX_PORT=process.env.PORT?PORT:PORT+9;
const HOST=process.env.HOST||'0.0.0.0';
const DATA_PATH=path.join(__dirname,'rooms.json');
const ROOM_ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
let rooms=new Map();
try{if(fs.existsSync(DATA_PATH)){const previous=JSON.parse(fs.readFileSync(DATA_PATH,'utf8'));for(const room of previous)if(room.code&&room.players)rooms.set(room.code,room);console.log(`[복구] ${rooms.size}개 방 로드`);}}catch(err){console.warn('방 저장 파일을 읽지 못했습니다:',err.message);}
const connected=new Map(); // roomCode -> playerId -> Set(response)
function onlineFor(room){const map=connected.get(room.code)||new Map(),res={};for(const p of room.players)res[p.id]=(map.get(p.id)?.size||0)>0;return res;}
function persist(){const tmp=DATA_PATH+'.tmp';try{fs.writeFileSync(tmp,JSON.stringify([...rooms.values()]));fs.renameSync(tmp,DATA_PATH);}catch(e){console.error('저장 실패:',e);}}
function send(res,status,payload){if(res.writableEnded)return;res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(payload));}
function getRoom(code){const room=rooms.get(String(code||'').trim().toUpperCase());if(!room){const err=new Error('해당 방을 찾을 수 없어요. 방 코드를 확인해 주세요.');err.status=404;throw err;}room.lastActive=Date.now();return room;}
function syncDraftTimer(room){if(G.resolveDraftTimeout(room)){persist();broadcast(room);}}
function newCode(){for(let i=0;i<50;i++){let code='';for(let j=0;j<6;j++)code+=ROOM_ALPHABET[crypto.randomInt(ROOM_ALPHABET.length)];if(!rooms.has(code))return code;}throw Error('방 코드 발급에 실패했어요.');}
function sendState(res,room,player){res.write('event: state\n');res.write('data: '+JSON.stringify(G.publicState(room,player,onlineFor(room)))+'\n\n');}
function broadcast(room){const map=connected.get(room.code);if(!map)return;for(const [id,set] of map){const player=room.players.find(p=>p.id===id);if(!player){for(const res of set)res.end();map.delete(id);continue;}for(const res of set){try{sendState(res,room,player);}catch(e){set.delete(res);}}}}
function subscribe(req,res,url){const room=getRoom(url.searchParams.get('room'));syncDraftTimer(room);const p=G.auth(room,url.searchParams.get('token'));res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});res.write(': connected\n\n');
 if(!connected.has(room.code))connected.set(room.code,new Map());const map=connected.get(room.code);if(!map.has(p.id))map.set(p.id,new Set());map.get(p.id).add(res);broadcast(room);
 const interval=setInterval(()=>{if(!res.writableEnded)res.write(': heartbeat\n\n');},18000);
 res.on('close',()=>{clearInterval(interval);map.get(p.id)?.delete(res);if(!map.get(p.id)?.size)map.delete(p.id);broadcast(room);});
}
function readJson(req){return new Promise((resolve,reject)=>{let text='';req.on('data',chunk=>{text+=chunk;if(text.length>12000){reject(Object.assign(new Error('요청 내용이 너무 길어요.'),{status:413}));req.destroy();}});req.on('end',()=>{try{resolve(JSON.parse(text||'{}'));}catch(e){reject(Object.assign(new Error('JSON 형식이 올바르지 않아요.'),{status:400}));}});req.on('error',reject);});}
function serveFile(res,filename,mime){const fp=path.join(__dirname,'public',filename);fs.readFile(fp,(err,buf)=>{if(err){send(res,404,{error:'파일을 찾지 못했습니다.'});return;}res.writeHead(200,{'Content-Type':mime,'Content-Length':buf.length,'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",'Cache-Control':'no-cache'});res.end(buf);});}
const server=http.createServer(async(req,res)=>{
 try{
 const url=new URL(req.url,`http://${req.headers.host||'localhost'}`);const route=url.pathname;
 if(req.method==='GET'&&route==='/')return serveFile(res,'index.html','text/html; charset=utf-8');
 if(req.method==='GET'&&route==='/effects.js')return serveFile(res,'effects.js','application/javascript; charset=utf-8');
 if(req.method==='GET'&&route==='/pawns-v042.css')return serveFile(res,'pawns-v042.css','text/css; charset=utf-8');
 if(req.method==='GET'&&route==='/pawns-v043.css')return serveFile(res,'pawns-v043.css','text/css; charset=utf-8');
 if(req.method==='GET'&&/^\/assets\/zodiac\/zodiac_(?:0[1-9]|1[0-2])_[a-z]+\.webp$/.test(route))return serveFile(res,route.slice(1),'image/webp');
 if(req.method==='GET'&&route==='/effects.css')return serveFile(res,'effects.css','text/css; charset=utf-8');
 if(req.method==='GET'&&route==='/app.css')return serveFile(res,'app.css','text/css; charset=utf-8');
 if(req.method==='GET'&&route==='/theme.css')return serveFile(res,'theme.css','text/css; charset=utf-8');
 if(req.method==='GET'&&route==='/polish.css')return serveFile(res,'polish.css','text/css; charset=utf-8');
 if(req.method==='GET'&&route==='/app.js')return serveFile(res,'app.js','application/javascript; charset=utf-8');
 if(req.method==='GET'&&/^\/assets\/[a-z0-9-]+\.webp$/.test(route))return serveFile(res,route.slice(1),'image/webp');
 if(req.method==='GET'&&/^\/assets\/augments\/augment_(?:[sgpxn]\d{2}|secret_locked)\.webp$/.test(route))return serveFile(res,route.slice(1),'image/webp');
 if(req.method==='GET'&&route==='/api/augments')return send(res,200,{augments:G.ALL_AUGMENTS});
 if(req.method==='GET'&&route==='/api/health')return send(res,200,{ok:true,rooms:rooms.size,version:'0.4.3'});
 if(req.method==='GET'&&route==='/api/state'){const room=getRoom(url.searchParams.get('room'));syncDraftTimer(room);const player=G.auth(room,url.searchParams.get('token'));return send(res,200,{state:G.publicState(room,player,onlineFor(room))});}
 if(req.method==='GET'&&route==='/api/events')return subscribe(req,res,url);
 if(req.method==='POST'&&route==='/api/create'){
  const body=await readJson(req);let code=String(body.code||'').trim().toUpperCase();if(code&&!/^[A-Z0-9]{4,6}$/.test(code))return send(res,400,{error:'방 코드는 영문 대문자·숫자 4~6자로 적어 주세요.'});if(!code)code=newCode();if(rooms.has(code))return send(res,409,{error:'이미 사용 중인 방 코드예요. 다른 코드를 골라 주세요.'});const room=G.createRoom(code,body.mode,body.name);rooms.set(code,room);persist();return send(res,200,{code,token:room.players[0].token});}
 if(req.method==='POST'&&route==='/api/join'){
  const body=await readJson(req),room=getRoom(body.code);const existing=room.players.find(p=>p.token===body.token);const player=existing||G.addPlayer(room,body.name);persist();broadcast(room);return send(res,200,{code:room.code,token:player.token});}
 if(req.method==='POST'&&route==='/api/action'){
  const body=await readJson(req),room=getRoom(body.code),p=G.auth(room,body.token);syncDraftTimer(room);const info=body.payload||{};
  switch(body.type){case 'team':G.chooseTeam(room,p,Number(info.index));break;case 'kick':G.kick(room,p,String(info.id));break;case 'leave':G.leaveLobby(room,p);if(!room.players.length)rooms.delete(room.code);break;case 'autoDraft':G.autoDraft(room,p,onlineFor(room));break;case 'skip':G.skipTurn(room,p,onlineFor(room));break;case 'settings':G.updateSettings(room,p,info);break;case 'start':G.begin(room,p);break;case 'reroll':G.rerollAugments(room,p);break;case 'augment':G.chooseAugment(room,p,String(info.id));break;case 'roll':G.roll(room,p);break;case 'move':G.move(room,p,Number(info.index),Number(info.rollId));break;case 'power':G.activatePower(room,p,String(info.id),info);break;case 'dilemma':G.resolveDilemma(room,p,String(info.id),String(info.choice));break;default:G.fail?.('알 수 없는 행동입니다.');throw Object.assign(new Error('알 수 없는 행동이에요.'),{status:400});}
  persist();broadcast(room);return send(res,200,{ok:true});}
 if(req.method==='GET'&&route==='/favicon.ico')return res.writeHead(204).end();
 send(res,404,{error:'존재하지 않는 경로예요.'});
 }catch(e){if(!res.headersSent)send(res,e.status||400,{error:e.message||'처리 중 오류가 발생했어요.'});else {try{res.end();}catch(_){}}}
});
server.on('error',err=>{
 if(err.code==='EADDRINUSE' && ACTIVE_PORT<MAX_PORT){
  console.log(`[안내] ${ACTIVE_PORT}번 포트가 이미 사용 중입니다. ${ACTIVE_PORT+1}번 포트로 재시도합니다.`);
  ACTIVE_PORT++;
  setTimeout(()=>server.listen(ACTIVE_PORT,HOST),150);
  return;
 }
 if(err.code==='EADDRINUSE')console.error(`[오류] ${ACTIVE_PORT}번 포트를 다른 프로그램이 사용 중입니다. 사용 중인 서버를 종료하거나 포트를 변경해 주세요.`);
 else if(err.code==='EACCES')console.error(`[오류] 포트 ${ACTIVE_PORT}를 열 권한이 없습니다.`);
 else console.error('[오류] 서버를 시작하지 못했습니다:',err.message);
 process.exit(1);
});
server.on('listening',()=>{
 const port=server.address().port;
 console.log(`\n🎲 증강 윷놀이 v0.4.3 실행 성공!\n  내 컴퓨터: http://localhost:${port}\n  같은 Wi-Fi: http://PC-IP:${port}\n  종료: Ctrl+C\n`);
 if(process.platform==='win32' && process.env.YUT_OPEN_BROWSER==='1'){
  try{
   const {spawn}=require('node:child_process');
   const child=spawn('cmd.exe',['/d','/s','/c',`start "" "http://localhost:${port}"`],{detached:true,windowsHide:true,stdio:'ignore'});
   child.on('error',()=>console.log('브라우저 자동 실행 실패: 화면에 표시된 주소를 직접 열어 주세요.'));
   child.unref();
  }catch(_){console.log('브라우저를 직접 열고 위의 주소로 접속해 주세요.');}
 }
});
server.listen(ACTIVE_PORT,HOST);
// 서버가 자체적으로 종료 시간을 관리하므로, 모든 클라이언트가 접속을 끊어도 자동 선택이 진행됩니다.
const draftTimer=setInterval(()=>{for(const room of rooms.values()){if(room.status==='draft')syncDraftTimer(room);else if(room.status==='playing'&&G.resolveDilemmas(room)){persist();broadcast(room);}}},250);
draftTimer.unref();
process.on('SIGINT',()=>{persist();server.close(()=>process.exit(0));});
