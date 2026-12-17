# 아키텍처

## 구성

```
ai-web-inspector/
├─ shared/types.ts            서버·화면 공용 타입과 상수 (카테고리, 해상도, 결과 형식)
├─ server/                    Node.js + Express + TypeScript (tsx 로 직접 실행)
│  ├─ src/index.ts            HTTP 서버, 정적 화면 제공, Host/Origin 검사
│  ├─ src/config.ts           환경 변수 설정
│  ├─ src/modules/
│  │  ├─ security/            urlPolicy(SSRF 정책) · egressProxy(브라우저 전용 프록시) · safeFetch(링크 확인)
│  │  ├─ collector/           Playwright 수집기 · inpage.js(페이지 안 측정 스크립트) · linkChecker
│  │  ├─ rules/               규칙 엔진 · registry · profiles · customRules(JSON 규칙) · definitions/<카테고리>.ts
│  │  ├─ inspection/          작업 대기열·진행률·중지 · 이전 검수 비교(compare) · REST 라우트
│  │  ├─ storage/             SQLite (node:sqlite)
│  │  ├─ report/              JSON / CSV / 인쇄용 HTML
│  │  └─ ai/                  AI Provider 인터페이스 (기본: 미사용)
│  ├─ src/profiles/*.json     검수 프로필
│  ├─ src/custom-rules/*.json 선언형 사용자 정의 규칙
│  └─ test/                   단위·통합 테스트 (node:test)
├─ web/                       React + TypeScript + Vite + Tailwind CSS v4 (FSD)
│  └─ src/ app · pages · widgets · features · entities · shared
├─ fixtures/                  정상/오류 테스트 페이지
└─ data/                      (실행 시 생성) inspector.db, screenshots/
```

## 검수 처리 흐름

```
POST /api/inspections
  └─ URL 정규화(view-source: 제거, 스킴 보완) → SSRF 정책 1차 검사 → 대기열 등록 (202 응답)
        │  동시 실행 2건, 대기 10건 제한
        ▼
  CollectorSession (검수 1건당 Chromium 1개 + EgressProxy 1개 — 세션 격리)
   1. 페이지 이동 (load 대기, 실패 시 사유 분류, load 타임아웃이면 받은 범위로 계속)
   2. 원본 HTML = 메인 문서 응답 본문 (브라우저 보정 전)
   3. 끝까지 스크롤(지연 로딩) → 렌더링 DOM 직렬화 + 이미지/링크/버튼 사실 수집
   4. axe-core 실행 (한국어 메시지)
   5. 6개 해상도 순회: 레이아웃 측정 + 전체 페이지 스크린샷(JPEG)
        ▼
  linkChecker: 링크 중복 제거 → 최대 80개, 동시 6 / 호스트당 2, 8초 타임아웃, HEAD→GET 재시도
        ▼
  rules/engine: 카테고리·프로필 필터 → 규칙 실행 → 원본 줄 번호 매핑
        ▼
  session.locate: 스크린샷을 찍은 해상도마다 발견 요소의 좌표를 다시 측정(하이라이트용)
        ▼
  summarize(점수) → SQLite 저장 → GET /api/inspections/:id 로 화면이 폴링
```

"수집"과 "판정"을 분리한 것이 핵심입니다. 수집기는 사실만 모으고 오류 여부는 규칙이 결정하므로, 규칙은 브라우저 없이 순수 함수처럼 동작하고 새 규칙 추가가 쉽습니다.

## 보안 설계 (SSRF)

