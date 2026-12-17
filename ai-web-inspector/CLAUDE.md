# CLAUDE.md

공통 개발 규칙은 [AGENTS.md](AGENTS.md) 를 따릅니다. 작업 전 `AGENTS.md` 와 `docs/HANDOFF.md` 를 읽으세요.

- 검증: `npm run check` (타입 검사 + 화면 빌드 + 테스트)
- 테스트 페이지와 함께 실행: `npm run build && npm run start:fixtures` → http://localhost:4000 에서 `http://127.0.0.1:4100/bad/` 검수
