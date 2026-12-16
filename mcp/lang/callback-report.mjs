// A callback may just log or return telemetry. Only interpret its direct
// verdict: nested rows can include earlier, deliberately rejected attempts.
const negativeStates = new Set([
  'failed','partial','refused','unsupported','unavailable','timed_out','blocked',
  'contradicted','not_observed','inconclusive','gap','outside','unconfirmed','mismatch','missed','baseline_missed',
]);
export function callbackProblem(result) {
  if (result === false) return 'returned false';
  const state = result?.state;
  if (negativeStates.has(state)) return state;
  if (result?.ok === false) return 'ok:false';
  if (result?.semanticVerdict === false || result?.visualConfirmed === false) return 'negative visual verdict';
  if (state === 'compared' && result.pick === null) return 'no matching take';
  if (state === 'measured' && (result.isolatedGain === false || result.backToBaseline === false))
    return 'colour change or restoration not confirmed';
  return null;
}
