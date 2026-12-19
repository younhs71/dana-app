// 앱 결과 만들기: 에뮬레이터가 쓴 <사진>.lines.json(ML Kit 줄)을 앱과 같은 parseEnvelope로 해석해
// <사진>.app.json 을 쓴다. 해석 규칙만 바꿨을 때는 사진을 다시 읽지 않고 이것만 다시 돈다.
//   node --experimental-strip-types scripts/ocr_eval/parse.mts <lines 폴더> <app 폴더> [오늘 YYYY-MM-DD] [--passes 1,2,3]
// --passes: 어느 읽기를 쓸지(1 원본, 2 잘라 키우기, 3 대비). 없으면 줄 결과에 있는 것 모두
// --nano: 기기 안 Gemini Nano가 정리한 약 표(<사진>.lines.json의 "nano")를 앱 결과로(같은 사전 맞추기)
// --mix: 약 목록(몇 개·어느 약)은 Nano, 칸 값은 지금 규칙. Nano 약마다 이름이 가장 비슷한 규칙 약(유사도 0.6 이상)의
//   1회 양·단위·횟수·일수를 쓰고, 규칙에 없는 칸만 Nano 값으로 채운다. Nano와 짝이 없는 규칙 약은 버린다. Nano가 없는 사진은 규칙 그대로
// --dict <파일>: 약 이름 사전(GET /v1/drugs/dict 응답, gzip 풀린 JSON)으로 이름 맞추기까지(폰과 같은 drugDict.ts)
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  parseEnvelope,
  type Envelope,
  type OcrLine,
} from "../../apps/mobile/web/src/data/envelope.ts";
import {
  DrugDict,
  checkNames,
  mergeEchoes,
  type DictFile,
} from "../../apps/mobile/web/src/data/drugDict.ts";
import { coreName, similarity, type Result } from "./common.mts";

const args = process.argv.slice(2);
const pi = args.indexOf("--passes");
const passes = pi >= 0 ? new Set(args[pi + 1].split(",").map(Number)) : null;
if (pi >= 0) args.splice(pi, 2);
const ni = args.indexOf("--nano");
const useNano = ni >= 0;
if (useNano) args.splice(ni, 1);
const mi = args.indexOf("--mix");
const useMix = mi >= 0;
if (useMix) args.splice(mi, 1);
const di = args.indexOf("--dict");
const dict =
  di >= 0
    ? new DrugDict(JSON.parse(readFileSync(args[di + 1], "utf8")) as DictFile)
    : null;
if (di >= 0) args.splice(di, 2);
const [linesDir, appDir, todayArg] = args;
if (!linesDir || !appDir) {
  console.error("쓰는 법: parse.mts <lines 폴더> <app 폴더> [오늘]");
  process.exit(2);
}
const today = todayArg ?? new Date().toISOString().slice(0, 10);
mkdirSync(appDir, { recursive: true });
let n = 0;
let failed = 0;
for (const f of readdirSync(linesDir).filter((x) =>
  x.endsWith(".lines.json"),
)) {
  const raw = JSON.parse(readFileSync(join(linesDir, f), "utf8")) as {
    file: string;
    lines?: OcrLine[];
    error?: string;
    nano?: string;
    nanoError?: string;
  };
  const file = raw.file ?? f.replace(/\.lines\.json$/, "");
  let out: Result & { error?: string; ms?: number };
  if (raw.error || !raw.lines) {
    failed++;
    out = { file, meds: [], received: null, error: raw.error ?? "줄 없음" };
  } else if (useNano && !raw.nano) {
    failed++;
    out = {
      file,
      meds: [],
      received: null,
      error: raw.nanoError ?? "nano 없음",
    };
  } else {
    const lines = passes
      ? raw.lines.filter((l) => passes.has(l.p ?? 1))
      : raw.lines;
    const e = useNano
      ? fromNano(raw)
      : useMix && raw.nano
        ? mix(parseEnvelope(lines, today), fromNano(raw))
        : parseEnvelope(lines, today);
    // 약마다 값이 하나라도 있는 사진(표·약마다 적힌 봉투)은 빈 칸을 사진 전체 값으로 채우지 않는다(틀린 값보다 빈 칸)
    const perTimes = e.meds.some((m) => m.times !== null);
    const perDays = e.meds.some((m) => m.days !== null);
    out = {
      file,
      kind: null,
      meds: mergeEchoes(checkNames(e, dict)).map((m) => ({
        name: m.name,
        dose_amount: m.amount,
        dose_unit: m.unit,
        // 약마다 값이 있으면 그것, 없으면 사진 전체 값
        times_per_day: perTimes ? m.times : e.timesPerDay,
        days: perDays ? m.days : e.days,
        // 사전 맞추기 결과(--dict 일 때만)
        ...(dict
          ? {
              item_seq: m.itemSeq ?? null,
              how: m.how ?? null,
              needs_check: m.needsCheck,
              suggest: m.suggest ?? null,
            }
          : {}),
      })),
      received: e.received,
      hospital_kind: e.hospital ? "병원" : e.pharmacy ? "약국" : null,
    };
  }
  writeFileSync(join(appDir, file + ".app.json"), JSON.stringify(out, null, 1));
  n++;
}
console.log(`해석 ${n}장 (읽기 실패 ${failed}장) → ${appDir}`);

