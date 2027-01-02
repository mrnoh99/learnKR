import { compose, strokesFor, VOWELS } from './hangul.js';
import { LESSONS, SOUND, CONS_SOUND, GREETING, PHRASES, EFFECTS, allSounds } from './lessons.js';
import { state, save, resetProgress, voices } from './store.js';
import { say, sfx, loadEffect, unlock, stopAll, playBlob, listen, micSupported } from './audio.js';
import { createTracer } from './trace.js';
import { voiceFeature, judge } from './vowel.js';
import { APP_TITLE, CREDIT } from './version.js';
import { icon } from './icons.js';
import { pack, unpack, merge } from './backup.js';

const root = document.getElementById('app');
let cleanup = [];
const PHOTO = '__photo'; // 녹음과 같은 저장소를 쓴다.
const PICTURES = { 'ㅏ': '🦆', 'ㅣ': '🦷', 'ㅗ': '🖐️', 'ㅜ': '🥛' };
const HINTS = { 'ㅏ': '입을 크게 벌려요', 'ㅣ': '입을 옆으로 길게', 'ㅗ': '입을 동그랗게', 'ㅜ': '입을 쭉 내밀어요' };

/** 요소 만들기 도우미 */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el[k] = v;
    else if (k === 'class') el.className = v;
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

/** 새 화면. 반환하는 alive()는 이 화면이 아직 보이는지 알려 준다. */
function screen(...nodes) {
  stopAll();
  cleanup.forEach((f) => f());
  cleanup = [];
  root.replaceChildren(...nodes);
  return current();
}

/** 지금 화면이 아직 보이는지 알려 주는 함수를 만든다. */
function current() {
  const first = root.firstElementChild;
  return () => first?.isConnected === true;
}

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ───────── 시작과 지도 ─────────

/** 앱 제목을 "누구를 위한" 줄과 큰 제목으로 나눠 보여 준다. */
function title() {
  const cut = APP_TITLE.indexOf(' 한글');
  return h('h1', {}, h('span', { class: 'kicker' }, APP_TITLE.slice(0, cut)), ' ', h('span', {}, APP_TITLE.slice(cut + 1)));
}

function start() {
  screen(h('main', { class: 'start' },
    h('div', { class: 'logo' }, '노'),
    title(),
    h('button', { class: 'big primary', onclick: async () => {
      unlock();
      home();
      const alive = current();
      await sfx.good();
      if (alive()) say(GREETING);
    } }, icon('play'), '시작'),
    h('p', { class: 'credit' }, CREDIT),
  ));
  showPhoto(root.querySelector('.logo'));
}

/** 이 기기에 저장한 사진이 있으면 시작 화면에 보여 준다. 사진은 밖으로 보내지 않는다. */
async function showPhoto(logo) {
  const blob = await voices.get(PHOTO);
  if (!blob || !logo.isConnected) return;
  const hero = h('div', { class: 'hero' }, h('img', { src: URL.createObjectURL(blob), alt: '' }));
  logo.replaceWith(hero);
  hero.append(logo);
}

/** 저장 공간을 아끼려고 긴 변 1000px 이하의 JPEG로 줄인다. */
async function shrink(file) {
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    // img.decode()는 iOS에서 큰 사진에 실패할 때가 있어 load 이벤트를 기다린다.
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('사진 읽기 실패'));
      img.src = url;
    });
    const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = h('canvas');
    canvas.width = Math.round(img.naturalWidth * k);
    canvas.height = Math.round(img.naturalHeight * k);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('변환 실패'))), 'image/jpeg', 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function photoSettings(has) {
  const input = h('input', { type: 'file', accept: 'image/*', hidden: '' });
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    let step = '읽지';
    try {
      const small = await shrink(file);
      step = '저장하지';
      await voices.put(PHOTO, small);
      start();
    } catch (e) {
      alert(`사진을 ${step} 못했어요. (${e?.name}: ${e?.message})`);
    }
  };
  return h('section', {},
    h('h3', {}, '첫 화면 사진 (선택)'),
    h('p', {}, '고른 사진은 이 기기에만 저장되고 어디로도 보내지 않습니다.'),
    h('div', { class: 'chips' },
      h('button', { class: `chip${has ? ' set' : ''}`, onclick: () => input.click() }, '🖼️ 사진 고르기'),
      has ? h('button', { class: 'chip', onclick: async () => { await voices.del(PHOTO); start(); } }, '사진 지우기') : null),
    input);
}

