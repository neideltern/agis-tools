import type { CurationState } from './types'

/*
 * The changes on the server: data/agis.db (see docs/database.md).
 * The server is the main copy. localStorage is a cache: the tool works with it alone when the
 * server has no database (old server, no network).
 */

const STATE_PARTS = ['hidden', 'groups', 'duplicates', 'edits', 'stores', 'storeOf', 'tags', 'tagsOf'] as const
const BACKUP_PREFIX = 'agis-curation:v1:backup-'
export const REVISION_KEY = 'agis-curation:v1:revision'

export interface ServerState { revision: number; state: CurationState | null }

/** GET /api/state. null: the server has no database (404) or cannot be reached. */
export async function fetchServerState(): Promise<ServerState | null> {
  try {
    const r = await fetch('/api/state', { cache: 'no-store' })
    if (!r.ok) return null
    const j = (await r.json()) as ServerState
    return typeof j?.revision === 'number' ? j : null
  } catch {
    return null
  }
}

export type PutResult =
  | { kind: 'ok'; revision: number; updatedAt: string }
  | { kind: 'conflict'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'offline' }

export async function putServerState(state: CurationState, baseRevision: number): Promise<PutResult> {
  let r: Response
  try {
    r = await fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseRevision, state, client: location.host }),
    })
  } catch {
    return { kind: 'offline' }
  }
  let j: { revision?: number; updatedAt?: string; error?: string } = {}
  try { j = await r.json() } catch { /* not JSON */ }
  if (r.ok && typeof j.revision === 'number') return { kind: 'ok', revision: j.revision, updatedAt: j.updatedAt ?? '' }
  if (r.status === 409) return { kind: 'conflict', message: j.error ?? 'The data changed' }
  if (r.status === 404 || r.status === 501) return { kind: 'offline' } // server without the database
  return { kind: 'error', message: j.error ?? `HTTP ${r.status}` }
}

/** JSON with sorted object keys, to compare two states. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`
  }
  return JSON.stringify(v ?? null)
}

export function sameChanges(a: CurationState, b: CurationState) {
  return STATE_PARTS.every((k) => stable(a[k] ?? {}) === stable(b[k] ?? {}))
}

export function hasChanges(st: CurationState) {
  return STATE_PARTS.some((k) => Object.keys(st[k] ?? {}).length > 0)
}

/** Keep a copy of the browser state before the server state replaces it. Only one backup is kept. */
export function backupLocal(st: CurationState) {
  try {
    const old = Object.keys(localStorage).filter((k) => k.startsWith(BACKUP_PREFIX))
    localStorage.setItem(BACKUP_PREFIX + new Date().toISOString().replace(/[:.]/g, '-'), JSON.stringify(st))
    for (const k of old) localStorage.removeItem(k)
  } catch { /* storage blocked or full */ }
}

export function loadRevision() {
  try { return Number(localStorage.getItem(REVISION_KEY) ?? 0) || 0 } catch { return 0 }
}

export function saveRevision(rev: number) {
  try { localStorage.setItem(REVISION_KEY, String(rev)) } catch { /* storage blocked */ }
}
