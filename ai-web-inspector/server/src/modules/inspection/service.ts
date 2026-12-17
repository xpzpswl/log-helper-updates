/**
 * 검수 작업 관리자: 대기열, 동시 실행 제한, 진행률, 중지, 타임아웃, 결과 저장.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { compareInspections, listItem } from './compare.ts';
import { CATEGORIES, type ComparisonResponse, type StartBatchResponse, type CategoryId, type Inspection, type InspectionListItem } from '../../../../shared/types.ts';
import { config } from '../../config.ts';
import { checkLinks, selectLinkTargets } from '../collector/linkChecker.ts';
import { CollectorSession, InspectionAbortedError, PageLoadError } from '../collector/session.ts';
import { applyLocatedRects, runRules, selectorsToLocate, summarize } from '../rules/engine.ts';
import { DEFAULT_PROFILE_ID, hasProfile } from '../rules/profiles.ts';
import { assertUrlAllowed, normalizeInputUrl, UrlPolicyCache, UrlPolicyError } from '../security/urlPolicy.ts';
import { inspectionRepo, screenshotDir } from '../storage/db.ts';

export class RequestError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
  }
}

interface Job {
  inspection: Inspection;
  target: URL;
  controller: AbortController;
  cancelled: boolean;
}

const VALID_CATEGORIES = new Set(CATEGORIES.map((c) => c.id));
const jobs = new Map<string, Job>(); // 대기 중 + 실행 중
const queue: Job[] = [];
let running = 0;

export async function startInspection(input: { url?: unknown; categories?: unknown; profileId?: unknown }): Promise<Inspection> {
  if (typeof input.url !== 'string') throw new RequestError('url 은 문자열이어야 합니다.');
  let target: URL;
  try {
    target = normalizeInputUrl(input.url);
    await assertUrlAllowed(target); // 접수 단계에서 먼저 거절 (실행 중에도 요청마다 다시 검증한다)
  } catch (err) {
    if (err instanceof UrlPolicyError) throw new RequestError(err.message);
    throw err;
  }

  let categories: CategoryId[] = CATEGORIES.map((c) => c.id);
  if (input.categories !== undefined) {
    if (!Array.isArray(input.categories) || input.categories.some((c) => !VALID_CATEGORIES.has(c))) {
      throw new RequestError('categories 값이 올바르지 않습니다.');
    }
    categories = CATEGORIES.map((c) => c.id).filter((id) => (input.categories as string[]).includes(id));
    if (categories.length === 0) throw new RequestError('검수 항목을 하나 이상 선택해 주세요.');
  }

  const profileId = input.profileId === undefined ? DEFAULT_PROFILE_ID : String(input.profileId);
  if (!hasProfile(profileId)) throw new RequestError(`존재하지 않는 프로필입니다: ${profileId}`);
  if (queue.length >= config.maxQueued) throw new RequestError('대기 중인 검수가 너무 많습니다. 잠시 후 다시 시도해 주세요.', 429);

  const inspection: Inspection = {
    id: crypto.randomUUID(),
    url: target.toString(),
    profileId,
    categories,
    status: 'queued',
    progress: { percent: 0, step: '대기 중' },
    createdAt: new Date().toISOString(),
  };
  const job: Job = { inspection, target, controller: new AbortController(), cancelled: false };
  jobs.set(inspection.id, job);
  queue.push(job);
  inspectionRepo.save(inspection);
  pump();
  return inspection;
}

/** 한 번에 받을 수 있는 URL 수 (대기열 한도와 같다) */
export const MAX_BATCH = () => config.maxQueued;

/**
 * 여러 URL 을 한 번에 접수한다. 각 URL 은 단건 검수와 같은 검증을 거치며,
 * 일부가 거절되어도 나머지는 접수한다 (대기열이 차면 그 뒤 URL 은 거절).
 */
export async function startBatch(input: { urls?: unknown; categories?: unknown; profileId?: unknown }): Promise<StartBatchResponse> {
  if (!Array.isArray(input.urls) || input.urls.length === 0 || input.urls.some((u) => typeof u !== 'string')) {
    throw new RequestError('urls 는 URL 문자열 배열이어야 합니다.');
  }
  const urls = [...new Set((input.urls as string[]).map((u) => u.trim()).filter(Boolean))];
  if (urls.length === 0) throw new RequestError('검수할 URL 을 입력해 주세요.');
  if (urls.length > MAX_BATCH()) throw new RequestError(`한 번에 최대 ${MAX_BATCH()}개까지 검수할 수 있습니다.`);
  const items: StartBatchResponse['items'] = [];
  for (const url of urls) {
    try {
      const i = await startInspection({ url, categories: input.categories, profileId: input.profileId });
      items.push({ url, id: i.id });
    } catch (err) {
      if (!(err instanceof RequestError)) throw err;
      items.push({ url, error: err.message });
    }
  }
  return { items };
}

function pump(): void {
  while (running < config.maxConcurrent && queue.length > 0) {
    const job = queue.shift()!;
    if (job.cancelled) continue;
    running++;
    void runJob(job).finally(() => {
      running--;
      jobs.delete(job.inspection.id);
      pump();
    });
  }
}

