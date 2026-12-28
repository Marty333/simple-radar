import test from 'node:test';
import assert from 'node:assert/strict';
import { createConnection } from '../js/online.js';

test('reports only changes, and keeps checking until the internet is back', async () => {
  const answers = [true, false, false, true];
  const heard = [];
  const connection = createConnection(async () => answers.shift(), 1);
  await connection.check(); // nobody listening yet
  assert.equal(answers.length, 4);
  const back = new Promise(resolve => connection.listen(online => { heard.push(online); if (online) resolve(); }));
  await connection.check();
  assert.deepEqual([heard.length, connection.isOnline()], [0, true]);
  await connection.check();
  assert.equal(connection.isOnline(), false);
  await back;
  assert.deepEqual([heard, answers.length, connection.isOnline()], [[false, true], 0, true]);
});
