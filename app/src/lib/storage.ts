import { itemKeys, matchKeys, referencedIds, remapState } from './sourceUpdate'
import { EMPTY_STATE, type CurationState, type Source, type TransferFile } from './types'

const STATE_KEY = 'agis-curation:v1'

export function loadState(): CurationState {
  try {
    const raw = localStorage.getItem(STATE_KEY)
    if (raw) return { ...structuredClone(EMPTY_STATE), ...JSON.parse(raw) }
  } catch { /* storage blocked or bad JSON */ }
  return EMPTY_STATE
}

/** Returns false when the browser refuses to store (private mode, quota). */
export function saveState(state: CurationState): boolean {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state))
    return true
  } catch {
    return false
  }
}

export function countChanges(st: CurationState) {
  return {
    hidden: Object.keys(st.hidden).length,
    groups: Object.keys(st.groups).length,
    duplicates: Object.keys(st.duplicates).length,
    edits: Object.keys(st.edits ?? {}).length,
    stores: Object.keys(st.stores ?? {}).length,
    assigned: Object.keys(st.storeOf ?? {}).length,
    tags: Object.keys(st.tags ?? {}).length,
    tagged: Object.keys(st.tagsOf ?? {}).length,
  }
}

/* ---------- transfer between instances ---------- */

export function buildTransfer(st: CurationState, src: Source, byTweak: (id: string) => string): TransferFile {
  const refs: Record<string, string> = {}, keys: Record<string, string> = {}
  const all = itemKeys(src)
  for (const id of referencedIds(st)) { refs[id] = byTweak(id); keys[id] = all.get(id) ?? '' }
  return {
    format: 'agis-curation',
    version: 1,
    exportedAt: new Date().toISOString(),
    source: { file: src.meta.file, sha256: src.meta.sha256 },
    state: {
      version: 1, hidden: st.hidden, groups: st.groups, duplicates: st.duplicates, edits: st.edits ?? {},
      stores: st.stores ?? {}, storeOf: st.storeOf ?? {}, tags: st.tags ?? {}, tagsOf: st.tagsOf ?? {},
    },
    refs,
    keys,
  }
}

export interface ImportPlan {
  file: TransferFile
  sameSource: boolean
  state: CurationState // ids already re-mapped to this source
  kept: number
  remapped: number
  lost: string[] // ids that could not be found
}

/**
 * Re-map item ids of a transfer file to the loaded source.
 * Files with item keys are matched by key (see lib/sourceUpdate.ts).
 * Older files: an id stays when the item at that id has the same TweakDB ID,
 * otherwise the item is looked up by TweakDB ID in the same sheet.
 */
export function planImport(raw: unknown, src: Source): ImportPlan {
  const file = raw as TransferFile
  if (!file || file.format !== 'agis-curation' || file.version !== 1 || !file.state) {
    throw new Error('Not an AGIS curation file')
  }
  const sameSource = file.source?.sha256 === src.meta.sha256
  let kept = 0, remapped = 0
  const lost: string[] = []
  const map = new Map<string, string | null>()
  const count = (id: string, out: string | null) => {
    if (!out) lost.push(id)
    else if (out === id) kept++
    else remapped++
    map.set(id, out)
    return out
  }

  let resolve: (id: string) => string | null
  if (file.keys && Object.keys(file.keys).length) {
    const match = matchKeys(Object.values(file.keys), itemKeys(src))
    resolve = (id) => map.has(id) ? map.get(id)! : count(id, match.get(file.keys![id] ?? '') ?? null)
  } else {
    const byId = new Map<string, string>() // id -> tweakId
    const byTweak = new Map<string, string>() // sheet|tweakId -> id (first match)
    for (const sh of src.sheets) for (const it of sh.items) {
      byId.set(it.id, it.tweakId)
      const k = `${sh.name}|${it.tweakId}`
      if (it.tweakId && !byTweak.has(k)) byTweak.set(k, it.id)
    }
    resolve = (id) => {
      if (map.has(id)) return map.get(id)!
      const ref = file.refs?.[id] ?? ''
      let out: string | null = null
      if (byId.has(id) && (sameSource || byId.get(id) === ref)) out = id
      else if (ref) out = byTweak.get(`${id.split(':')[0]}|${ref}`) ?? null
      return count(id, out)
    }
  }
  const state = remapState(file.state, resolve)
  return { file, sameSource, state, kept, remapped, lost }
}

/** Merge b into a. On conflict b wins; groups sharing members are joined. */
export function mergeStates(a: CurationState, b: CurationState): CurationState {
  const out: CurationState = structuredClone({ ...a, edits: a.edits ?? {}, stores: a.stores ?? {}, storeOf: a.storeOf ?? {}, tags: a.tags ?? {}, tagsOf: a.tagsOf ?? {} })
  Object.assign(out.tags, structuredClone(b.tags ?? {}))
  for (const [id, tids] of Object.entries(b.tagsOf ?? {})) out.tagsOf[id] = [...new Set([...(out.tagsOf[id] ?? []), ...tids])]
  Object.assign(out.stores, structuredClone(b.stores ?? {}))
  Object.assign(out.storeOf, b.storeOf ?? {})
  for (const [id, cols] of Object.entries(b.edits ?? {})) out.edits[id] = { ...out.edits[id], ...cols }
  Object.assign(out.hidden, b.hidden)
  Object.assign(out.duplicates, b.duplicates)
  for (const [gid, g] of Object.entries(b.groups)) {
    // drop the members from any group they are in now, then add b's group
    for (const og of Object.values(out.groups)) og.members = og.members.filter((m) => !g.members.includes(m))
    out.groups[gid] = structuredClone(g)
  }
  for (const [gid, g] of Object.entries(out.groups)) if (g.members.length < 2) delete out.groups[gid]
  return out
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
