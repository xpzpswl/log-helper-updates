# 인계 문서 (HANDOFF)

다음 AI 개발 에이전트를 위한 요약입니다. 작업 규칙은 [../AGENTS.md](../AGENTS.md).

## 현재 상태 (2026-12-17)

Phase 1 완료, Phase 2 대부분 완료. 실행 가능한 상태이며 `npm run check` 가 통과합니다. 상세는 [PROGRESS.md](PROGRESS.md), 계획은 [ROADMAP.md](ROADMAP.md).

## 빠른 시작

```bash
npm install && npx playwright install chromium
npm run check                       # 타입 + 빌드 + 테스트
npm run build && npm run start:fixtures   # http://localhost:4000 에서 http://127.0.0.1:4100/bad/ 검수
```

## 꼭 알아야 할 것

1. **수집과 판정 분리**: 브라우저 조작은 `collector/session.ts` + `collector/inpage.js`(페이지 안에서 실행되는 순수 JS) 에서만. 규칙(`rules/definitions/*`)은 수집된 사실만 읽습니다.
2. **원본 vs 렌더링**: `ctx.$raw`(줄 번호 있음, 원본 수집 실패 시 null) / `ctx.$dom`. 원본 구조 오류는 `sourceAnalysis.ts`(HTMLHint 토크나이저)에서 브라우저 보정 전 기준으로 계산합니다.
3. **모든 외부 요청은 정책을 거칩니다**: 브라우저 → `EgressProxy`, 서버 → `safeFetch`. 새 요청 경로를 직접 만들지 마세요.
4. **테스트 페이지 계약**: `fixtures/good/` 은 오류 0건이어야 하고, `server/test/inspection.test.ts` 가 `fixtures/bad/` 의 검출 결과를 규칙별로 단언합니다.
5. 로컬 주소는 기본 차단됩니다. 테스트/개발 시에만 `AWI_ALLOW_PRIVATE_HOSTS` (스크립트 `start:fixtures`, `dev:fixtures` 가 자동 설정).
6. `node:sqlite` 는 Node 22.13+ 필요. 실험적 API 경고는 npm 스크립트의 `--no-warnings=ExperimentalWarning` 로 숨깁니다.

## 추천 다음 작업 (우선순위 순)

1. 실제 공개 사이트 여러 곳으로 검수해 오탐 튜닝 계속 (특히 `responsive/overlap`, `responsive/clipped-content`, `html/semantic`). 수동 실행: `cd server && AWI_OUTBOUND_PROXY=<프록시> npx tsx test/run-many.ts <url...> [--full]`. 진행 상황은 PROGRESS.md 의 "남은 것" 참고
2. 비반응형 규칙의 해상도별 하이라이트 좌표 (`session.locate` 를 해상도마다 호출)
3. 선언형 JSON 커스텀 규칙 (selector + 조건) — 기업별 규칙을 코드 없이 추가
4. 이전 검수와의 비교(diff) 화면
5. 여러 URL 일괄 검수 (대기열은 이미 있음)
6. AI Provider 실제 구현 (사용자 동의 UI 포함)
