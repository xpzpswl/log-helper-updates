# AI Web Inspector

URL을 입력하면 실제 브라우저(Playwright/Chromium)로 페이지에 접속해 **HTML 구조, 웹 접근성, 이미지·링크, CSS·반응형, JavaScript·네트워크, SEO** 문제를 자동으로 찾아 주는 로컬 실행용 웹 검수 도구입니다.

- 모든 검수는 **규칙 기반**으로 동작합니다. 외부 AI API를 호출하지 않으며 검수 대상 소스를 외부로 보내지 않습니다.
- 결과는 대시보드에서 카테고리·등급별로 보고, JSON / CSV / 인쇄용 HTML 보고서로 내려받을 수 있습니다.
- 해상도 6종 스크린샷과 문제 위치 하이라이트, 로딩 성능 지표(LCP·CLS·FCP·TTFB), HTTPS 인증서 진단을 제공합니다.
- 같은 주소를 다시 검수하면 **이전 검수와 비교**(새 문제·악화·개선·해결됨)를 보여 주고 보고서에도 담습니다.
- 한 번에 **여러 URL**(최대 10개)을 검수할 수 있습니다. 입력란 오른쪽의 "여러 URL"을 켜고 한 줄에 하나씩 입력합니다.
- 기업별 기준은 **프로필(JSON)** 과 **사용자 정의 규칙(JSON)** 으로 코드 수정 없이 추가합니다. ([docs/RULES.md](docs/RULES.md))

![검수 대시보드 화면](docs/screenshot-dashboard.png)

## 요구 사항

| 항목 | 버전 |
| --- | --- |
| Node.js | **22.13 이상** (내장 SQLite `node:sqlite` 사용) |
| npm | 10 이상 |
| OS | Windows 10/11, macOS, Linux |

## 설치

```bash
cd ai-web-inspector
npm install
npx playwright install chromium   # 검수용 브라우저 다운로드 (최초 1회)
```

> 회사망 등에서 브라우저 다운로드가 막히면 `PLAYWRIGHT_DOWNLOAD_HOST` 설정 또는 IT 부서에 문의하세요.

## 실행

### 사용하기 (권장)

```bash
npm run build      # 화면 빌드 (최초 1회, 화면 코드를 고친 뒤에도 다시 실행)
npm start          # 서버 실행
```

브라우저에서 **http://localhost:4000** 에 접속합니다.

### 개발 모드 (화면 수정 시 자동 반영)

```bash
npm run dev
```

화면: **http://localhost:5173** (API는 4000번 포트로 자동 연결)

### 테스트 페이지로 체험하기

로컬 주소(localhost, 127.0.0.1)는 보안 정책상 기본적으로 검수할 수 없습니다. 함께 들어 있는 테스트 페이지를 검수해 보려면:

```bash
npm run build
npm run start:fixtures     # 또는 개발 모드: npm run dev:fixtures
```

그다음 화면에서 다음 주소를 검수합니다.

- 정상 페이지: `http://127.0.0.1:4100/good/` → 오류 0건, 100점이 나와야 합니다.
- 오류 페이지: `http://127.0.0.1:4100/bad/` → 카테고리별로 심어 둔 문제가 검출됩니다.

## 검증 명령

```bash
npm run typecheck   # 서버·화면 타입 검사
npm test            # 단위 + 실제 브라우저 통합 테스트
npm run check       # 위 두 가지 + 화면 빌드
```

## 설정 (환경 변수)

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `AWI_PORT` | `4000` | 서버 포트 |
| `AWI_DATA_DIR` | `./data` | SQLite DB, 스크린샷 저장 위치 |
| `AWI_MAX_CONCURRENT` | `2` | 동시에 실행할 검수 수 |
| `AWI_JOB_TIMEOUT_MS` | `180000` | 검수 1건 제한 시간 |
| `AWI_NAV_TIMEOUT_MS` | `30000` | 페이지 접속 제한 시간 |
| `AWI_LINK_MAX` | `80` | 페이지당 확인할 최대 링크 수 |
| `AWI_CUSTOM_RULES_DIR` | `server/src/custom-rules` | 선언형 사용자 정의 규칙(JSON) 폴더. 형식은 [docs/RULES.md](docs/RULES.md#선언형-사용자-정의-규칙-json) |
| `AWI_ALLOW_PRIVATE_HOSTS` | (없음) | **개발/테스트 전용.** SSRF 차단 예외로 허용할 `host:port` 목록 (쉼표 구분) |
| `AWI_OUTBOUND_PROXY` | (없음) | 회사 프록시 뒤에서 실행할 때 사용할 아웃바운드 HTTP 프록시. 브라우저 요청·링크 검사·인증서 진단이 모두 이 프록시를 거칩니다(접근 정책 검사는 그 전에 먼저 적용). 프록시가 거절한 호스트는 "실행 환경에서 차단되어 확인하지 못한 요청"으로 따로 표시됩니다 |

## 문서

- [docs/PRD.md](docs/PRD.md) 요구사항 · [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 구조 · [docs/RULES.md](docs/RULES.md) 검수 규칙과 추가 방법
- [docs/ROADMAP.md](docs/ROADMAP.md) 개발 계획 · [docs/PROGRESS.md](docs/PROGRESS.md) 진행 상황 · [docs/HANDOFF.md](docs/HANDOFF.md) 인계 문서
- [AGENTS.md](AGENTS.md) AI 개발 에이전트 작업 규칙
