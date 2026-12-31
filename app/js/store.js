// 기록은 모두 이 기기에만 저장한다. 글자는 localStorage, 사진은 IndexedDB.
import { fixName } from './plan.js';

const KEY = 'navi.v1';
const SECRET = 'navi.tmapKey';

export const MODELS = [
  // 단위: cm, kg. 기아 공식 제원(2026-12 확인). 1.2톤 공차중량은 공개되지 않아 어림값을 쓴다.
  { id: 'b1-2-s', drive: '1톤 2WD', cab: '표준캡', height: 199.5, length: 512.5, width: 174, weight: 1690, load: 1000 },
  { id: 'b1-2-k', drive: '1톤 2WD', cab: '킹캡', height: 199.5, length: 511.5, width: 174, weight: 1705, load: 1000 },
  { id: 'b1-2-d', drive: '1톤 2WD', cab: '더블캡', height: 199.5, length: 512.5, width: 174, weight: 1810, load: 1000 },
  { id: 'b1-4-s', drive: '1톤 4WD', cab: '표준캡', height: 210.5, length: 482.5, width: 174, weight: 1790, load: 1000 },
  { id: 'b1-4-k', drive: '1톤 4WD', cab: '킹캡', height: 210.5, length: 479, width: 174, weight: 1805, load: 1000 },
  { id: 'b1-4-d', drive: '1톤 4WD', cab: '더블캡', height: 210.5, length: 481, width: 174, weight: 1910, load: 1000 },
  { id: 'b12-s', drive: '1.2톤', cab: '표준캡', height: 208.5, length: 545.5, width: 175, weight: 1900, load: 1200 },
  { id: 'b12-k', drive: '1.2톤', cab: '킹캡', height: 208.5, length: 543, width: 175, weight: 1900, load: 1200 },
];

const DEFAULTS = {
  setup: false,
  vehicle: { model: 'b1-2-s', loads: {} },
  toll: { limit: 10 },
  garage: null,
  garageText: '',
  autoOpen: true,
  splash: { on: true, photo: null }, // 앱을 열 때 보여 주는 사진. 이 휴대폰 안에만 둔다
  tmapVia: null, // 고른 길까지 TMAP에 넘기는 방법. 휴대폰에서 시험해 맞았을 때만 정한다
  orders: [],
  plan: null, // 지금 운행 중인 경로
  plans: {}, // 미리 짜 둔 날짜별 경로
};

const clone = (v) => JSON.parse(JSON.stringify(v));
// 픽업에는 도착 시간, 맨 먼저, 맨 나중을 두지 않는다. 예전에 정해 둔 값이 순서를 바꾸지 않게 지운다.
const withPlaces = (orders) => orders.map((o) => ({ ...o, stops: o.stops.map((s) => ({ ...s, place: fixName(s.place) })) }));
const plainPickups = (orders) => (orders ?? []).map((o) => ({ ...o, stops: o.stops.map((s) => (s.kind === 'P' ? { ...s, deadline: null, pos: null } : s)) }));
// TMAP 약관에 따라 받은 거리는 24시간까지만 둔다. 받은 시각이 없는 예전 값은 주문한 때로 센다.
export const freshKm = (km) => Boolean(km) && Date.now() - (km.at ?? 0) < 24 * 3600000;
const dropOldKm = (orders) => orders.map((o) => ({ ...o, stops: o.stops.map(({ km, ...s }) => {
  const dated = km && { ...km, at: km.at ?? o.createdAt ?? 0 };
  return freshKm(dated) ? { ...s, km: dated } : s;
}) }));
const merge = (saved) => ({
  ...clone(DEFAULTS), ...saved,
  vehicle: { model: saved?.vehicle?.model ?? DEFAULTS.vehicle.model, loads: saved?.vehicle?.loads ?? (saved?.vehicle?.loadDay ? { [saved.vehicle.loadDay]: saved.vehicle.loadHeight } : {}) },
  toll: { limit: saved?.toll?.limit ?? DEFAULTS.toll.limit },
  orders: dropOldKm(withPlaces(plainPickups(saved?.orders))),
});