/** 약 목록은 Nano(n), 칸 값은 규칙(r). 짝은 이름 유사도가 높은 순서로 하나씩 */
function mix(r: Envelope, n: Envelope): Envelope {
  if (n.meds.length === 0) return r;
  const pairs: { i: number; j: number; s: number }[] = [];
  n.meds.forEach((a, i) =>
    r.meds.forEach((b, j) => {
      const s = similarity(coreName(a.name), coreName(b.name));
      if (s >= 0.6) pairs.push({ i, j, s });
    }),
  );
  pairs.sort((x, y) => y.s - x.s);
  const ni = new Map<number, number>();
  const used = new Set<number>();
  for (const p of pairs) {
    if (ni.has(p.i) || used.has(p.j)) continue;
    ni.set(p.i, p.j);
    used.add(p.j);
  }
  const meds = n.meds.map((a, i) => {
    const j = ni.get(i);
    if (j === undefined) return a;
    const b = r.meds[j];
    return {
      ...b,
      times: b.times ?? a.times,
      days: b.days ?? a.days,
    };
  });
  return { ...r, meds, received: r.received ?? n.received };
}

/** Nano 답(JSON 글)을 앱 해석 결과 모양으로. 깨진 답·빈 값은 비워 둔다(지어내지 않음) */
function fromNano(raw: { nano?: string }): Envelope {
  const empty: Envelope = {
    meds: [],
    received: null,
    days: null,
    timesPerDay: null,
    hospital: null,
    pharmacy: null,
  };
  const t = (raw.nano ?? "").replace(/```(?:json)?/g, "");
  const s = t.indexOf("{");
  const e = t.lastIndexOf("}");
  if (s < 0 || e <= s) return empty;
  let j: { received?: unknown; meds?: unknown };
  try {
    j = JSON.parse(t.slice(s, e + 1));
  } catch {
    return empty;
  }
  const n = (v: unknown) =>
    typeof v === "number" && isFinite(v)
      ? v
      : typeof v === "string" && v.trim() !== "" && isFinite(Number(v))
        ? Number(v)
        : null;
  const meds = (Array.isArray(j.meds) ? j.meds : [])
    .filter(
      (m): m is Record<string, unknown> =>
        !!m &&
        typeof m === "object" &&
        typeof (m as { name?: unknown }).name === "string" &&
        !!(m as { name: string }).name.trim(),
    )
    .map((m) => ({
      name: String(m.name).trim(),
      amount: n(m.amount) ?? 1,
      unit: typeof m.unit === "string" && m.unit ? m.unit : "정",
      times: n(m.times),
      days: n(m.days),
    }));
  const r =
    typeof j.received === "string" && /^\d{4}-\d{2}-\d{2}$/.test(j.received)
      ? j.received
      : null;
  return { ...empty, meds, received: r };
}