function home() {
  const gear = h('button', { class: 'round gear', 'aria-label': '부모 설정', onclick: parentGate }, icon('settings'));
  const stars = LESSONS.filter((l) => state.done[l.id]).length;

  const next = LESSONS.findIndex((l) => !state.done[l.id]);
  screen(h('main', { class: 'home' },
    h('header', {}, title(), h('div', { class: 'tools' },
      h('p', { class: 'score', 'aria-label': `별 ${stars}개` }, icon('star'), `${stars}/${LESSONS.length}`), gear)),
    h('ol', { class: 'map' }, LESSONS.map((l, i) => {
      return h('li', {}, h('button', {
        class: `node ${l.id[0] === 'v' ? 'vowel' : 'cons'}${i === next ? ' next' : ''}`,
        'aria-label': `${i + 1}단계 ${l.title}`,
        onclick: () => {
          sfx.tap();
          play(l, 0);
        },
      },
      h('span', { class: 'glyph' }, l.title),
      h('span', { class: 'kind' }, l.id[0] === 'v' ? '모음' : '자음'),
      state.done[l.id] ? h('span', { class: 'badge' }, icon('star')) : null));
    })),
  ));
}

/** 아이가 설정에 들어가지 않도록 어른만 풀 수 있는 덧셈을 낸다. */
function parentGate() {
  const a = 5 + Math.floor(Math.random() * 5), b = 5 + Math.floor(Math.random() * 5);
  const answers = [a + b - 2, a + b, a + b + 3].sort(() => Math.random() - 0.5);
  screen(h('main', { class: 'start' },
    h('h2', {}, '부모님 확인'),
    h('p', { class: 'hint' }, `${a} + ${b} = ?`),
    h('div', { class: 'row' }, answers.map((n) =>
      h('button', { class: 'big primary', onclick: () => (n === a + b ? parents() : home()) }, String(n)))),
    h('button', { class: 'big', onclick: home }, icon('home'), '돌아가기'),
  ));
}

// ───────── 활동 진행 ─────────

function frame(lesson, index, body) {
  return h('main', { class: 'activity' },
    h('header', {},
      h('button', { class: 'round', 'aria-label': '처음으로', onclick: home }, icon('home')),
      h('div', { class: 'dots' }, lesson.steps.map((_, i) => h('i', { class: i < index ? 'on' : i === index ? 'now' : '' }))),
      h('button', { class: 'round skip', 'aria-label': '다음으로', onclick: () => play(lesson, index + 1) }, icon('next')),
    ),
    body);
}

function play(lesson, index) {
  if (index >= lesson.steps.length) return reward(lesson);
  const step = lesson.steps[index];
  const next = () => play(lesson, index + 1);
  ACTIVITIES[step.type](step, (body) => screen(frame(lesson, index, body)), next);
}

/** 가운데에서 색종이가 터지는 축하 효과 */
function confetti() {
  const colors = ['#6a55f0', '#ff6f61', '#ffc531', '#19b88a', '#4db5ff'];
  const pieces = Array.from({ length: 28 }, (_, i) => {
    const angle = (i / 28) * Math.PI * 2, far = 24 + Math.random() * 26;
    return h('i', { style: `--c:${colors[i % colors.length]};--x:${Math.cos(angle) * far}vmin;--y:${Math.sin(angle) * far}vmin;--r:${Math.random() * 720 - 360}deg` });
  });
  return h('div', { class: 'burst', 'aria-hidden': 'true' }, pieces, h('b', {}, '🎉'));
}

async function celebrate(alive, next, phrase = PHRASES.good) {
  const effect = sfx.good();
  const burst = confetti();
  root.append(burst);
  await effect;
  if (alive()) await say(phrase);
  await wait(500);
  burst.remove();
  if (alive()) next();
}