function load() {
  try {
    return merge(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return clone(DEFAULTS);
  }
}

export const state = load();
save(); // 지난 거리를 휴대폰에서도 바로 지운다
if (state.tmapVia !== 'web') state.tmapVia = null; // 시험에서 안 맞은 방법

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

// 오늘 이 휴대폰에서 TMAP을 종류마다 몇 번 불렀는지. 무료 횟수가 얼마나 남았는지 어림하는 데만 쓴다.
const USED = 'navi.used';
export function usedToday() {
  try {
    const used = JSON.parse(localStorage.getItem(USED));
    if (used?.day === dayKey()) return used;
  } catch { /* 저장이 막혔거나 깨진 값 */ }
  return { day: dayKey() };
}
// 여러 곳 경로(하루 100번)가 남아 있으면 세 가지 순서를 모두 찾는다. 나머지 두 순서에 쓸 4번이 안 남으면 추천순만 찾는다.
const SAVE_FROM = 97;
export const plenty = () => { const used = usedToday(); return !used.over && (used.multi ?? 0) < SAVE_FROM; };
// over: 여러 곳 경로가 거절됐는지. 다른 휴대폰에서 같은 키를 써서 먼저 바닥날 수도 있다.
export function countUse(kind, over = false) {
  const used = usedToday();
  if (over) used.over = true;
  else used[kind] = (used[kind] ?? 0) + 1;
  try { localStorage.setItem(USED, JSON.stringify(used)); } catch { /* 세지 못해도 쓰는 데는 문제없다 */ }
}

let secret = '';
try { secret = localStorage.getItem(SECRET) ?? ''; } catch { /* 저장이 막힌 브라우저 */ }
export const getKey = () => secret;
export function setKey(value) {
  secret = value.trim();
  try {
    if (secret) localStorage.setItem(SECRET, secret);
    else localStorage.removeItem(SECRET);
  } catch { /* 이번에 열려 있는 동안만 쓴다 */ }
}

// 짐 높이는 날마다 달라서 넣은 날에만 쓴다. 차보다 높을 때만 값이 있다.
// 짐 높이 넣기는 써 보고 다시 넣기로 해서 꺼 두었다. true로 바꾸면 경로 비교 화면의 줄과 안내가 돌아온다.
export const LOAD_HEIGHT = false;
export function vehicleSpec(day = dayKey()) {
  const { model, loads } = state.vehicle;
  const loadHeight = (LOAD_HEIGHT && loads[day]) || null;
  const spec = MODELS.find((m) => m.id === model) ?? MODELS[0];
  return { ...spec, height: Math.max(spec.height, loadHeight ?? 0), loaded: loadHeight > spec.height };
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const ordersOn = (day) => state.orders.filter((o) => o.date === day);

// ---- 사진 ----
let database;
const db = () => (database ??= new Promise((resolve, reject) => {
  const request = indexedDB.open('navi', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('photos');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
}));

async function photoStore(mode, run) {
  const store = (await db()).transaction('photos', mode).objectStore('photos');
  return new Promise((resolve, reject) => {
    const request = run(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export const putPhoto = (id, dataUrl) => photoStore('readwrite', (s) => s.put(dataUrl, id));
export const getPhoto = (id) => photoStore('readonly', (s) => s.get(id));
export const deletePhoto = (id) => photoStore('readwrite', (s) => s.delete(id));

// ---- 백업 ---- (TMAP 키는 넣지 않는다)
export async function makeBackup() {
  const photos = {};
  for (const id of [...state.orders.flatMap((o) => o.stops.flatMap((s) => s.photos)), state.splash.photo].filter(Boolean)) {
    const data = await getPhoto(id).catch(() => null);
    if (data) photos[id] = data;
  }
  return JSON.stringify({ app: 'navi', version: 1, savedAt: new Date().toISOString(), state, photos });
}

const isPlace = (p) => p && typeof p.name === 'string' && Number.isFinite(p.lat) && Number.isFinite(p.lon);

export async function restoreBackup(text) {
  const data = JSON.parse(text);
  const orders = data?.state?.orders;
  if (data?.app !== 'navi' || !Array.isArray(orders)) throw new Error('네비 백업 파일이 아니에요.');
  if (!orders.every((o) => o.id && o.date && Array.isArray(o.stops) && o.stops.every((s) => isPlace(s.place) && Array.isArray(s.photos)))) throw new Error('백업 파일이 손상됐어요.');
  for (const [id, photo] of Object.entries(data.photos ?? {})) {
    if (typeof photo === 'string' && photo.startsWith('data:image/')) await putPhoto(id, photo);
  }
  Object.assign(state, merge(data.state), { plan: null, splash: data.state.splash ?? state.splash });
  if (!save()) throw new Error('이 브라우저에 저장할 수 없어요.');
}
