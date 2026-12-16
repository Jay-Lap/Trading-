# 온팟(onpod)에서 상시 실행

- 앱 이름: `binance-team-bot` · 형태: 봇/워커(`--shape worker`) · 플랜: **hobby (0.5vCPU·512MB, 상시 가동 최저가)**
- 서버 위치: 대한민국 → 바이낸스 선물 시세 정상 접속 확인 (2026-11-09)
- 비용: 약 ₩22/시간 ≈ **월 ₩16,000**. 고정 IP·디스크·DB 는 안 씀 (최소 비용)
- 거래 기록·계좌 상태: 버킷 `trading-bot-records` 에 저장 (저장 ₩45/GB·월 — 기록은 몇 KB 라 사실상 0원)
  - `trading-bot/<모드>/journal.jsonl` (거래 기록) · `trading-bot/<모드>/state.json` (가상계좌·손절가·일일손실)
- 무료 티어는 봇에 쓸 수 없음 (30분 뒤 절전 → 다시 안 깨어남)

## CLI 준비 (윈도우 PowerShell)

```
irm https://onpod.ai/install.ps1 | iex
onpod login --token <console.onpod.ai 에서 만든 API 키>
```

## 자주 쓰는 명령

| 하고 싶은 것 | 명령 |
|---|---|
| 로그 보기 | `onpod app logs binance-team-bot --tail 100` |
| 설정 보기 (값은 가려짐) | `onpod app env list binance-team-bot` |
| 잔액·하루 비용 | `onpod balance` |
| 잠시 멈추기 (컴퓨트 요금 0) | `onpod app pause binance-team-bot` |
| 다시 켜기 | `onpod app resume binance-team-bot` |
| 코드 바꾼 뒤 반영 | 저장소 폴더에서 `onpod app update binance-team-bot --build .` |
| 완전히 지우기 | `onpod app rm binance-team-bot` (버킷 기록은 남음 · 다시 배포 시 `--attach-bucket trading-bot-records` 로 이어감) |

## 데모 계좌(testnet)로 바꾸기

```
onpod app env set binance-team-bot MODE=testnet BINANCE_API_KEY=데모키 BINANCE_API_SECRET=데모시크릿
```
→ 자동 재시작. 로그에 `시세 출처: 바이낸스 선물`, 진입 시 `거래소 손절 주문 설정` 이 나오는지 확인.

## 실계좌로 바꾸기 (데모 확인 후에만)

1. 고정 IP 켜기 — 최소 비용은 공유 IP:
   ```
   onpod app egress enable binance-team-bot shared     # 약 ₩27,000/월
   onpod app egress show binance-team-bot              # 여기 나온 IP 를 바이낸스 API 키 허용 IP 로 등록
   ```
   ⚠ 켠 뒤 `onpod app restart binance-team-bot` 을 해야 실제로 그 IP 로 나갑니다 (2026-11-09 확인: 재시작 전엔 예전 IP).
   확인: `onpod exec binance-team-bot -- node -e "fetch('https://api.ipify.org').then(r=>r.text()).then(console.log)"`
   계좌가 커지면 전용 IP(`dedicated`, 약 ₩94,500/월)로 변경.
   현재 공유 고정 IP: 13.124.46.39
2. 바이낸스 실계좌 API 키: Enable Futures 만 · 출금 끔 · 위 IP 만 허용
3. 첫 실계좌 설정 (아주 소액 · SOL 만 · 포지션 1개):
   ```
   onpod app env set binance-team-bot MODE=live LIVE_CONFIRM=I_UNDERSTAND_REAL_MONEY_LOSS SYMBOLS=SOLUSDT MAX_OPEN_POSITIONS=1 MAX_NOTIONAL_USDT=15 RISK_PER_TRADE_PCT=1 BINANCE_API_KEY="..." BINANCE_API_SECRET="..."
   ```
   - 선물 지갑 약 30 USDT 기준. BTC 는 최소 주문금액이 커서 소액으로는 리스크 봇이 거부하므로 SOL 로 시작.
   - 첫 진입 후 바이낸스 앱 → 선물 → 미체결 주문(조건부/TP·SL)에 손절·익절이 걸렸는지 확인.

