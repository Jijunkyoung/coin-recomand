$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
function ConvertTo-UpbitBase64Url([byte[]]$Bytes) { return [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+','-').Replace('/','_') }
function New-UpbitJwt([string]$AccessKey,[string]$SecretKey) {
    $utf8 = [Text.Encoding]::UTF8
    $header = ConvertTo-UpbitBase64Url $utf8.GetBytes('{"alg":"HS512","typ":"JWT"}')
    $payload = ConvertTo-UpbitBase64Url $utf8.GetBytes((@{ access_key=$AccessKey; nonce=[Guid]::NewGuid().ToString() } | ConvertTo-Json -Compress))
    $unsigned = "$header.$payload"
    $hmac = New-Object Security.Cryptography.HMACSHA512
    try { $hmac.Key=$utf8.GetBytes($SecretKey); return "$unsigned.$(ConvertTo-UpbitBase64Url $hmac.ComputeHash($utf8.GetBytes($unsigned)))" } finally { $hmac.Dispose() }
}
function Get-UpbitNumber($Value) {
    if ($null -eq $Value -or [string]$Value -eq '') { return $null }
    $number=if($Value -is [double] -or $Value -is [decimal] -or $Value -is [int] -or $Value -is [long]){[double]$Value}else{[double]::Parse([string]$Value,[Globalization.CultureInfo]::InvariantCulture)}
    if ([double]::IsNaN($number) -or [double]::IsInfinity($number)) { throw '숫자 응답이 올바르지 않습니다.' }
    return $number
}
function Get-UpbitAccounts([string]$AccessKey,[string]$SecretKey) {
    $jwt=New-UpbitJwt $AccessKey $SecretKey
    try {
        $response=Invoke-WebRequest -UseBasicParsing -Uri 'https://api.upbit.com/v1/accounts' -Headers @{Authorization="Bearer $jwt"} -TimeoutSec 25
    } catch {
        $code=''; try { $code=($_.ErrorDetails.Message | ConvertFrom-Json).error.name } catch {}
        switch ($code) {
            'no_authorization_ip' { throw '업비트 허용 IP에 현재 PC의 공인 IP를 등록해 주세요.' }
            'out_of_scope' { throw '업비트 API 키의 자산조회 권한을 확인해 주세요.' }
            'expired_access_key' { throw '업비트 API 키가 만료됐습니다. 새 조회 전용 키를 발급해 주세요.' }
            default { throw '업비트 인증에 실패했습니다. Access Key·Secret Key 쌍과 허용 IP를 확인해 주세요.' }
        }
    } finally { $jwt=$null }
    if (-not $response.Content.TrimStart().StartsWith('[')) { throw '업비트 자산 응답 형식이 올바르지 않습니다.' }
    $parsed=$response.Content | ConvertFrom-Json
    $rows=@($parsed); if ($response.Content.Trim() -eq '[]') { $rows=@() }
    return ,$rows
}
function Get-UpbitPositions([string]$AccessKey,[string]$SecretKey) {
    $accounts=Get-UpbitAccounts $AccessKey $SecretKey
    foreach($account in $accounts){if(-not $account.currency -or $null -eq (Get-UpbitNumber $account.balance) -or $null -eq (Get-UpbitNumber $account.locked)){throw '업비트 보유수량 응답이 올바르지 않습니다.'}}
    $assets=@($accounts | Where-Object { (Get-UpbitNumber $_.balance)+(Get-UpbitNumber $_.locked) -gt 0 })
    $markets=Invoke-RestMethod -Uri 'https://api.upbit.com/v1/market/all?isDetails=false' -TimeoutSec 20
    $available=@{}; foreach ($market in $markets) { $available[[string]$market.market]=$true }
    $wanted=@{}; foreach($key in @('KRW-BTC','KRW-USDT','USDT-BTC')) { if($available.ContainsKey($key)){$wanted[$key]=$true} }
    foreach($asset in $assets) { if($asset.currency -eq 'KRW'){continue}; foreach($quote in @('KRW','BTC','USDT')){$key="$quote-$($asset.currency)";if($available.ContainsKey($key)){$wanted[$key]=$true}} }
    $keys=@($wanted.Keys);$prices=@{}
    for($i=0;$i -lt $keys.Count;$i+=80){
        $last=[Math]::Min($i+79,$keys.Count-1);$query=[Uri]::EscapeDataString(($keys[$i..$last] -join ','))
        $tickers=Invoke-RestMethod -Uri "https://api.upbit.com/v1/ticker?markets=$query" -TimeoutSec 20
        foreach($ticker in $tickers){$prices[[string]$ticker.market]=$ticker}
    }
    $btc=if($prices.ContainsKey('KRW-BTC')){Get-UpbitNumber $prices['KRW-BTC'].trade_price}else{$null}
    $usdt=if($prices.ContainsKey('KRW-USDT')){Get-UpbitNumber $prices['KRW-USDT'].trade_price}elseif($btc -gt 0 -and $prices.ContainsKey('USDT-BTC')){$btc/(Get-UpbitNumber $prices['USDT-BTC'].trade_price)}else{$null}
    $positions=@()
    foreach($asset in $assets){
        $symbol=[string]$asset.currency;$price=$null;$change=$null
        if($symbol -eq 'KRW'){$price=1.0;$change=0.0}
        elseif($prices.ContainsKey("KRW-$symbol")){$price=Get-UpbitNumber $prices["KRW-$symbol"].trade_price;$change=(Get-UpbitNumber $prices["KRW-$symbol"].signed_change_rate)*100}
        elseif($btc -gt 0 -and $prices.ContainsKey("BTC-$symbol")){$price=(Get-UpbitNumber $prices["BTC-$symbol"].trade_price)*$btc}
        elseif($usdt -gt 0 -and $prices.ContainsKey("USDT-$symbol")){$price=(Get-UpbitNumber $prices["USDT-$symbol"].trade_price)*$usdt}
        $unit=if($asset.unit_currency){[string]$asset.unit_currency}else{''}
        $rate=switch($unit){'KRW'{1.0};'BTC'{$btc};'USDT'{$usdt};default{$null}}
        $rawAverage=Get-UpbitNumber $asset.avg_buy_price
        $average=if($symbol -eq 'KRW'){1.0}elseif($null -ne $rate -and $null -ne $rawAverage){$rawAverage*$rate}else{$null}
        $positions+=@{symbol=$symbol;quantity=(Get-UpbitNumber $asset.balance)+(Get-UpbitNumber $asset.locked);current_price=$price;average_price=$average;daily_change_rate=$change}
    }
    return ,$positions
}
