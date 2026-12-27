// 학습 단계. 한 단계는 3~5분 안에 끝나는 활동 묶음이다.
import { compose, VOWELS } from './hangul.js';

export const GREETING = '해성아, 해준아, 안녕! 같이 놀자.';

export const SOUND = { 'ㅏ': '아', 'ㅣ': '이', 'ㅗ': '오', 'ㅜ': '우' };
// 자음만 들려줄 때는 'ㅡ'를 붙인 소리로 말한다.
export const CONS_SOUND = { 'ㅇ': '', 'ㅁ': '므', 'ㄴ': '느', 'ㄱ': '그', 'ㄷ': '드' };
export const CONS_NAME = { 'ㅇ': '이응', 'ㅁ': '미음', 'ㄴ': '니은', 'ㄱ': '기역', 'ㄷ': '디귿' };

const WORDS = {
  'ㅇ': [['아이', '🧒'], ['오이', '🥒']],
  'ㅁ': [['이모', '👩'], ['모이', '🐥']],
  'ㄴ': [['나무', '🌳'], ['누나', '👧']],
  'ㄱ': [['아기', '👶'], ['고기', '🍖']],
  'ㄷ': [['구두', '👞'], ['가구', '🪑']],
};

function vowelLesson(vowel, index) {
  const others = VOWELS.filter((v) => v !== vowel);
  // 먼저 배운 모음을 우선 헷갈림 후보로 쓴다.
  const known = VOWELS.slice(0, index);
  const pool = [...known, ...others.filter((v) => !known.includes(v))];
  const choices = index === 0 ? 2 : 3;
  const say = SOUND[vowel];
  return {
    id: `v-${vowel}`,
    title: vowel,
    say,
    steps: [
      { type: 'meet', glyph: vowel, say },
      { type: 'speak', glyph: vowel, say, vowel },
      { type: 'find', target: vowel, options: pool.slice(0, choices - 1).concat(vowel) },
      { type: 'trace', glyph: vowel, say },
      { type: 'speak', glyph: vowel, say, vowel },
      { type: 'find', target: vowel, options: pool.slice(0, choices - 1).concat(vowel) },
    ],
  };
}

function consonantLesson(cons) {
  const syl = VOWELS.map((v) => compose(cons, v));
  const [a, i, o, u] = syl;
  const words = WORDS[cons];
  return {
    id: `c-${cons}`,
    title: cons === 'ㅇ' ? '아' : compose(cons, 'ㅏ'),
    say: CONS_NAME[cons],
    steps: [
      { type: 'meet', glyph: cons, say: CONS_NAME[cons], sound: CONS_SOUND[cons] },
      ...VOWELS.map((v) => ({ type: 'blend', cons, vowel: v })),
      { type: 'speak', glyph: a, say: a, vowel: 'ㅏ' },
      { type: 'speak', glyph: i, say: i, vowel: 'ㅣ' },
      { type: 'find', target: a, options: [a, i, o] },
      { type: 'find', target: u, options: [o, u, a] },
      { type: 'trace', glyph: a, say: a },
      { type: 'trace', glyph: o, say: o },
      ...words.map(([word, picture]) => ({ type: 'word', word, picture })),
    ],
  };
}

export const LESSONS = [
  ...VOWELS.map(vowelLesson),
  ...['ㅇ', 'ㅁ', 'ㄴ', 'ㄱ', 'ㄷ'].map(consonantLesson),
];

/** 부모가 목소리를 녹음할 수 있는 모든 소리. */
export function allSounds() {
  const set = new Set(Object.values(SOUND));
  for (const l of LESSONS) {
    for (const s of l.steps) {
      if (s.type === 'blend') {
        set.add(compose(s.cons, s.vowel));
        if (CONS_SOUND[s.cons]) set.add(CONS_SOUND[s.cons]);
      }
      if (s.type === 'word') set.add(s.word);
      if (s.type === 'meet') set.add(s.say);
    }
  }
  return [...set];
}
