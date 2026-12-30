import assert from 'node:assert';
import test from 'node:test';
import { compareRoutes, confirmPlan, fillDistances, findOrders, pickupDistance, remaining, setStart, startPlanned } from '../app/js/route.js';
import { dayKey, setKey, state } from '../app/js/store.js';

const place = (name, lat) => ({ name, lat, lon: 126.9 });
const day = dayKey();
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
    setStart(place('다른 출발', 35.01)); // 같은 장소들이면 받아 둔 시간표를 다시 쓴다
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
    assert.ok(calls <= 3); // 횟수를 다 썼으면 더 부르지 않는다
    status = 200;
    calls = 0;
    await fillDistances(list);
    assert.equal(calls, 20);
    assert.deepEqual(list.slice(1).map((s) => pickupDistance(s).m), Array.from({ length: 20 }, (_, i) => 3501 + i));
    await fillDistances(list);
    assert.equal(calls, 20); // 받은 값은 저장해 두고 다시 쓴다
    stops[3].place = place('바뀐 곳', 36);
    assert.equal(pickupDistance(list[3]).m, null);
    await fillDistances(list);
    assert.equal(calls, 21);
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
  confirmPlan(draft, 'free');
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
