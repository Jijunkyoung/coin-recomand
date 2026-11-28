$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Upbit-Api.ps1')
$installDir=Join-Path $env:LOCALAPPDATA 'CoinRecomand'
$configPath=Join-Path $installDir 'upbit-sync-config.json'
try {
    if(-not(Test-Path $configPath)){throw 'install-upbit-sync.cmd로 먼저 연결해 주세요.'}
    $config=Get-Content $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $ip=([string](Invoke-RestMethod -Uri 'https://checkip.amazonaws.com' -TimeoutSec 15)).Trim()
    if($ip -ne $config.RegisteredIp){Write-Host "현재 공인 IP: $ip";throw 'PC 공인 IP가 바뀌었습니다. 업비트 허용 IP를 수정한 뒤 설치 프로그램을 다시 실행해 주세요.'}
    $access=(New-Object Net.NetworkCredential('',(ConvertTo-SecureString $config.AccessKey))).Password
    $secret=(New-Object Net.NetworkCredential('',(ConvertTo-SecureString $config.SecretKey))).Password
    $syncKey=(New-Object Net.NetworkCredential('',(ConvertTo-SecureString $config.SyncKey))).Password
    Write-Host '업비트 보유자산과 시세를 조회합니다.'
    $positions=Get-UpbitPositions $access $secret
    $payload=@{action='upload_upbit_positions';positions=@($positions);observed_at=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json -Depth 6 -Compress
    $result=Invoke-RestMethod -Uri 'https://pgtxtnggjqaysjhtdepz.supabase.co/functions/v1/kis-portfolio' -Method Post -ContentType 'application/json; charset=utf-8' -Headers @{'x-upbit-local-sync-key'=$syncKey} -Body ([Text.Encoding]::UTF8.GetBytes($payload)) -TimeoutSec 60
    if(-not $result.ok){throw '업비트 동기화가 완료되지 않았습니다.'}
    Write-Host ("동기화 완료: {0}개 자산. 대시보드를 새로고침해 주세요." -f $result.positions_count) -ForegroundColor Green
    if($result.complete -eq $false){Write-Host '일부 종목은 환산 시세가 없어 평가금액이 미확정입니다.' -ForegroundColor Yellow}
    if($result.history_warning){Write-Host ("보유현황은 저장됐지만 자산기록 확인이 필요합니다: "+$result.history_warning) -ForegroundColor Yellow}
} catch {Write-Host ("업비트 동기화 실패: "+$_.Exception.Message) -ForegroundColor Red;exit 1}
finally {$access=$null;$secret=$null;$syncKey=$null}
