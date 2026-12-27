/**
 * 약 이름 사전 보관(폰 안 IndexedDB). 서버 GET /v1/drugs/dict를 7일에 한 번만 받는다(약 1MB, 와이파이 구분은 하지 않음).
 * 단, 앱 판 확인(/v1/app/version)이 알려 준 사전 판이 받아 둔 판과 다르면 바로 받는다(F-06, APP-CMN-09).
 * 사진에서 읽은 글은 서버로 보내지 않는다 — 사전만 받아 폰 안에서 맞춘다(drugDict.ts).
 * 받기·열기가 실패해도 사진 읽기는 사전 없이 그대로 된다.
 */
import { DrugDict, type DictFile } from './drugDict'
import { setting } from './settings'

const DB = 'dana-ocr'
const STORE = 'dict'
const KEY = 'v1'
/** 약 사전 받기 주기(ms) — 설정 drug_dict_refresh_days(기본 7일) */
export const refreshMs = () => setting('drug_dict_refresh_days') * 24 * 3600 * 1000

interface Saved {
  fetchedAt: number
  file: DictFile
  /** 받을 때 서버가 알려 준 사전 판(없으면 모름) */
  etag?: string | null
}

const LATEST = 'dana.drugDict.latest'

/** 앱 판 확인 응답의 drug_dict(사전 판)를 적어 둔다. 다음 refreshDict가 받아 둔 판과 비교한다 */
export function noteDictVersion(etag: string | null | undefined) {
  if (!etag) return
  try {
    localStorage.setItem(LATEST, etag)
  } catch {
    /* 없음 */
  }
}

/** 서버가 알려 준 사전 판 */
export function latestVersion(): string | null {
  try {
    return localStorage.getItem(LATEST)
  } catch {
    return null
  }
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

/** 받은 지 7일이 지났거나, 없거나, 서버 사전 판이 바뀌었으면 새로 받는다. 실패해도 조용히 넘어간다 */
export function refreshDict(fetchFile: () => Promise<DictFile | null>, now = Date.now()): Promise<void> {
  refreshing ??= (async () => {
    const saved = await read().catch(() => null)
    const latest = latestVersion()
    const sameVersion = !latest || saved?.etag === latest
    if (saved && now - saved.fetchedAt < refreshMs() && sameVersion) return
    const file = await fetchFile().catch(() => null)
    if (!file?.items?.length) return
    await write({ fetchedAt: now, file, etag: latest })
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
