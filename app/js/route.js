// 남은 장소를 모아 순서를 정하고 두 가지 길을 비교한다.
import { arrivals, buildConstraints, chooseRoute, dueTime, haversine, lateMinutes, ROUGH_DETOUR, roughMatrix, scaleLegs, startDelivery } from './plan.js';
import { PRACTICE_START } from './places.js';
import { solveRoute } from './solver.js';
import { dayKey, getKey, ordersOn, save, state, vehicleSpec } from './store.js';
import { roadDistance, routeThrough, roadMatrix } from './tmap.js';

export const MAX_STOPS = 20;

export const stopsOf = (day) => ordersOn(day).flatMap((order) => order.stops.map((stop) => ({
  ...stop, order, orderId: order.id, due: dueTime(stop.deadline, order.date, order.createdAt),
})));
export const pendingOf = (day) => stopsOf(day).filter((s) => !s.doneAt);

export const HERE = 'here'; // 출발지로 '현재 위치'를 직접 고른 경우
let manualStart = null;
export const setStart = (place) => (manualStart = place);

export function currentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('no geolocation'));
    navigator.geolocation.getCurrentPosition((p) => resolve({ name: '현재 위치', lat: p.coords.latitude, lon: p.coords.longitude }), reject,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
  });
}

export class NeedStart extends Error {}

// 위치를 '항상 허용'으로 기억하지 않는 브라우저는 찾을 때마다 다시 묻는다. 그때는 5분 안에 받은 위치를 다시 쓴다.
let lastSpot = null;
const REUSE = 5 * 60000;
async function alwaysAllowed() {
  try {
    return (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted';
  } catch {
    return false;
  }
}

// ahead: 다른 날의 경로를 미리 찾는지. 그날 지금 위치에서 출발한다고 볼 수 없어 차고지를 기본으로 쓴다.
async function findStart(ahead) {
  if (manualStart && manualStart !== HERE) return manualStart;
  if (ahead && manualStart !== HERE) {
    if (state.garage) return state.garage;
    if (getKey()) throw new NeedStart('그날 출발할 곳을 정해 주세요.');
  }
  if (!getKey()) return PRACTICE_START;
  if (lastSpot && Date.now() - lastSpot.at < REUSE && !await alwaysAllowed()) return lastSpot.place;
  try {
    const place = await currentPosition();
    lastSpot = { place, at: Date.now() };
    return place;
  } catch {
    throw new NeedStart('현재 위치를 알 수 없어요.');
  }
}

// 시간표는 하루 무료 횟수가 적다. 같은 장소들로 30분 안에 다시 찾으면 받아 둔 것을 쓴다.
let lastRoad = null;
async function cachedMatrix(key, points) {
  const id = JSON.stringify(points.map((p) => [p.lat, p.lon]));
  if (lastRoad?.id === id && Date.now() - lastRoad.at < 30 * 60000) return lastRoad.road;
  const road = await roadMatrix(key, points);
  lastRoad = road.time.flat().includes(null) ? null : { id, road, at: Date.now() };
  return road;
}

// ---- 픽업에서 각 배송 장소까지의 거리 ----
// 요금을 정하는 데 쓰는 값이라 TMAP 도로 거리만 쓰고, 한 번 받은 값은 주문에 저장해 바뀌지 않게 한다. 장소를 바꾸면 다시 받는다.
const failedKm = new Map();
const leg = (stop) => {
  const order = state.orders.find((o) => o.id === stop.orderId);
  const live = order?.stops.find((s) => s.id === stop.id);
  if (!live || live.kind !== 'D') return null;
  const from = order.stops[0].place;
  const to = live.place;
  return { live, from, to, id: [from.lat, from.lon, to.lat, to.lon].join() };
};
// { m: 거리 | null, failed: 못 받은 이유 }. 픽업이면 null. 키가 없는 연습에서만 어림값을 쓴다.
export function pickupDistance(stop) {
  const l = leg(stop);
  if (!l) return null;
  if (!getKey()) return { m: haversine(l.from, l.to) * ROUGH_DETOUR };
  return l.live.km?.id === l.id ? { m: l.live.km.m } : { m: null, failed: failedKm.get(l.id) };
}
export async function fillDistances(stops) {
  const key = getKey();
  if (!key) return false;
  const todo = stops.map(leg).filter((l) => l && l.live.km?.id !== l.id);
  if (!todo.length) return false;
  todo.forEach((l) => failedKm.delete(l.id));
  let stopped = null;
  const next = async () => {
    for (let l = todo.shift(); l; l = todo.shift()) {
      try {
        if (stopped) throw stopped;
        l.live.km = { id: l.id, m: haversine(l.from, l.to) < 5 ? 0 : await roadDistance(key, l.from, l.to) };
      } catch (error) {
        failedKm.set(l.id, error.message);
        if ([0, 401, 403, 429].includes(error.status)) stopped = error;
      }
    }
  };
  await Promise.all([next(), next(), next()]);
  save();
  return true;
}

const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 30));

