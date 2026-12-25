const { summarise, predict } = require('../src/services/calculationService');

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

test.each([
  // attended, total, target, classes needed, classes that can be missed
  ['25 of 40 at 75% needs 20 classes', 25, 40, 75, 20, 0],
  ['36 of 45 at 75% needs none', 36, 45, 75, 0, 3],
  ['exactly at the target', 30, 40, 75, 0, 0],
  ['a part of a class rounds up', 1, 3, 75, 5, 0],
  ['no classes yet', 0, 0, 75, 0, 0],
  ['100% with every class attended', 10, 10, 100, 0, 0],
  ['100% after a missed class cannot be reached', 9, 10, 100, null, 0],
  ['100% with no classes yet', 0, 0, 100, 0, 0],
  ['a target of 1%', 1, 1, 1, 0, 99],
])('prediction: %s', (name, attended, total, target, classesNeeded, classesCanMiss) => {
  expect(predict(attended, total, target)).toEqual({ classesNeeded, classesCanMiss });
});

test('the predicted numbers are exact: enough, and not one more than needed', () => {
  const reaches = (a, t, p) => 100 * a >= p * t;
  for (let total = 0; total <= 30; total += 1) {
    for (let attended = 0; attended <= total; attended += 1) {
      for (const target of [1, 33, 50, 75, 80, 99]) {
        const { classesNeeded: n, classesCanMiss: m } = predict(attended, total, target);
        const now = reaches(attended, total, target);
        const exact = now ? n === 0 && reaches(attended, total + m, target) && !(total && reaches(attended, total + m + 1, target))
          : m === 0 && reaches(attended + n, total + n, target) && !reaches(attended + n - 1, total + n - 1, target);
        if (!exact) throw new Error(`${attended}/${total} at ${target}%: ${n}, ${m}`);
      }
    }
  }
});