const speaker = (onclick) => h('button', { class: 'round sound', 'aria-label': '다시 듣기', onclick }, icon('speaker'));
const nextButton = (next) => h('button', { class: 'big primary', onclick: next }, '다음', icon('next'));

const ACTIVITIES = {
  meet(step, show, next) {
    const isVowel = VOWELS.includes(step.glyph);
    const speak = () => say(step.say, isVowel ? null : step.sound, isVowel ? step.say : null);
    const card = h('button', { class: 'card huge pop', onclick: speak }, step.glyph);
    const alive = show(h('section', {},
      isVowel ? h('div', { class: 'face' },
        h('div', { class: `mouth m-${step.glyph}` }), h('p', {}, HINTS[step.glyph])) : null,
      card,
      isVowel ? null : h('p', { class: 'hint' }, step.glyph === 'ㅇ' ? '동그라미는 소리가 없어요' : `"${step.sound}" 소리가 나요`),
      h('div', { class: 'row' }, speaker(speak), nextButton(next)),
    ));
    wait(300).then(() => alive() && speak());
  },

  blend(step, show, next) {
    const { cons, vowel } = step;
    const syllable = compose(cons, vowel);
    let merged = false;
    const stage = h('div', { class: `blend ${'ㅗㅜ'.includes(vowel) ? 'stack' : ''}` });
    const after = h('div', { class: 'row' });
    let alive;
    const merge = async () => {
      if (merged) return say(syllable);
      merged = true;
      sfx.tap();
      stage.classList.add('together');
      await wait(450);
      if (!alive()) return;
      stage.replaceChildren(h('button', { class: 'card huge pop', onclick: () => say(syllable) }, syllable));
      await sfx.good();
      if (!alive()) return;
      await say(syllable, syllable);
      if (alive()) after.replaceChildren(speaker(() => say(syllable)), nextButton(next));
    };
    stage.append(
      h('button', { class: 'card part c', onclick: () => say(CONS_SOUND[cons] || '이응') }, cons),
      h('button', { class: 'card part v', onclick: () => say(SOUND[vowel]) }, vowel),
    );
    after.append(h('button', { class: 'big primary', onclick: merge }, icon('plus'), '합치기'));
    alive = show(h('section', {}, h('p', { class: 'hint' }, '두 글자가 만나면?'), stage, after));
    wait(300).then(() => { if (alive() && !merged) say(CONS_SOUND[cons], SOUND[vowel]); });
  },

  speak(step, show, next) {
    const useMic = state.useMic && micSupported();
    const status = h('p', { class: 'status', role: 'status' }, useMic ? '마이크를 꾹 누르고 따라 해요' : '크게 따라 해 보세요');
    const meter = h('div', { class: 'meter' }, h('i'));
    const actions = h('div', { class: 'row' });
    let tries = 0, busy = false, alive;

    const praise = () => celebrate(alive, next, PHRASES.great);

    // 마이크를 누르고 있는 동안 녹음하고, 손을 떼면 끝낸다.
    const hear = async (e) => {
      if (busy || e.button > 0) return;
      busy = true;
      stopAll();
      const abort = new AbortController();
      let cancelled = false, started = false, tail;
      cleanup.push(() => abort.abort());
      try { mic.setPointerCapture(e.pointerId); } catch { /* 이미 끝난 터치 */ }
      // 말끝이 잘리지 않게 손을 뗀 뒤 조금 더 녹음한다.
      mic.onpointerup = () => { tail = setTimeout(() => abort.abort(), started ? 250 : 0); };
      mic.onpointercancel = () => { cancelled = true; abort.abort(); };
      mic.classList.add('on');
      status.textContent = '준비 중…';
      let heard;
      try {
        heard = await listen({
          hold: true, maxMs: 8000, signal: abort.signal,
          onStart: () => { started = true; status.textContent = '듣고 있어요… 다 말하면 손을 떼요 👂'; },
          onLevel: (v) => (meter.firstChild.style.width = `${v * 100}%`),
        });
      } catch {
        if (!alive()) return;
        status.textContent = '마이크를 쓸 수 없어요. 따라 말한 뒤 ✓를 눌러요';
        mic.remove();
        actions.append(h('button', { class: 'big primary', onclick: praise }, icon('check'), '말했어요'));
        return;
      }
      clearTimeout(tail);
      if (!alive()) return;
      mic.classList.remove('on');
      meter.firstChild.style.width = '0';
      if (cancelled || !started) {
        status.textContent = '마이크를 꾹 누른 채 말해요';
        if (!cancelled) await say(PHRASES.hold);
        busy = false;
        return;
      }

      const feature = heard.spoke && voiceFeature(heard.frames, heard.sampleRate, heard.threshold);
      if (!feature) {
        status.textContent = '소리가 작았어요. 다시 크게!';
        await sfx.soft();
        if (!alive()) return;
        await say(PHRASES.louder, step.say);
        busy = false;
        return;
      }
      tries++;
      // 아이가 자기 목소리를 들어 보는 것이 가장 확실한 되먹임이다.
      if (heard.blob) {
        status.textContent = '내 목소리를 들어 봐요';
        await playBlob(heard.blob);
        if (!alive()) return;
      }
      const verdict = judge(feature, step.vowel, heard.sampleRate, state.calibration);
      if (verdict.result === 'match') {
        status.textContent = '딱 좋아요! ⭐';
        return praise();
      }
      if (tries >= 2) {
        status.textContent = '열심히 말했어요! 👏';
        return celebrate(alive, next, PHRASES.tried);
      }
      status.textContent = `${HINTS[step.vowel]}. 한 번 더!`;
      await sfx.soft();
      if (!alive()) return;
      await say(verdict.result === 'other' ? PHRASES.listenAgain : PHRASES.oneMore, step.say);
      busy = false;
    };

    const mic = h('button', { class: 'mic', 'aria-label': '누르고 말하기', onpointerdown: hear }, icon('mic'));
    if (useMic) actions.append(speaker(() => !busy && say(step.say)), mic);
    else actions.append(speaker(() => say(step.say)), h('button', { class: 'big primary', onclick: praise }, icon('check'), '말했어요'));

    alive = show(h('section', {},
      h('div', { class: 'card huge' }, step.glyph),
      status, meter, actions));
    wait(300).then(() => { if (alive() && !busy) say(PHRASES.repeat, step.say); });
  },

  find(step, show, next) {
    const sound = SOUND[step.target] || step.target;
    const options = [...step.options].sort(() => Math.random() - 0.5);
    let misses = 0, solved = false, alive;
    const cards = options.map((glyph) => {
      const card = h('button', {
        class: 'card choice',
        onclick: async () => {
          if (solved) return;
          stopAll();
          if (glyph === step.target) {
            solved = true;
            card.classList.add('right');
            await say(sound);
            return celebrate(alive, next, PHRASES.found);
          }
          misses++;
          const effect = sfx.soft();
          card.classList.remove('wiggle');
          void card.offsetWidth;
          card.classList.add('wiggle');
          if (misses >= 2) cards[options.indexOf(step.target)].classList.add('glow');
          await effect;
          if (alive() && !solved) await say(PHRASES.thatIs, SOUND[glyph] || glyph, sound, PHRASES.where);
        },
      }, glyph);
      return card;
    });
    const ask = () => say(sound, PHRASES.where);
    alive = show(h('section', {},
      h('p', { class: 'hint' }, '잘 듣고 골라요 👂'),
      h('div', { class: 'choices' }, cards),
      h('div', { class: 'row' }, speaker(ask))));
    wait(300).then(() => alive() && ask());
  },

  trace(step, show, next) {
    const sound = SOUND[step.glyph] || step.say;
    const canvas = h('canvas', { class: 'trace', 'aria-label': `${step.glyph} 따라 쓰기` });
    const status = h('p', { class: 'hint' }, '① 점부터 선을 따라 그어요 ✏️');
    const alive = show(h('section', {}, status, canvas,
      h('div', { class: 'row' },
        speaker(() => say(sound)),
        h('button', { class: 'round', 'aria-label': '쓰는 법 보기', onclick: () => tracer.demo() }, icon('eye')))));
    const tracer = createTracer(canvas, strokesFor(step.glyph), {
      onStroke: () => sfx.tap(),
      onComplete: async () => {
        status.textContent = '다 썼어요! ⭐';
        await say(sound);
        if (alive()) celebrate(alive, next, PHRASES.written);
      },
    });
    cleanup.push(tracer.destroy);
    wait(300).then(() => alive() && say(sound, PHRASES.write));
  },

  word(step, show, next) {
    const letters = [...step.word];
    const read = new Set();
    let alive, finished = false;
    const picture = h('div', { class: 'picture hidden', 'aria-hidden': 'true' }, step.picture);
    const after = h('div', { class: 'row' });
    const cards = letters.map((ch, i) => h('button', {
      class: 'card choice',
      onclick: async () => {
        sfx.tap();
        cards[i].classList.add('right');
        read.add(i);
        await say(ch);
        if (!alive() || finished || read.size < letters.length) return;
        finished = true;
        picture.classList.remove('hidden');
        await sfx.good();
        if (!alive()) return;
        await say(step.word, step.word);
        if (alive()) after.replaceChildren(speaker(() => say(step.word)), nextButton(next));
      },
    }, ch));
    alive = show(h('section', {},
      h('p', { class: 'hint' }, '글자를 차례로 눌러 읽어요'),
      picture, h('div', { class: 'choices' }, cards), after));
    wait(300).then(() => alive() && say(PHRASES.read));
  },
};

