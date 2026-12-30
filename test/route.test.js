import assert from 'node:assert';
import test from 'node:test';
import { compareRoutes, confirmPlan, fastest, forgetRoads, guessTime, fillDistances, findOrders, pickedRoute, pickupDistance, schedule, setMode, remaining, setStart, startPlanned } from '../app/js/route.js';
import { dayKey, setKey, state } from '../app/js/store.js';

const place = (name, lat) => ({ name, lat, lon: 126.9 });
const day = dayKey();
test.beforeEach(forgetRoads);
const answer = (body) => ({ ok: true, status: 200, json: async () => body });

test('빠진 시간표와 한쪽만 실패한 경로를 화면에 알릴 수 있게 남긴다', async () => {
  const original = globalThis.fetch;
  let matrixStatus = 200;
  globalThis.fetch = async (url, { body }) => {
    const data = JSON.parse(body);
    if (url.includes('/matrix')) {
      if (matrixStatus !== 200) return { ok: false, status: matrixStatus };
      const matrixRoutes = data.origins.flatMap((_, i) => data.destinations.map((__, j) => ({ originIndex: i, destinationIndex: j, duration: 600, distance: 5000 })));
      return answer({ matrixRoutes: matrixRoutes.filter((r) => !(r.originIndex === 1 && r.destinationIndex === 2)) });
    }
    if (data.searchOption === '2') return { ok: false, status: 429 };
    return answer({ properties: { totalTime: '1800', totalDistance: '9000', totalFare: '0' }, features: [] });
  };
  state.orders = [{ id: 'o', date: day, createdAt: Date.now(), stops: [place('가', 35.1), place('나', 35.2), place('다', 35.3)].map((p, i) => ({ id: `s${i}`, kind: i ? 'D' : 'P', place: p, deadline: null, pos: null, photos: [] })) }];
  setKey('test');
  setStart(place('출발', 35));
  try {
    const base = await findOrders(day, null);
    assert.equal(base.gaps, 1);
    assert.equal(base.roughOrder, false);
    assert.equal(base.orders.best[0], 0);
    const draft = await compareRoutes(base, base.orders.best);
    assert.equal(draft.pick, 'free');
    assert.equal(draft.routes.toll, undefined);
    assert.match(draft.errors.toll, /무료 횟수/);
    matrixStatus = 429;
    setStart(place('다른 출발', 35.01)); // 받아 둔 시간표를 쓰고 모르는 칸만 어림한다
    const part = await findOrders(day, null);
    assert.equal(part.roughOrder, false);
    assert.ok(part.gaps > 1);
    forgetRoads();
    const rough = await findOrders(day, null);
    assert.equal(rough.roughOrder, true);
    assert.match(rough.why, /무료 횟수/);
  } finally {
    globalThis.fetch = original;
    setKey('');
    setStart(null);
  }
});

test('배송지별 거리는 픽업에서 잰 도로 거리만 쓰고, 못 받으면 어림하지 않는다', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  let status = 200;
  globalThis.fetch = async (url, { body }) => {
    const data = JSON.parse(body);
    calls++;
    assert.match(url, /\/routes\?/);
    assert.equal(data.startY, '35');
    return status === 200 ? answer({ features: [{ properties: { totalDistance: Math.round(data.endY * 100) } }] }) : { ok: false, status };
  };
  setKey('test');
  try {
    // 이미 픽업한 주문도, 20곳이 꽉 차도 같다.
    const stops = Array.from({ length: 21 }, (_, i) => ({ id: `x${i}`, kind: i ? 'D' : 'P', place: place(`곳${i}`, 35 + i / 100), deadline: null, pos: null, photos: [], doneAt: i ? null : 1 }));
    state.orders = [{ id: 'o', date: day, createdAt: Date.now(), stops }];
    const list = stops.map((s) => ({ ...s, orderId: 'o' }));
    assert.equal(pickupDistance(list[0]), null);
    assert.deepEqual(pickupDistance(list[1]), { m: null, failed: undefined });
    status = 429;
    await fillDistances(list);
    assert.equal(pickupDistance(list[20]).m, null);
    assert.match(pickupDistance(list[20]).failed, /무료 횟수/);
    assert.ok(calls <= 9); // 횟수를 다 썼으면 더 부르지 않는다
    status = 200;
    calls = 0;
    await fillDistances(list);
    assert.equal(calls, 20);
    assert.deepEqual(list.slice(1).map((s) => pickupDistance(s).m), Array.from({ length: 20 }, (_, i) => 3501 + i));
    await fillDistances(list);
    assert.equal(calls, 20); // 받은 값은 저장해 두고 다시 쓴다
    stops[5].km.at -= 25 * 3600000; // 하루가 지난 거리는 쓰지 않는다
    assert.equal(pickupDistance(list[5]).m, null);
    await fillDistances(list);
    assert.equal(calls, 21);
    stops[3].place = place('바뀐 곳', 36);
    assert.equal(pickupDistance(list[3]).m, null);
    await fillDistances(list);
    assert.equal(calls, 22);
  } finally {
    globalThis.fetch = original;
    setKey('');
  }
});

