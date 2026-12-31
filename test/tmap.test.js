import assert from 'node:assert';
import test from 'node:test';
import { phoneIn } from '../app/js/tmap.js';

test('전화번호만 친 글을 알아본다', () => {
  for (const [text, want] of [['062-123-4567', '0621234567'], ['062 123 4567', '0621234567'], ['(02)123-4567', '021234567'], ['01012345678', '01012345678'], ['+82 62-123-4567', '0621234567'], ['1588-1234', '15881234'], ['0507-1234-5678', '050712345678']]) assert.equal(phoneIn(text), want);
  for (const text of ['', '739-4', '중앙로 10', '신안동 739-4', '123-4567', '시장길 7 062-123-4567', '61234']) assert.equal(phoneIn(text), null);
});
