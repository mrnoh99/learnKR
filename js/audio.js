// 소리 내기(부모 녹음 우선, 없으면 기기 한국어 음성), 효과음, 마이크 듣기.
import { state, voices } from './store.js';
import { FRAME, rms } from './vowel.js';
import { EFFECTS } from './lessons.js';

let ctx;
const player = new Audio();
let generation = 0; // 화면이 바뀌면 이전 음성 순서를 버린다.
let finishPlayback = null;
// 아주 짧은 무음 WAV
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';

function audioContext() {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== 'running') ctx.resume();
  return ctx;
}

function session(type) {
  try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* 미지원 */ }
}

/** iOS는 첫 사용자 터치 안에서 오디오를 열어야 한다. */
export function unlock() {
  session('playback');
  audioContext();
  // iOS는 터치 안에서 한 번 재생한 audio 요소만 나중에 녹음을 틀 수 있다.
  player.src = SILENCE;
  player.play().catch(() => {});
  if ('speechSynthesis' in window) {
    speechSynthesis.getVoices();
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }
}

export function stopAll() {
  generation++;
  window.speechSynthesis?.cancel();
  player.pause();
  finishPlayback?.();
}

export function playBlob(blob) {
  finishPlayback?.();
  const url = URL.createObjectURL(blob);
  return new Promise((resolve) => {
    const done = () => {
      finishPlayback = null;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve();
    };
    const timer = setTimeout(done, 12000);
    finishPlayback = done;
    player.onended = player.onerror = done;
    player.src = url;
    player.play().catch(done);
  });
}

function tts(text) {
  if (!('speechSynthesis' in window)) return Promise.resolve();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR';
    u.rate = state.rate;
    u.pitch = 1.1;
    const list = speechSynthesis.getVoices().filter((v) => v.lang.replace('_', '-').startsWith('ko'));
    const voice = list.find((v) => /yuna|유나/i.test(v.name)) || list[0];
    if (voice) u.voice = voice;
    // 일부 기기에서 end 이벤트가 오지 않아도 다음으로 넘어가게 한다.
    const timer = setTimeout(resolve, 1200 + text.length * 250);
    u.onend = u.onerror = () => { clearTimeout(timer); resolve(); };
    speechSynthesis.speak(u);
  });
}

/** 여러 문장을 차례로 들려준다. 중간에 stopAll()이 불리면 멈춘다. */
export async function say(...texts) {
  const mine = generation;
  for (const text of texts) {
    if (!text) continue;
    const blob = await voices.get(text);
    if (mine !== generation) return;
    await (blob ? playBlob(blob) : tts(text));
    if (mine !== generation) return;
  }
}

function tone(freq, start, length, gain = 0.15) {
  const c = audioContext();
  const osc = c.createOscillator(), g = c.createGain();
  osc.type = 'triangle';
  osc.frequency.value = freq;
  g.gain.setValueAtTime(gain, c.currentTime + start);
  g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + start + length);
  osc.connect(g).connect(c.destination);
  osc.start(c.currentTime + start);
  osc.stop(c.currentTime + start + length);
}

const TONES = {
  good: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.09, 0.25)),
  tap: () => tone(440, 0, 0.08, 0.1),
  soft: () => tone(294, 0, 0.2, 0.08),
  party: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.3)),
};

const recorded = {}; // 효과음 이름 → 녹음한 소리

/** 녹음한 효과음을 읽어 둔다. 녹음이 없거나 읽지 못하면 기본 효과음을 쓴다. */
export async function loadEffect(name) {
  delete recorded[name];
  const blob = await voices.get(EFFECTS.find((e) => e.name === name).key);
  if (!blob) return;
  try {
    const decoder = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100);
    const buffer = await decoder.decodeAudioData(await blob.arrayBuffer());
    // 말을 시작하기 전의 빈 부분은 건너뛴다.
    const first = buffer.getChannelData(0).findIndex((v) => Math.abs(v) > 0.03);
    recorded[name] = { buffer, offset: Math.max(0, first / buffer.sampleRate - 0.05) };
  } catch { /* 기본 효과음 사용 */ }
}