test('다른 날의 경로는 그날 출발 시간으로 짜고, 오늘 운행과 따로 저장한다', async () => {
  const next = '2099-01-05';
  const running = { day, stops: ['s1'], legs: [60], anchor: 1 };
  state.plan = running;
  state.garage = place('차고지', 35.02);
  state.orders = [{ id: 'n', date: next, createdAt: Date.now(), stops: [place('가', 35.1), place('나', 35.2)].map((p, i) => ({ id: `n${i}`, kind: i ? 'D' : 'P', place: p, deadline: null, pos: null, photos: [] })) }];
  setStart(null);
  const departAt = +new Date(`${next}T09:00`);
  const base = await findOrders(next, state.garage, { departAt, ahead: true });
  assert.equal(base.start.name, '차고지');
  const draft = await compareRoutes(base, base.orders.best);
  confirmPlan(draft);
  assert.equal(state.plan, running);
  assert.equal(state.plans[next].anchor, departAt);
  assert.ok(remaining(state.plans[next])[0].arrival > departAt);
  startPlanned(next);
  assert.equal(state.plan.day, next);
  assert.equal(state.plans[next], undefined);
  assert.ok(Math.abs(state.plan.anchor - Date.now()) < 1000);
  state.plan = null;
  state.garage = null;
});

test('무료와 유료를 구간마다 기준 시간으로 고르고, 바꾸면 시간과 통행료가 따라 바뀐다', async () => {
  const original = globalThis.fetch;
  // 구간별 [무료 분, 유료 분, 유료 통행료]. 2분, 15분, 같은 길, 3분 빠름
  const table = [[30, 28, 1000], [60, 45, 3200], [20, 20, 0], [40, 37, 1500]];
  let broken = false;
  globalThis.fetch = async (url, { body }) => {
    const data = JSON.parse(body);
    if (url.includes('/matrix')) return answer({ matrixRoutes: data.origins.flatMap((_, i) => data.origins.map((__, j) => ({ originIndex: i, destinationIndex: j, duration: 100 * Math.abs(i - j), distance: 5000 }))) });
    const toll = data.searchOption === '2';
    assert.equal(data.viaPoints.length, 3); // 같은 곳이 이어지는 배송은 한 번만 보낸다
    const features = table.flatMap(([f, t, fare], i) => [{ geometry: { type: 'Point', coordinates: [0, 0] }, properties: { index: String(i + 1) } },
      { geometry: { type: 'LineString', coordinates: [[126.9, 35 + i], [126.9, 36 + i]] }, properties: { index: String(i + 1), time: String((toll ? t : f) * 60), distance: '9000', ...(broken ? { time: '' } : {}), Fare: String(toll ? fare : 0) } }]);
    return answer({ properties: { totalTime: String(table.reduce((a, r) => a + r[toll ? 1 : 0] * 60, 0)), totalDistance: '36000', totalFare: toll ? '5700' : '0' }, features });
  };
  setKey('test');
  setStart(place('출발', 35));
  try {
    const spots = [35.1, 35.2, 35.2, 35.3];
    state.orders = [{ id: 'o', date: day, createdAt: Date.now(), stops: spots.map((lat, i) => ({ id: `k${i}`, kind: i ? 'D' : 'P', place: place(`곳${i}`, lat), deadline: null, pos: null, photos: [] })) }];
    const base = await findOrders(day, place('차고지', 35.4));
    const draft = await compareRoutes(base, [0, 1, 2, 3]);
    assert.deepEqual(draft.picks, ['free', 'toll', 'same', 'same', 'free']);
    const sum = () => { const r = pickedRoute(draft); return [r.time / 60, r.fare]; };
    assert.deepEqual(sum(), [135, 3200]);
    draft.picks[4] = 'toll';
    assert.deepEqual(sum(), [132, 4700]);
    assert.equal(Math.round((schedule(draft, 0).finish.arrival) / 60000), 132);
    setMode(draft, 'free');
    assert.deepEqual(sum(), [150, 0]);
    setMode(draft, 'toll');
    assert.deepEqual(sum(), [130, 5700]);
    setMode(draft, 'auto');
    confirmPlan(draft);
    assert.deepEqual(remaining().map((r) => [r.way.road, r.way.fare]), [['free', 0], ['toll', 3200], ['same', 0], ['same', 0]]);
    // 구간별 값이 빠지면 전체 경로로 비교한다.
    forgetRoads();
    broken = true;
    const whole = await compareRoutes(base, [0, 1, 2, 3]);
    assert.equal(whole.split, false);
    assert.equal(whole.whole, 'toll');
    assert.equal(pickedRoute(whole).fare, 5700);
  } finally {
    globalThis.fetch = original;
    setKey('');
    setStart(null);
    state.plan = null;
  }
});

