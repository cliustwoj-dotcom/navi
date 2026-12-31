import test from 'node:test';
import assert from 'node:assert/strict';
import { sameAs } from '../app/js/tmap.js';

const road = { name: '옥곡면 신금로 12', addr: '전남 광양시 옥곡면 신금로 12', region: '전남 광양시 옥곡면 신금리', tags: ['신금로12', '신금리1580-1'] };
const city = { name: '하남산단로205번길 12', addr: '광주 광산구 하남산단로205번길 12', region: '광주광역시 광산구 장덕동', tags: ['하남산단로205번길12', '장덕동980'] };
test('친 주소와 같은 곳은 띄어쓰기나 줄임말이 달라도 같다고 본다', () => {
  for (const t of ['신금로 12', '옥곡면신금로12', '광양시 옥곡면 신금로 12', '전라남도 광양시 옥곡면 신금로 12, 2층', '옥곡면 신금리 1580-1', '신금로 12 3박스']) assert.ok(sameAs(t, road), t);
  for (const t of ['광주광역시 광산구 하남산단로 205번길 12', '광주시 하남산단로205번길 12', '하남산단로 205번길12 가동', '광주 광산구 장덕동 980', '대상사업장 하남산단로205번길 12']) assert.ok(sameAs(t, city), t);
});
test('번호, 도로, 지역이 다르면 비슷해도 다르다고 본다', () => {
  for (const t of ['신금로 121', '신금로 12-3', '신금로 1', '목곡면신금로12', '광양읍 신금로 12', '순천시 옥곡면 신금로 12', '신곡로 12', '신금로']) assert.ok(!sameAs(t, road), t);
  for (const t of ['하남산단로 205', '하남산단로 205번길 1', '북구 하남산단로205번길 12', '하남산단로 12']) assert.ok(!sameAs(t, city), t);
});
test('행정구역 이름이 바뀌거나 띄어 쓴 주소에서도 틀린 글자만 가려낸다', () => {
  const plant = { name: '평동산단1번로 76', addr: '전남광주 광산구 평동산단1번로 76', region: '전남광주통합특별시 광산구 월전동', tags: ['평동산단1번로76'] };
  const lot = { name: '가온동 100-4', addr: '전남광주 북구 가온로 7', region: '전남광주통합특별시 북구 가온동', tags: ['가온로7', '가온동100-4'] };
  const eup = { name: '눈소1길 45', addr: '전남광주 광양시 눈소1길 45', region: '전남광주통합특별시 광양시 광양읍', tags: ['눈소1길45'] };
  assert.ok(sameAs('전남 광주특별시 광산구 평동산단 1번로 76', plant));
  assert.ok(!sameAs('전남 광주특별시 광산구 편동산단 1번로 76', plant));
  assert.ok(sameAs('전남 광주 특별시 북구 가온동 100-4', lot));
  assert.ok(!sameAs('전남 광주 특별시 북구 가운동 100-4', lot));
  assert.ok(sameAs('전남 광양시 눈소1길45', eup));
});
test('상호는 친 낱말이 모두 들어 있어야 같다고 본다', () => {
  const shop = { name: '롯데마트 수완점', addr: '광주 광산구 장신로 98', region: '광주 광산구 수완동', tags: ['장신로98'] };
  for (const t of ['롯데마트 수완점', '수완 롯데마트', '롯데마트']) assert.ok(sameAs(t, shop), t);
  for (const t of ['이마트 수완점', '롯데백화점 수완']) assert.ok(!sameAs(t, shop), t);
});
