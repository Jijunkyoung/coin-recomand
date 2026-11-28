$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Upbit-Api.ps1')
$installDir=Join-Path $env:LOCALAPPDATA 'CoinRecomand'
$configPath=Join-Path $installDir 'upbit-sync-config.json'
try {
    Write-Host '업비트 조회 전용 PC 연동 설치' -ForegroundColor Cyan
    $tossPath=Join-Path $installDir 'toss-sync-config.json'
    if(-not(Test-Path $tossPath)){throw '기존 토스 PC 동기화가 설치된 Windows 계정에서 실행해 주세요.'}
    $toss=Get-Content $tossPath -Raw -Encoding UTF8 | ConvertFrom-Json
    [void](New-Object Net.NetworkCredential('',(ConvertTo-SecureString $toss.SyncKey))).Password
    $ip=([string](Invoke-RestMethod -Uri 'https://checkip.amazonaws.com' -TimeoutSec 15)).Trim()
    $address=$null
    if(-not [Net.IPAddress]::TryParse($ip,[ref]$address) -or $address.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork){throw '공인 IPv4 주소를 확인하지 못했습니다.'}
    Write-Host "업비트에 등록할 현재 공인 IP: $ip" -ForegroundColor Yellow
    Set-Clipboard $ip
    Write-Host 'IP를 클립보드에 복사했습니다. 업비트 PC 웹 > 마이페이지 > Open API 관리에서 이 IP를 등록하고 자산조회 권한만 선택해 키를 발급하세요.'
    Write-Host '주문·입출금 권한은 필요 없습니다. 키는 이 PC에만 암호화 저장됩니다.'
    Start-Process 'https://upbit.com/mypage/open_api_management'
    Read-Host '키 발급을 마쳤으면 Enter'
    $reuse=$false
    if(Test-Path $configPath){$answer=Read-Host '저장된 업비트 키를 재사용할까요? Enter=재사용, N=새 키 입력';$reuse=$answer -ne 'N'}
    if($reuse){
        $old=Get-Content $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
        $access=(New-Object Net.NetworkCredential('',(ConvertTo-SecureString $old.AccessKey))).Password
        $secret=(New-Object Net.NetworkCredential('',(ConvertTo-SecureString $old.SecretKey))).Password
    }else{
        $access=(New-Object Net.NetworkCredential('',(Read-Host '업비트 Access Key' -AsSecureString))).Password
        $secret=(New-Object Net.NetworkCredential('',(Read-Host '업비트 Secret Key' -AsSecureString))).Password
    }
    if([string]::IsNullOrWhiteSpace($access) -or [string]::IsNullOrWhiteSpace($secret)){throw '두 키를 모두 입력해 주세요.'}
    Write-Host '입력한 키와 허용 IP를 검증합니다.'
    [void](Get-UpbitAccounts $access.Trim() $secret.Trim())
    $config=@{AccessKey=(ConvertFrom-SecureString (ConvertTo-SecureString $access.Trim() -AsPlainText -Force));SecretKey=(ConvertFrom-SecureString (ConvertTo-SecureString $secret.Trim() -AsPlainText -Force));SyncKey=$toss.SyncKey;RegisteredIp=$ip;InstalledAt=[DateTime]::UtcNow.ToString('o')}
    New-Item -ItemType Directory -Path $installDir -Force | Out-Null
    foreach($name in @('Upbit-Api.ps1','Sync-UpbitPortfolio.ps1','Launch-UpbitSync.ps1')){Copy-Item (Join-Path $PSScriptRoot $name) (Join-Path $installDir $name) -Force}
    $temporary=$configPath+'.new.'+[Guid]::NewGuid().ToString('N')
    [IO.File]::WriteAllText($temporary,($config | ConvertTo-Json),(New-Object Text.UTF8Encoding($false)))
    if(Test-Path $configPath){[IO.File]::Replace($temporary,$configPath,($configPath+'.bak'),$true)}else{[IO.File]::Move($temporary,$configPath)}
    $script=Join-Path $installDir 'Sync-UpbitPortfolio.ps1'
    $powershell=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $action=New-ScheduledTaskAction -Execute $powershell -Argument ('-NoProfile -ExecutionPolicy Bypass -File "'+$script+'"')
    $trigger=New-ScheduledTaskTrigger -Daily -At '07:10'
    $settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
    $principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName 'CoinRecomand-UpbitSync' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description '업비트 보유자산 조회 및 개인 대시보드 동기화' -Force | Out-Null
    $protocol='HKCU:\Software\Classes\coin-upbit-sync'
    New-Item $protocol -Force | Out-Null;Set-Item $protocol -Value 'URL:Coin Upbit Sync'
    New-ItemProperty $protocol -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
    $command=$protocol+'\shell\open\command';New-Item $command -Force | Out-Null
    Set-Item $command -Value ('"'+$powershell+'" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "'+(Join-Path $installDir 'Launch-UpbitSync.ps1')+'"')
    Write-Host '설치 완료. 매일 07:10 및 PC 로그인 후 가능한 시점에 조회합니다. 첫 동기화를 실행합니다.' -ForegroundColor Green
    & $powershell -NoProfile -ExecutionPolicy Bypass -File $script
    if($LASTEXITCODE -ne 0){throw '첫 동기화가 실패했습니다. 위 오류를 확인한 뒤 sync-upbit-now.cmd로 재시도해 주세요.'}
} catch {Write-Host ("설치 실패: "+$_.Exception.Message) -ForegroundColor Red;exit 1}
finally {$access=$null;$secret=$null}