async function runJob(job: Job): Promise<void> {
  const { inspection, controller } = job;
  const started = Date.now();
  const categories = new Set(inspection.categories);
  const policy = new UrlPolicyCache();
  const dir = screenshotDir(inspection.id);
  const progress = (percent: number, step: string) => {
    inspection.progress = { percent: Math.max(inspection.progress.percent, Math.min(99, Math.round(percent))), step };
  };

  inspection.status = 'running';
  progress(1, '준비 중');
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, config.jobTimeoutMs);

  const session = new CollectorSession({ categories, signal: controller.signal, policy, screenshotDir: dir, onProgress: progress });
  try {
    const snapshot = await session.collect(job.target);

    if (categories.has('resource')) {
      const { urls, skipped } = selectLinkTargets(snapshot.dom.links, snapshot.page.finalUrl);
      snapshot.linkCheckSkipped = skipped;
      progress(78, `링크 확인 (0/${urls.length})`);
      snapshot.linkChecks = await checkLinks(urls, policy, controller.signal, (done, total) =>
        progress(78 + (done / Math.max(1, total)) * 12, `링크 확인 (${done}/${total})`),
      );
      if (controller.signal.aborted) throw new InspectionAbortedError();
      if (skipped > 0) snapshot.notices.push(`링크가 많아 ${urls.length}개만 확인했습니다 (${skipped}개 생략).`);
    }

    progress(92, '검수 규칙 실행');
    const results = await runRules(snapshot, categories, inspection.profileId);

    progress(96, '오류 위치 계산');
    applyLocatedRects(results, await session.locate(selectorsToLocate(results)));

    inspection.page = snapshot.page;
    inspection.results = results;
    inspection.screenshots = snapshot.screenshots;
    inspection.notices = snapshot.notices;
    inspection.summary = summarize(results, Date.now() - started);
    inspection.status = 'completed';
    inspection.progress = { percent: 100, step: '완료' };
  } catch (err) {
    if (job.cancelled) {
      inspection.status = 'cancelled';
      inspection.error = '사용자가 검수를 중지했습니다.';
    } else if (timedOut) {
      inspection.status = 'failed';
      inspection.error = `검수 제한 시간(${Math.round(config.jobTimeoutMs / 1000)}초)을 초과했습니다.`;
    } else if (err instanceof PageLoadError || err instanceof UrlPolicyError) {
      inspection.status = 'failed';
      inspection.error = err.message;
    } else {
      console.error(`[inspection:${inspection.id}]`, err);
      inspection.status = 'failed';
      inspection.error = `검수 중 오류가 발생했습니다: ${String((err as Error)?.message ?? err).split('\n')[0].slice(0, 300)}`;
    }
    inspection.progress = { percent: inspection.progress.percent, step: '종료' };
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  } finally {
    clearTimeout(timer);
    await session.close(); // 브라우저·프록시 자원 정리
    inspection.finishedAt = new Date().toISOString();
    inspectionRepo.save(inspection);
  }
}

export function cancelInspection(id: string): boolean {
  const job = jobs.get(id);
  if (!job) return false;
  job.cancelled = true;
  job.controller.abort();
  if (job.inspection.status === 'queued') {
    const i = queue.indexOf(job);
    if (i !== -1) queue.splice(i, 1);
    job.inspection.status = 'cancelled';
    job.inspection.error = '사용자가 검수를 중지했습니다.';
    job.inspection.finishedAt = new Date().toISOString();
    inspectionRepo.save(job.inspection);
    jobs.delete(id);
  }
  return true;
}

export function getInspection(id: string): Inspection | null {
  return jobs.get(id)?.inspection ?? inspectionRepo.get(id);
}

/**
 * 이전 검수와 비교. baseId 를 주지 않으면 같은 주소의 완료된 검수 중 이번보다 먼저 한 것을
 * (같은 프로필을 우선해) 고른다. 비교할 검수가 없으면 base 가 null 인 응답.
 */
export function getComparison(id: string, baseId?: string): ComparisonResponse | null {
  const target = getInspection(id);
  if (!target) return null;
  if (target.status !== 'completed') throw new RequestError('완료된 검수만 비교할 수 있습니다.', 409);
  const candidates = inspectionRepo.list(500).filter((i) => i.id !== id && i.url === target.url && i.status === 'completed');
  let baseItem: InspectionListItem | undefined;
  if (baseId) {
    baseItem = candidates.find((c) => c.id === baseId);
    if (!baseItem) throw new RequestError('같은 주소의 완료된 검수만 비교 대상으로 고를 수 있습니다.', 400);
  } else {
    const earlier = candidates.filter((c) => c.createdAt < target.createdAt);
    baseItem = earlier.find((c) => c.profileId === target.profileId) ?? earlier[0];
  }
  const base = baseItem ? inspectionRepo.get(baseItem.id) : null;
  if (!base) {
    return { target: listItem(target), base: null, candidates, notes: [], scoreDelta: null, rules: [], unchangedCount: 0 };
  }
  return compareInspections(base, target, candidates);
}

export function listInspections(): InspectionListItem[] {
  return inspectionRepo.list().map((item) => {
    const live = jobs.get(item.id)?.inspection;
    return live ? { ...item, status: live.status, progress: live.progress } : item;
  });
}

export async function deleteInspection(id: string): Promise<boolean> {
  if (jobs.has(id)) throw new RequestError('진행 중인 검수는 먼저 중지해 주세요.', 409);
  const ok = inspectionRepo.delete(id);
  await fs.rm(screenshotDir(id), { recursive: true, force: true }).catch(() => undefined);
  return ok;
}

/** 서버 종료 시 실행 중인 브라우저를 모두 정리한다 */
export function abortAll(): void {
  for (const job of jobs.values()) {
    job.cancelled = true;
    job.controller.abort();
  }
}
