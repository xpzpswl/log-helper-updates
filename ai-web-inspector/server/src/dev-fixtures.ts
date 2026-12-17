export {};

/**
 * 개발용: 테스트 페이지 서버(4100)를 함께 띄우고, SSRF 예외로 127.0.0.1:4100 만 허용한 채 검수 서버를 실행한다.
 * 환경 변수 설정 방식이 OS 마다 달라(Windows) 스크립트로 처리한다.
 */
process.env.AWI_ALLOW_PRIVATE_HOSTS = [process.env.AWI_ALLOW_PRIVATE_HOSTS, '127.0.0.1:4100'].filter(Boolean).join(',');
const { startFixturesServer } = await import('./fixtures-server.ts');
await startFixturesServer(4100);
console.log('테스트 페이지: http://127.0.0.1:4100/good/  ·  http://127.0.0.1:4100/bad/');
await import('./index.ts');
