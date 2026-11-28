const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module'),{webcrypto}=require('node:crypto');
const load=p=>stripTypeScriptTypes(fs.readFileSync(p,'utf8')).replace(/^import .*;\r?\n/gm,'').replaceAll('export ','');
const ctx=vm.createContext({Date,Map,Set,console});vm.runInContext(load('supabase/functions/_shared/upbit-local.ts')+';globalThis.normalize=localUpbitPositions;globalThis.save=saveLocalUpbit;',ctx);
const rows=ctx.normalize([{symbol:'KRW',quantity:1000,current_price:1,average_price:1},{symbol:'BTC',quantity:.1,current_price:100000000,average_price:90000000,daily_change_rate:2},{symbol:'OTHER',quantity:2,current_price:null,average_price:null}]);
assert.equal(rows[0].evaluation_amount,10000000);assert.equal(rows[0].profit_loss,1000000);assert.equal(rows[2].evaluation_amount,null);assert.equal(rows[2].profit_loss,null);
for(const bad of [[{symbol:'KRW',quantity:1,current_price:2,average_price:1}],[{symbol:'BTC',quantity:-1}],[{symbol:'BTC',quantity:1},{symbol:'BTC',quantity:1}]])assert.throws(()=>ctx.normalize(bad));
(async()=>{
 let stored;const db={from:table=>{assert.equal(table,'upbit_local_sync_state');const q={select:()=>q,eq:(key,value)=>{assert.equal(key,'user_id');assert.equal(value,'owner');return q},maybeSingle:async()=>({data:null}),upsert:async value=>{stored=value;return{}}};return q;}};
 await ctx.save(db,'owner',{positions:[{symbol:'BTC',quantity:1,current_price:null,average_price:0}],observed_at:new Date().toISOString(),secret_key:'must not be saved'});
 assert.equal(stored.complete,false);assert.equal(stored.user_id,'owner');assert.equal(stored.secret_key,undefined);
 await assert.rejects(ctx.save(db,'owner',{positions:[],observed_at:'2099-01-01T00:00:00Z'}));
 let handle,calls=0;const env={SUPABASE_SERVICE_ROLE_KEY:'fixture',SUPABASE_URL:'https://example.invalid',KIS_OWNER_USER_ID:'owner',TOSS_LOCAL_SYNC_KEY:'sync-fixture'};
 const endpoint=vm.createContext({Date,Map,Set,console,Request,Response,URLSearchParams,TextEncoder,crypto:webcrypto,Deno:{env:{get:k=>env[k]},serve:fn=>handle=fn},createClient:()=>({auth:{getUser:async token=>({data:{user:{id:token,email:token+'@example.invalid'}}})}}),loadUpbitAssets:async(_db,id)=>{calls++;assert.equal(id,'owner');return {configured:true,source:'local_pc',positions:rows,complete:false,synced_at:new Date().toISOString()};}});
 vm.runInContext(load('supabase/functions/upbit-portfolio/index.ts'),endpoint);
 const request=token=>new Request('https://example.invalid',{method:'POST',headers:token?{authorization:'Bearer '+token}:{}});
 assert.equal((await handle(request())).status,401);assert.equal((await handle(request('other'))).status,403);assert.equal(calls,0);
 const good=await handle(request('owner'));assert.equal(good.status,200);assert.equal((await good.json()).total_evaluation,null);assert.equal(calls,1);
 let writes=0;const upload=vm.createContext({Date,Map,Set,console,Request,Response,URLSearchParams,TextEncoder,crypto:webcrypto,Deno:{env:{get:k=>env[k]},serve:fn=>handle=fn},createClient:()=>({}),saveLocalUpbit:async(_db,id)=>{assert.equal(id,'owner');writes++;return {positions:[],synced_at:new Date().toISOString(),complete:true,warnings:[]};},captureAssetHistory:async()=>[]});
 vm.runInContext(load('supabase/functions/kis-portfolio/index.ts'),upload);
 const post=key=>new Request('https://example.invalid',{method:'POST',headers:{'content-type':'application/json',...(key?{'x-upbit-local-sync-key':key}:{})},body:JSON.stringify({action:'upload_upbit_positions',user_id:'other',positions:[]})});
 assert.equal((await handle(post())).status,403);assert.equal(writes,0);assert.equal((await handle(post('wrong'))).status,403);
 assert.equal((await handle(post('sync-fixture'))).status,200);assert.equal(writes,1);
 // A stock snapshot written during an Upbit update must survive an optimistic retry.
 let updateCount=0,latest={snapshot_date:new Date(Date.now()+9*3600000).toISOString().slice(0,10),captured_at:'2026-11-28T00:00:00Z',positions:[{broker:'toss',market:'us',symbol:'AAPL',evaluation_amount:500}],complete:true,warnings:[]};
 let saved;const raceDb={from:()=>{let mode='read';const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,update:s=>{mode='write';saved=s;return q},maybeSingle:async()=>{
  if(mode==='read')return{data:latest};
  updateCount++;if(updateCount===1){latest={...latest,captured_at:'2026-11-28T00:01:00Z',positions:[{broker:'toss',market:'us',symbol:'AAPL',evaluation_amount:700}]};return{data:null};}return{data:{snapshot_date:latest.snapshot_date}};
 },then:resolve=>resolve({data:[saved]})};return q;}};
 const capture=vm.createContext({Date,Map,Set,console,AbortSignal,Deno:{env:{get:()=>''}},loadUpbitAssets:async()=>({configured:true,positions:[{broker:'upbit',market:'coin',symbol:'KRW',evaluation_amount:1000}]}),fetch:async()=>({ok:true,json:async()=>({base:'USD',quote:'KRW',rate:1400,date:latest.snapshot_date})})});
 vm.runInContext(load('supabase/functions/_shared/asset-history.ts')+';globalThis.capture=captureAssetHistory;',capture);
 await capture.capture(raceDb,'owner',[],{},[],{preserveStocks:true});assert.equal(updateCount,2);assert.equal(saved.totals.us,700);assert.equal(saved.totals.coin,1000);
 console.log('Upbit: owner-only reads, local-key upload authorization, null valuations, strict records, private key exclusion, and concurrent stock/coin merge passed');
})().catch(e=>{console.error(e);process.exitCode=1});
