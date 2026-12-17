# AGENTS.md — AI 개발 에이전트 작업 규칙

이 프로젝트는 Codex, Claude Code 등 여러 AI 개발 에이전트가 이어서 개발합니다. 작업 전 이 문서와 `docs/HANDOFF.md` 를 먼저 읽으세요.

## 작업 시작 시

1. `docs/HANDOFF.md` → `docs/PROGRESS.md` 순서로 읽고 현재 상태를 파악합니다.
2. `npm install` 후 `npm run check` 가 통과하는지 확인합니다. 실패하면 원인부터 해결합니다.

## 원칙

- **가짜 결과 금지**: 하드코딩·목업 결과를 실제 검수 결과처럼 표시하지 않습니다. 판정할 수 없으면 `manual`(수동 확인) 또는 `skipped`(해당 없음)를 반환합니다.
- **완료 기준**: 구현하지 못한 기능을 완료로 표시하지 않습니다. 테스트로 확인한 것만 완료로 기록합니다.
- **보안 정책 유지**: `server/src/modules/security/` 의 SSRF 방어를 우회하거나 약화하지 않습니다. 새 네트워크 요청 경로를 추가하면 반드시 `UrlPolicyCache`/`safeFetch`/`EgressProxy` 를 거치게 합니다.
- **외부 전송 금지**: 검수 대상 소스코드를 외부 AI·서비스로 자동 전송하는 코드를 넣지 않습니다 (`docs/ARCHITECTURE.md` AI 확장 참고).
- **민감 정보 저장 금지**: 쿠키, 인증 헤더, 비밀번호를 DB·로그·보고서에 저장하지 않습니다.
- 기존 파일·데이터를 임의로 삭제하지 않습니다. 비용 발생, 외부 배포, 보안 정책 변경은 사용자 승인 후 진행합니다.

## 코드 규칙

- TypeScript strict. 서버·화면이 공유하는 타입은 `shared/types.ts` 에만 둡니다.
- 서버는 기능별 모듈(`server/src/modules/<기능>`), 화면은 FSD 레이어(`app → pages → widgets → features → entities → shared`, 아래 방향으로만 import).
- 검수 로직은 Rule 단위로 `server/src/modules/rules/definitions/` 에 추가합니다 (`docs/RULES.md`).
- 사용자에게 보이는 문구는 한국어로 작성합니다.
- 규칙을 추가·수정하면 `fixtures/` 테스트 페이지와 `server/test/inspection.test.ts` 기대값을 함께 갱신합니다. 정상 페이지(`/good/`)는 항상 오류 0건이어야 합니다.

## 작업 종료 시

`docs/PROGRESS.md` 와 `docs/HANDOFF.md` 에 다음을 기록합니다.

- 한 일 / 변경 파일 / 테스트 결과
- 미해결 문제와 다음 작업
