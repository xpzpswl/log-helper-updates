/**
 * SQLite 저장소 (Node 내장 node:sqlite 사용 — 네이티브 빌드가 필요 없다).
 * 검수 이력과 결과(JSON)를 저장한다. 인증정보·쿠키·요청 헤더는 저장하지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Inspection, InspectionListItem } from '../../../../shared/types.ts';
import { config } from '../../config.ts';

fs.mkdirSync(config.dataDir, { recursive: true });
const db = new DatabaseSync(path.join(config.dataDir, 'inspector.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS inspections (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    profile_id TEXT NOT NULL,
    categories TEXT NOT NULL,
    status TEXT NOT NULL,
    error TEXT,
    created_at TEXT NOT NULL,
    finished_at TEXT,
    summary TEXT,
    detail TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_inspections_created ON inspections (created_at DESC);
`);

// 서버가 검수 도중 종료된 기록 정리
db.prepare(`UPDATE inspections SET status = 'failed', error = '서버가 재시작되어 검수가 중단되었습니다.', finished_at = ? WHERE status IN ('queued', 'running')`).run(
  new Date().toISOString(),
);

interface Row {
  id: string;
  url: string;
  profile_id: string;
  categories: string;
  status: string;
  error: string | null;
  created_at: string;
  finished_at: string | null;
  summary: string | null;
  detail: string | null;
}

function toListItem(row: Row): InspectionListItem {
  const status = row.status as InspectionListItem['status'];
  return {
    id: row.id,
    url: row.url,
    profileId: row.profile_id,
    categories: JSON.parse(row.categories),
    status,
    progress: { percent: status === 'completed' ? 100 : 0, step: '' },
    error: row.error ?? undefined,
    createdAt: row.created_at,
    finishedAt: row.finished_at ?? undefined,
    summary: row.summary ? JSON.parse(row.summary) : undefined,
  };
}

const upsert = db.prepare(`
  INSERT INTO inspections (id, url, profile_id, categories, status, error, created_at, finished_at, summary, detail)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET status = excluded.status, error = excluded.error, finished_at = excluded.finished_at,
    summary = excluded.summary, detail = excluded.detail
`);

export const inspectionRepo = {
  save(i: Inspection): void {
    const detail = i.results ? JSON.stringify({ page: i.page, results: i.results, screenshots: i.screenshots, notices: i.notices }) : null;
    upsert.run(i.id, i.url, i.profileId, JSON.stringify(i.categories), i.status, i.error ?? null, i.createdAt, i.finishedAt ?? null, i.summary ? JSON.stringify(i.summary) : null, detail);
  },

  list(limit = 100): InspectionListItem[] {
    const rows = db
      .prepare('SELECT id, url, profile_id, categories, status, error, created_at, finished_at, summary, NULL AS detail FROM inspections ORDER BY created_at DESC LIMIT ?')
      .all(limit) as unknown as Row[];
    return rows.map(toListItem);
  },

  get(id: string): Inspection | null {
    const row = db.prepare('SELECT * FROM inspections WHERE id = ?').get(id) as unknown as Row | undefined;
    if (!row) return null;
    return { ...toListItem(row), ...(row.detail ? JSON.parse(row.detail) : {}) };
  },

  delete(id: string): boolean {
    return db.prepare('DELETE FROM inspections WHERE id = ?').run(id).changes > 0;
  },
};

export function screenshotDir(id: string): string {
  return path.join(config.dataDir, 'screenshots', id);
}
