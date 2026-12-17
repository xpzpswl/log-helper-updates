import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '../..');

function intEnv(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : fallback;
}

function listEnv(name: string): string[] {
  return (process.env[name] ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export const config = {
  projectRoot,
  host: process.env.AWI_HOST ?? '127.0.0.1',
  port: intEnv('AWI_PORT', 4000),
  dataDir: path.resolve(process.env.AWI_DATA_DIR ?? path.join(projectRoot, 'data')),
  webDist: path.join(projectRoot, 'web', 'dist'),
  profilesDir: path.join(projectRoot, 'server', 'src', 'profiles'),
  /** 선언형 사용자 정의 규칙(JSON) 디렉터리 */
  customRulesDir: process.env.AWI_CUSTOM_RULES_DIR?.trim() || path.join(projectRoot, 'server', 'src', 'custom-rules'),
  fixturesDir: path.join(projectRoot, 'fixtures'),

  /** 동시에 실행할 수 있는 검수 수 */
  maxConcurrent: intEnv('AWI_MAX_CONCURRENT', 2),
  /** 대기열 최대 길이 */
  maxQueued: intEnv('AWI_MAX_QUEUED', 10),
  /** 검수 1건 전체 제한 시간 */
  jobTimeoutMs: intEnv('AWI_JOB_TIMEOUT_MS', 180_000),
  /** 페이지 이동 제한 시간 */
  navigationTimeoutMs: intEnv('AWI_NAV_TIMEOUT_MS', 30_000),

  /** 링크 검사 */
  linkCheck: {
    maxLinks: intEnv('AWI_LINK_MAX', 80),
    concurrency: intEnv('AWI_LINK_CONCURRENCY', 6),
    perHostConcurrency: 2,
    timeoutMs: intEnv('AWI_LINK_TIMEOUT_MS', 8_000),
    maxRedirects: 5,
  },

  /** 스크린샷 최대 높이(px). 넘으면 잘라서 저장 */
  screenshotMaxHeight: 12_000,

  /**
   * 개발/테스트 전용: SSRF 정책 예외로 허용할 host:port 목록 (정확히 일치).
   * 예) AWI_ALLOW_PRIVATE_HOSTS=127.0.0.1:4100
   * 기본값은 비어 있으며, 로컬/사설 주소는 모두 차단된다.
   */
  allowPrivateHosts: listEnv('AWI_ALLOW_PRIVATE_HOSTS'),

  /**
   * 아웃바운드 프록시 (선택). 지정하면 브라우저와 링크 검사가 이 프록시를 경유한다.
   * 회사 프록시 뒤에서 실행할 때 사용한다. 기본은 미사용.
   */
  outboundProxy: process.env.AWI_OUTBOUND_PROXY?.trim() || '',
};

export type AppConfig = typeof config;