## 알아둘 점

- 서버가 재시작돼도 버킷에서 기록·상태를 복원해 이어갑니다 (가상 계좌 포함).
  매 판단 후, 거래 때, 종료 신호(SIGTERM) 때 버킷에 올립니다. 업로드가 실패해도 매매는 멈추지 않고 다음 틱에 재시도.
- 거래 기록 내려받기:
  ```
  onpod exec binance-team-bot -- cat data/paper/journal.jsonl
  ```
  (모드에 따라 paper / testnet / live)
- 긴급 정지: `onpod app pause binance-team-bot` 후 바이낸스 앱에서 직접 청산
  (pause 만 하면 포지션은 거래소 손절/익절 주문이 계속 보호)
- PC 자동 실행(`docs/WINDOWS.md`)과 **동시에 돌리지 마세요** (같은 키로 두 봇이 주문)

## 자동 단계 (AUTO_TIERS=1, 2026-11-10 적용)

| 단계 | 조건 | 설정 |
|---|---|---|
| 빨리 키우기 | 잔고 50 USDT 미만 | 위험 5% · 진입 최대 20 USDT · SOL |
| 안정권 | 잔고가 한 번이라도 50 이상 | 위험 2% · 진입 최대 = 잔고 · SOL |
| 확장 | 잔고가 한 번이라도 300 이상 | 위험 2% · BTC·ETH·SOL · 동시 3개(같은 방향 2개) |

- 한 번 올라간 단계는 내려가지 않음 (state.json 의 tierHigh). 전환 시 로그에 `자동 단계 전환` 이 찍힘.
- 백테스트 (22.99 USDT 시작, 3년): 고정 5% 54.5 → 자동 단계 57.6 USDT, 최대 낙폭 21.8%.

## 운영 기능 (2026-11-11 추가)

- **거래소 쪽 체결 감지 (버그 수정):** 바이낸스에서 손절·익절이 체결되면, 봇이 다음 틱(20초 이내)에 알아채고
  실제 체결가·실현손익·수수료로 `CLOSE` 를 기록하고, 남은 반대편 주문(예: 익절 후 남은 손절)을 취소. 새 진입 직전에도 남은 주문을 먼저 정리.
- **수수료·슬리피지 기록:** 진입·청산마다 바이낸스 체결 내역(userTrades)의 실제 수수료와 체결가를 기록.
  슬리피지 = 결정 시점 가격 대비 체결가 차이(+ = 불리).
- **일일 보고서 (총괄):** 매일 09:00 KST 첫 틱에 전날(UTC) 보고서를 `reports/YYYY-MM-DD.md` 로 저장(버킷에도).
  맨 위에 **손실 거래와 원인**, 다음 수익 거래, 진입 내역, 수수료·펀딩비·순손익, 현재 포지션·단계.
  보기: `onpod exec binance-team-bot -- cat data/live/reports/YYYY-MM-DD.md`
- **유동성 급감 청산 (위험):** 15분마다 1시간봉으로 "최근 6시간 거래량 < 직전 24시간의 6시간 평균 × 20%" 이면 즉시 청산.
  3년 데이터: SOL 0회, BTC 10일, ETH 12일(조용한 주말). 끄기: `LIQ_EXIT=0`, 기준: `LIQ_DROP_PCT`.
- 보류: 탐색(상위 10종목)·검토·포지션 ≤ 잔고 6% 규칙은 잔고가 커지면 추가. 예측 시장은 폐기.

## 결정 기록 (2026-11-12 추가, grok-trader 프롬프트에서 채택)

- `decisions.jsonl`: 4시간 판단마다 종목별 결정을 한 줄씩 — `ENTER`(진입) · `HOLD`(신호 없음) · `KEEP`(보유 유지) ·
  `VETO`(리스크 봇/한도가 막음, 이유 포함) · `CLOSE`(위원회 반대 청산). 위원회 확신·ADX·4명 투표·가격·손절·익절도 같이.
