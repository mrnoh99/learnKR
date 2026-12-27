// 모음 판별. 브라우저 API에 의존하지 않는 순수 함수라 테스트할 수 있다.
// 음성인식 서비스는 홈 화면에 설치한 iOS 웹앱에서 믿기 어렵고 한 글자 발음에 약해,
// 소리의 주파수 분포(대역 에너지)를 본보기와 비교한다. 정밀한 채점이 아니라 대략적인 힌트다.

import { VOWELS } from './hangul.js';

export const FRAME = 2048;
const BANDS = 24;
const F_LO = 200;
const F_HI = 4500;

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j |= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(ang * k), s = Math.sin(ang * k);
        const a = i + k, b = a + len / 2;
        const tr = re[b] * c - im[b] * s;
        const ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
}

const mel = (f) => 2595 * Math.log10(1 + f / 700);
const imel = (m) => 700 * (10 ** (m / 2595) - 1);
const EDGES = Array.from({ length: BANDS + 2 }, (_, i) =>
  imel(mel(F_LO) + ((mel(F_HI) - mel(F_LO)) * i) / (BANDS + 1)));

/** 평균 0, 길이 1인 로그 멜 스펙트럼. 음량에 영향받지 않는다. */
export function frameFeature(samples, sampleRate) {
  const n = samples.length;
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = samples[i] * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (n - 1)));
  fft(re, im);
  const out = new Array(BANDS).fill(0);
  for (let b = 0; b < BANDS; b++) {
    const [lo, mid, hi] = [EDGES[b], EDGES[b + 1], EDGES[b + 2]];
    let sum = 0, wsum = 0;
    for (let k = Math.ceil((lo * n) / sampleRate); k <= Math.floor((hi * n) / sampleRate); k++) {
      const f = (k * sampleRate) / n;
      const w = f <= mid ? (f - lo) / (mid - lo) : (hi - f) / (hi - mid);
      sum += w * (re[k] * re[k] + im[k] * im[k]);
      wsum += w;
    }
    out[b] = Math.log(sum / (wsum || 1) + 1e-9);
  }
  return normalize(out);
}

function normalize(v) {
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const centered = v.map((x) => x - mean);
  const len = Math.hypot(...centered) || 1;
  return centered.map((x) => x / len);
}

export function rms(samples) {
  let s = 0;
  for (let i = 0; i < samples.length; i++) s += samples[i] * samples[i];
  return Math.sqrt(s / samples.length);
}

/** 목소리가 난 프레임들의 특징을 평균한다. 자음이 섞이지 않게 앞 30%는 버린다. */
export function voiceFeature(frames, sampleRate, threshold) {
  const voiced = frames.filter((f) => rms(f) >= threshold);
  if (voiced.length < 4) return null;
  const tail = voiced.slice(Math.floor(voiced.length * 0.3));
  const sum = new Array(BANDS).fill(0);
  for (const f of tail) frameFeature(f, sampleRate).forEach((x, i) => (sum[i] += x));
  return normalize(sum);
}

/** 포먼트 합성으로 만든 본보기 소리. 기본 본보기와 테스트에 쓴다. */
export function synthVowel([f1, f2, f3], f0, sampleRate, n = FRAME) {
  const out = new Float64Array(n);
  const res = (f, fc, bw) => 1 / Math.sqrt((1 - (f / fc) ** 2) ** 2 + ((f * bw) / (fc * fc)) ** 2);
  for (let h = 1; h * f0 < Math.min(5000, sampleRate / 2); h++) {
    const f = h * f0;
    const amp = (res(f, f1, 120) * res(f, f2, 180) * res(f, f3, 250)) / h;
    for (let i = 0; i < n; i++) out[i] += amp * Math.sin((2 * Math.PI * f * i) / sampleRate + h * h);
  }
  const peak = out.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  return out.map((x) => (x / peak) * 0.5);
}

// 어린아이(높은 목소리)와 어른의 대략적인 포먼트 값
export const FORMANTS = {
  child: { 'ㅏ': [1100, 1700, 3500], 'ㅣ': [430, 3100, 3800], 'ㅗ': [620, 1100, 3500], 'ㅜ': [450, 1300, 3400] },
  adult: { 'ㅏ': [800, 1300, 2700], 'ㅣ': [300, 2500, 3100], 'ㅗ': [450, 850, 2700], 'ㅜ': [330, 900, 2500] },
};

let cache = new Map();
export function defaultTemplates(sampleRate) {
  if (!cache.has(sampleRate)) {
    const t = {};
    for (const v of VOWELS) {
      t[v] = [];
      for (const [who, pitches] of [['child', [260, 320]], ['adult', [130, 210]]]) {
        for (const f0 of pitches) t[v].push(frameFeature(synthVowel(FORMANTS[who][v], f0, sampleRate), sampleRate));
      }
    }
    cache.set(sampleRate, t);
  }
  return cache.get(sampleRate);
}

const distance = (a, b) => 1 - a.reduce((s, x, i) => s + x * b[i], 0);

/**
 * @param calibrated 아이 목소리로 저장한 본보기 { 'ㅏ': feature, ... } (일부만 있어도 됨)
 * @returns { result: 'match' | 'other' | 'unsure', heard }
 */
export function judge(feature, target, sampleRate, calibrated = {}) {
  // 네 모음을 모두 등록했을 때만 아이 본보기를 쓴다. 섞으면 비교가 기운다.
  const own = VOWELS.every((v) => calibrated[v]?.length === feature.length);
  const templates = own
    ? Object.fromEntries(VOWELS.map((v) => [v, [calibrated[v]]]))
    : defaultTemplates(sampleRate);
  const scored = VOWELS
    .map((v) => [v, Math.min(...templates[v].map((t) => distance(feature, t)))])
    .sort((a, b) => a[1] - b[1]);
  const best = scored[0][0];
  const targetDist = scored.find(([v]) => v === target)[1];
  // 아이를 틀렸다고 하지 않는 쪽으로 넉넉하게 판단한다.
  if (best === target || targetDist - scored[0][1] < 0.04) return { result: 'match', heard: target };
  if (targetDist - scored[0][1] > 0.15) return { result: 'other', heard: best };
  return { result: 'unsure', heard: best };
}
