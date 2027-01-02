// 실행: deno test --allow-read tests/
import { compose, decompose, strokesFor, VOWELS } from '../js/hangul.js';
import { LESSONS, PHRASES, allSounds } from '../js/lessons.js';
import { resample, advance } from '../js/trace.js';
import { pack, unpack, merge } from '../js/backup.js';
import { FORMANTS, synthVowel, voiceFeature, judge } from '../js/vowel.js';

const assert = (cond, msg = '실패') => { if (!cond) throw new Error(msg); };
const eq = (a, b) => assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} != ${JSON.stringify(b)}`);

Deno.test('글자 조합과 분해', () => {
  eq(['ㅏ', 'ㅣ', 'ㅗ', 'ㅜ'].map((v) => compose('ㅇ', v)).join(''), '아이오우');
  eq(compose('ㅁ', 'ㅜ'), '무');
  eq(decompose('고'), ['ㄱ', 'ㅗ']);
  eq(decompose('ㅏ'), null);
});

Deno.test('첫 네 단계는 ㅏ ㅣ ㅗ ㅜ 모음', () => {
  eq(LESSONS.slice(0, 4).map((l) => l.title), VOWELS);
});

Deno.test('모든 쓰기 글자에 화면 안의 획이 있고, 찾기 보기는 서로 다르며 정답을 포함', () => {
  for (const lesson of LESSONS) {
    for (const s of lesson.steps) {
      if (s.type === 'trace') {
        for (const stroke of strokesFor(s.glyph)) {
          for (const [x, y] of stroke) assert(x >= 0 && x <= 100 && y >= 0 && y <= 100, s.glyph);
        }
      }
      if (s.type === 'find') {
        assert(s.options.includes(s.target), lesson.id);
        assert(new Set(s.options).size === s.options.length && s.options.length >= 2, lesson.id);
      }
      if (s.type === 'word') assert([...s.word].every(decompose), s.word);
    }
  }
  assert(allSounds().includes('나무'));
});

Deno.test('낱말은 배운 자음과 모음으로만 이루어진다', () => {
  const known = [];
  for (const lesson of LESSONS.filter((l) => l.id.startsWith('c-'))) {
    known.push(lesson.id.slice(2));
    for (const s of lesson.steps.filter((x) => x.type === 'word')) {
      for (const ch of s.word) {
        const [c, v] = decompose(ch);
        assert(known.includes(c) && VOWELS.includes(v), `${lesson.id}: ${s.word}`);
      }
    }
  }
});

Deno.test('획을 따라가면 끝까지 가고, 끝점만 누르면 완성되지 않는다', () => {
  for (const glyph of ['ㅇ', '가', '무', '아']) {
    for (const stroke of strokesFor(glyph)) {
      const dots = resample(stroke);
      let i = 0;
      for (const p of dots) i = advance(dots, i, p);
      eq(i, dots.length);
      assert(advance(dots, 0, dots.at(-1)) < dots.length, `${glyph}: 끝점 한 번에 완성됨`);
    }
  }
});

Deno.test('합성 모음 판별 (아이·어른 음높이)', () => {
  const rate = 48000;
  const wrong = [];
  for (const [who, f0] of [['child', 290], ['child', 350], ['adult', 120], ['adult', 230]]) {
    for (const v of VOWELS) {
      const frame = synthVowel(FORMANTS[who][v], f0, rate);
      const feature = voiceFeature(Array(8).fill(frame), rate, 0.02);
      if (judge(feature, v, rate).result !== 'match') wrong.push(`${who} ${f0} ${v}`);
    }
  }
  eq(wrong, []);
});

Deno.test('분명히 다른 모음은 맞았다고 하지 않고, 무음은 판별하지 않는다', () => {
  const rate = 48000;
  const i = voiceFeature(Array(8).fill(synthVowel(FORMANTS.child['ㅣ'], 300, rate)), rate, 0.02);
  eq(judge(i, 'ㅏ', rate), { result: 'other', heard: 'ㅣ' });
  eq(voiceFeature(Array(8).fill(new Float64Array(2048)), rate, 0.02), null);
});

Deno.test('서비스 워커 목록의 파일이 모두 있다', async () => {
  const sw = await Deno.readTextFile(new URL('../sw.js', import.meta.url));
  const list = sw.match(/const ASSETS = \[([\s\S]*?)\];/)[1].match(/'[^']+'/g).map((s) => s.slice(1, -1));
  for (const path of list.filter((p) => p !== './')) await Deno.stat(new URL(`../${path}`, import.meta.url));
});

Deno.test('화면에서 들려주는 말은 모두 녹음할 수 있다', async () => {
  // 앱 코드에서 say()에 문장을 직접 쓰면 녹음 목록에서 빠지므로 PHRASES를 쓴다.
  const app = await Deno.readTextFile(new URL('../js/app.js', import.meta.url));
  const direct = [...app.matchAll(/\bsay\([^)\n]*?['`][^'`\n]*[가-힣][^'`\n]*['`]/g)].map((m) => m[0]);
  eq(direct.filter((s) => !s.includes('아, 이, 오, 우') && !s.includes("'이응'")), []); // 말 빠르기 미리 듣기
  assert(new Set(Object.values(PHRASES)).size === Object.keys(PHRASES).length);
  const sounds = new Set(allSounds());
  assert(sounds.has('이응'));
  for (const l of LESSONS) for (const s of l.steps) if (s.type === 'word') assert([...s.word].every((c) => sounds.has(c)), s.word);
});

Deno.test('백업 파일로 녹음과 진도를 그대로 되살린다', async () => {
  const bytes = new Uint8Array(100000).map((_, i) => i % 256);
  const text = await pack({ done: { a: true } }, [['아', new Blob([bytes], { type: 'audio/mp4' })]]);
  const saved = unpack(text);
  const [[key, blob]] = saved.recordings;
  eq([key, blob.type], ['아', 'audio/mp4']);
  eq(new Uint8Array(await blob.arrayBuffer()), bytes);
  eq(merge({ done: { b: true }, calibration: {}, rate: 0.8 }, saved.state),
    { done: { b: true, a: true }, calibration: {}, rate: 0.8 });
  let rejected = false;
  try { unpack('{"app":"other"}'); } catch { rejected = true; }
  assert(rejected);
});
