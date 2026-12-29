import assert from 'node:assert';
import test from 'node:test';
import { arrivals, buildConstraints, chooseRoute, dueTime, lateMinutes, pickupsFirst, scaleLegs, startDelivery, tollTip } from '../app/js/plan.js';
import { solveRoute } from '../app/js/solver.js';
import { tmapLink } from '../app/js/tmap.js';

const stop = (orderId, kind, pos = null) => ({ orderId, kind, pos });
const flat = (n) => Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (__, j) => (i === j ? 0 : 1 + ((i * 7 + j * 3) % 5))));
const orderOf = (list) => solveRoute({ stops: buildConstraints(list).map((after) => ({ after, deadline: null })), cost: flat(list.length), iterations: 3000 })?.order;

test('배송은 같은 주문의 픽업 뒤, 이미 실은 짐은 조건 없음', () => {
  assert.deepEqual(buildConstraints([stop('a', 'P'), stop('a', 'D'), stop('a', 'D'), stop('b', 'D')]), [[], [0], [0], []]);
});

test('맨 먼저와 맨 나중', () => {
  const list = [stop('a', 'P'), stop('a', 'D', 'last'), stop('b', 'P', 'first'), stop('b', 'D'), stop('c', 'P'), stop('c', 'D', 'first')];
  const order = orderOf(list);
  assert.equal(order[0], 2);
  assert.equal(order.at(-1), 1);
  assert.ok(order.indexOf(5) < order.indexOf(3));
  assert.ok(pickupsFirst(order.map((i) => list[i])));
});

test('맨 먼저 배송도 자기 픽업 뒤에 간다', () => {
  const order = orderOf([stop('a', 'P'), stop('a', 'D', 'first'), stop('b', 'P'), stop('b', 'D')]);
  assert.ok(order.indexOf(0) < order.indexOf(1) && order.indexOf(1) < order.indexOf(3));
});

test('픽업은 맨 나중, 배송은 맨 먼저여도 순서를 찾는다', () => {
  assert.equal(orderOf([stop('a', 'P', 'last'), stop('a', 'D', 'first'), stop('b', 'P'), stop('b', 'D', 'first')])?.length, 4);
  assert.equal(orderOf([stop('a', 'P'), stop('a', 'D'), stop('b', 'P', 'last'), stop('b', 'D', 'first')])?.length, 4);
});

test('배송이 픽업보다 앞서면 거절', () => {
  assert.equal(pickupsFirst([stop('a', 'D'), stop('a', 'P')]), false);
  assert.equal(pickupsFirst([stop('a', 'D')]), true);
});

test('유료도로 추천 기준', () => {
  const route = (min, fare) => ({ time: min * 60, fare });
  assert.equal(chooseRoute(route(60, 0), route(55, 2900), 10).pick, 'free');
  assert.equal(chooseRoute(route(60, 0), route(45, 2900), 10).pick, 'toll');
  assert.equal(chooseRoute(route(60, 0), route(50, 2900), 10).pick, 'toll');
  assert.deepEqual(chooseRoute(route(60, 0), route(60, 2900), 10), { pick: 'free', saved: 0 });
  assert.deepEqual(chooseRoute(route(60, 0), route(55, 0), 10), { pick: 'toll', saved: 5 });
  assert.equal(chooseRoute(route(60, 0), null, 10).pick, 'free');
});

test('가까운순과 먼 거리순은 첫 배송만 정하고 나머지는 가장 짧게', () => {
  // 한 줄 위의 위치. 출발지와 차고지는 0이다.
  const sort = (stops, spots, mode) => {
    const all = [0, ...spots];
    const rules = startDelivery(stops, buildConstraints(stops), spots.map(Math.abs), mode);
    return solveRoute({ stops: rules.map((after) => ({ after, deadline: null })), cost: all.map((a) => all.map((b) => Math.abs(a - b))) }).order;
  };
  // 이미 실은 짐. 1에서 시작하면 더 가까운 3 대신 -4를 먼저 들러야 전체가 짧다.
  const loaded = ['a', 'b', 'c', 'd'].map((id) => stop(id, 'D'));
  assert.deepEqual(sort(loaded, [3, -4, 12, 1], 'near'), [3, 1, 0, 2]);
  assert.deepEqual(sort(loaded, [3, -4, 12, 1], 'far'), [2, 0, 3, 1]);
  // 픽업에 먼저 들르고, 첫 배송은 차고지에서 잰다.
  const list = [stop('a', 'P'), stop('a', 'D'), stop('a', 'D'), stop('a', 'D')];
  assert.deepEqual(sort(list, [10, 12, 30, 5], 'near'), [0, 3, 1, 2]);
  assert.deepEqual(sort(list, [10, 12, 30, 5], 'far'), [0, 2, 1, 3]);
  // 여러 주문과 맨 먼저, 맨 나중 조건도 지킨다.
  const mixed = [stop('a', 'P'), stop('a', 'D', 'last'), stop('b', 'P'), stop('b', 'D', 'first')];
  for (const mode of ['near', 'far']) {
    const order = sort(mixed, [4, 1, 9, 2], mode);
    assert.equal(order.at(-1), 1);
    assert.ok(pickupsFirst(order.map((i) => mixed[i])));
  }
});

test('도착 시간과 늦는 시간', () => {
  const start = new Date(2026, 11, 25, 13, 0);
  const [a, b] = arrivals(scaleLegs([100, 200], 3600), start);
  assert.equal(a.getTime() - start, 1200000);
  assert.equal(b.getHours(), 14);
  const noon = +new Date(2026, 11, 25, 12, 0);
  assert.equal(lateMinutes(dueTime('14:00', '2026-12-25', noon), b), 0);
  assert.equal(lateMinutes(dueTime('13:48', '2026-12-25', noon), b), 12);
  assert.equal(lateMinutes(dueTime('00:30', '2026-12-25', noon), b), 0);
  assert.equal(new Date(dueTime('05:30', '2026-12-25', +new Date(2026, 11, 25, 4, 0))).getDate(), 25);
  assert.equal(lateMinutes(null, b), 0);
});

test('통행료 팁은 시간과 등록 상태를 따른다', () => {
  const at = (h) => new Date(2026, 11, 25, h, 0);
  const base = { pass: true, business: true, night: false };
  assert.match(tollTip(base, at(6)), /50%/);
  assert.match(tollTip(base, at(19)), /20%/);
  assert.match(tollTip(base, at(23)), /05시부터/);
  assert.match(tollTip({ ...base, night: true }, at(23)), /지금은 심야/);
  assert.doesNotMatch(tollTip({ ...base, night: true }, at(6)), /출퇴근/);
  assert.match(tollTip({ ...base, pass: false }, at(6)), /하이패스가 있으면/);
});

test('TMAP 주소는 기기에 맞게 만든다', () => {
  const place = { name: '강남역 & 1번', lat: 37.4979, lon: 127.0276 };
  assert.match(tmapLink(place, 'iPhone'), /^tmap:\/\/route\?goalname=%EA%B0%95%EB%82%A8%EC%97%AD%20%26%201/);
  assert.match(tmapLink(place, 'Android 15'), /^intent:.*package=com\.skt\.tmap\.ku;end$/);
});
