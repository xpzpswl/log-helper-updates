/**
 * 테스트 페이지 서버 (개발/테스트 전용). 실제 검수 대상처럼 동작하는 정상/오류 페이지를 제공한다.
 */
import type http from 'node:http';
import express from 'express';
import { config } from './config.ts';

function hugeBmp(width = 1600, height = 900): Buffer {
  const row = width * 3;
  const size = 54 + row * height;
  const b = Buffer.alloc(size);
  b.write('BM');
  b.writeUInt32LE(size, 2);
  b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14);
  b.writeInt32LE(width, 18);
  b.writeInt32LE(height, 22);
  b.writeUInt16LE(1, 26);
  b.writeUInt16LE(24, 28);
  b.writeUInt32LE(row * height, 34);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = 54 + y * row + x * 3;
      b[o] = 180;
      b[o + 1] = ((x * 255) / width) | 0;
      b[o + 2] = ((y * 255) / height) | 0;
    }
  }
  return b;
}

export function startFixturesServer(port = 4100): Promise<http.Server> {
  const app = express();
  let bmp: Buffer | null = null;
  app.get('/redirect', (_req, res) => res.redirect(302, '/redirect2'));
  app.get('/redirect2', (_req, res) => res.redirect(302, '/good/'));
  app.get('/redirect-internal', (_req, res) => res.redirect(302, 'http://169.254.169.254/latest/meta-data/'));
  app.get('/bad/server-error', (_req, res) => void res.status(500).send('Internal Server Error'));
  app.get('/bad/api/fail', (_req, res) => void res.status(500).json({ error: 'fail' }));
  app.get('/bad/img/huge.bmp', (_req, res) => void res.type('image/bmp').send((bmp ??= hugeBmp())));
  app.get('/gateway-error', (_req, res) => void res.status(502).type('text/plain').send('upstream request failed'));
  app.get('/not-html', (_req, res) => void res.type('application/json').send('{"ok":true}'));
  app.use(express.static(config.fixturesDir, { extensions: ['html'] }));
  return new Promise((resolve) => {
    const server = app.listen(port, '127.0.0.1', () => resolve(server));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.AWI_FIXTURES_PORT ?? 4100);
  await startFixturesServer(port);
  console.log(`테스트 페이지: http://127.0.0.1:${port}/good/  ·  http://127.0.0.1:${port}/bad/`);
}