/**
 * 효과음은 말소리와 별도의 길로 재생해 서로 끊지 않는다.
 * 녹음한 효과음이면 끝날 때 resolve되므로, 이어지는 말은 기다렸다가 한다.
 */
function effect(name) {
  const mine = recorded[name];
  if (!mine) { TONES[name](); return Promise.resolve(); }
  const c = audioContext();
  const source = c.createBufferSource();
  source.buffer = mine.buffer;
  source.connect(c.destination);
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, (mine.buffer.duration - mine.offset) * 1000 + 100);
    source.onended = () => { clearTimeout(timer); resolve(); };
    source.start(0, mine.offset);
  });
}

export const sfx = Object.fromEntries(EFFECTS.map(({ name }) => [name, () => effect(name)]));
EFFECTS.forEach(({ name }) => loadEffect(name));

export const micSupported = () => !!navigator.mediaDevices?.getUserMedia;

/**
 * 마이크로 한 번 듣는다. 말이 끝나면(또는 maxMs) 종료한다.
 * hold이면 조용해져도 끝내지 않고 signal(버튼에서 손을 뗌)이나 maxMs까지 녹음한다.
 * @returns { frames, sampleRate, threshold, blob, spoke }
 */
export async function listen({ maxMs = 4000, silenceMs = 700, hold = false, onStart, onLevel, signal } = {}) {
  session('play-and-record');
  let stream, source, recorder;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true },
    });
    // 마이크가 준비되기 전에 손을 뗐으면 녹음하지 않는다.
    if (signal?.aborted) return { frames: [], blob: null, spoke: false };
    const c = audioContext();
    source = c.createMediaStreamSource(stream);
    const analyser = c.createAnalyser();
    analyser.fftSize = FRAME;
    source.connect(analyser);

    const chunks = [];
    if (window.MediaRecorder) {
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.start();
    }
    onStart?.();

    const frames = [];
    // 누르는 동안 녹음할 때는 바로 말을 시작하므로 주변 소음을 재지 않는다.
    let noise = 0.005, threshold = hold ? 0.012 : 0.02, spokeAt = 0, lastVoice = 0, voicedCount = 0;
    const began = performance.now();
    await new Promise((resolve) => {
      const timer = setInterval(() => {
        const now = performance.now() - began;
        const buf = new Float32Array(FRAME);
        analyser.getFloatTimeDomainData(buf);
        const level = rms(buf);
        onLevel?.(Math.min(1, level * 8));
        if (!hold && now < 250) {
          noise = Math.max(noise, Math.min(level, 0.03));
          threshold = Math.max(0.015, noise * 2.5);
        }
        frames.push(buf);
        if (level >= threshold) {
          voicedCount++;
          spokeAt ||= now;
          lastVoice = now;
        }
        const finished = !hold && spokeAt && voicedCount >= 4 && now - lastVoice > silenceMs;
        if (finished || now > maxMs || signal?.aborted) { clearInterval(timer); resolve(); }
      }, 40);
    });

    // 누르고 녹음한 경우에는 가장 조용했던 구간을 주변 소음으로 보고 기준을 다시 정한다.
    if (hold && frames.length) {
      const levels = frames.map(rms);
      const quiet = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.1)];
      threshold = Math.max(0.012, Math.min(0.04, quiet * 2.5));
      voicedCount = levels.filter((level) => level >= threshold).length;
    }

    let blob = null;
    if (recorder) {
      await new Promise((resolve) => { recorder.onstop = resolve; recorder.stop(); });
      if (chunks.length) blob = new Blob(chunks, { type: recorder.mimeType });
    }
    return { frames, sampleRate: c.sampleRate, threshold, blob, spoke: voicedCount >= 4 };
  } finally {
    // 마이크를 바로 닫아야 iOS에서 소리가 다시 크게 나온다.
    stream?.getTracks().forEach((t) => t.stop());
    source?.disconnect();
    session('playback');
  }
}
