import assert from 'node:assert';
import test from 'node:test';
import { compareRoutes, findOrders, setStart } from '../app/js/route.js';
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
    const rough = await findOrders(day, null);
    assert.equal(rough.roughOrder, true);
    assert.match(rough.why, /무료 횟수/);
  } finally {
    globalThis.fetch = original;
    setKey('');
    setStart(null);
  }
});

test('픽업 완료를 누른 주문은 배송만 들르고, 픽업에서의 거리는 도로 거리로 보여 준다', async () => {
  const original = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = async (url, { body }) => {
    const { origins } = JSON.parse(body);
    asked = origins.length;
    return answer({ matrixRoutes: origins.flatMap((_, i) => origins.map((__, j) => ({ originIndex: i, destinationIndex: j, duration: 600, distance: i * 1000 + j }))) });
  };
  const stops = (n, doneAt) => Array.from({ length: n + 1 }, (_, i) => ({ id: `x${i}`, kind: i ? 'D' : 'P', place: place(`곳${i}`, 35 + i / 100), deadline: null, pos: null, photos: [], doneAt: i ? null : doneAt }));
  setKey('test');
  setStart(place('출발', 35));
  try {
    state.orders = [{ id: 'o', date: day, createdAt: Date.now(), stops: stops(2, 1) }];
    const base = await findOrders(day, place('차고지', 35.5));
    assert.deepEqual(base.stops.map((s) => s.kind), ['D', 'D']);
    assert.equal(asked, 5); // 출발, 배송 2곳, 차고지, 이미 픽업한 곳
    assert.deepEqual(base.fromPickup, [4001, 4002]);
    // 20곳이 꽉 차면 시간표를 더 키우지 않는다.
    state.orders = [{ id: 'o', date: day, createdAt: Date.now(), stops: stops(20, 1) }];
    const full = await findOrders(day, place('차고지', 35.5));
    assert.equal(asked, 22);
    assert.ok(full.fromPickup.every((d) => d > 0));
  } finally {
    globalThis.fetch = original;
    setKey('');
    setStart(null);
  }
});