function reward(lesson) {
  state.done[lesson.id] = (state.done[lesson.id] || 0) + 1;
  save();
  const sticker = PICTURES[lesson.title] || '🏆';
  const alive = screen(h('main', { class: 'reward' },
    h('div', { class: 'sticker pop' }, sticker),
    h('h2', {}, '참 잘했어요!'),
    h('div', { class: 'stars', 'aria-label': '별 세 개' }, icon('star'), icon('star'), icon('star')),
    h('button', { class: 'big primary', onclick: home }, icon('home'), '다른 놀이'),
  ));
  Promise.all([sfx.party(), wait(700)]).then(() => alive() && say(PHRASES.finished));
}

// ───────── 부모 화면 ─────────

function toggle(label, key) {
  const box = h('input', { type: 'checkbox', onchange: () => { state[key] = box.checked; save(); } });
  box.checked = state[key];
  return h('label', { class: 'setting' }, box, label);
}

let holding = false; // 한 번에 하나만 녹음한다.

/** 보호자 녹음 버튼: 누르고 있는 동안 녹음하고, 손을 떼면 끝난다. */
function holdToRecord(button, onResult) {
  button.classList.add('hold');
  button.onpointerdown = async (e) => {
    if (holding || e.button > 0) return;
    holding = true;
    stopAll();
    try { button.setPointerCapture(e.pointerId); } catch { /* 이미 끝난 터치 */ }
    button.classList.add('recording');
    const toast = h('p', { class: 'toast', role: 'status' }, '마이크 준비 중…');
    root.append(toast);
    const abort = new AbortController();
    let cancelled = false, started = false, tail;
    const cancel = () => { cancelled = true; abort.abort(); };
    // 말끝이 잘리지 않게 손을 뗀 뒤 조금 더 녹음한다.
    button.onpointerup = () => { tail = setTimeout(() => abort.abort(), started ? 250 : 0); };
    button.onpointercancel = cancel; // 화면을 밀어 올리면 녹음을 버린다.
    cleanup.push(cancel);
    // 녹음이 끝나면 되들려주는 동안에도 다른 버튼을 누를 수 있게 바로 정리한다.
    const finish = () => {
      holding = false;
      button.classList.remove('recording');
      toast.remove();
    };
    try {
      unlock();
      const heard = await listen({
        hold: true, maxMs: 15000, signal: abort.signal,
        onStart: () => { started = true; toast.textContent = '🔴 녹음 중 · 손을 떼면 끝나요'; },
      });
      clearTimeout(tail);
      finish();
      if (cancelled) return;
      if (!started) alert('버튼을 누른 채 "녹음 중"이 보이면 말하고 손을 떼세요.');
      else if (!heard.spoke) alert('소리가 들리지 않았어요. 버튼을 누른 채 말해 주세요.');
      else await onResult(heard);
    } catch (err) {
      finish();
      micAlert(err);
    }
  };
}

