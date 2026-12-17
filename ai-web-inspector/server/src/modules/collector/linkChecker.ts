/**
 * 페이지 안의 링크 대상이 살아 있는지 확인한다.
 * 중복 제거, 전체/호스트별 동시 요청 제한, 타임아웃, 최대 개수 제한을 적용한다.
 */
import { config } from '../../config.ts';
import { safeFetch } from '../security/safeFetch.ts';
import type { UrlPolicyCache } from '../security/urlPolicy.ts';
import type { LinkCheck, LinkFact } from './types.ts';

function stripHash(u: string): string {
  const i = u.indexOf('#');
  return i === -1 ? u : u.slice(0, i);
}

export function selectLinkTargets(links: LinkFact[], pageUrl: string): { urls: string[]; skipped: number } {
  const self = stripHash(pageUrl);
  const unique = new Set<string>();
  for (const link of links) {
    if (!link.resolved || !/^https?:\/\//i.test(link.resolved)) continue;
    const url = stripHash(link.resolved);
    if (url === self) continue; // 같은 페이지 앵커는 별도 규칙에서 검사
    unique.add(url);
  }
  const all = Array.from(unique);
  const max = config.linkCheck.maxLinks;
  return { urls: all.slice(0, max), skipped: Math.max(0, all.length - max) };
}

export async function checkLinks(
  urls: string[],
  policy: UrlPolicyCache,
  signal: AbortSignal,
  onProgress: (done: number, total: number) => void,
): Promise<LinkCheck[]> {
  const { concurrency, perHostConcurrency, timeoutMs, maxRedirects } = config.linkCheck;
  const results: LinkCheck[] = [];
  const pending = [...urls];
  const active = new Map<string, number>();
  let done = 0;

  const hostOf = (u: string) => {
    try {
      return new URL(u).host;
    } catch {
      return '';
    }
  };

  const takeNext = (): string | undefined => {
    const i = pending.findIndex((u) => (active.get(hostOf(u)) ?? 0) < perHostConcurrency);
    return i === -1 ? undefined : pending.splice(i, 1)[0];
  };

  const checkOne = async (url: string): Promise<LinkCheck> => {
    const opts = { timeoutMs, maxRedirects, policy, signal };
    let result = await safeFetch(url, { ...opts, method: 'HEAD' });
    // HEAD 를 지원하지 않거나 봇을 차단하는 서버가 많으므로 실패 시 GET 으로 한 번 더 확인한다.
    if (!result.ok && result.failure !== 'blocked') {
      const retry = await safeFetch(url, { ...opts, method: 'GET' });
      if (retry.status !== null || result.status === null) result = retry;
    }
    return { url, result };
  };

  const worker = async (): Promise<void> => {
    while (pending.length > 0) {
      if (signal.aborted) return;
      const url = takeNext();
      if (!url) {
        await new Promise((r) => setTimeout(r, 50)); // 같은 호스트 요청이 끝나길 기다린다
        continue;
      }
      const host = hostOf(url);
      active.set(host, (active.get(host) ?? 0) + 1);
      try {
        results.push(await checkOne(url));
      } catch {
        if (signal.aborted) return;
        results.push({ url, result: { ok: false, status: null, finalUrl: url, redirects: [], failure: 'network', error: 'unknown' } });
      } finally {
        active.set(host, (active.get(host) ?? 1) - 1);
        onProgress(++done, urls.length);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  return results;
}
