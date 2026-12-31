import assert from 'node:assert';
import test from 'node:test';
import { arrivals, buildConstraints, chooseRoute, dueTime, lateMinutes, pickupsFirst, scaleLegs, startDelivery, tollTip, fixName, pastedLines, addressIn } from '../app/js/plan.js';
import { solveRoute } from '../app/js/solver.js';
import { routeThrough, searchPlaces, tmapLink } from '../app/js/tmap.js';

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

test('가까운순과 먼 거리순은 어떤 조건과도 충돌하지 않는다', () => {
  // 첫 번째, 마지막, 이미 실은 짐을 섞은 모든 조합에서 끝까지 갈 수 있는 순서가 있어야 한다.
  const kinds = [null, 'first', 'last'];
  for (let n = 0; n < 3 ** 4 * 4; n++) {
    const pos = [0, 1, 2, 3].map((k) => kinds[Math.floor(n / 3 ** k) % 3]);
    const picks = Math.floor(n / 81);
    const list = [...(picks & 1 ? [stop('a', 'P')] : []), ...(picks & 2 ? [stop('b', 'P')] : []), stop('a', 'D', pos[0]), stop('a', 'D', pos[1]), stop('b', 'D', pos[2]), stop('b', 'D', pos[3])];
    for (const mode of ['near', 'far']) {
      const rules = startDelivery(list, buildConstraints(list), list.map((_, i) => (i * 5) % 7), mode);
      const got = solveRoute({ stops: rules.map((after) => ({ after, deadline: null })), cost: flat(list.length), restarts: 1, iterations: 50 });
      assert.ok(got, JSON.stringify(list));
      const first = got.order.map((i) => list[i]).find((s) => s.kind === 'D');
      if (pos.some((p) => p !== 'last')) assert.notEqual(first.pos, 'last');
      if (pos.includes('first')) assert.equal(first.pos, 'first');
    }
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
  // 전날 낮에 미리 등록한 새벽 시각은 주문 날짜의 새벽이다.
  assert.equal(new Date(dueTime('05:30', '2026-12-26', noon)).getDate(), 26);
  assert.equal(lateMinutes(null, b), 0);
});

test('통행료 팁은 시간과 등록 상태를 따른다', () => {
  const at = (h) => new Date(2026, 11, 25, h, 0);
  assert.match(tollTip(at(6)), /50%/);
  assert.match(tollTip(at(19)), /20%/);
  assert.match(tollTip(at(23)), /05시부터/);
  assert.match(tollTip(new Date(2026, 11, 26, 6, 0)), /평일에만/);
});

test('TMAP 주소는 기기에 맞게 만든다', () => {
  const place = { name: '강남역 & 1번', lat: 37.4979, lon: 127.0276 };
  assert.match(tmapLink(place, 'iPhone'), /^tmap:\/\/route\?goalname=%EA%B0%95%EB%82%A8%EC%97%AD%20%26%201/);
  assert.match(tmapLink(place, 'Android 15'), /^intent:.*package=com\.skt\.tmap\.ku;end$/);
  // 고른 길은 확인한 방법을 정했을 때만 넘긴다.
  assert.doesNotMatch(tmapLink(place, 'Android 15', { road: 'free' }), /rSOpt/);
  assert.match(tmapLink(place, 'Android 15', { road: 'toll', via: 'web', key: 'k' }), /^https:\/\/apis\.openapi\.sk\.com\/tmap\/app\/routes\?appKey=k&.*&guideoption=1$/);
  assert.match(tmapLink(place, 'Android 15', { road: 'same', via: 'web', key: 'k' }), /^intent:/);
});

test('주소와 장소 검색에 함께 나온 같은 주소는 하나만 보인다', async () => {
  const road = (name, fullAddressRoad, lat, no = '1') => ({ name, frontLat: String(lat), frontLon: '126.9', upperAddrName: '광주', middleAddrName: '북구', lowerAddrName: '가동', firstNo: no, secondNo: '2', newAddressList: { newAddress: [{ fullAddressRoad }] } });
  let coordinate = [{ city_do: '광주광역시', gu_gun: '북구', legalDong: '가동', bunji: '1-2', newRoadName: '나무7길', newBuildingIndex: '19', newLat: '35.17', newLon: '126.9' }];
  const poi = [road('빌라', '광주 북구 나무7길 19', 35.1701), road('빌라', '광주 북구 나무7길 19', 35.1702), road('가게', '광주 북구 나무7길 19', 35.1701), road('옆집', '광주 북구 나무7길 21', 35.1702, '3'), road('먼 곳', '서울 강남구 나무7길 19', 37.5)];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => ({ ok: true, status: 200, json: async () => (url.includes('fullAddrGeo') ? { coordinateInfo: { coordinate } } : { searchPoiInfo: { pois: { poi } } }) });
  try {
    const names = async (text) => (await searchPlaces('k', text)).map((p) => p.name);
    assert.deepEqual(await names('나무7길19'), ['나무7길 19', '옆집', '먼 곳']);
    assert.deepEqual((await searchPlaces('k', '나무7길19'))[0].shops, ['빌라', '가게']);
    poi.unshift(road('광주 북구 나무7길 19', '광주 북구 나무7길 19', 35.17));
    assert.deepEqual((await searchPlaces('k', '나무7길19'))[0].shops, ['빌라', '가게']);
    poi.shift();
    coordinate = [...coordinate, { ...coordinate[0], newLat: '35.17001' }];
    assert.deepEqual(await names('나무7길19'), ['나무7길 19', '옆집', '먼 곳']);
    assert.deepEqual(await names('가게'), ['빌라', '가게', '옆집', '먼 곳']);
  } finally {
    globalThis.fetch = original;
  }
});

test('차 크기와 짐 높이를 경로 요청에 보내고, 빼고 찾았으면 알린다', async () => {
  const original = globalThis.fetch;
  const sent = [];
  let refuse = false;
  globalThis.fetch = async (url, { body }) => {
    const data = JSON.parse(body);
    sent.push(data);
    if (refuse && data.truckType) return { ok: false, status: 400 };
    return { ok: true, status: 200, json: async () => ({ properties: { totalTime: '60', totalDistance: '100', totalFare: '0' }, features: [] }) };
  };
  try {
    const go = () => routeThrough('k', [{ name: '가', lat: 35, lon: 126 }, { name: '나', lat: 35.1, lon: 126.1 }], '1', { height: 250, length: 512.5, width: 174, weight: 1690, load: 300 }, new Date());
    assert.equal((await go()).noTruck, false);
    assert.equal(sent[0].carType, '1');
    assert.deepEqual([sent[0].truckType, sent[0].truckHeight, sent[0].truckLength, sent[0].truckWidth, sent[0].truckWeight, sent[0].truckTotalWeight], ['1', '250', '513', '174', '500', '1990']);
    refuse = true;
    assert.equal((await go()).noTruck, true);
  } finally {
    globalThis.fetch = original;
  }
});

test('장소 이름은 친 글자가 아니라 찾은 주소로 남긴다', async () => {
  const original = globalThis.fetch;
  const coordinate = [{ city_do: '전남', gu_gun: '광양시', eup_myun: '옥곡면', legalDong: '', ri: '신금리', bunji: '1580-1', newRoadName: '신금로', newBuildingIndex: '12', newLat: '34.98', newLon: '127.7' }];
  globalThis.fetch = async (url) => ({ ok: true, status: 200, json: async () => (url.includes('fullAddrGeo') ? { coordinateInfo: { coordinate } } : null) });
  try {
    const [road] = await searchPlaces('k', '목곡면신금로12');
    assert.deepEqual([road.name, road.addr], ['옥곡면 신금로 12', '전남 광양시 옥곡면 신금로 12']);
    assert.equal((await searchPlaces('k', '신금리 1580-1'))[0].name, '옥곡면 신금리 1580-1');
  } finally {
    globalThis.fetch = original;
  }
});

test('예전에 친 글자로 저장된 이름만 찾은 주소로 바꾼다', () => {
  const name = (typed, addr) => fixName({ name: typed, addr }).name;
  assert.equal(name('목곡면신금로12', '전남 광양시 옥곡면 신금로 12'), '옥곡면 신금로 12');
  assert.equal(name('서평7길19 (가게)', '전남 광양시 광양읍 서평7길 19'), '광양읍 서평7길 19 (가게)');
  assert.equal(name('눈소1길45', '광주 광산구 눈소1길 45'), '눈소1길 45');
  assert.equal(name('대상 광주사업장', '광주 광산구 눈소1길 45'), '대상 광주사업장');
  assert.equal(name('용산역', '연습용 장소'), '용산역');
  assert.equal(fixName(null), null);
});

test('붙여 넣은 글을 한 줄에 한 곳씩 나눈다', () => {
  const read = (text) => pastedLines(text).map((l) => `${l.kind ?? '-'} ${l.text}`);
  assert.deepEqual(read('하남산단로1\n\n서평7길19\n 광양읍 회암길 21-15 '), ['- 하남산단로1', '- 서평7길19', '- 광양읍 회암길 21-15']);
  assert.deepEqual(read('상차: 대상 광주사업장\n하차1: 서평7길 19\n하차 2) 회암길 21-15'), ['P 대상 광주사업장', 'D 서평7길 19', 'D 회암길 21-15']);
  assert.deepEqual(read('[상차]\n하남산단로 1\n1. 신금로 12 010-1234-5678\n② 신구길 5\n010-1111-2222\n---'), ['P 하남산단로 1', '- 신금로 12', '- 신구길 5']);
  assert.deepEqual(read('출발역\n배송센터'), ['- 출발역', '- 배송센터']);
  assert.deepEqual(pastedLines('[상차]\n하남산단로 1\n010-1111-2222\n\n신구길 5').map((l) => l.row), [0, 4]);
  assert.equal(addressIn('광양읍 서평7길 19 3박스, 조심히'), '광양읍 서평7길 19');
  assert.equal(addressIn('하남산단8번로 177-15 2층'), '하남산단8번로 177-15');
  assert.equal(addressIn('신금로 12'), null);
});
