// Look up evidence a caller could supply, not actions to take. Only these
// eight fixed names can appear, so one separate game.contracts read suffices.
// Never pick a command from a brief, a recipe or a fuzzy help match.
const scope = {
  'blocking.plan': 'Test named offsets and footprint radii. Supply the geometry; no cast is placed or checked.',
  'blocking.fit': 'Try rigid shifts and turns against fixed keep-out circles. No guarantee of a clear passage.',
  'coverage.edit': 'Plan cuts from supplied boxes, static views and beats. Set an axis for screen direction; projections are not visibility.',
  'coverage.audit': 'Compare the original same-script edit to timed camera samples on one clock. Not proof of rendered action.',
  'continuity.analyse': 'Check sampled pose intervals for drift or ordered motion. No evidence between samples.',
  'anim.rehearse': 'Test a timed cue sheet for conflicts. No playback or synchronization proof.',
  'capture.matchTones': 'Compare encoded luma in complete observation reports, not bare stills. No colour or identity verdict.',
  'scout.plan': 'Find candidate floor paths in supplied heights. No obstacle or walkability test.',
};

function related(text) {
  const q = text.toLowerCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ');
  const shape = /\b(?:arc|crescent|semicircle|ring|circle|triangle|diamond|grid|rows?|columns?|line(?! of (?:action|sight))|wedge|zigzag)\b/.test(q);
  const layout = /\b(?:blocking|(?:stage|actor|cast) marks?|staging|restage|layout|formation|footprints?|staggered)\b/.test(q) ||
    shape && /\b(?:form|forming|arrange|stand|sit|gather|line up|space|pose|stage|place|hold|position|spread|cluster)\b/.test(q);
  const space = /\b(?:keep outs?|exclusion zones?)\b/.test(q) ||
    /\b(?:lane|aisle|passage|walkway|gap|corridor|path|entrance|doorway)\b/.test(q) &&
    /\b(?:leave|preserve|clear|open|free|unobstructed|unblocked)\b/.test(q);
  const cut = /\b(?:screen direction|screen left|screen right|line of action|(?:eye ?line|camera|action) axis|180(?: degree|°)? rule|shot list|storyboard|reverse (?:shot|angle)|intercut|match cut|cut (?:to|from|between|back)|cutaways?)\b/.test(q) ||
    /\b(?:cuts?|shots?|views?|angles?|framing|camera)\b/.test(q) && /\b(?:axis|eyeline|overlap|continuity|compose|switch|alternate|transition|close up|beats?)\b/.test(q);
  const leads = [];
  if (layout || space) leads.push('blocking.plan');
  if (space || layout && /\b(?:shift|rotate|restage|fit|obstacles?|clearance)\b/.test(q)) leads.push('blocking.fit');
  if (cut) leads.push('coverage.edit', 'coverage.audit');
  if (/\b(?:pose samples?|trajectory|relative (?:motion|drift)|position drift)\b/.test(q) ||
      /\b(?:hold|maintain|keep|stay|remain)\b/.test(q) && /\b(?:formation|distance|spacing|apart|offset|stationary)\b/.test(q))
    leads.push('continuity.analyse');
  if (/\b(?:cues?|choreograph\w*|synchroni[sz]\w*|in unison|on (?:the )?beat)\b/.test(q)) leads.push('anim.rehearse');
  if (/\bluma\b/.test(q) || /\b(?:brightness|exposure|contrast|luminance)\b/.test(q) &&
      /\b(?:match|same|compare|choose|rank|closest|within|reference|drift)\b/.test(q)) leads.push('capture.matchTones');
  if (/\b(?:height ?map|height grid|floor grid|floor heights?|terrain heights?)\b/.test(q)) leads.push('scout.plan');
  return leads;
}

// Only decorate the finished plan. Missing or extra hints never affect
// blockers, dependencies, readiness probes, recovery or the selected steps.
export function withConstraintLeads(plan, brief, offline, hasContracts) {
  const contractLeads = {};
  const review = plan.review.map(row => {
    const leads = related(brief.slice(...row.span)).filter(name =>
      !plan.steps.some(s => s.use === name) && offline(name));
    for (const name of leads) contractLeads[name] = scope[name];
    return leads.length ? { ...row, leads } : row;
  });
  if (!Object.keys(contractLeads).length) return plan;
  const note = 'Review leads are partial offline references, not steps, support or resolved constraints. ' +
    (hasContracts ? 'Pass the contractLeads keys to game.contracts separately.' : 'Check each name in help separately.');
  const result = { ...plan, review, contractLeads, limits: [...plan.limits, note] };
  // Drop only optional advice if it could clip any original refusal or cleanup.
  return JSON.stringify(result, null, 1).length <= 13500 ? result : plan;
}
