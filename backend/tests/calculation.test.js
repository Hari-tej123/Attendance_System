const { summarise } = require('../src/services/calculationService');

const policy = { requiredPercent: 75, warningPercent: 80 };
test.each([
  ['36 of 45 is 80%', 36, 45, 80, 'GOOD'],
  ['every class attended', 40, 40, 100, 'GOOD'],
  ['every class missed', 0, 40, 0, 'BELOW'],
  ['exactly at the threshold', 30, 40, 75, 'WARNING'],
  ['one class below', 29, 40, 72.5, 'BELOW'],
  ['above the threshold, below the warning level', 31, 40, 77.5, 'WARNING'],
  ['above both', 33, 40, 82.5, 'GOOD'],
  ['25 of 40', 25, 40, 62.5, 'BELOW'],
  ['cut, not rounded: just below 75%', 14999, 20000, 74.99, 'BELOW'],
  ['a repeating decimal', 2, 3, 66.66, 'BELOW'],
])('%s', (name, attended, total, percentage, standing) => {
  expect(summarise(attended, total, policy)).toEqual({ attended, total, percentage, standing });
});

test('no countable classes gives no percentage', () => {
  expect(summarise(0, 0, policy)).toEqual({ attended: 0, total: 0, percentage: null, standing: 'NO_CLASSES' });
});