test('추천순은 늦지 않는 것이 먼저고, 그다음이 고른 길의 전체 시간이다', () => {
  const make = (minutes, due = null) => ({ base: { departAt: 0, stops: [{ due }] }, sequence: [0], split: true, picks: ['free'], routes: { free: { legs: [{ time: minutes * 60, distance: 1, fare: 0, line: [] }] }, toll: { legs: [] } } });
  const [slow, quick, tie] = [make(117), make(112), make(112)];
  assert.equal(fastest([slow, quick, tie]), quick);
  assert.equal(fastest([quick, slow]), quick);
  const late = make(100, 90 * 60000);
  assert.equal(fastest([late, slow]), slow);
});

test('무료우선에 통행료가 남은 구간은 통행료 없는 길을 따로 받아 구간마다 고르게 한다', async () => {
  const original = globalThis.fetch;
  let asked = 0;
  let free = true;
  const feature = (index, time, fare) => ({ geometry: { type: 'LineString', coordinates: [[126.9, 35], [126.9, 35.1]] }, properties: { index: String(index), time, distance: 50000, Fare: fare } });
  globalThis.fetch = async (url, { body }) => {
    const data = JSON.parse(body);
    if (url.includes('/matrix')) return answer({ matrixRoutes: data.origins.flatMap((_, i) => data.destinations.map((__, j) => ({ originIndex: i, destinationIndex: j, duration: 600 + j, distance: 5000 }))) });
    if (url.includes('/routeSequential30')) return answer({ properties: { totalTime: '4200', totalDistance: '100000', totalFare: '6400' }, features: [feature(1, 600, 0), feature(2, 3600, 6400)] });
    asked++;
    assert.equal(data.tollgateFareOption, 8);
    if (!free) return { ok: false, status: 500 };
    return answer({ features: [{ geometry: { type: 'Point' }, properties: { totalTime: 5400, totalDistance: 60000, totalFare: 0 } }, feature(1, 5400, 0)] });
  };
  const load = (lat) => { state.orders = [{ id: 'o', date: day, createdAt: Date.now(), stops: [place('가', lat), place('나', lat + 0.5)].map((p, i) => ({ id: `s${i}`, kind: i ? 'D' : 'P', place: p, deadline: null, pos: null, photos: [] })) }]; };
  setKey('test');
  setStart(place('출발', 35));
  try {
    load(35.1);
    const base = await findOrders(day, null);
    const draft = await compareRoutes(base, base.orders.best);
    assert.deepEqual(draft.picks, ['same', 'toll']);
    assert.equal(draft.routes.free.fare, 0);
    assert.equal(pickedRoute(draft).car, false);
    assert.equal(pickedRoute(draft, ['same', 'free']).car, true);
    assert.equal(asked, 1);
    await compareRoutes(base, base.orders.best);
    assert.equal(asked, 1);
    free = false;
    load(35.2);
    const other = await findOrders(day, null);
    assert.deepEqual((await compareRoutes(other, other.orders.best)).picks, ['same', 'same']);
  } finally {
    globalThis.fetch = original;
    setKey('');
    setStart(null);
  }
});

