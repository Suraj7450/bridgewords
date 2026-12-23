const MODEL='openai/text-embedding-3-small';
const GEN='https://gen.pollinations.ai', ENTER='https://enter.pollinations.ai';
const STORE='bridgewords.v1';
const $=id=>document.getElementById(id);
// Practice data is deliberately authored, not a claim about any embedding model.
const rounds=[
 {a:'Ocean',b:'Music',options:{wave:[.89,.57],rhythm:[.62,.87],tide:[.88,.18],guitar:[.10,.93]}},
 {a:'Garden',b:'Architecture',options:{greenhouse:[.84,.85],courtyard:[.63,.82],rose:[.92,.10],brick:[.23,.91]}},
 {a:'Night',b:'Technology',options:{satellite:[.72,.83],neon:[.76,.62],moon:[.96,.12],keyboard:[.13,.90]}},
 {a:'Travel',b:'Memory',options:{postcard:[.78,.83],journal:[.54,.88],passport:[.92,.16],nostalgia:[.26,.94]}},
 {a:'Fire',b:'Painting',options:{sunset:[.73,.79],pigment:[.47,.86],flame:[.99,.14],canvas:[.09,.96]}}
];
let mode='practice', round=0, chosen='', history=[], gameOver=false, controller=null;
let token=null, expiry=0, authPending=false;
function message(text='',error=false){$('notice').textContent=text;$('notice').classList.toggle('error',error);}
function connection(){return Boolean(token&&expiry>Date.now());}
function readAuth(){try{const k=JSON.parse(sessionStorage.getItem(STORE+'.token')||'null');if(k?.key?.startsWith('sk_')&&Number.isFinite(k.expiry)&&k.expiry>Date.now()){token=k.key;expiry=k.expiry;}else sessionStorage.removeItem(STORE+'.token');}catch{}}
function disconnect(){token=null;expiry=0;try{sessionStorage.removeItem(STORE+'.token');}catch{}renderAuth();}
function renderAuth(){$('conn').textContent=connection()?'Connected':'Not connected';$('conn').classList.toggle('ok',connection());$('connect').textContent=authPending?'Connecting…':connection()?'Disconnect':'Connect Pollinations';$('connect').disabled=authPending||Boolean(controller);}
const b64url=x=>btoa(String.fromCharCode(...new Uint8Array(x))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const random=()=>b64url(crypto.getRandomValues(new Uint8Array(32)));
const redirectUrl=()=>location.origin+location.pathname;
async function connect(){
 if(authPending||controller)return;
 if(location.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(location.hostname)){message('Open BridgeWords on HTTPS before connecting.',true);return;}
 authPending=true;renderAuth();message('On the consent page, select Quest balance only and keep the single model restriction.');
 try{
  const verifier=random(),state=random(),redirect=redirectUrl();
  const challenge=b64url(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
  sessionStorage.setItem(STORE+'.oauth',JSON.stringify({verifier,state,redirect,at:Date.now()}));
  const params=new URLSearchParams({response_type:'code',redirect_uri:redirect,state,code_challenge:challenge,code_challenge_method:'S256',models:MODEL,budget:'1',expiry:'7'});
  location.assign(ENTER+'/authorize?'+params);
 }catch{message('Unable to start sign-in. Check browser session storage.',true);authPending=false;renderAuth();}
}
async function callback(){
 const params=new URLSearchParams(location.search);
 if(!params.has('code')&&!params.has('error'))return;
 let pending=null;
 try{pending=JSON.parse(sessionStorage.getItem(STORE+'.oauth')||'null');sessionStorage.removeItem(STORE+'.oauth');}catch{}
 window.history.replaceState(null,'',redirectUrl());
 if(!pending||typeof pending.verifier!=='string'||typeof pending.state!=='string'||pending.redirect!==redirectUrl()||Date.now()-pending.at>600_000||params.get('state')!==pending.state){message('Sign-in state did not match or expired. Connect again.',true);return;}
 if(params.has('error')){message('Sign-in cancelled. No embedding request sent.');return;}
 authPending=true;renderAuth();
 try{
  const res=await fetch(ENTER+'/api/oauth/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code:params.get('code'),redirect_uri:pending.redirect,code_verifier:pending.verifier}),signal:AbortSignal.timeout(25_000)});
  if(!res.ok)throw new Error('token');
  const k=await res.json();
  if(typeof k.access_token!=='string'||!k.access_token.startsWith('sk_')||!Number.isFinite(k.expires_in)||k.expires_in<=0)throw new Error('token');
  token=k.access_token;expiry=Date.now()+k.expires_in*1000;
  try{sessionStorage.setItem(STORE+'.token',JSON.stringify({key:token,expiry}));}catch{}
  reset('live');message('Connected. Submit a word to play a live round. Use Quest balance only.');
 }catch{disconnect();message('Sign-in did not complete. Connect again.',true);}
 finally{authPending=false;renderAuth();}
}
const activeRound=()=>rounds[round];
const attempts=()=>history[round]||[];
const norm=x=>x.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en');
const clamp=x=>Math.max(-1,Math.min(1,x));
function cosine(a,b){
 if(!Array.isArray(a)||!Array.isArray(b)||a.length<2||a.length!==b.length||a.length>8192)throw new Error('The model returned mismatched vectors.');
 let dot=0,aa=0,bb=0;
 for(let i=0;i<a.length;i++){
  if(!Number.isFinite(a[i])||!Number.isFinite(b[i]))throw new Error('The model returned an invalid vector.');
  dot+=a[i]*b[i];aa+=a[i]*a[i];bb+=b[i]*b[i];
 }
 const denom=Math.sqrt(aa)*Math.sqrt(bb);
 if(!Number.isFinite(denom)||denom===0||!Number.isFinite(dot))throw new Error('The model returned an invalid vector.');
 return clamp(dot/denom);
}
function strength(a,b){const x=Math.max(0,a),y=Math.max(0,b);return x+y===0?0:Math.round(100*(2*x*y)/(x+y));}
function best(log){return log.length?Math.max(...log.map(x=>x.score)):0;}
function total(){return history.reduce((sum,log)=>sum+best(log),0);}
function renderResult(row){
 $('result').hidden=!row;
 if(!row){$('bridge-display').textContent='?';return;}
 $('bridge-display').textContent=row.word;
 $('score').textContent=row.score;
 $('score-label').textContent=row.score>=75?'A strong bridge!':row.score>=50?'A promising connection.':row.score>=25?'One side needs more support.':'Try a different connection.';
 $('meter-a-label').textContent=activeRound().a;$('meter-b-label').textContent=activeRound().b;
 $('meter-a').textContent=row.a.toFixed(2);$('meter-b').textContent=row.b.toFixed(2);
 $('bar-a').style.width=Math.max(0,row.a)*100+'%';$('bar-b').style.width=Math.max(0,row.b)*100+'%';
 $('score-explain').textContent=mode==='practice'?'Authored sample affinities (not provider results) · harmonic mean score.':'Actual embedding cosine similarities (−1 to 1) · positive harmonic mean score.';
}
function render(){
 const r=activeRound(),used=attempts(),busy=Boolean(controller),left=2-used.length;
 $('game-title').replaceChildren(document.createTextNode(gameOver?'Crossing complete':'Round '));
 if(!gameOver){const x=document.createElement('span');x.id='round-num';x.textContent=round+1;$('game-title').append(x,' of 5');}
 $('anchor-a').textContent=r.a;$('anchor-b').textContent=r.b;
 $('progress').replaceChildren(...rounds.map((_,i)=>{const node=document.createElement('span');node.className=i===round&&!gameOver?'active':i<round||gameOver?'done':'';return node;}));
 $('progress').setAttribute('aria-label',gameOver?'Five rounds completed':'Round '+(round+1)+' of five');
 $('mode-label').textContent=mode==='practice'?'Practice · authored scores':'Live · Quest-eligible';$('mode-label').classList.toggle('live',mode==='live');
 $('attempt-label').textContent=gameOver?'Game complete':left===2?'Two attempts left':left===1?'One attempt left':'No attempts left';
 $('practice').setAttribute('aria-pressed',String(mode==='practice'));$('live').setAttribute('aria-pressed',String(mode==='live'));
 $('practice').disabled=busy;$('live').disabled=busy;
 $('choices').hidden=mode!=='practice'||gameOver;
 $('live-input').hidden=mode!=='live'||gameOver;
 $('guess').disabled=mode!=='live'||busy||left<1||gameOver;
 $('game-help').textContent=gameOver?'You finished all five rounds. Play again to improve your score.':mode==='practice'?'Pick from these practice words. Scores are authored, not model output; no API is called.':'Enter one word or short phrase. One batched request per submitted guess. Choose Quest balance only when connecting.';
 $('choices').replaceChildren(...Object.keys(r.options).map(word=>{const btn=document.createElement('button');btn.type='button';btn.textContent=word;const isUsed=used.some(x=>norm(x.word)===word);btn.className=isUsed?'used':chosen===word?'chosen':'';btn.setAttribute('aria-pressed',String(chosen===word));btn.disabled=busy||isUsed||left<1||gameOver;btn.addEventListener('click',()=>{chosen=word;render();document.querySelector('.choices button.chosen')?.focus();});return btn;}));
 $('guess-form').setAttribute('aria-busy',String(busy));
 $('submit').disabled=busy||left<1||gameOver;
 $('submit').replaceChildren(document.createTextNode(busy?'Testing…':'Test my bridge '));
 if(!busy){const arrow=document.createElement('span');arrow.setAttribute('aria-hidden','true');arrow.textContent='→';$('submit').append(arrow);}
 $('stop').hidden=!busy;
 $('next').disabled=busy||(!used.length&&!gameOver);
 $('next').textContent=gameOver?'Play again':round===rounds.length-1?'Finish game →':'Next round →';
 $('total').textContent=String(total());
 renderResult(used[used.length-1]);renderAuth();
}
function reset(nextMode){mode=nextMode;round=0;chosen='';history=rounds.map(()=>[]);gameOver=false;$('guess').value='';render();}
function advance(){
 if(controller)return;
 if(gameOver){reset(mode);message('New game started.');return;}
 if(!attempts().length)return;
 if(round===rounds.length-1){gameOver=true;render();message('Final score: '+total()+' / 500. Nice crossing!');return;}
 round++;chosen='';$('guess').value='';render();message();if(mode==='live')$('guess').focus();
}
function errorText(status){
 if(status===401){disconnect();return 'Your Pollinations connection expired or was revoked. Reconnect to try again.';}
 if(status===402||status===403)return 'Your Quest balance or key authorization cannot use this model. Check your Pollinations dashboard.';
 if(status===429)return 'Pollinations is rate-limited. Wait before trying again.';
 return 'Pollinations returned HTTP '+status+'. No score was recorded.';
}
async function verifyModel(signal){
 const res=await fetch(GEN+'/v1/models',{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(20_000)])});
 if(!res.ok)throw new Error('The current model catalog is unavailable. No embedding request sent.');
 const data=await res.json();
 const entry=Array.isArray(data?.data)&&data.data.find(x=>x?.id===MODEL);
 if(!entry||entry.paid_only!==false||entry.category!=='embedding'||!Array.isArray(entry.supported_endpoints)||!entry.supported_endpoints.includes('/v1/embeddings')||!Array.isArray(entry.input_modalities)||!entry.input_modalities.includes('text')||!Array.isArray(entry.output_modalities)||!entry.output_modalities.includes('embedding')||entry.health?.listed===false)throw new Error('The model is no longer verified Quest-eligible for text embeddings. No embedding request sent.');
}
async function embed(words,signal){
 const res=await fetch(GEN+'/v1/embeddings',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({model:MODEL,input:words,encoding_format:'float'}),signal:AbortSignal.any([signal,AbortSignal.timeout(35_000)])});
 if(!res.ok)throw new Error(errorText(res.status));
 const envelope=await res.json();
 if(!Array.isArray(envelope?.data)||envelope.data.length!==3)throw new Error('The model did not return three embeddings.');
 const rows=new Array(3);
 for(const item of envelope.data){
  if(!item||!Number.isInteger(item.index)||item.index<0||item.index>2||rows[item.index]!==undefined||!Array.isArray(item.embedding))throw new Error('The model returned invalid embedding indices or data.');
  rows[item.index]=item.embedding;
 }
 return [cosine(rows[0],rows[1]),cosine(rows[2],rows[1])];
}
function record(word,a,b){
 attempts().push({word,a,b,score:strength(a,b)});chosen='';$('guess').value='';render();message('Score recorded. '+(attempts().length<2?'Try another bridge or advance.':'Advance to continue.'));
}
async function submit(){
 if(controller||gameOver||attempts().length>=2)return;
 const r=activeRound(),word=mode==='practice'?chosen:$('guess').value.trim().replace(/\s+/g,' ');
 if(!word||word.length>40||!/[\p{L}\p{N}]/u.test(word)){message(mode==='practice'?'Choose a practice word first.':'Enter a word or short phrase (40 characters max).',true);return;}
 if([r.a,r.b,...attempts().map(x=>x.word)].some(x=>norm(x)===norm(word))){message('Choose a different bridge word, not an anchor or previous answer.',true);return;}
 if(mode==='practice'){
  if(!Object.hasOwn(r.options,word)){message('Choose a practice word.');return;}
  record(word,...r.options[word]);return;
 }
 if(!connection()){disconnect();message('Connect Pollinations first. Select Quest balance only on the consent page. No request was sent.',true);$('connect').focus();return;}
 controller=new AbortController();const signal=controller.signal;
 render();message('Checking Quest eligibility…');
 let postStarted=false;
 try{
  await verifyModel(signal);
  if(signal.aborted)return;
  message('Testing your bridge with one batched embedding request…');postStarted=true;
  const [a,b]=await embed([r.a,word,r.b],signal);
  if(!signal.aborted)record(word,a,b);
 }catch(err){
  if(signal.aborted)message('Stopped. Any embedding request already received may use credit; no score recorded.');
  else if(err?.name==='TimeoutError')message(postStarted?'Embedding request timed out. It may have used credit; no score recorded.':'Catalog check timed out. No embedding request sent.',true);
  else if(err instanceof SyntaxError||err instanceof TypeError)message(postStarted?'Could not read the embedding response. No score recorded; the request may have used credit.':'Could not verify model eligibility. No embedding request sent.',true);
  else message((err instanceof Error?err.message:'Something went wrong.')+(postStarted?' You can try again manually.':''),true);
 }finally{if(signal.aborted)message('Stopped. Any request already received may use credit. No score recorded.');controller=null;render();}
}
reset('practice');readAuth();renderAuth();callback();
$('practice').addEventListener('click',()=>{if(mode!=='practice'){reset('practice');message('Practice game started. No credits used.');}});
$('live').addEventListener('click',()=>{if(mode!=='live'){reset('live');message(connection()?'Live game started. Each guess uses your authorized balance.':'Connect Pollinations to play. Select Quest balance only on its consent page.');}});
$('connect').addEventListener('click',()=>{if(connection()){disconnect();message('Disconnected from this tab. Revoke the key in Pollinations to end access elsewhere.');}else connect();});
$('guess-form').addEventListener('submit',e=>{e.preventDefault();submit();});
$('stop').addEventListener('click',()=>controller?.abort());
$('next').addEventListener('click',advance);