function micAlert(e) {
  alert(e?.name === 'NotAllowedError'
    ? '마이크를 사용할 수 없어요. 설정에서 마이크를 허용해 주세요.'
    : `녹음하지 못했어요. (${e?.name}: ${e?.message})`);
}

/** 아이 목소리 등록 버튼: 한 번 누르면 듣기 시작, 말이 끝나면 자동 종료. */
async function capture(button, onResult) {
  if (button.disabled) return;
  button.disabled = true;
  const label = button.textContent;
  button.textContent = '🔴 말하세요';
  try {
    unlock();
    const heard = await listen();
    if (!heard.spoke) alert('소리가 들리지 않았어요. 다시 해 주세요.');
    else await onResult(heard);
  } catch (e) {
    micAlert(e);
  }
  button.textContent = label;
  button.disabled = false;
}

/** 녹음과 진도를 파일로 내보내고 불러온다. */
function backupSettings() {
  const status = h('p', { role: 'status' });

  // iOS는 누른 직후에만 공유 창을 열 수 있어서, 파일을 만드는 것과 저장하는 것을 두 번에 나눈다.
  const make = h('button', { class: 'chip', onclick: async () => {
    make.disabled = true;
    try {
      const recordings = [];
      for (const key of await voices.keys()) {
        if (key === PHOTO) continue;
        const blob = await voices.get(key);
        if (!blob) throw new Error(`녹음을 읽지 못했습니다: ${key}`);
        recordings.push([key, blob]);
      }
      const name = `한글공부-백업-${new Date().toLocaleDateString('sv')}.json`;
      const file = new File([await pack(state, recordings)], name, { type: 'application/json' });
      const send = h('button', { class: 'chip set', onclick: async () => {
        try {
          if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
          else {
            const url = URL.createObjectURL(file);
            h('a', { href: url, download: name }).click();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
          }
        } catch (e) {
          if (e.name !== 'AbortError') alert(`파일을 저장하지 못했습니다. (${e.name})`);
        }
      } }, '📤 파일 저장하기');
      status.textContent = `녹음 ${recordings.length}개와 진도를 담았습니다. "파일 저장하기"를 눌러 "파일에 저장"을 고르세요.`;
      make.replaceWith(send);
    } catch (e) {
      make.disabled = false;
      alert(`백업을 만들지 못했습니다. ${e.message}`);
    }
  } }, '💾 백업 만들기');

  const input = h('input', { type: 'file', accept: '.json,application/json', hidden: '', onchange: async () => {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    try {
      const saved = unpack(await file.text());
      for (const [key, blob] of saved.recordings) await voices.put(key, blob);
      Object.assign(state, merge(state, saved.state));
      save();
      await Promise.all(EFFECTS.map(({ name }) => loadEffect(name)));
      alert(`녹음 ${saved.recordings.length}개와 진도를 불러왔습니다.`);
      parents();
    } catch (e) {
      alert(`불러오지 못했습니다. ${e.message}`);
    }
  } });

  return h('section', {},
    h('h3', {}, '백업 (다시 설치하기 전에)'),
    h('p', {}, '홈 화면에서 앱을 지우면 녹음과 진도도 지워집니다. 지우기 전에 백업 파일을 저장하고, 다시 설치한 뒤 불러오세요. 파일에는 녹음한 목소리가 들어 있고 사진은 들어 있지 않습니다.'),
    status,
    h('div', { class: 'chips' }, make, h('button', { class: 'chip', onclick: () => input.click() }, '📂 백업 불러오기')),
    input);
}

