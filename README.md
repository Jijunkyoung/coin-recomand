# Coin Recomand

비트코인 시장 국면과 업비트 KRW 알트코인을 분석해 분할매수 후보를 선별하고, 1분 기술순위·매시간 종합순위·매일 이메일 보고서를 제공하는 프로그램입니다.

상단 메뉴에서 코인·미국주식·국내주식을 전환할 수 있습니다. 주식 페이지는 보유종목의 최근 주요뉴스와 사용자가 선택한 섹터만 수집합니다. 선택 섹터 종목은 한국투자증권 Open API의 일봉으로 EMA20·EMA50, RSI, MACD, 거래량, 모멘텀, 변동성과 대표지수 국면을 평가하고 종목 검색 및 상세 캔들차트를 제공합니다.

> 이 프로젝트의 결과는 정량 지표 기반 참고자료이며 수익을 보장하는 투자 자문이 아닙니다. 실제 주문은 실행하지 않습니다.

## 분석 항목

- 비트코인: Blockchain.com 공개 MVRV·시가총액 기반 MVRV Z-Score, EMA20/EMA50 추세, RSI, MACD, 거래량 비율, 7일·30일 수익률
- 시장 심리: Alternative.me Crypto Fear & Greed Index 현재값과 최근 30일 일별 꺾은선 추이
- 알트코인: RSI, MACD, EMA 추세, 7일·30일 모멘텀, 거래량 변화, 변동성, 유동성
- 추천·검색 결과: 현재가 옆에 전일 종가 대비 일간 등락률 표시
- 전체 분석 대상 검색: 종목명·심볼로 순위, 100점 환산 점수, 판정, 가감 근거, 커뮤니티·개발·언락 정보와 상세차트 조회
- 커뮤니티: CoinGecko 인기 검색 + Reddit 주요 코인 커뮤니티·디시인사이드 비트코인 갤러리·코인판·땡글의 검색시점 직전 24시간 게시글 언급 노출도
- 프로젝트: 공식 GitHub 최근 30일 커밋·릴리스로 개발 진척 확인
- 토크노믹스: 유통 비율과 향후 토큰 언락 일정·규모를 공급 위험으로 반영
- 결과: `분할매수 후보`, `관찰`, `보류`와 항목별 점수·선정 사유·위험 요인
- 주요 이슈: 최근 24시간 한국어 코인 뉴스의 출처·분류·관련 종목·영향 방향과 원문 링크
- 주요 시장 이벤트: CoinMarketCal·최근 뉴스·고정 일정에서 법안·FOMC·경제지표·ETF·대규모 언락을 선별해 중요도, 상태, D-day, 긍정·부정 시나리오와 공식 출처 표시
- 예정 이벤트: CoinMarketCal에서 향후 7일 BTC·ETH·추천 코인의 업그레이드·출시·규제 일정 수집
- 시장 유동성: DefiLlama DeFi TVL·스테이블코인 공급의 7일 변화
- 상세차트: 비트코인·추천 코인·검색 코인을 클릭해 7일·30일·90일·전체 캔들, 볼린저밴드, EMA20·EMA50, 거래대금, MACD(12·26·9), RSI(14) 확인
- 실시간 갱신: 업비트 WebSocket 가격을 받아 일봉 기반 EMA·RSI·MACD·수익률과 기술순위를 1분마다 브라우저에서 재계산
- 전략 연구실: 급등 예상 후보의 1·4·12·24시간 실제 결과를 누적하고, 완료된 24시간 사례의 신호별 10% 도달률을 다음 분석에 보정값으로 반영해 확인 시점 최종 후보 3개를 표시

## 로컬 실행

Python 3.11 이상이 필요합니다.

```bash
python -m pip install -r requirements.txt
python -m src.main --output docs/data/latest.json
python -m http.server 8000 --directory docs
```

브라우저에서 `http://localhost:8000`을 열면 됩니다.

## 회원가입·로그인(Supabase 웹 설정)

