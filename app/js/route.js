// 남은 장소를 모아 순서를 정하고 두 가지 길을 비교한다.
import { arrivals, buildConstraints, chooseRoute, dueTime, haversine, lateMinutes, ROUGH_DETOUR, roughMatrix, scaleLegs, startDelivery } from './plan.js';
import { PRACTICE_START } from './places.js';
import { solveRoute } from './solver.js';
import { getKey, ordersOn, state, vehicleSpec } from './store.js';
import { routeThrough, roadMatrix } from './tmap.js';

export const MAX_STOPS = 20;

export const stopsOf = (day) => ordersOn(day).flatMap((order) => order.stops.map((stop) => ({
  ...stop, order, orderId: order.id, due: dueTime(stop.deadline, order.date, order.createdAt),
})));
export const pendingOf = (day) => stopsOf(day).filter((s) => !s.doneAt);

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

async function findStart() {
  if (manualStart) return manualStart;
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

const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 30));

// 이동 시간표를 받고 추천순을 정한다. 가까운순과 먼 거리순은 orderFor로 나중에 푼다. 도로별 비교는 compareRoutes가 한다.
// end는 마지막에 도착할 곳이고, 없으면 마지막 배송에서 끝난다.
export async function findOrders(day, end) {
  const stops = pendingOf(day);
  if (!stops.length) throw new Error('들를 곳이 없어요.');
  if (stops.length > MAX_STOPS) throw new Error(`한 번에 ${MAX_STOPS}곳까지 계산할 수 있어요. 지금은 ${stops.length}곳이에요.`);
  const start = await findStart();
  const visits = [start, ...stops.map((s) => s.place), ...(end ? [end] : [])];
  // 이미 픽업한 곳은 들르지 않지만, 배송까지의 거리를 보여 주려고 시간표에만 함께 묻는다. 시간표는 가장 큰 경로(22곳)보다 키우지 않는다.
  const loadedAt = [...new Set(stops.filter((s) => s.kind === 'D' && s.order.stops[0].doneAt).map((s) => s.order))].slice(0, MAX_STOPS + 2 - visits.length);
  const points = [...visits, ...loadedAt.map((o) => o.stops[0].place)];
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
      const road = await roadMatrix(key, points);
      matrix = road.time.map((row, i) => row.map((v, j) => v ?? rough[i][j]));
      distance = road.distance.map((row, i) => row.map((v, j) => v ?? straight[i][j]));
      gaps = road.time.slice(0, visits.length).flatMap((row) => row.slice(0, visits.length)).filter((v) => v == null).length;
      roughOrder = false;
    } catch (error) {
      // 키나 인터넷 문제는 뒤의 계산도 안 되므로 바로 알린다.
      if ([0, 401, 403].includes(error.status)) throw error;
      why = error.message;
    }
  }
  await nextFrame();
  const now = Date.now();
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
  // 그 주문의 픽업에서 배송 장소까지 바로 갈 때의 거리(m). 시간표에 못 넣은 픽업은 직선거리로 어림한다.
  const fromPickup = stops.map((s, i) => {
    if (s.kind === 'P') return null;
    const at = stops.findIndex((p) => p.kind === 'P' && p.orderId === s.orderId);
    const row = at >= 0 ? at + 1 : loadedAt.includes(s.order) ? visits.length + loadedAt.indexOf(s.order) : null;
    return row != null ? distance[row][i + 1] : haversine(s.order.stops[0].place, s.place) * ROUGH_DETOUR;
  });
  return { day, stops, start, end, fromPickup, matrix, roughOrder, gaps, why, orderFor, orders: { best: orderFor('best') } };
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
      const [free, toll] = await Promise.allSettled(['1', '2'].map((option) => routeThrough(key, distinct, option, vehicleSpec(), new Date())));
      if (free.status === 'fulfilled') routes.free = free.value;
      else errors.free = free.reason.message;
      if (toll.status === 'fulfilled') routes.toll = toll.value;
      else errors.toll = toll.reason.message;
      if (!routes.free && !routes.toll) throw free.reason;
    }
  }
  return { base, sequence, legs, routes, errors, ...chooseRoute(routes.free, routes.toll, state.toll.limit), practice: !key, at: Date.now() };
}

export function schedule(draft, option, from = Date.now()) {
  const legs = scaleLegs(draft.legs, draft.routes[option].time);
  const times = arrivals(legs, from);
  const rows = draft.sequence.map((i, k) => ({ stop: draft.base.stops[i], fromPickup: draft.base.fromPickup[i], arrival: times[k], late: lateMinutes(draft.base.stops[i].due, times[k]) }));
  return { rows, finish: draft.base.end && { place: draft.base.end, arrival: times.at(-1) } };
}

// 확정한 경로를 저장할 모양으로 바꾼다.
export function confirmPlan(draft, option) {
  const route = draft.routes[option];
  state.plan = {
    day: draft.base.day, stops: draft.sequence.map((i) => draft.base.stops[i].id), legs: scaleLegs(draft.legs, route.time),
    anchor: Date.now(), line: route.line.map(([a, b]) => [+a.toFixed(5), +b.toFixed(5)]), start: draft.base.start, end: draft.base.end,
    total: draft.sequence.length, option, stale: false, practice: draft.practice, undo: null,
  };
}

// 진행 중인 경로의 남은 장소와 도착 예정 시간
export function remaining() {
  const { plan } = state;
  if (!plan) return [];
  const all = new Map(stopsOf(plan.day).map((s) => [s.id, s]));
  const times = arrivals(plan.legs, plan.anchor);
  return plan.stops.map((id, i) => ({ stop: all.get(id), arrival: times[i], late: lateMinutes(all.get(id)?.due, times[i]) })).filter((r) => r.stop);
}

// 진행 중인 경로의 최종 도착지와 도착 예정 시간
export function finish() {
  const { plan } = state;
  return plan?.end ? { place: plan.end, arrival: arrivals(plan.legs, plan.anchor).at(-1) } : null;
}