- 보기: `onpod exec binance-team-bot -- tail -n 20 data/live/decisions.jsonl` (버킷에도 저장)
- 채택하지 않은 것: 새 솔라나 토큰 스캐너, 온체인 안전검사, Grok 위험점수, 밈코인용 손절/익절 — 메이저 선물 봇과 맞지 않음.

## 1단계 크기 변경 (2026-11-14, 사용자 요청: 증거금 = 잔고 절반)

- `TIER1_RISK_PCT=6`, `TIER1_NOTIONAL_PCT=150` → 3배에서 진입 금액 ≈ 잔고 × 1.5 (24 USDT 기준 약 36 USDT), 한 번 손절 약 -6%.
- 백테스트 (24.11 USDT 시작, SOL 3년): 이전(5%·20 USDT) 62.0 USDT·낙폭 21.0% → 변경 후 79.4 USDT·낙폭 32.6%.
- 3개월 구간 72개: 중간값 26.9 → 28.0, 최악 16.7 → 14.6 USDT.

## 2026-11-23 보완
- 유동성 급감 기준 20% → **10%**: 11/22 주말 새벽 한산함(평소의 19%)에 SOL 숏이 청산됨(+1.209 USDT).
  선물 1시간봉 3년: 20% 기준 2일(모두 주말), 10% 기준 0일.
- 바이낸스 조회(GET)는 네트워크 일시 오류·5xx 때 최대 2번 재시도 (주문 POST/DELETE 는 중복 위험 때문에 재시도 안 함).
- 버킷 업로드는 일시 오류 때 2초 후 한 번 재시도.

## 2026-12-16 반영
- 시장 심리 기록: 4시간마다 `sentiment.jsonl` (펀딩비·OI·개인/큰손 롱 비율·테이커 비율). 매매에 영향 없음. 끄기: `RECORD_SENTIMENT=0`.
- 위험 분석(Barra 방식): 새 캔들마다 BTC/ETH/SOL 상관·변동성 계산 → `status.json` 의 `book`. 직접 보기: `npm run riskcheck`.
- 성과 지표: 일일 보고서 6번 항목 (승률·손익비·낙폭, 30일 뒤 샤프·소르티노·월별 수익).
- 대시보드: 별도 무료 웹앱 `team-bot-dashboard` (https://team-bot-dashboard.onpod.ai). 바이낸스 키 없음, 버킷 `trading-bot/live/` 을 1분마다 복사해서 보여 줌.
  봇은 5분마다 `status.json` 을 버킷에 올림. 비밀번호가 없으면 잠김(503). 비밀번호 넣기(본인이 직접):
  `onpod app env set team-bot-dashboard DASHBOARD_PASSWORD=8자이상비밀번호`
  30분 안 보면 잠들고(비용 0), 접속하면 몇 초 뒤 깨어남.
- QuantDesk(트레이딩 데스크): 대시보드 앱 이미지 `trading-dashboard:qdN` (`Dockerfile.quantdesk`, 실행 `python3 quantdesk/run-dashboard.py`).
  - 빌드/배포: `onpod build . -f Dockerfile.quantdesk -t trading-dashboard:qdN` → `onpod app update team-bot-dashboard --image onpod://trading-dashboard:qdN --command "python3 quantdesk/run-dashboard.py"`
  - 주소: `QD_PATH`(기본 /quant). `QD_HOME=1` 이면 첫 화면(/)도 QuantDesk, 옛 화면은 `/classic`. 주소를 바꿀 때 `QD_OLD_PATH=/옛주소` 를 주면 새 주소로 넘겨 줌.
  - 되돌리기: `onpod app rollback team-bot-dashboard` (직전 이미지 `onpod://trading:latest`, 명령 `node src/dashboard.js`). 코드 기준점: git 태그 `dashboard-before-quantdesk`.
  - 무료 자료: alternative.me, DefiLlama, Coinbase, Deribit, Binance 공개 API (키 없음). 주식: Naver/Nasdaq/Yahoo (지연·세션 표시).
- 연구 도구: `npm run quant -- perf|lookahead|montecarlo|stability|volsize [SYMBOL]` (실계좌와 무관).