별도 프로그램 설치 없이 [Supabase 웹 대시보드](https://supabase.com/dashboard)만으로 연결할 수 있습니다. 회원 비밀번호는 애플리케이션 데이터베이스에 저장하지 않고 Supabase Auth가 처리하며, `user_preferences`에는 회원별 보유주식·관심 섹터·코인/주식 보고서 주소만 저장합니다. RLS 정책으로 로그인한 사용자는 자신의 행만 조회·수정할 수 있습니다.

1. Supabase에서 새 프로젝트를 만들고 **SQL Editor → New query**를 엽니다.
2. [`supabase/migrations/20260915_user_preferences.sql`](supabase/migrations/20260915_user_preferences.sql)의 전체 내용을 붙여넣어 **Run** 합니다.
3. **Authentication → Providers → Email**에서 Email 로그인을 켜고 **Confirm email**을 켭니다.
4. **Authentication → URL Configuration**에서 Site URL을 `https://jijunkyoung.github.io/coin-recomand/`로 지정하고 같은 주소와 `https://jijunkyoung.github.io/coin-recomand/**`를 Redirect URLs에 추가합니다.
5. 배포는 `SUPABASE_URL`과 [브라우저용 공개 키 설정](config/supabase-publishable-key.txt)을 사용합니다. 키를 교체할 때는 같은 프로젝트의 Publishable key로 이 파일을 업데이트하세요.
6. 배포 전에 Supabase Auth가 공개 키를 받아들이는지 확인합니다. 키 파일을 지정하지 않는 별도 실행에서는 `SUPABASE_ANON_KEY`를 사용할 수 있습니다.
7. Actions에서 워크플로를 한 번 실행하거나 변경사항 배포가 끝나면 우측 상단의 `회원가입`으로 확인합니다.

`SUPABASE_ANON_KEY`는 GitHub Pages 브라우저에 전달되는 공개용 키입니다. 배포는 publishable/anon 키인지 검증하고 잘못된 키면 중단합니다. 테이블 보호는 키 은닉이 아니라 위 SQL의 RLS 정책이 담당합니다. `service_role` 키는 RLS를 우회하므로 정적 페이지나 저장소 파일에 절대 넣지 않습니다.

## GitHub Actions 설정

워크플로는 매시간 종합 분석·GitHub Pages 배포를 수행하고, 한국시간 오전 7시 30분 예약 또는 사용자가 직접 수동 실행했을 때만 코인 보고서와 맞춤 주식 보고서를 각 수신주소로 분리 발송합니다. 코드 변경에 따른 자동 배포에서는 이메일을 보내지 않습니다. 저장소의 **Settings → Pages → Source**를 `GitHub Actions`로 지정하세요.

이메일을 사용하려면 **Settings → Secrets and variables → Actions**에 아래 Repository secrets를 등록합니다.

| Secret | 설명 | Gmail 예시 |
|---|---|---|
| `SMTP_HOST` | SMTP 서버 | `smtp.gmail.com` |
| `SMTP_PORT` | SMTP 포트 | `465` |
| `SMTP_USERNAME` | SMTP 로그인 계정 | 보내는 Gmail 주소 |
| `SMTP_PASSWORD` | SMTP 비밀번호 | Google 2단계 인증 후 만든 앱 비밀번호 |
| `EMAIL_FROM` | 발신 주소(선택) | 미설정 시 SMTP 계정 |

`main` 배포 시 같은 SMTP 설정이 Supabase Auth에도 자동 반영됩니다. 따라서 회원가입 확인메일은 Supabase의 제한적인 기본 발송 서버가 아니라 등록한 SMTP 계정으로 발송되며, 이메일 확인 절차 자체는 계속 유지됩니다.
| `EMAIL_TO` | 코인 보고서 수신주소, 복수 주소 지원 | `coin@example.com` |
| `STOCK_EMAIL_TO` | 주식 보고서 수신주소, 복수 주소 지원 | `stock@example.com` |
| `KIS_APP_KEY` | 한국투자증권 Open API App Key | KIS Developers에서 발급 |
| `KIS_APP_SECRET` | 한국투자증권 Open API App Secret | KIS Developers에서 발급 |
| `TOSSINVEST_CLIENT_ID` | 토스증권 Open API Client ID | 토스증권 Open API에서 발급 |
| `TOSSINVEST_CLIENT_SECRET` | 토스증권 Open API Client Secret | 토스증권 Open API에서 발급 |
| `TOSSINVEST_ACCOUNT` | 토스증권 accountSeq(선택) | 비우면 종합매매 계좌를 자동 선택 |
| `TOSS_LOCAL_SYNC_KEY` | 고정 IP가 없는 Supabase 대신 집 PC에서 결과를 올릴 때 사용하는 임의 인증키 | `tools/toss-local-sync` 설치 프로그램이 생성 |
| `STOCK_HOLDINGS_US` | 미국 보유종목 뉴스 대상 | `AAPL\|애플,NVDA\|엔비디아` |
| `STOCK_HOLDINGS_KR` | 국내 보유종목 뉴스 대상 | `005930\|삼성전자,000660\|SK하이닉스` |
| `STOCK_SECTORS` | 분석·뉴스를 수집할 섹터 ID | `defense,semiconductor,energy` |
| `SUPABASE_URL` | Supabase Project URL | `https://...supabase.co` |
| `SUPABASE_ANON_KEY` | 공개 키 파일을 지정하지 않는 실행의 브라우저용 키 | `sb_publishable_...` 또는 기존 JWT anon key |
| `KIS_OWNER_EMAIL` | KIS 계좌 조회를 허용할 단일 회원 이메일(미설정 시 단일 `STOCK_EMAIL_TO`) | `owner@example.com` |

### 미국·국내주식 최초 설정

1. 한국투자증권 계좌를 준비하고 [KIS Developers](https://apiportal.koreainvestment.com/)에서 Open API 서비스를 신청합니다.
2. 발급된 App Key와 App Secret을 저장소 **Settings → Secrets and variables → Actions → New repository secret**에서 각각 `KIS_APP_KEY`, `KIS_APP_SECRET`으로 등록합니다.
3. 미국주식 또는 국내주식 페이지의 `맞춤 수집 설정`에서 보유종목과 섹터 체크박스, 주식 메일주소를 입력합니다.
4. 화면에서 복사한 값을 `STOCK_HOLDINGS_US`, `STOCK_HOLDINGS_KR`, `STOCK_SECTORS`, `STOCK_EMAIL_TO` Secret에 각각 저장합니다.
5. 저장소 **Actions → Analyze, email and deploy → Run workflow**를 한 번 실행합니다.
6. 배포가 끝나면 상단 `미국주식`, `국내주식` 메뉴에서 결과를 확인합니다.

키는 GitHub Actions 서버에서 시세 조회에만 사용되고 정적 페이지나 분석 JSON에는 포함되지 않습니다. 이 프로젝트는 주문 API를 호출하지 않습니다. 키가 없을 때 주식 페이지는 임의 가격을 표시하지 않고 설정 절차를 안내합니다.

### 로그인 계정의 한국투자증권 보유현황 자동 동기화

로그인한 소유자 계정은 주식 페이지 진입 시 Supabase Edge Function을 통해 한국투자증권 잔고를 자동 조회합니다. 최근 조회 결과는 같은 브라우저 탭에서 5분간 재사용하며 `내 설정 → 지금 동기화`로 즉시 갱신할 수 있습니다. 계좌번호와 API Secret은 브라우저·정적 JSON·데이터베이스에 저장하지 않고 Edge Function Secret에서만 읽습니다. 조회된 종목코드와 종목명만 `user_preferences`의 보유종목 목록에 반영하며 주문 API는 호출하지 않습니다.

1. 주식 보고서를 받는 본인 이메일로 회원가입합니다. `KIS_OWNER_EMAIL`을 따로 등록하지 않았다면 단일 `STOCK_EMAIL_TO` 주소가 소유자 이메일로 자동 사용됩니다.
2. Supabase **Edge Functions → Secrets**에 아래 값을 등록합니다.
   - `KIS_APP_KEY`: 한국투자증권 App Key
   - `KIS_APP_SECRET`: 한국투자증권 App Secret
   - `KIS_ACCOUNT_NO`: 계좌번호 앞 8자리(하이픈 제외)
   - `KIS_ACCOUNT_PRODUCT_CODE`: 계좌번호 뒤 2자리(일반적으로 `01`)
   - `KIS_OWNER_EMAIL`: 1단계에서 가입할 이메일
   - `KIS_OWNER_USER_ID`: 소유자 이메일을 쓰지 않을 때의 대체 회원 UUID 및 예약 조회 대상
3. Supabase **Edge Functions → Deploy a new function → Via Editor**에서 함수명을 `kis-portfolio`로 만들고 [`supabase/functions/kis-portfolio/index.ts`](supabase/functions/kis-portfolio/index.ts)의 내용을 붙여넣어 배포합니다.
4. 함수 설정의 **Verify JWT with legacy secret**은 끕니다. 새 `sb_secret_...` 키는 JWT가 아니므로 플랫폼의 구형 JWT 검증을 사용하지 않습니다. 대신 함수 내부에서 일반 호출은 회원 토큰을 직접 검증하고 소유자 이메일이 설정되면 그 이메일만, 없으면 `KIS_OWNER_USER_ID`만 허용합니다. 예약 호출은 별도 `KIS_SCHEDULER_KEY`와 `KIS_OWNER_USER_ID`를 검증합니다. 저장소의 [`supabase/config.toml`](supabase/config.toml)에도 같은 설정이 포함돼 있습니다.
5. 대시보드에서 로그아웃 후 다시 로그인하고 미국주식 또는 국내주식 페이지를 열어 `내 보유현황` 카드와 동기화 시각을 확인합니다.

GitHub Actions에 등록한 `KIS_APP_KEY`, `KIS_APP_SECRET`은 Supabase로 자동 복사되지 않으므로 2단계에 별도로 한 번 등록해야 합니다. 실전투자용 TR ID를 사용하므로 모의투자 App Key와 계좌는 지원하지 않습니다.

### 토스증권 계좌를 조회목록에 합치기

토스증권 공식 Open API의 읽기 전용 계좌 목록·보유주식 조회를 사용합니다. 로그인한 소유자 한 명에게만 한국투자증권과 토스증권 종목을 같은 목록으로 보여주며, Client Secret과 accountSeq는 브라우저·정적 JSON·데이터베이스에 저장하지 않습니다. 주문 생성·정정·취소 API는 호출하지 않습니다.

1. 토스증권 계좌를 준비하고 [토스증권 Open API](https://corp.tossinvest.com/ko/open-api)에서 **오픈 API Key 발급**을 누릅니다.
2. 토스증권 계정으로 본인인증과 이용 동의를 완료한 뒤 발급된 Client ID와 Client Secret을 안전하게 보관합니다.
3. GitHub 저장소 **Settings → Secrets and variables → Actions → New repository secret**에서 `TOSSINVEST_CLIENT_ID`, `TOSSINVEST_CLIENT_SECRET`을 등록합니다.
4. 계좌가 하나면 `TOSSINVEST_ACCOUNT`는 등록하지 않아도 됩니다. 여러 종합매매 계좌 중 특정 계좌를 고정하려면 공식 계좌 목록 API에서 확인한 accountSeq를 `TOSSINVEST_ACCOUNT`로 등록합니다.
5. **Actions → Deploy Supabase backend → Run workflow**를 한 번 실행합니다. 워크플로가 비밀값을 Supabase Edge Function Secret으로 전달하고 함수와 일별 기록 테이블을 배포합니다.
6. 배포 후 대시보드에서 로그아웃·로그인하고 미국주식 또는 국내주식 페이지의 **지금 동기화**를 누릅니다. 각 행에 한국투자증권 또는 토스증권 표시가 붙고 평가금액 순으로 합쳐집니다.

계좌 동기화가 실행될 때마다 한국시간 날짜 기준으로 그날의 마지막 보유현황을 갱신합니다. 주식 페이지의 **일별 기록 엑셀 다운로드**는 최근 366일의 종목별 수량·현재가·평가금액·평가손익·수익률·일간등락률과 KRW/USD 총액, 두 통화의 추이 차트를 포함한 `.xlsx`를 만듭니다. 원화와 달러는 환율 가정 없이 합산하지 않습니다.

#### 허용 IP 오류가 날 때: 집 PC 무료 동기화

`토스증권 토큰 발급 실패: IP address not allowed`가 표시되면 Supabase Edge Function의 발신 IP가 고정되어 있지 않아 토스증권 허용 IP에 등록할 수 없는 경우입니다. 집 PC의 공인 IP를 허용하고 조회 결과만 서버에 올리는 [`tools/toss-local-sync`](tools/toss-local-sync/README.md)를 사용합니다.

1. `tools/toss-local-sync/install-toss-sync.cmd`를 집 Windows PC에서 실행합니다.
2. 안내된 공인 IP를 토스증권 WTS 허용 IP에 등록하고 API 키를 입력합니다.
3. 설치 프로그램이 생성한 값을 GitHub Secret `TOSS_LOCAL_SYNC_KEY`로 등록합니다.
4. **Actions → Deploy Supabase backend → Run workflow**를 실행합니다.
5. 배포 성공 후 설치창으로 돌아와 첫 동기화를 실행합니다.

API 키는 Windows DPAPI로 암호화되어 해당 Windows 로그인 계정에서만 복호화됩니다. 예약 작업은 매일 오전 7시 10분에 실행되며 주문 관련 API는 호출하지 않습니다. 서버에는 토스 API 키가 아니라 보유종목 조회 결과만 저장됩니다.

### 내 KIS 계좌 변동·개인 주식메일 연결

예약메일은 소유자 한 명의 실시간 KIS 잔고를 조회하고 약 24시간 전 스냅샷과 비교해 신규 매수·전량 매도·수량 증감을 표시합니다. 주식 메일 수신주소는 해당 회원의 `내 설정 → 주식 보고서 수신목록`을 우선 사용하며, 다른 회원의 계좌나 메일 설정은 조회하지 않습니다.

1. Supabase **SQL Editor**에서 [`supabase/migrations/20260917_kis_portfolio_snapshots.sql`](supabase/migrations/20260917_kis_portfolio_snapshots.sql)을 실행합니다.
2. 기존 `kis-portfolio` Edge Function 코드를 최신 [`supabase/functions/kis-portfolio/index.ts`](supabase/functions/kis-portfolio/index.ts)로 교체해 다시 배포하고 **Verify JWT with legacy secret**을 끕니다. 함수 내부 인증은 계속 적용됩니다.
3. 충분히 긴 임의 문자열을 하나 만들어 `KIS_SCHEDULER_KEY`라는 이름으로 Supabase **Edge Functions → Secrets**와 GitHub **Actions secrets** 양쪽에 같은 값으로 등록합니다.
4. Supabase **Project Settings → API Keys**의 `sb_secret_...` Secret key를 GitHub Actions secret `SUPABASE_SERVICE_ROLE_KEY`로만 등록합니다. 이 키는 브라우저용 Publishable key와 다르며 공개 페이지에 입력하지 않습니다.
5. 내 계정으로 로그인해 `내 설정 → 주식 보고서 수신목록`을 확인하고 저장합니다. 비어 있으면 가입 이메일을 사용합니다.
6. 다음 예약메일 또는 Actions 수동 메일 발송에서 실시간 보유현황과 변동내역이 포함되는지 확인합니다. 첫 실행은 비교 기준을 만드는 날이므로 두 번째 날부터 24시간 변동이 표시됩니다.

GitHub Actions는 service role key와 별도의 scheduler key가 모두 있어야 예약용 조회를 호출합니다. Edge Function은 고정된 소유자 이메일 한 명만 처리하며, 이메일 설정이 없을 때만 `KIS_OWNER_USER_ID`를 대신 사용합니다. 주문 API는 호출하지 않습니다.

신규 `sb_secret_...` 키는 JWT가 아니므로 GitHub Actions가 Supabase 프로젝트를 호출할 때 `apikey` 헤더로만 전달합니다. 별도의 `KIS_SCHEDULER_KEY`가 예약 작업 자체를 인증하며, 브라우저에서 호출할 때는 로그인 회원의 Bearer 토큰을 함수 내부에서 검증합니다.

### Supabase 백엔드 자동 배포

현재 관리 프로젝트는 `pgtxtnggjqaysjhtdepz`입니다. 저장소의 **Deploy Supabase backend** 워크플로는 이 프로젝트에 DB 마이그레이션과 `kis-portfolio` Edge Function을 함께 배포합니다. 프로젝트 ID는 공개 식별자이고, 아래 두 인증값만 Repository secret으로 보관합니다.

1. Supabase 계정의 **Account Settings → Access Tokens**에서 토큰을 만들어 GitHub Repository secret `SUPABASE_ACCESS_TOKEN`으로 저장합니다. 이 토큰은 Supabase CLI가 사용자 대신 프로젝트에 배포하도록 허가하는 용도입니다.
2. 프로젝트의 데이터베이스 비밀번호를 GitHub Repository secret `SUPABASE_DB_PASSWORD`로 저장합니다. 이 값은 SQL 마이그레이션 연결에만 사용되며 로그와 정적 페이지에는 포함되지 않습니다.
3. GitHub **Actions → Deploy Supabase backend → Run workflow**를 실행합니다.
4. 배포 성공 후에만 GitHub의 `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`를 새 프로젝트 값으로 교체합니다.
5. 가입할 본인 이메일을 GitHub secret `KIS_OWNER_EMAIL`로 설정합니다. 백엔드 배포가 같은 값을 Supabase Function secret으로 전달하며, 브라우저 조회는 이 이메일을 소유자 기준으로 사용합니다.

프로젝트를 먼저 배포하고 마지막에 연결값을 바꾸는 이유는, 새 프로젝트에 테이블이나 함수가 없는 상태에서 운영 대시보드가 전환돼 회원가입과 주식메일이 동시에 중단되는 것을 막기 위해서입니다.

Reddit 언급 수는 선택 기능입니다. 사용하려면 Reddit의 script 앱을 만든 뒤 `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`을 추가하세요. Reddit은 r/CryptoCurrency뿐 아니라 CryptoMarkets·altcoin·DeFi 및 주요 생태계 커뮤니티를 페이지네이션해 최대 400개 게시물을 확인합니다. 네 커뮤니티 모두 분석 실행시점 직전 24시간에 작성된 게시물만 반영합니다. 작성일만 있고 정확한 시각이 없는 이전 날짜 게시물은 과대 집계를 막기 위해 제외합니다. 디시인사이드 비트코인 갤러리·코인판·땡글은 별도 키 없이 공개 게시글 제목을 표본 수집하며, 사이트 접근이 제한되면 0회로 간주하지 않고 `미수집`으로 표시합니다.

예정된 토큰 언락 날짜와 수량을 반영하려면 Mobula에서 API 키를 발급한 뒤 `MOBULA_API_KEY`를 Repository secret으로 추가하세요. 키가 없을 때도 CoinGecko의 총공급량 대비 유통 비율은 희석 위험에 반영되지만 정확한 언락 날짜는 `미수집`으로 표시됩니다. 공식 GitHub 개발 활동은 Actions의 기본 토큰을 사용하므로 별도 Secret이 필요하지 않습니다.

CoinGecko 키리스 API의 제한이 걸리는 환경에서는 무료 Demo 키를 발급해 `COINGECKO_API_KEY`로 등록할 수 있습니다.

CoinMarketCal 예정 이벤트를 사용하려면 GitHub Secret에 `COINMARKETCAL_API_KEY`를 등록합니다. 무료 플랜의 향후 7일·상위 100개 코인 범위에서 BTC·ETH와 추천 코인 관련 일정만 이메일에 표시합니다. DefiLlama의 DeFi TVL·스테이블코인 공급 지표는 무료 공개 API를 사용하므로 별도 키가 필요하지 않습니다. 두 자료는 중복가산을 막기 위해 현재 추천 점수에는 넣지 않고 이메일의 보조자료로 제공합니다.

### 주요 시장 이벤트 관리

대시보드는 CoinMarketCal 일정과 최근 뉴스 제목에서 고영향 일정 후보를 자동 선별하고, 법안 표결처럼 반드시 놓치면 안 되는 일정은 [`config/major_events.json`](config/major_events.json)에 고정 등록합니다. 고정 일정은 `date`, `time_kst`, `importance`, `status`, `verification`, `related_symbols`, `bull_case`, `bear_case`, `source_url`을 수정해 관리할 수 있습니다. 상태는 `예정`, `확정`, `확인 필요`, `연기`, `완료`, `취소` 중 하나를 사용합니다.

대시보드의 `전체`, `7일 이내`, `확인 필요` 버튼으로 일정을 걸러볼 수 있으며, 오전 7시 30분 메일에도 중요 이벤트 최대 5건을 먼저 강조합니다. 뉴스에서 발견한 일정은 공식 단계·시각이 불명확할 수 있어 기본적으로 `확인 필요`로 표시합니다. 일정이 있다는 사실만으로 코인 점수를 올리지 않으며, 공식 결과가 확인되기 전까지 변동성·위험 관리 정보로만 사용합니다.

예약 워크플로는 매시간 종합자료를 새로 생성하되, 매일 오전 7시 30분(KST) 실행에서만 코인 보고서는 `EMAIL_TO`, 주식 보고서는 `STOCK_EMAIL_TO`에 등록된 주소로 각각 발송합니다. 주식 메일에는 보유종목·선택 섹터의 최근 24시간 뉴스와 선택 섹터의 기술분석만 포함됩니다. GitHub Actions 대기 및 분석 시간 때문에 실제 수신은 예약 시각보다 몇 분 늦을 수 있습니다. 정적 페이지에서는 Secret을 직접 수정할 수 없으므로 화면에서 만든 값을 복사한 뒤 GitHub에서 저장해야 합니다.

대시보드 입력란과 `브라우저 목록만 저장`은 주소 작성·복사를 돕는 로컬 기능이며 실제 발송 설정을 직접 변경하지 않습니다. 실제 주소는 `EMAIL_TO 값 복사` 후 `실제 발송주소 변경`에서 기존 `EMAIL_TO`의 **Update secret → Save changes** 순서로 수정해야 합니다. `테스트 발송 화면 열기`는 인증정보를 공개 페이지에 노출하지 않고 GitHub Actions 실행 화면만 엽니다. 버튼을 누르는 것만으로는 발송되지 않으며, `Run workflow`에서 `메일 발송`을 체크하고 초록색 `Run workflow`를 눌러야 현재 GitHub Secret에 등록된 주소로 최신 보고서가 한 번 발송됩니다.

주요 코인 이슈는 별도 키 없이 Google News 한국어 RSS의 최근 24시간 제목을 수집합니다. 추천 종목 심볼과 보안·규제·ETF·상장·개발·토크노믹스 핵심어를 기준으로 분류하며, 한 매체가 목록을 독점하지 않도록 매체별 최대 2건으로 제한합니다. 영향 방향은 제목 기반 참고 분류이므로 반드시 메일의 원문 링크에서 사실관계와 맥락을 확인하세요.

MVRV Z-Score는 별도 키 없이 Blockchain.com 공개 차트의 MVRV와 BTC 시가총액으로 계산합니다. `GLASSNODE_API_KEY`가 등록돼 있고 요금제 권한이 있으면 Glassnode 공식 값을 우선 사용하며, 키가 없거나 요청이 실패하면 무료 계산값으로 자동 전환합니다. 데이터 제공처별 산정·표본 방식 차이로 Glassnode 값과 소폭 다를 수 있습니다.

## 추천 점수 원칙

- 상승장: 점수 상위 종목을 `분할매수 후보`로 표시
- 중립장: 기준을 더 높여 강한 종목만 후보로 표시
- 하락장: 신규 매수 후보를 내지 않고 모두 `관찰` 또는 `보류`
- 급등·과매수·저유동성·고변동성은 감점
- EMA·RSI·MACD·수익률처럼 연관된 상승 신호는 합산 최대 22점으로 제한
- 알트 내부 원점수의 이론상 최고 77점을 최종 100점으로 환산하며 판정선도 같은 비율로 적용
- 공식 개발 커밋·최근 릴리스는 합산 최대 4점으로 제한하고, 장기 개발 정체는 감점
- 60일 이내 토큰 언락과 낮은 유통 비율은 규모에 따라 감점하며, 임박 언락의 수량 미확인도 보수적으로 감점
- 커뮤니티는 검색시점 직전 24시간 언급만 반영하고 최대 5점으로 제한
- 데이터 일부가 없으면 숨기지 않고 `data_quality.warnings`와 화면의 데이터 상태에 표시

설정값은 [`config/settings.json`](config/settings.json)에서 조정할 수 있습니다.

동일 티커가 여러 CoinGecko 자산에 쓰이는 경우 `coingecko_id_overrides`에 현재 자산 ID를 지정합니다. PROS는 폐기된 `prosper` 대신 현재 자산인 `prosper-2`로 고정되어 있습니다. 프로젝트가 공개 GitHub를 제공하지 않으면 개발량을 추정하지 않고 `공개 GitHub 없음`으로 표시합니다.

## 테스트

```bash
python -m unittest discover -s tests -v
```

## 데이터 출처

- [Upbit Open API](https://global-docs.upbit.com/reference/list-tickers)
- [Blockchain.com Charts API](https://www.blockchain.com/explorer/api/charts_api)
- [CoinGecko Keyless Public API](https://docs.coingecko.com/docs/keyless-public-api)
- [Alternative.me Fear & Greed Index](https://alternative.me/crypto/fear-and-greed-index/)
- [GitHub REST API](https://docs.github.com/rest/commits/commits)
- [Mobula Token Unlocks](https://docs.mobula.io/guides/token-unlock)
- [Reddit r/CryptoCurrency](https://www.reddit.com/r/CryptoCurrency/)
- [디시인사이드 비트코인 갤러리](https://gall.dcinside.com/board/lists/?id=bitcoins_new1)
- [코인판 자유게시판](https://coinpan.com/free)
- [땡글 자유게시판·알트코인·트레이딩·DeFi](https://www.ddengle.com/board_free)
- [Google News 한국어 RSS](https://news.google.com/)
- [CoinMarketCal API](https://coinmarketcal.com/developer)
- [DefiLlama API](https://api-docs.defillama.com/)
coin recomand-01

### PC가 꺼져 있던 날의 자산기록 복원

본인 계정으로 로그인한 뒤 국내·미국주식 또는 코인 보유현황의 **누락일 기록 복원**을 누릅니다. 최근 365일 중 어제까지 날짜를 선택하고 **과거 시세 불러오기**를 누르면 가까운 저장 기록의 종목·수량을 참고용으로 보여 줍니다. 실제 해당 날짜의 매수·매도·입출금에 맞게 수량·가격·평단·원화 잔액을 확인하고 빠진 종목은 추가, 보유하지 않았던 종목은 제외한 뒤 저장합니다. 참고 기록의 수량이 과거 실제 수량이라는 보장은 없으므로 확인 없이 자동 확정하지 않습니다.

가격은 한국시간 날짜 종료까지 완료된 주식 일봉 종가와 코인 1시간봉 종가를 사용합니다. 미국주식은 그날 한국시간 자정 이후 마감되는 일봉을 사용하지 않습니다. 휴장일에는 이전 거래일 종가를 사용하며 7일보다 오래된 시세 또는 조회 실패 종목은 가격을 직접 입력해야 합니다. 미국주식 환산에는 해당 날짜 또는 이전 7일 이내 환율을 확인해야 합니다. 총액은 연결된 주식 보유종목·업비트 코인과 원화 잔액을 대상으로 하며 주식 계좌 예수금은 제외합니다.

빈 날짜는 새로 저장하고, 자료누락·이전 자료 경고가 있는 날짜만 확인 후 교체할 수 있습니다. 정상 자동 기록은 덮어쓰지 않으며 교체는 기존 저장시각까지 일치해야 합니다. 엑셀의 일별총액에 **수동복원**을 표시하고 종목별 기록에도 복원 출처를 남기며 총액 그래프에 반영합니다. 브라우저 **복원 기록 포함 엑셀 다운로드**로 최신 전체 기록을 받습니다. Windows의 다음 성공 동기화에서도 복원된 날짜를 포함한 누적 엑셀이 생성됩니다. 매일 07:10 일정·암호화된 키는 그대로 유지되며 Windows 업데이트 파일을 다시 실행할 필요가 없습니다.


### Cloudflare Pages에 대시보드 자동 동기화

Cloudflare에 별도 정적 사이트를 만들고, 기존 GitHub Pages와 같은 실행에서 생성된 분석자료·회원 로그인 설정을 함께 배포합니다. 저장소의 `docs` 원본만 Git 연동으로 게시하면 자동 생성되는 `supabase-runtime-config.js`와 최신 분석자료가 빠질 수 있어 GitHub Actions의 `github-pages` 결과물을 재사용합니다.

1. Cloudflare에서 이메일 확인을 완료합니다. 도메인 구입이나 수동 파일 업로드는 필요하지 않습니다.
2. Cloudflare 메인 검색(`Ctrl+K`)에서 **Copy account ID**를 검색해 Account ID를 복사합니다. Workers & Pages의 Account Details에서도 확인할 수 있습니다.
3. Cloudflare **Manage Account → Account API Tokens → Create Token → Custom Token**에서 토큰을 만듭니다. 권한은 **Account / Cloudflare Pages / Edit**, 계정 범위는 본인 계정으로 지정합니다. API 토큰은 채팅에 보내지 않고 아래 GitHub Secrets에 직접 등록합니다.
4. `Jijunkyoung/coin-recomand` 저장소의 **Settings → Secrets and variables → Actions → New repository secret**에서 다음 두 값을 등록합니다.

| Name | Secret 값 |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare Account ID |
| `CLOUDFLARE_API_TOKEN` | 방금 만든 Cloudflare Pages 편집 토큰 |

5. 저장소 **Actions → Analyze, email and deploy → Run workflow**에서 `main`을 선택하고 실행합니다. 테스트 메일 발송이나 연구 이력 초기화 옵션은 선택하지 않습니다.
6. 분석이 끝난 후 **Deploy dashboard to Cloudflare** 작업이 프로젝트를 만들고, 기존 로그인 복귀 주소를 보존하면서 새 운영 주소를 추가한 뒤 게시합니다. 게시된 분석자료와 공개 로그인 설정 파일을 이번 실행의 결과물과 비교한 뒤 작업 Summary에 대시보드 링크를 표시합니다.

기본 프로젝트명은 `coin-recomand-jijunkyoung`입니다. 해당 이름이 이미 사용 중이거나 다른 기존 프로젝트를 사용할 때는 저장소 **Settings → Secrets and variables → Actions → Variables**에 `CLOUDFLARE_PAGES_PROJECT`를 원하는 소문자 프로젝트명으로 등록합니다. 다른 프로젝트를 사용한다면 production branch는 `main`으로 지정하고, 저장소 원본을 중복 게시하는 Cloudflare Git 자동 운영 배포는 꺼야 합니다.

인증값을 아직 등록하지 않은 동안에는 Cloudflare 작업이 설정 대기로 끝나고 기존 GitHub 배포는 계속됩니다. Cloudflare가 실패해도 기존 GitHub Pages 배포 작업은 독립적으로 실행됩니다. 등록 후에는 기존 예약 분석과 코드 배포가 성공할 때 Cloudflare에도 자동 반영되므로 매번 업로드할 필요가 없습니다. 계좌 조회는 계속 기존 Supabase 소유자 인증을 사용하며, API 비밀키와 SMTP 인증값을 정적 사이트에 올리지 않습니다. 새 주소에서 기존 계정으로 로그인하면 됩니다.

### 주식 공포·탐욕과 시장 참고지표

국내·미국 주식 탭은 시장심리 점수, 관측 추이, 관측일, 출처를 표시합니다. 미국은 CNN 공표값을 먼저 수집하며 수집 실패 시 대표 ETF 기반 자체 지수로 명시하여 대체합니다. 국내는 KODEX 200 기반 자체 산출 지수입니다. 자체 지수는 CNN이나 한국거래소의 공표 지수가 아닙니다.

자체 지수는 RSI14, 50거래일 이동평균 이격률, 20거래일 수익률, 20일 실현변동성의 역방향 백분위를 0~100으로 환산해 같은 가중치로 합산합니다. 산출 방식과 구성점수는 화면에서 펼쳐 확인합니다. 과거 점수는 해당 시점까지의 시세로 계산하며 기존 종목 추천점수에 합산하지 않습니다.

- 미국: Cboe VIX 일별 종가, 연준/FRED 미국 10년 국채 금리, 대표 ETF 추세·고점 대비 하락률, 분석종목의 50일선 상회 비율.
- 국내: 연준/FRED 원·달러 고시환율, 대표 ETF 추세·고점 대비 하락률·20일 실현변동성, 분석종목의 50일선 상회 비율. 환율은 뉴욕 정오 관측값이며 주간 발표 시차가 있습니다.
- 실현변동성은 로그수익률의 표본표준편차를 연간 252거래일 기준으로 환산하며, 옵션의 예상변동성인 VIX·VKOSPI와 구분합니다. 분석종목 비율은 설정된 분석대상 범위의 통계입니다.

수집은 기존 예약 분석에서 수행하며 별도 유료 API 키가 필요하지 않습니다. 각 외부 수집에 제한시간을 적용하고 실패한 값을 0이나 중립으로 바꾸지 않습니다. 휴장일·발표 시차는 관측일로 구분하고 오래된 관측을 표시합니다. CNN 출처: https://www.cnn.com/markets/fear-and-greed · VIX 출처: https://www.cboe.com/tradable_products/vix/vix_historical_data/ · FRED: https://fred.stlouisfed.org/series/DGS10 및 https://fred.stlouisfed.org/series/DEXKOUS

FRED CSV 다운로드가 실패하면 같은 시계열의 공식 페이지, 이어서 연준 원본 H.15(명목 10년 국채 금리)·H.10(한국 원화 환율) 발표를 순서대로 확인합니다. 대체 경로에서도 발표일 대신 실제 관측일을 사용합니다.

### 주식 시장 탐색

국내·미국 주식 페이지의 **시장 탐색**에서 다음 네 화면을 전환합니다. 자료는 기존 매시간 분석·배포에 포함되며 계좌 보유정보는 이 공개 자료와 CSV에 넣지 않습니다.

1. **테마·주도주**: 설정된 종목을 테마로 묶어 같은 관측일의 일간 수익률 단순평균, 대표 ETF 대비 수익률 차이(%p), 상승 종목 비율, 주도주 3개를 표시합니다. 분석 범위·전체 구성종목 대비 수집 수를 표시하며 전체 시장 통계로 간주하지 않습니다. 거래대금과 집중도는 종가×거래량으로 계산한 추정치입니다. Yahoo Finance RSS에서 미국·국내 구성종목을 분리하여 직전 24시간의 관련 제목·원문 링크를 수집합니다. 원문 언어를 유지하며 자동 번역·AI 요약 비용은 발생하지 않습니다. 수집 실패는 뉴스가 없다는 의미와 구분합니다.
2. **조건검색·즐겨찾기**: 현재 분석 종목 안에서 이름·코드·테마·기간별 수익률 범위·RSI·거래량 배수·50/200일 단순이동평균 조건을 조합하고 점수·수익률·RSI·추정 거래대금으로 정렬합니다. 즐겨찾기는 시장별로 현재 브라우저에만 저장합니다. 검색 결과는 공개 시세·지표만 CSV로 내보내며 문자열의 수식 실행을 방지합니다. 1개월은 21거래일, 52주는 252개 일봉 기준입니다. 52주 고점은 일봉 고가, 저점은 저가 기준이며 이력이 부족하면 미수집으로 표시하고 관련 필터에서 제외합니다. 수집 목표는 최근 260개 일봉이며 해외 일봉은 최대 3페이지를 조회합니다. 추천점수 산식에 새 지표를 가산하지 않습니다.
3. **경제일정·지표**: BLS·BEA 공식 iCalendar와 연준 FOMC 회의일을 모아 최근 7일~향후 45일을 표시합니다. 미국 시간대의 서머타임과 KST 변환을 처리합니다. 시간대 없는 시각은 추정하지 않고 FOMC 마지막 회의일에도 발표시각을 임의로 지정하지 않습니다. 금리차는 같은 관측일의 10년·2년 국채 금리만 차감합니다. 추가 지표는 연방기금 실효금리(목표금리와 구분), WTI 현물유(선물과 구분), 연준 광의 달러지수(ICE DXY와 구분)입니다. 경제일정에는 시장 예상치·발표 결과를 아직 연동하지 않습니다.
4. **실적·공시·신규상장**: Nasdaq 미국 실적일정은 미국 동부 날짜 기준 어제~향후 7일의 예상 EPS·전년 EPS·장전/장후 구분을 표시합니다. 기업 확정 일정으로 보장하지 않으며 Nasdaq 일정표에는 실제 당기 EPS·매출이 없어 공시 실적을 별도 표로 제공합니다. 컨센서스와 회계기준이 확인되지 않은 실적 서프라이즈·가이던스는 계산하지 않습니다. SEC는 설정된 미국 분석종목의 최근 90일 공시를 종목당 최대 8건까지 표시합니다. DART는 최근 공개 RSS에 포함된 당일·국내 분석종목 자료만 표시하며 당일 전체 공시가 아닙니다. Nasdaq 공모정보는 지난달~다음달을 수집하고 공모가 확정일·신고일·철회일·추정 예정일을 실제 상장일과 구분합니다. 첫날/현재 수익률은 상장 시세가 검증되지 않아 계산하지 않습니다.

모든 공개 수집은 제한시간과 동시요청 수를 제한하며 일부 제공처가 실패해도 다른 패널은 유지합니다. `stock-research.json`의 `sources`와 화면의 **수집 상태·출처 확인**에서 실패·부분 누락을 확인합니다. 새 유료 서비스나 API 키는 추가하지 않습니다. 옵션 체결·포지션 분석은 무료 원자료·이용 권한을 확보하지 못해 보류하며 모의 숫자나 대체 주가지표를 옵션 데이터로 표시하지 않습니다.

검증: `python -m unittest discover -s tests`, `npm ci --ignore-scripts`, `npm run test:ui`. 공개 원문: https://www.bls.gov/schedule/ · https://www.bea.gov/news/schedule · https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm · https://www.nasdaq.com/market-activity/earnings · https://www.nasdaq.com/market-activity/ipos · https://www.sec.gov/search-filings · https://dart.fss.or.kr/

#### 자동 조회 제한과 이전 성공 수집본

일부 제공처는 실행 환경에 따라 자동 조회에 HTTP 403을 반환할 수 있습니다. 접근 제한을 우회하거나 가짜 최신값을 만들지 않습니다. 수집 실패 시 이미 정상적으로 취득한 공개 관측값을 제한시간 안에서 재사용하고, 패널 상단에 **이전 성공 수집본·원래 수집시각·자동조회 실패**를 표시합니다. 분석 생성시각과 원자료의 성공 수집시각은 다릅니다.

재사용 한도는 BLS 일정 72시간, 미국 실적일정 24시간, SEC 역사 공시·공시 실적 168시간, 공모정보 48시간입니다. 기한 초과·미래 수집시각·시각 없는 기록은 재사용하지 않습니다. 정상 조회 결과가 빈 목록인 경우 과거 기록으로 채우지 않습니다. 매시간 정상 경로로 재시도하며, 원 제공처의 조회 제한이 해소되었다고 보장하지 않습니다.

`config/stock-public-last-success.json`은 실제 성공한 공개 조회 결과이며 예시 데이터가 아닙니다. 각 소스의 `observed_at`에 실제 성공 수집시각을 별도로 보존하므로 소스별 시각이 다를 수 있습니다. 후속 배포에서는 자체 공개 사이트에 남아 있는 더 최근의 성공 수집본도 확인하되 원래의 시각을 유지합니다. 허용된 실행 환경에서 `python scripts/refresh_public_stock_snapshot.py`로 공개 수집본을 갱신한 뒤 해당 JSON을 커밋·배포할 수도 있습니다. 이 명령은 로그인·계좌정보를 읽지 않으며, 실패한 소스의 수집시각을 갱신하지 않습니다. 실적·공시·일정이 최신이라고 단정하려면 각 제공처의 원문을 확인해야 합니다.


#### 실제 공시 실적

**실적·공시·신규상장 → 미국 공시 실적**은 분석대상 미국 종목의 SEC Company Facts에서 실제 공시된 최근 분기·연간 희석 EPS와 매출을 각각 수집합니다. 분기·연간 필터와 종목 검색을 제공하며 USD 단위·회계기준·대상기간·접수일·원문을 표시합니다. US-GAAP과 IFRS를 섞지 않고 분기는 61~121일, 연간은 335~395일 기간으로 구분하며 반기·9개월 누적을 분기 실적으로 쓰지 않습니다. 연간 EPS에서 9개월 누적 EPS를 빼서 4분기 EPS를 만들지 않습니다.

전년 비교는 동일한 공시접수번호·통화·회계태그·기간종류에서 확인되는 전년 값만 사용합니다. EPS가 전년 적자·0이거나 적자로 전환된 경우 흑자전환·적자축소·적자확대 등을 표시하고 백분율로 과장하지 않습니다. 당기 EPS의 실제 0과 미수집 값을 구분합니다. 같은 기간의 매출이 없으면 다른 기간·다른 통화로 대체하지 않습니다. 공시가 정정되면 조회시점까지 공개된 최근 정정값을 우선합니다. 원문 태그가 은행 등 일부 회사의 매출 정의를 포괄하지 못하면 매출은 미수집으로 남깁니다.

`config/sec-identifiers.json`에는 공식 목록·실제 공시에서 확인한 종목–CIK 식별자를 저장합니다. 알려진 종목은 웹사이트의 전체 티커 목록을 매번 내려받지 않고 공식 `data.sec.gov` API를 조회하며 공시 응답의 CIK·티커를 검증합니다. API가 거부하면 거부 상태를 보존하며 접근 제한을 우회하지 않습니다.

`.github/workflows/public-stock-checks.yml`은 수집기 PR에서 비밀값 없이 소수의 공개 응답과 파서 결과를 점검합니다. 제공처 오류 코드·날짜 불일치·자료 형식 오류를 구분하여, 조회 실패를 모두 같은 원인으로 추정하지 않습니다.

Nasdaq 응답 지연은 HTTP 거부와 구분하며 해당 호스트만 25초의 제한시간을 사용합니다. 다른 공개 요청은 12초 제한을 유지하며 무제한 재시도나 차단 우회 경로를 추가하지 않습니다.

## 전체 상장종목 검색

미국 NASDAQ·NYSE·NYSE American, 국내 코스피·코스닥·코넥스의 한국투자증권 공개 종목마스터를 검색합니다. 한글명·영문명·코드 검색과 개별 종목 시세/기술지표 조회는 자동 추천용 소수 종목 목록과 분리되어 있습니다. ETF·ETN·우선주 등은 유형을 표시하며, 장외시장·옵션·신주인수권·비상장 펀드는 이 목록의 범위에 포함하지 않습니다. 목록에 있는 종목도 시세 제공처에서 지원하지 않으면 차트를 조회할 수 없습니다.

- `python -m src.stock_symbols`: 공개 마스터 6개를 하루 한 번 갱신합니다. 매시간 배포 시 이전 배포본 또는 저장소의 최신 성공본을 재사용합니다. 갱신 실패 시 원래 관측시각을 보존하고 화면에 오래된 목록/실패 상태를 표시합니다. 압축파일은 메모리에서 읽고 TLS 검증을 유지합니다.
- `docs/stock-lookup.js`: 선택할 때 기존 공개 차트 서버를 통해 일봉을 조회하고 RSI, MACD, EMA, 거래량 비율을 계산합니다. 최소 관측 수가 부족한 지표는 `—`로 표시하며 종합 추천점수는 새로 부여하지 않습니다. 전체 종목을 일괄 시세 조회하거나 추천 순위에 넣지 않습니다.
- 관심종목은 브라우저에 저장합니다. 계좌 보유종목은 기존 본인 로그인 상태에서만 관심·보유종목 영역에 합칩니다. 페이지가 보이는 동안 5분마다 최대 5종목씩 순차 갱신(수동 갱신은 한 번에 최대 100개)하며 버튼으로 수동 갱신할 수 있습니다. 서버의 짧은 시세 캐시와 제공처 지연이 있을 수 있습니다. 계좌 수량 동기화는 기존 기능을 사용합니다.
- 개별 조회한 종목은 현재 브라우저의 조건검색에서도 사용할 수 있습니다. 전체 상장종목에 대한 서버 측 일괄 조건검색은 아닙니다. 검색 일치 없음, 시세 조회 실패, 이력 부족을 구분합니다. 주식·ETF의 시세는 공개 자료이며 개인 계좌 수량·금액은 이 검색목록이나 공개 분석 JSON으로 내보내지 않습니다.

원본 형식: [한국투자증권 공식 종목코드 예제](https://github.com/koreainvestment/open-trading-api/tree/main/stocks_info).

## 업비트 PC 연동

`upbit-setup.html`에서 설치 프로그램을 내려받습니다. 기존 토스 PC 동기화가 설치된 Windows 계정에서 `install-upbit-sync.cmd`를 실행하고 현재 공인 IP를 업비트에 등록한 뒤, 자산조회 권한의 Access Key와 Secret Key를 입력합니다. 키는 DPAPI로 PC에만 저장되며 업로드되지 않습니다. 조회 결과는 `upbit_local_sync_state`에 본인 소유로 저장하고, 조회 함수에서 기존 계좌 소유자 ID를 검증합니다. 원화·보유 수량·평가금액·일간 등락률을 표시하고 일별 통합 자산기록과 엑셀에도 포함합니다.

07:10 예약과 브라우저의 PC 동기화는 설치한 PC가 켜져 있고 해당 Windows 사용자로 로그인되어 있어야 합니다. 공인 IP 변경 시 허용 IP를 수정해야 합니다. 해당 키의 포켓 잔고를 조회하며 시세가 없으면 0원으로 만들지 않고 미확정으로 표시합니다. `python scripts/package_upbit_sync.py`로 공개 설치 ZIP과 별도 도메인용 JSON 패키지를 갱신합니다. 개인 설정 파일은 패키지에 포함하지 않습니다.