| 단계 | 방어 |
| --- | --- |
| 입력 | http/https 만, `user:pass@` 금지, 2048자 제한, 프로필·카테고리 화이트리스트 검증 |
| 주소 정책 (`urlPolicy`) | 호스트명 차단(localhost, *.local, *.internal, 점 없는 이름, 메타데이터 이름) + DNS 해석 결과 **전부**가 공인 unicast 인지 확인 (`ipaddr.js` range). 10진수·16진수 IP, IPv4-mapped IPv6 포함 |
| 브라우저 (`egressProxy`) | Chromium 의 모든 요청(메인 문서, 리다이렉트 목적지, 하위 리소스, iframe, WebSocket)을 검수 전용 로컬 프록시로 보냄. 프록시가 요청마다 정책을 검사하고 **검증한 IP 로 직접 연결** → DNS rebinding 방지. 차단 내역은 결과에 표시 |
| 링크 확인 (`safeFetch`) | 리다이렉트 자동 추적 금지, hop 마다 재검증, 연결 시점 DNS lookup 결과 재검증, 본문 폐기 |
| 인증서 진단 (`tlsCheck`) | 정책을 통과한 주소에만, 검증한 IP 로 연결. 핸드셰이크만 하고 요청은 보내지 않음 |
| 상위 프록시 (`AWI_OUTBOUND_PROXY`) | 정책 검사를 먼저 한 뒤 상위 프록시로 전달. 상위 프록시가 거절한 연결은 사이트 오류가 아닌 "실행 환경 차단"으로 따로 기록 |
| 사용자 정의 규칙 | 서버 관리자가 둔 JSON 만 읽음(API 로 받지 않음). 정해진 검사 유형만 지원하고 코드를 실행하지 않음. 정규식 길이·플래그·적용 텍스트 길이 제한 |
| 브라우저 격리 | 검수마다 새 브라우저·컨텍스트, Service Worker 차단, 다운로드 차단, 팝업 자동 닫기, 대화상자 자동 닫기, WebRTC 비프록시 UDP 차단 |
| 자원 | 검수 제한 시간 180초, 중지 시 AbortSignal 로 브라우저·프록시·소켓 정리, 서버 종료 시 전체 정리 |
| API | 127.0.0.1 에만 바인딩, Host 헤더 검사(DNS rebinding), 비 GET 요청의 Origin 검사(CSRF), JSON 32KB 제한 |
| 보고서 | HTML 보고서는 모든 값 이스케이프 + `Content-Security-Policy: default-src 'none'`. CSV 수식 주입 방지 |
| 저장 | 쿠키·헤더·인증정보 저장 안 함. 원본 HTML 전체는 저장하지 않고 결과 스니펫만 저장 |

개발·테스트 시에만 `AWI_ALLOW_PRIVATE_HOSTS=host:port` 로 특정 로컬 주소를 정확히 일치하는 경우에만 예외 허용합니다.

## 화면 (FSD)

| 레이어 | 내용 |
| --- | --- |
| `app` | 진입점, 전역 스타일(Tailwind v4 `@theme`) |
| `pages/inspector` | 단일 대시보드 페이지 조립 |
| `widgets` | history-panel(이력), summary-panel(요약), result-list(상세 결과), screenshot-viewer(스크린샷·하이라이트) |
| `features` | start-inspection(입력·진행률·중지), result-filter(카테고리·등급·검색), export-report(보고서) |
| `entities/inspection` | API 호출, 폴링 훅, 상태 배지 |
| `shared` | API 클라이언트, 포맷 유틸, Button/Card/CodeBlock |

공용 타입은 `@contract` 별칭으로 `shared/types.ts` 를 가져옵니다.

## AI 확장 지점

`server/src/modules/ai/provider.ts` 의 `AiProvider` 인터페이스(오류 설명, 수정 코드 제안, 문구 검수, 요약 등)를 구현해 `registerAiProvider()` 로 교체합니다. 기본값은 아무것도 하지 않는 `NoopAiProvider` 이며, 현재 어떤 코드도 AI 를 호출하지 않습니다.

- 모든 메서드는 `AiRequestContext.userConsented` 를 받습니다. 사용자가 명시적으로 요청·동의한 경우에만 외부로 전송해야 합니다.
- `sendsDataExternally` 로 로컬 LLM 과 외부 서비스를 구분해 화면에서 안내할 수 있게 합니다.

## 기술 선택 메모 (요구 스택 대비 변경 사항)

| 항목 | 선택 | 이유 |
| --- | --- | --- |
| SQLite 드라이버 | Node 내장 `node:sqlite` | `better-sqlite3` 는 네이티브 빌드가 필요해 Windows 사용자 PC에서 설치 실패가 잦음. Node 22.13+ 에 내장되어 추가 설치가 없음 (실험적 API 경고는 실행 스크립트에서 숨김) |
| 서버 실행 | `tsx` 로 TypeScript 직접 실행 | 별도 빌드 단계 없이 로컬 실행. 타입 검사는 `tsc --noEmit` |
| 닫히지 않은 태그/중첩 검사 | HTMLHint 의 토크나이저(`HTMLParser`) + 자체 스택 분석 | Cheerio(parse5)·브라우저는 잘못된 마크업을 자동 보정해 원래 오류를 볼 수 없음. HTMLHint 기본 규칙은 생략 가능한 닫는 태그 등에서 오탐이 많아 토크나이저만 사용 |
| HTTP 클라이언트 | `undici` | 연결 시점 DNS lookup 을 가로채 IP 를 재검증할 수 있음 |
| 테스트 | `node:test` | 추가 의존성 없음 |