async function parents() {
  const recorded = new Set(await voices.keys());
  const rate = h('input', { type: 'range', min: '0.5', max: '1.1', step: '0.1', value: state.rate,
    onchange: () => { state.rate = Number(rate.value); save(); say('아, 이, 오, 우'); } });

  const calibration = VOWELS.map((v) => {
    const b = h('button', { class: `chip${state.calibration[v] ? ' set' : ''}` }, `${SOUND[v]} 🎤`);
    b.onclick = () => capture(b, async (heard) => {
      const feature = voiceFeature(heard.frames, heard.sampleRate, heard.threshold);
      if (!feature) return alert('조금 더 길게 "아~" 하고 말해 주세요.');
      state.calibration[v] = feature;
      save();
      b.classList.add('set');
    });
    return b;
  });

  const recorder = (text, label = text, { play = () => say(text), changed } = {}) => {
    const item = h('span', { class: 'rec' });
    const render = () => {
      const has = recorded.has(text);
      const rec = h('button', { class: `chip${has ? ' set' : ''}` }, `${label} 🎤`);
      holdToRecord(rec, async (heard) => {
        if (!heard.blob) return alert('이 기기에서는 녹음할 수 없어요.');
        await voices.put(text, heard.blob);
        recorded.add(text);
        await changed?.();
        render();
        await (changed ? play() : playBlob(heard.blob));
      });
      item.replaceChildren(rec, ...(has ? [
        h('button', { class: 'chip', 'aria-label': `${label} 듣기`, onclick: () => { unlock(); play(); } }, '▶'),
        h('button', { class: 'chip', 'aria-label': `${label} 녹음 지우기`, onclick: async () => {
          await voices.del(text); recorded.delete(text); await changed?.(); render();
        } }, '✕'),
      ] : []));
    };
    render();
    return item;
  };
  const greeting = recorder(GREETING, '첫 인사');
  const recorders = allSounds().map((text) => recorder(text));
  const phrases = Object.values(PHRASES).map((text) => recorder(text));
  const effects = EFFECTS.map(({ name, key, label }) =>
    recorder(key, label, { play: () => sfx[name](), changed: () => loadEffect(name) }));

  screen(h('main', { class: 'parents' },
    h('header', {}, h('button', { class: 'round', 'aria-label': '처음으로', onclick: home }, icon('home')), h('h2', {}, '부모님 설정')),
    h('section', {},
      toggle('마이크로 따라 말하기', 'useMic'),
      h('label', { class: 'setting' }, '말 빠르기', rate),
      h('button', { class: 'chip', onclick: () => { if (confirm('별(진도)을 모두 지울까요?')) { resetProgress(); home(); } } }, '진도 초기화')),
    backupSettings(),
    photoSettings(recorded.has(PHOTO)),
    h('section', {},
      h('h3', {}, '아이 목소리 등록 (선택)'),
      h('p', {}, '아이가 네 모음을 하나씩 말하게 해 주세요. 네 개를 모두 등록하면 그 목소리를 기준으로 비교합니다. 모음 판별은 대략적인 도움말이며 정확한 발음 평가가 아닙니다.'),
      h('div', { class: 'chips' }, calibration),
      h('button', { class: 'chip', onclick: () => { state.calibration = {}; save(); parents(); } }, '등록 지우기')),
    h('section', {},
      h('h3', {}, '엄마·아빠 목소리 녹음 (선택)'),
      h('p', {}, '🎤 버튼을 누르고 있는 동안 녹음하고, 손을 떼면 끝납니다. 녹음하면 기계 음성 대신 들려줍니다. 녹음은 이 기기에만 저장됩니다.'),
      h('p', {}, `첫 인사: "${GREETING}"`),
      greeting,
      h('p', {}, '낱소리와 낱말'),
      h('div', { class: 'chips' }, recorders),
      h('p', {}, '안내와 칭찬하는 말'),
      h('div', { class: 'chips' }, phrases),
      h('p', {}, '효과음 ("딩동댕!"처럼 1~2초로 녹음해 주세요)'),
      h('div', { class: 'chips' }, effects)),
    h('p', { class: 'credit' }, CREDIT),
  ));
}

// 아이가 화면을 벌리거나 길게 눌러 메뉴를 띄우지 않게 한다.
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('visibilitychange', () => document.hidden && stopAll());

navigator.storage?.persist?.().catch(() => {}); // 저장 공간이 부족할 때 자동으로 지워지지 않게 요청한다.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
start();