// 이동 시간표를 받고 추천순을 정한다. 가까운순과 먼 거리순은 orderFor로 나중에 푼다. 도로별 비교는 compareRoutes가 한다.
// end는 마지막에 도착할 곳이고, 없으면 마지막 배송에서 끝난다.
// departAt: 출발 시각(ms). 없으면 지금 출발한다. ahead: 다른 날의 경로를 미리 찾는지.
export async function findOrders(day, end, { departAt = null, ahead = false } = {}) {
  const stops = pendingOf(day);
  if (!stops.length) throw new Error('들를 곳이 없어요.');
  if (stops.length > MAX_STOPS) throw new Error(`한 번에 ${MAX_STOPS}곳까지 계산할 수 있어요. 지금은 ${stops.length}곳이에요.`);
  const start = await findStart(ahead);
  const points = [start, ...stops.map((s) => s.place), ...(end ? [end] : [])];
  const key = getKey();
  const rough = roughMatrix(points);
  let matrix = rough;
  const straight = points.map((a) => points.map((b) => haversine(a, b) * ROUGH_DETOUR));
  let distance = straight;
  let roughOrder = true;
  let gaps = 0; // 시간표에서 빠져 어림값으로 채운 칸
  let why = '';
  if (key) {
    try {
      const road = await cachedMatrix(key, points);
      matrix = road.time.map((row, i) => row.map((v, j) => v ?? rough[i][j]));
      distance = road.distance.map((row, i) => row.map((v, j) => v ?? straight[i][j]));
      gaps = road.time.flat().filter((v) => v == null).length;
      roughOrder = false;
    } catch (error) {
      // 키나 인터넷 문제는 뒤의 계산도 안 되므로 바로 알린다.
      if ([0, 401, 403].includes(error.status)) throw error;
      why = error.message;
    }
  }
  await nextFrame();
  const now = departAt ?? Date.now();
  const n = stops.length;
  const constraints = buildConstraints(stops);
  // 첫 배송을 고르는 거리: 가까운순은 출발지에서, 먼 거리순은 도착지에서 잰다. 도착지가 없으면 출발지에서 잰다.
  const farBase = end ? n + 1 : 0;
  const away = (mode) => distance[mode === 'near' ? 0 : farBase].slice(1, n + 1);
  const cost = matrix.slice(0, n + 1).map((row) => row.slice(0, n + 1));
  const endCost = end ? stops.map((_, i) => matrix[i + 1][n + 1]) : null;
  // 셋 다 전체 이동 시간이 가장 짧은 순서를 찾는다. near와 far는 첫 배송만 정해 놓고 푼다.
  const orderFor = (mode) => {
    const rules = mode === 'best' ? constraints : startDelivery(stops, constraints, away(mode), mode);
    const solved = solveRoute({ stops: rules.map((after, i) => ({ after, deadline: stops[i].due == null ? null : (stops[i].due - now) / 1000 })), cost, endCost });
    if (!solved) throw new Error('첫 번째와 마지막 조건이 서로 맞지 않아요. 주문에서 조건을 바꿔 주세요.');
    return solved.order;
  };
  return { day, departAt, ahead, stops, start, end, matrix, roughOrder, gaps, why, orderFor, orders: { best: orderFor('best') } };
}

