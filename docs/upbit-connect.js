(() => {
  'use strict';
  async function downloadSetup(){
    const response=await fetch('data/upbit-sync-package.json?v=20261128-1',{cache:'no-store'});
    if(!response.ok)throw new Error('설치 파일을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
    const data=await response.json();
    if(data.encoding!=='base64'||typeof data.content!=='string'||data.content.length>2000000)throw new Error('설치 파일 형식이 올바르지 않습니다.');
    const bytes=Uint8Array.from(atob(data.content),char=>char.charCodeAt(0));
    const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
    if(hash!==data.sha256)throw new Error('설치 파일 검증에 실패했습니다. 다시 다운로드해 주세요.');
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/zip'})),link=document.createElement('a');
    link.href=url;link.download='upbit-browser-sync.zip';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-upbit-install]');if(!button)return;
    const scope=button.closest('[data-upbit-install-scope]')||document,status=scope.querySelector('[data-upbit-install-status]');
    button.disabled=true;
    try{await downloadSetup();if(status)status.textContent='압축을 푼 뒤 install-upbit-sync.cmd를 실행하세요. API 키는 프로그램에 입력합니다.';}
    catch(error){if(status)status.textContent=error.message;}
    finally{button.disabled=false;}
  });
  window.UpbitConnect={downloadSetup};
})();
