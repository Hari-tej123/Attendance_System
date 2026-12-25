/**
 * The one place that turns counted classes into a percentage and a standing.
 * Whole numbers only: a rounded percentage is never compared with a threshold.
 *   attended A, total T (attended + not attended), required P and warning W as whole percentages
 */
function summarise(attended, total, { requiredPercent, warningPercent }) {
  if (total === 0) return { attended, total, percentage: null, standing: 'NO_CLASSES' };
  let standing = 'GOOD';
  if (100 * attended < requiredPercent * total) standing = 'BELOW';
  else if (100 * attended < warningPercent * total) standing = 'WARNING';
  // Cut, not rounded, to two decimals: 74.996% must not look like 75%.
  return { attended, total, percentage: Math.floor((10000 * attended) / total) / 100, standing };
}

module.exports = { summarise };