function roughRoute(points, legs) {
  let distance = 0;
  for (let i = 1; i < points.length; i++) distance += haversine(points[i - 1], points[i]) * ROUGH_DETOUR;
  return { time: legs.reduce((a, b) => a + b, 0), distance, fare: 0, line: points.map((p) => [p.lat, p.lon]) };
}

// 정해진 순서로 무료도로와 유료도로를 비교한다. 손으로 순서를 바꾼 뒤에도 쓴다.
export async function compareRoutes(base, sequence) {
  const { stops, start, end, matrix } = base;
  const nodes = [0, ...sequence.map((i) => i + 1), ...(end ? [stops.length + 1] : [])];
  const legs = nodes.slice(1).map((node, i) => matrix[nodes[i]][node]);
  const points = [start, ...sequence.map((i) => stops[i].place), ...(end ? [end] : [])];
  const key = getKey();
  const routes = {};
  const errors = {};
  if (!key) {
    routes.free = roughRoute(points, legs);
  } else {
    // 같은 곳이 이어지면 한 번만 보낸다.
    const distinct = points.filter((p, i) => i === 0 || haversine(points[i - 1], p) > 5);
    if (distinct.length < 2) {
      routes.free = { time: 0, distance: 0, fare: 0, line: [] };
    } else {
      const [free, toll] = await Promise.allSettled(['1', '2'].map((option) => routeThrough(key, distinct, option, vehicleSpec(base.day), new Date(base.departAt ?? Date.now()))));
      if (free.status === 'fulfilled') routes.free = free.value;
      else errors.free = free.reason.message;
      if (toll.status === 'fulfilled') routes.toll = toll.value;
      else errors.toll = toll.reason.message;
      if (!routes.free && !routes.toll) throw free.reason;
    }
  }
  return { base, sequence, legs, routes, errors, ...chooseRoute(routes.free, routes.toll, state.toll.limit), practice: !key, at: Date.now() };
}

export function schedule(draft, option, from = draft.base.departAt ?? Date.now()) {
  const legs = scaleLegs(draft.legs, draft.routes[option].time);
  const times = arrivals(legs, from);
  const rows = draft.sequence.map((i, k) => ({ stop: draft.base.stops[i], arrival: times[k], late: lateMinutes(draft.base.stops[i].due, times[k]) }));
  return { rows, finish: draft.base.end && { place: draft.base.end, arrival: times.at(-1) } };
}

// 미리 짜 둔 경로로 운행을 시작한다. 시간은 지금 출발하는 것으로 다시 센다.
export function startPlanned(day) {
  state.plan = { ...state.plans[day], anchor: Date.now(), undo: null };
  delete state.plans[day];
}

// 확정한 경로를 저장할 모양으로 바꾼다. 다른 날의 경로는 날짜별로 따로 둔다.
export function confirmPlan(draft, option) {
  const route = draft.routes[option];
  const { departAt, ahead } = draft.base;
  const plan = {
    day: draft.base.day, stops: draft.sequence.map((i) => draft.base.stops[i].id), legs: scaleLegs(draft.legs, route.time),
    anchor: departAt ?? Date.now(), line: route.line.map(([a, b]) => [+a.toFixed(5), +b.toFixed(5)]), start: draft.base.start, end: draft.base.end,
    total: draft.sequence.length, option, stale: false, practice: draft.practice, undo: null,
    sum: { time: route.time, distance: route.distance, fare: route.fare },
  };
  for (const old of Object.keys(state.plans)) if (old < dayKey()) delete state.plans[old];
  if (ahead) state.plans[plan.day] = plan;
  else {
    state.plan = plan;
    delete state.plans[plan.day];
  }
}

// 진행 중인 경로의 남은 장소와 도착 예정 시간
export function remaining(plan = state.plan) {
  if (!plan) return [];
  const all = new Map(stopsOf(plan.day).map((s) => [s.id, s]));
  const times = arrivals(plan.legs, plan.anchor);
  return plan.stops.map((id, i) => ({ stop: all.get(id), arrival: times[i], late: lateMinutes(all.get(id)?.due, times[i]) })).filter((r) => r.stop);
}

// 진행 중인 경로의 최종 도착지와 도착 예정 시간
export function finish(plan = state.plan) {
  return plan?.end ? { place: plan.end, arrival: arrivals(plan.legs, plan.anchor).at(-1) } : null;
}
