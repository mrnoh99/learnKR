// 앱을 지웠다 다시 설치하면 기기 안의 저장소가 함께 지워지므로,
// 녹음과 진도를 파일 하나로 내보내고 다시 읽는다. 사진은 넣지 않는다.

const toBase64 = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** recordings: [이름, Blob] 목록 */
export async function pack(state, recordings) {
  const voices = [];
  for (const [key, blob] of recordings) voices.push({ key, type: blob.type, data: toBase64(await blob.arrayBuffer()) });
  return JSON.stringify({ app: 'learnkr', format: 1, state, voices });
}

/** 잘못된 파일이면 아무것도 바꾸기 전에 오류를 낸다. */
export function unpack(text) {
  const file = JSON.parse(text);
  if (file?.app !== 'learnkr' || file.format !== 1 || !file.state || !Array.isArray(file.voices)) {
    throw new Error('한글공부 백업 파일이 아닙니다.');
  }
  return {
    state: file.state,
    recordings: file.voices.map((v) => [v.key, new Blob([fromBase64(v.data)], { type: v.type })]),
  };
}

/** 지금 진도에 백업의 별을 더하고, 설정은 백업의 것을 따른다. */
export function merge(current, saved) {
  return {
    ...current,
    ...saved,
    done: { ...current.done, ...saved.done },
    calibration: { ...current.calibration, ...saved.calibration },
  };
}
