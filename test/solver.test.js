import assert from 'node:assert';
import test from 'node:test';
import { solveRoute, isValidOrder } from '../app/js/solver.js';

function randomCase(n, seed) {
  let s = seed;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const points = Array.from({ length: n + 1 }, () => [rnd() * 30, rnd() * 30]);
  const seconds = (a, b) => Math.round((Math.hypot(a[0] - b[0], a[1] - b[1]) * 120 + 60) * (1 + rnd() * 0.3));
  const cost = points.map((a) => points.map((b) => (a === b ? 0 : seconds(a, b))));
  const stops = [];
  while (stops.length < n) {
    const pickup = stops.length;
    stops.push({ after: [] });
    const drops = 1 + Math.floor(rnd() * 3);
    for (let d = 0; d < drops && stops.length < n; d++) stops.push({ after: [pickup] });
  }
  return { stops, cost, endCost: points.slice(1).map((p) => seconds(p, [15, 15])) };
}

// 모든 경우를 따지는 정확한 계산(동적 계획법)
function exact({ stops, cost, endCost }) {
  const n = stops.length;
  const full = (1 << n) - 1;
  const need = stops.map((s) => s.after.reduce((m, p) => m | (1 << p), 0));
  const dp = new Float64Array((1 << n) * n).fill(Infinity);
  for (let i = 0; i < n; i++) if (!need[i]) dp[(1 << i) * n + i] = cost[0][i + 1];
  for (let m = 1; m <= full; m++) {
    for (let i = 0; i < n; i++) {
      const v = dp[m * n + i];
      if (v === Infinity) continue;
      for (let j = 0; j < n; j++) {
        if (m & (1 << j) || (need[j] & m) !== need[j]) continue;
        const at = (m | (1 << j)) * n + j;
        dp[at] = Math.min(dp[at], v + cost[i + 1][j + 1]);
      }
    }
  }
  return Math.min(...stops.map((_, i) => dp[full * n + i] + (endCost ? endCost[i] : 0)));
}

for (const [n, cases] of [[1, 2], [6, 6], [12, 5], [20, 3]]) {
  test(`${n}곳: 가장 짧은 순서와 비교`, () => {
    for (let seed = 1; seed <= cases; seed++) {
      const both = randomCase(n, seed * 7919);
      for (const input of n === 20 ? [both] : [both, { ...both, endCost: null }]) {
        const got = solveRoute(input);
        assert.equal(new Set(got.order).size, n);
        assert.ok(isValidOrder(got.order, input.stops));
        assert.ok(got.cost <= exact(input) * 1.01);
      }
    }
  });
}

test('도착 시간을 지키는 순서를 고른다', () => {
  const cost = [[0, 100, 200], [100, 0, 100], [200, 100, 0]];
  const free = { after: [], deadline: null };
  assert.deepEqual(solveRoute({ stops: [free, free], cost }).order, [0, 1]);
  assert.deepEqual(solveRoute({ stops: [free, { after: [], deadline: 199 }], cost: [[0, 100, 150], [100, 0, 100], [150, 100, 0]] }).order, [1, 0]);
});

test('조건이 서로 어긋나면 null', () => {
  assert.equal(solveRoute({ stops: [{ after: [1] }, { after: [0] }], cost: [[0, 1, 1], [1, 0, 1], [1, 1, 0]] }), null);
});
