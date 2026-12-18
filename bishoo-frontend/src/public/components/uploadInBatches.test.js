import { uploadInBatches } from './CreateMomentModal';

// The server takes at most 5 files per /upload/images request. The composer lets a person add up
// to 10 photos, so the upload must split them, keeping their order.

const echo = (calls) => async (batch) => {
  calls.push(batch);
  return batch.map((f) => `https://img/${f}.jpg`);
};

test('six new photos go up as 5 then 1, and come back in order', async () => {
  const calls = [];
  const urls = await uploadInBatches(['a', 'b', 'c', 'd', 'e', 'f'], echo(calls));
  expect(calls).toEqual([['a', 'b', 'c', 'd', 'e'], ['f']]);
  expect(urls).toEqual(['https://img/a.jpg', 'https://img/b.jpg', 'https://img/c.jpg',
    'https://img/d.jpg', 'https://img/e.jpg', 'https://img/f.jpg']);
});

test('ten new photos go up as two full batches of 5', async () => {
  const calls = [];
  const files = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  const urls = await uploadInBatches(files, echo(calls));
  expect(calls.map((b) => b.length)).toEqual([5, 5]);
  expect(urls).toHaveLength(10);
});

test('no new photos sends no request', async () => {
  const calls = [];
  const urls = await uploadInBatches([], echo(calls));
  expect(calls).toEqual([]);
  expect(urls).toEqual([]);
});

test('a short answer from the server shows up in the count, so the caller can stop', async () => {
  const urls = await uploadInBatches(['a', 'b'], async () => ['https://img/a.jpg']);
  expect(urls.length).toBeLessThan(2);
});
