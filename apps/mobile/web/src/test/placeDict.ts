import type { DictFile } from '../data/drugDict'

/** 아픈 곳 고르기 시험용 약 이름 사전: 약 셋(A · B · C) · 병 둘 · 말 열셋 */
const w = (code: string, name: string, o: { kid?: string; hold?: string; base?: number; fill?: number } = {}) => [
  code,
  name,
  o.kid ?? null,
  o.hold ?? null,
  o.base ?? null,
  o.fill ?? null,
  1,
]
const WORDS = [
  w('head', '머리', { base: 1 }),
  w('belly', '배', { base: 2 }),
  w('fever', '열', { base: 3, kid: '열이 나요' }),
  w('dizzy', '어지러움', { fill: 1 }),
  w('tired', '피곤함', { fill: 2, kid: '피곤해요' }),
  [...w('nausea', '메스꺼움'), '울렁'],
  w('diarrhea', '설사'),
  w('constipation', '변비'),
  w('sleepy', '졸림'),
  [...w('numb_hand', '손 저림'), '손발이 저려요'],
  w('throat', '목', { fill: 3 }),
  w('limb', '팔·다리', { fill: 4 }),
  w('low_mood', '기분이 가라앉음', { hold: 'mind' }),
]
const at = (code: string, often = 0) => WORDS.findIndex((x) => x[0] === code) * 2 + often
export const PLACE_DICT: DictFile = {
  v: 1,
  updated_at: '2026-12-28',
  items: [
    ['1', 'a약정10mg', 'A약정10mg', null, 0],
    ['2', 'b약정5mg', 'B약정5mg', null, 0],
    ['3', 'c약정5mg', 'C약정5mg', null, 0],
  ],
  places: {
    v: 1,
    words: WORDS,
    cond: [
      [['c1', 'c0'], ['병이름1', '첫째병'], ['tired', 'constipation', 'low_mood'], [['adult', 'sleepy']]],
      [
        ['c2'],
        ['병이름2'],
        [],
        [
          ['kid', 'diarrhea'],
          ['adult', 'sleepy'],
        ],
      ],
    ],
    // A: 두통 흔함 · 메스꺼움 · 우울 / B: 메스꺼움 · 설사 흔함 · 두통 / C: 졸림
    sets: [
      [at('head', 1), at('nausea'), at('low_mood', 1)],
      [at('nausea'), at('diarrhea', 1), at('head')],
      [at('sleepy', 1), at('nausea')],
    ],
    of: [0, 1, 2],
  },
}
