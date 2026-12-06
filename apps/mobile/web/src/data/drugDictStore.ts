/**
 * 약 이름 사전 보관(폰 안 IndexedDB). 서버 GET /v1/drugs/dict를 7일에 한 번만 받는다(약 1MB, 와이파이 구분은 하지 않음).
 * 사진에서 읽은 글은 서버로 보내지 않는다 — 사전만 받아 폰 안에서 맞춘다(drugDict.ts).
 * 받기·열기가 실패해도 사진 읽기는 사전 없이 그대로 된다.
 */
import { DrugDict, type DictFile } from './drugDict'

const DB = 'dana-ocr'
const STORE = 'dict'
const KEY = 'v1'
export const REFRESH_MS = 7 * 24 * 3600 * 1000

interface Saved {
  fetchedAt: number
  file: DictFile
}

let mem: DrugDict | null = null
let opening: Promise<DrugDict | null> | null = null
let refreshing: Promise<void> | null = null

function open(): Promise<IDBDatabase | null> {
  return new Promise((res) => {
    if (typeof indexedDB === 'undefined') return res(null)
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => res(req.result)
    req.onerror = () => res(null)
  })
}

async function read(): Promise<Saved | null> {
  const db = await open()
  if (!db) return null
  return new Promise((res) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY)
    req.onsuccess = () => res((req.result as Saved | undefined) ?? null)
    req.onerror = () => res(null)
  })
}

async function write(v: Saved): Promise<void> {
  const db = await open()
  if (!db) return
  await new Promise<void>((res) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(v, KEY)
    tx.oncomplete = () => res()
    tx.onerror = () => res()
  })
}

/** 받아 둔 사전(없으면 null). 한 번 열면 메모리에 둔다 */
export function loadDict(): Promise<DrugDict | null> {
  if (mem) return Promise.resolve(mem)
  opening ??= read()
    .then((s) => (s?.file?.items?.length ? (mem = new DrugDict(s.file)) : null))
    .catch(() => null)
    .finally(() => {
      opening = null
    })
  return opening
}

/** 받은 지 7일이 지났거나 없으면 새로 받는다. 실패해도 조용히 넘어간다 */
export function refreshDict(fetchFile: () => Promise<DictFile | null>, now = Date.now()): Promise<void> {
  refreshing ??= (async () => {
    const saved = await read().catch(() => null)
    if (saved && now - saved.fetchedAt < REFRESH_MS) return
    const file = await fetchFile().catch(() => null)
    if (!file?.items?.length) return
    await write({ fetchedAt: now, file })
    mem = new DrugDict(file)
  })().finally(() => {
    refreshing = null
  })
  return refreshing
}

/** 시험용: 메모리 비우기 */
export function resetDictMemory() {
  mem = null
}
