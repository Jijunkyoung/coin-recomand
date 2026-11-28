$ErrorActionPreference='Stop'
# URL parameters are deliberately ignored. Only this fixed read-only task runs.
try {Start-ScheduledTask -TaskName 'CoinRecomand-UpbitSync'} catch {Write-Error '업비트 PC 동기화 설치 상태를 확인해 주세요.'}
