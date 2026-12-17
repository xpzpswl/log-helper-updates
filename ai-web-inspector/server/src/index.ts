import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { config } from './config.ts';
import { apiErrorHandler, apiRouter } from './modules/inspection/routes.ts';
import { abortAll } from './modules/inspection/service.ts';

const app = express();
app.disable('x-powered-by');

// 로컬 전용 도구: Host 헤더를 검증해 DNS rebinding 으로 다른 사이트가 API 를 호출하는 것을 막는다.
const allowedHosts = new Set([`localhost:${config.port}`, `127.0.0.1:${config.port}`, `[::1]:${config.port}`, 'localhost:5173', '127.0.0.1:5173']);
app.use((req, res, next) => {
  if (config.host !== '127.0.0.1' || allowedHosts.has(String(req.headers.host).toLowerCase())) return next();
  res.status(403).json({ error: '허용되지 않은 Host 입니다.' });
});
// 다른 출처의 페이지가 브라우저를 통해 상태 변경 요청을 보내는 것을 막는다 (CORS 미허용 + Origin 검사).
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (!origin || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  try {
    if (allowedHosts.has(new URL(origin).host.toLowerCase())) return next();
  } catch {
    /* 잘못된 Origin */
  }
  res.status(403).json({ error: '허용되지 않은 출처입니다.' });
});

app.use(express.json({ limit: '32kb' }));
app.use('/api', apiRouter);
app.use('/api', (_req, res) => void res.status(404).json({ error: '존재하지 않는 API 입니다.' }));

if (fs.existsSync(path.join(config.webDist, 'index.html'))) {
  app.use(express.static(config.webDist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(config.webDist, 'index.html')));
} else {
  app.get('/', (_req, res) => {
    res.type('text/plain; charset=utf-8').send('API 서버가 실행 중입니다. 화면은 `npm run dev` (http://localhost:5173) 또는 `npm run build` 후 다시 접속하세요.');
  });
}
app.use(apiErrorHandler);

const server = app.listen(config.port, config.host, () => {
  console.log(`AI Web Inspector 서버: http://${config.host === '127.0.0.1' ? 'localhost' : config.host}:${config.port}`);
  if (config.allowPrivateHosts.length) console.log(`[주의] SSRF 정책 예외 허용 목록: ${config.allowPrivateHosts.join(', ')}`);
  if (config.outboundProxy) console.log(`아웃바운드 프록시 사용: ${new URL(config.outboundProxy).host}`);
});

function shutdown(): void {
  abortAll();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
