// 자모 획 데이터와 글자 조합. 각 획은 0..1 단위 상자 안의 꺾은선이며 쓰는 순서대로 나열한다.

const circle = (cx, cy, r, n = 32) =>
  Array.from({ length: n + 1 }, (_, i) => {
    // ㅇ은 위에서 시작해 시계 반대 방향으로 그린다.
    const a = -Math.PI / 2 - (i / n) * Math.PI * 2;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });

export const JAMO = {
  'ㅏ': [[[0.35, 0], [0.35, 1]], [[0.35, 0.5], [0.95, 0.5]]],
  'ㅣ': [[[0.5, 0], [0.5, 1]]],
  'ㅗ': [[[0.5, 0.05], [0.5, 0.7]], [[0, 0.7], [1, 0.7]]],
  'ㅜ': [[[0, 0.3], [1, 0.3]], [[0.5, 0.3], [0.5, 0.95]]],
  'ㅇ': [circle(0.5, 0.5, 0.45)],
  'ㅁ': [[[0.1, 0.1], [0.1, 0.9]], [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9]], [[0.1, 0.9], [0.9, 0.9]]],
  'ㄴ': [[[0.15, 0.08], [0.15, 0.85], [0.92, 0.85]]],
  'ㄱ': [[[0.08, 0.15], [0.85, 0.15], [0.85, 0.92]]],
  'ㄷ': [[[0.12, 0.12], [0.9, 0.12]], [[0.12, 0.12], [0.12, 0.86], [0.92, 0.86]]],
};

export const VOWELS = ['ㅏ', 'ㅣ', 'ㅗ', 'ㅜ'];
const VERTICAL = new Set(['ㅏ', 'ㅣ']); // 자음 오른쪽에 오는 모음

// 유니코드 한글 음절 조합 순서
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';

export function compose(cons, vowel) {
  const c = CHO.indexOf(cons);
  const v = JUNG.indexOf(vowel);
  if (c < 0 || v < 0) throw new Error(`조합할 수 없음: ${cons}+${vowel}`);
  return String.fromCharCode(0xac00 + c * 588 + v * 28);
}

/** 받침 없는 음절을 [초성, 중성]으로 분해한다. 아니면 null. */
export function decompose(ch) {
  const n = ch.charCodeAt(0) - 0xac00;
  if (n < 0 || n > 11171 || n % 28 !== 0) return null;
  return [CHO[Math.floor(n / 588)], JUNG[Math.floor((n % 588) / 28)]];
}

function place(jamo, [x, y, w, h]) {
  return JAMO[jamo].map((stroke) => stroke.map(([px, py]) => [x + px * w, y + py * h]));
}

/** 글자(낱자 또는 음절)의 획을 100x100 좌표로 돌려준다. */
export function strokesFor(ch) {
  const parts = decompose(ch);
  if (!parts) {
    if (!JAMO[ch]) throw new Error(`획 데이터 없음: ${ch}`);
    if (ch === 'ㅏ') return place(ch, [27, 12, 56, 76]);
    if (ch === 'ㅣ') return place(ch, [20, 12, 60, 76]);
    return place(ch, [18, 18, 64, 64]);
  }
  const [cons, vowel] = parts;
  if (!JAMO[cons] || !JAMO[vowel]) throw new Error(`획 데이터 없음: ${ch}`);
  if (VERTICAL.has(vowel)) {
    const vbox = vowel === 'ㅏ' ? [58, 10, 34, 80] : [58, 10, 32, 80];
    return [...place(cons, [10, 24, 40, 50]), ...place(vowel, vbox)];
  }
  return [...place(cons, [27, 9, 46, 38]), ...place(vowel, [12, 52, 76, 38])];
}
