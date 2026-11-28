const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {parseHTML}=require('linkedom'),{webcrypto}=require('node:crypto');
(async()=>{
 const source=fs.readFileSync('docs/auth.js','utf8'),start=source.indexOf('  async function syncCryptoHoldings('),end=source.indexOf('  async function refreshUpbitLocal',start);
 let resolve,dispatches=0;
 const context=vm.createContext({user:{id:'owner'},client:{functions:{invoke:()=>new Promise(r=>resolve=r)}},document:{querySelector:()=>true},sessionStorage:{getItem:()=>null,setItem:()=>{throw Error('Must not save after user change')}},upbitCacheKey:()=> 'fixture',dispatchUpbitPortfolio:()=>dispatches++,setUpbitStatus:()=>{},withTimeout:x=>x,upbitPortfolioSync:null,upbitPortfolio:null,Date});
 vm.runInContext(source.slice(start,end)+';globalThis.sync=syncCryptoHoldings;',context);
 const pending=context.sync({force:true});context.user={id:'other'};resolve({data:{positions:[{symbol:'PRIVATE'}],synced_at:new Date().toISOString()}});
 await assert.rejects(pending,/계정이 변경/);assert.equal(dispatches,0);assert.equal(context.upbitPortfolio,null);
 const {window}=parseHTML('<html><body><div data-upbit-install-scope><button data-upbit-install>설치</button><p data-upbit-install-status></p></div></body></html>');
 const data=JSON.parse(fs.readFileSync('docs/data/upbit-sync-package.json','utf8'));let blob;
 const packageContext=vm.createContext({window,document:window.document,Uint8Array,atob,crypto:webcrypto,Blob,URL:{createObjectURL:b=>{blob=b;return 'blob:fixture'},revokeObjectURL:()=>{}},setTimeout:()=>0,fetch:async()=>({ok:true,json:async()=>data})});
 vm.runInContext(fs.readFileSync('docs/upbit-connect.js','utf8'),packageContext);await window.UpbitConnect.downloadSetup();
 assert.deepEqual(Buffer.from(await blob.arrayBuffer()),fs.readFileSync('docs/downloads/upbit-browser-sync.zip'));
 console.log('Upbit UI: cross-account response discarded; installer checksum and download bytes verified');
})().catch(e=>{console.error(e);process.exitCode=1});
