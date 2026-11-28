$ErrorActionPreference='Stop'
foreach($file in Get-ChildItem 'tools/upbit-local-sync/*.ps1'){
    $tokens=$null;$errors=$null
    [void][Management.Automation.Language.Parser]::ParseFile($file.FullName,[ref]$tokens,[ref]$errors)
    if($errors.Count){throw ($file.Name+': '+($errors.Message -join '; '))}
}
. './tools/upbit-local-sync/Upbit-Api.ps1'
$script:privateCalls=0
function Invoke-WebRequest {
    param([switch]$UseBasicParsing,$Uri,$Headers,$TimeoutSec)
    if($Uri -ne 'https://api.upbit.com/v1/accounts'){throw 'Unexpected authenticated endpoint'}
    $script:privateCalls++
    $parts=$Headers.Authorization.Substring(7).Split('.')
    function Decode([string]$Value){$s=$Value.Replace('-','+').Replace('_','/');$s=$s.PadRight($s.Length+(4-$s.Length%4)%4,'=');return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s))}
    $header=Decode $parts[0] | ConvertFrom-Json;$payload=Decode $parts[1] | ConvertFrom-Json
    if($header.alg -ne 'HS512' -or $payload.access_key -ne 'fixture-access' -or -not $payload.nonce){throw 'JWT payload mismatch'}
    $hmac=New-Object Security.Cryptography.HMACSHA512;$hmac.Key=[Text.Encoding]::UTF8.GetBytes('fixture-secret')
    try{$expected=ConvertTo-UpbitBase64Url $hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes($parts[0]+'.'+$parts[1]))}finally{$hmac.Dispose()}
    if($expected -ne $parts[2]){throw 'JWT signature mismatch'}
    return @{Content='[{"currency":"KRW","balance":"1000","locked":"0","avg_buy_price":"0","unit_currency":"KRW"},{"currency":"BTC","balance":"0.01","locked":"0.001","avg_buy_price":"90000000","unit_currency":"KRW"},{"currency":"ALT","balance":"2","locked":"0","avg_buy_price":"0.00001","unit_currency":"BTC"},{"currency":"MISSING","balance":"3","locked":"0","avg_buy_price":"0","unit_currency":"KRW"}]'}
}
function Invoke-RestMethod {
    param($Uri,$TimeoutSec)
    if($Uri -like '*/market/all?*'){return @(@{market='KRW-BTC'},@{market='BTC-ALT'})}
    if($Uri -like '*/ticker?*'){return @(@{market='KRW-BTC';trade_price=100000000;signed_change_rate=0.02},@{market='BTC-ALT';trade_price=0.00002;signed_change_rate=0.01})}
    throw 'Unexpected public endpoint'
}
$rows=Get-UpbitPositions 'fixture-access' 'fixture-secret'
if($privateCalls -ne 1 -or $rows.Count -ne 4){throw 'Account rows mismatch'}
$btc=@($rows|Where-Object {$_.symbol -eq 'BTC'})[0]
$alt=@($rows|Where-Object {$_.symbol -eq 'ALT'})[0]
$missing=@($rows|Where-Object {$_.symbol -eq 'MISSING'})[0]
if([Math]::Abs($btc.quantity-0.011) -gt 0.000000001){throw 'Locked balance omitted'}
if($null -eq $alt.current_price -or $null -eq $alt.average_price -or [Math]::Abs($alt.current_price-2000) -gt 0.000001 -or [Math]::Abs($alt.average_price-1000) -gt 0.000001){throw ('BTC quote conversion failed: '+($alt | ConvertTo-Json -Compress))}
if($null -ne $missing.current_price){throw 'Missing price must not become zero'}
Write-Host 'PowerShell: syntax, HS512 JWT, private endpoint restriction, locked quantities, quote conversion and missing prices passed'