test('무료 횟수를 아낀다: 받아 둔 시간표와 경로를 다시 쓰고, 여러 곳 경로를 다 쓰면 구간 길을 잇는다', async () => {
  const original = globalThis.fetch;
  const calls = { matrix: 0, multi: 0, single: 0 };
  let over = false;
  let none = false;
  globalThis.fetch = async (url, { body }) => {
    const data = JSON.parse(body);
    if (url.includes('/matrix')) {
      calls.matrix++;
      return answer({ matrixRoutes: data.origins.flatMap((_, i) => data.origins.map((__, j) => ({ originIndex: i, destinationIndex: j, duration: 100 * Math.abs(i - j), distance: 5000 }))) });
    }
    const toll = data.searchOption === '2';
    if (url.includes('routeSequential30')) {
      calls.multi++;
      if (over) return { ok: false, status: 429, json: async () => ({ error: { code: 'QUOTA_EXCEEDED' } }) };
      const n = data.viaPoints.length + 1;
      return answer({ properties: { totalTime: String(n * 200), totalDistance: '9000', totalFare: '0' }, features: Array.from({ length: n }, (_, i) => ({ geometry: { type: 'LineString', coordinates: [[126.9, 35 + i], [126.9, 36 + i]] }, properties: { index: String(i + 1), time: '200', distance: '3000', Fare: '0' } })) });
    }
    calls.single++;
    if (none) return { ok: false, status: 429, json: async () => ({ error: { code: 'QUOTA_EXCEEDED' } }) };
    return answer({ features: [{ geometry: { type: 'Point' }, properties: { totalTime: toll ? 600 : 1500, totalDistance: 9000, totalFare: toll ? 2000 : 0 } }, { geometry: { type: 'LineString', coordinates: [[126.9, 35], [126.9, 36]] }, properties: {} }] });
  };
  setKey('test');
  setStart(place('출발', 35));
  try {
    const stops = [35.1, 35.2, 35.3].map((lat, i) => ({ id: `q${i}`, kind: i ? 'D' : 'P', place: place(`곳${i}`, lat), deadline: null, pos: null, photos: [] }));
    state.orders = [{ id: 'o', date: day, createdAt: Date.now(), stops }];
    const base = await findOrders(day, null);
    const first = await compareRoutes(base, [0, 1, 2]);
    assert.deepEqual(calls, { matrix: 1, multi: 2, single: 0 });
    assert.equal(guessTime(base, [0, 2, 1], first), 800); // 시간표 400초를 실제와 시간표의 비율 2배로 맞춘다
    setStart(place('조금 움직인 출발', 35.001));
    await compareRoutes(await findOrders(day, null), [0, 1, 2]);
    assert.deepEqual(calls, { matrix: 1, multi: 2, single: 0 });
    stops[0].doneAt = 1; // 한 곳을 마치면 시간표는 다시 쓰고 경로만 새로 받는다
    const left = await findOrders(day, null);
    assert.equal(calls.matrix, 1);
    over = true;
    const draft = await compareRoutes(left, [0, 1]);
    assert.deepEqual(calls, { matrix: 1, multi: 4, single: 4 });
    assert.deepEqual(draft.picks, ['toll', 'toll']);
    assert.equal(pickedRoute(draft).fare, 4000);
    assert.equal(pickedRoute(draft).car, true);
    none = true; // 모두 다 써도 순서와 어림 시간은 나온다
    const last = await compareRoutes(left, [1, 0]);
    assert.match(last.guess, /무료 횟수/);
    assert.equal(last.practice, false);
    assert.equal(schedule(last).rows.length, 2);
    assert.ok(pickedRoute(last).time > 0);
  } finally {
    globalThis.fetch = original;
    setKey('');
    setStart(null);
  }
});
