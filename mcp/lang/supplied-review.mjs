// Reviewed routing for explicitly supplied evidence. No IO, engine, user
// recipes, network, automatic copying or command construction from goal text.
const sourceNames = Object.freeze({
  'original-video':'Byte-pinned original local moving image, with exact native presentation format and clock.',
  'fixed-reference-regions':'Authored target signature, selected native frame windows, stationary textured controls and expected deltas.',
  'marker-plates':'Two independent fixed-camera sources, separately measured or supplied as original local clips.',
  'planar-control-map':'Explicit planar corner, withheld controls, moving marks and acceptable native trims.',
  'approved-take-witness':'A separate expected digest for an accepted Take Witness receipt and its original recipe.',
  'hard-cadence-movie':'Original silent held-picture or hard-woven 3:2 source, with an independent exact digest.',
  'trusted-pulldown-recipe':'Original Pulldown Desk recipe, expected receipt hash, and independent recovered RGB anchors in retained runs.',
  'native-stereo-wav':'An independent exact-origin stereo PCM WAV with a trusted source digest.',
  'sdr-stills':'Actual already-supplied opaque SDR picture samples at named frame addresses.',
  'caption-layout':'The original text, locked cue clock, guard regions, and allowed style/slot variants.',
  'glyph-masks':'Supplied glyph coverage matching the exact wrapped cue text.',
  'grade-correspondences':'Authored matching regions, protected masks and distinct fitting/withheld reference and candidate stills.',
  'authored-scene':'Supplied bounded modeled target and control geometry, with explicit temporal scope.',
  'offered-camera-views':'Approved authored views, exact rehearsal addresses and expressly allowed corrections.',
  'review-archive':'A local review archive whose bytes have a separately supplied expected hash.',
  'paired-review-archives':'Accepted baseline and candidate original Review Press archives with independently known hashes and package IDs.',
  'approved-edition-scope':'Explicit same-clock frame rectangles and signed per-channel PCM ranges, plus unchanged caption and owner policy.',
  'trusted-review-policy':'Independently expected recipient role/quorum policy digest and an explicit UTC evaluation time.',
  'detached-review-statements':'Detached Ed25519 envelopes on this exact archive, package, case, edition and policy.',
  'accepted-edition-guard-proof':'Accepted original paired retake guard recipe and independently expected exact receipt digest.',
  'pinned-prior-screening-folders':'Original local viewing-only folders and expected private receipts, with unchanged disclosure modes and exact prior frame windows.',
  'approved-screening-window':'Explicit authorized original global frame window and separately chosen PCM/caption scope.',
  'pinned-marker-view-stills':'Actual native opaque PNG marker frames at declared correspondence labels, with exact separately expected hashes.',
  'fixed-multiview-calibration':'Distinct fixed camera poses/intrinsics, shared surveyed controls and a separate withheld camera.',
  'pinned-motion-batches':'Exact original Motion Witness recipe/receipt byte digests and their reproducible artifact folders tied to the same native photos and camera/calibration.',
  'rigid-marker-constellation':'Short named markers with authored body-local metre positions, disjoint fit and off-plane withheld roles, exact native clock and declared physical tolerances.',
  'pinned-distorted-lens-plates':'Actual opaque SDR lens chart photographs, independently pinned original bytes covering known fit and physically separate withheld viewpoints.',
  'surveyed-lens-controls':'Known fixed focal angle and optical center, surveyed view poses and distinct color control coordinates, reserved optical test marks across image quadrants.',
  'archive-acceptance':'Original producer acceptance data plus the intended local destination or verify-only mode.',
});
export const suppliedSourceKinds = Object.freeze(Object.keys(sourceNames));
const goalIntro = /\b(?:use|audit|proof|prov(?:e|ing)|show|check|verify|measure|compare|choose|find|diagnose|review|rehearse|repair|confirm|create|make|export|finish|open|reopen|deliver|hand off|package|seal|match)\w*\b/;
const visualIntent = /\b(?:motion|visib\w*|mov\w*|shifts?|distances?|slides?|lifts?|travels?|stops?|leaves?|disappears?|returns?|recovery)\b/;
const movie = /\b(?:mov(?:ie|ies)?|mp4s?|footage|film|videos?|recordings?|clips?)\b/;
const requestsReviewSeal=q=>/\b(?:attest\w*|detached sign\w*|ed25519)\b/.test(q)&&/\b(?:role\w*|quorum|policy|veto|review archive)\b/.test(q);
const requestsEditionImpact=q=>/\b(?:retake|candidate edition|revised cut|new edition)\b/.test(q)&&/\b(?:screening (?:windows?|copies|folders?|outputs?)|view only (?:windows?|copies|folders?))\b/.test(q)&&/\b(?:affected|impact|reuse|reusable|replacement|replace|unchanged|refresh)\w*\b/.test(q);
const requestsScreening=q=>!requestsEditionImpact(q)&&/\b(?:screening|view only|output only|without source (?:takes|files|media)|no source (?:takes|files|media))\b/.test(q)&&/\b(?:copy|excerpt|window|extract|share|handoff|clip|screening)\w*\b/.test(q);
const cards = [
  { id:'verify-scoped-edition', method:'editionGuard.plan', methods:[],
    needs:['paired-review-archives','approved-edition-scope'],
    should:(q,h)=>/\b(?:retake|candidate|replacement|revision|new edition|revised cut)\b/.test(q)&&/\b(?:baseline|previous|earlier|original edition|old cut|original cut|unchanged|outside)\b/.test(q)&&
      (h('paired-review-archives')||/\b(?:review (?:archives?|bags?|packages?)|review press|recipient)\b/.test(q)),
    local:'node tools/check/check-edition-guard.mjs --spec EDITION-SCOPE.json --out NEW-proof.json',
    result:'Independently reopen both archived cuts. Require the exact intended pixel and signed PCM changes, and unchanged neighbors, captions and optionally picture owners.',
    limit:'Same original output clock/raster/transfer only. No recut, creative signoff, visual-semantic authentication, physical sync, gameplay or release.' },

  { id:'review-recovered-cadence', method:'cadenceReview.plan', methods:[],
    needs:['hard-cadence-movie','trusted-pulldown-recipe','fixed-reference-regions','native-stereo-wav'],
    should:(q,h)=>/\b(?:pulldown|3[: ]2|recovered cadence|restored cadence)\b/.test(q)&&/\b(?:cut|reopen|edit|trim|review|verify|witness)\w*\b/.test(q)&&
      (h('trusted-pulldown-recipe')||/\b(?:delivery (?:sample|frame)|original (?:delivery )?addresses|original sample clock|before cadence recovery)\b/.test(q)),
    local:'node tools/export/export-cadence-review.mjs --spec CADENCE-REVIEW.json --out NEW-review',
    result:'Rerun the exact original cadence, preserve delivered sample ranges, then link the fully owned original native frames and independently verified PCM.',
    limit:'Only coincident source/native boundaries and separately pinned held-out pictures. No invented timing, capture sync or visual/live/game approval.' },

  { id:'review-motion', method:'takeWitness.plan', methods:[],
    needs:['original-video','fixed-reference-regions'],
    should:(q,h)=>((movie.test(q)||h('original-video'))&&visualIntent.test(q)&&(h('original-video')||goalIntro.test(q)||q.endsWith('?'))),
    local:'node tools/post/witness-take.mjs --spec WITNESS.json --out NEW-proof.json',
    result:'One supplied clip: sampled target movement or presence, exact decoded RGB digests and presentation timestamps.',
    limit:'No camera control, physical target identity, scene clearance or world cleanup claim. Controls and event windows must be authored.' },
  { id:'match-independent-action', method:'plateMatch.plan', methods:[],
    needs:['marker-plates','planar-control-map'],
    should:(q,h)=>/\b(?:match|align|join|sync|agree|edit|cut)\w*\b/.test(q)&&/\b(?:action|phase|motion|move\w*|direction|markers?|plates?)\b/.test(q)&&
      (h('marker-plates')||/\b(?:two|separate|independent|different|another|across)\b/.test(q)&&/\b(?:takes?|views?|clips?|angles?|plates?|cameras?)\b/.test(q)),
    local:'node tools/post/match-action-plates.mjs --spec PLATES.json --name NEW-NAME',
    result:'Separately calibrate the two views, distinguish shown previous frame from matched phase, and preserve native reference trims.',
    limit:'Fixed-view marked planar rehearsals only; picture-only draft, not global clip synchronization, 3D solve, gameplay or release.' },
  { id:'finish-witnessed-cut', method:'witnessedCut.plan', methods:[],
    needs:['original-video','fixed-reference-regions','approved-take-witness','native-stereo-wav'],
    should:(q,h)=>/\b(?:export|finish|deliver|archive|reopen|package|editable|lossless|native|trim)\w*\b/.test(q)&&/\b(?:cut|trim|edit|sound|audio|wav|pcm|capsule)\w*\b/.test(q)&&
      (h('approved-take-witness')||/\b(?:proven (?:motion|source|take)|witness(?:ed)? (?:take|clip|cut)|motion proof|verified native tape)\b/.test(q)),
    local:'node tools/export/export-witnessed-cut.mjs --spec REVIEW.json --out NEW-review',
    result:'Recheck the original decoded witness and exact native picture plus independent PCM sample range before making a reopenable review archive.',
    limit:'The edit remains a supplied-material draft. Exact frame/sample clocks are required; no interpolation, padding, mix or approval.' },
  { id:'proof-captions', method:'captionDesk.plan', methods:['captionDesk.schema','captionDesk.render','captionDesk.handoff'],
    needs:['sdr-stills','caption-layout','glyph-masks'],
    should:q=>/\b(?:captions?|subtitles?|supers|glyphs?)\b/.test(q)&&/\b(?:contrast|legib\w*|readab\w*|read|hide\w*|hid\w*|cover\w*|obscur\w*|ink|box|backing|withheld|blank|protected|proof|check|audit)\b/.test(q),
    local:null,
    result:'Lock a fit variant and measure actual glyph pixels on different supplied frame addresses. Protect the blank and specified scene regions.',
    limit:'No OCR, video decoding, new subtitle wording, player-rendering claim, or creative approval.' },
  { id:'proof-sdr-grade', method:'gradeDailies.plan', methods:['gradeDailies.schema','gradeDailies.render','gradeDailies.handoff'],
    needs:['sdr-stills','grade-correspondences'],
    should:q=>/\b(?:grad(?:e|es|ing)|color|colour|lut|cast|tone)\b/.test(q)&&/\b(?:chart|dailies|look|plate|match|patch|withheld|holdout|swatch|sample|fit|control)\w*\b/.test(q),
    local:'node tools/export/export-sdr-lut.mjs --spec PROVED-GRADE.json --out NEW-LOOK.cube',
    result:'Fit a locked authored SDR grade; compare independent protected or withheld decoded pixel samples and optional lookup table.',
    limit:'Not HDR, monitor calibration, unknown display transforms, arbitrary mixed lighting, visual authenticity or player proof.' },
  { id:'rehearse-proxy-take', method:'firstTake.rehearse', methods:['firstTake.schema','firstTake.inspect','firstTake.options','firstTake.repair','firstTake.archivePlan'],
    needs:['authored-scene','offered-camera-views'],
    should:(q,h)=>/\b(?:fram\w*|occlu\w*|hide\w*|hid\w*|block\w*|silhouette|view|look|visibility|camera|shot|prop)\b/.test(q)&&
      /\b(?:rehears\w*|first (?:look|take)|draft|mockup|proxy|preview|supplied scene|authored scene|camera alternatives)\b/.test(q)&&
      (h('authored-scene')||/\b(?:proxy|mockup|modeled|modelled|authored|scene boxes|virtual set)\b/.test(q)),
    local:'node tools/post/archive-first-take.mjs --spec TAKE.json --choose APPROVED-VIEW --expect ATTEMPT_SHA256 --out NEW-review.tar',
    result:'Diagnose a named target/control failure and use only offered corrections before sealing a sampled proxy review.',
    limit:'Synthetic image/scene only. This is not a recorded game frame, lens-focus proof, verified gameplay or a release.' },
  { id:'verify-review-attestations', method:'reviewSeal.plan', methods:[],
    needs:['review-archive','trusted-review-policy','detached-review-statements'],
    should:requestsReviewSeal,
    local:'node tools/post/review-seal.mjs --spec CASE.json --out NEW-result.json',
    result:'Reopen the exact review and verify the separately trusted policy, roles, dates and detached case/edition-bound attestations.',
    limit:'No private key access, human identity claim, publishing, key provisioning or live-world evidence.' },
  { id:'verified-viewing-impact', method:'editionImpact.plan', methods:[],
    needs:['accepted-edition-guard-proof','pinned-prior-screening-folders'],
    should:requestsEditionImpact,
    local:'node tools/check/check-edition-impact.mjs --spec IMPACT.json --out NEW-report.json',
    result:'After an accepted retake, independently prove which existing actual viewing copies are exactly byte-reusable and which need a replacement at original disclosure scope.',
    limit:'Report only. No replacement is written, permission is widened, approval is inherited, or files are sent.' },
  { id:'output-only-screening-window', method:'screeningWindow.plan', methods:[],
    needs:['review-archive','approved-screening-window'],
    should:requestsScreening,
    local:'node tools/export/export-screening-window.mjs --spec SCREENING.json --out NEW-directory',
    result:'From the exact archived cut, rebuild only selected decoded picture and explicitly opted-in PCM or whole cue sidecar; no original source files or edit links in share.',
    limit:'No external sharing or identity masking. No clips with split caption cues or rounded audio/caption endpoints. Inspect the actual selected content before sharing.' },
  { id:'solve-sampled-rigid-poses', method:'bodySolve.plan', methods:['bodySolve.schema'],
    needs:['pinned-motion-batches','rigid-marker-constellation'],
    should:(q,h)=>/\b(?:rigid bod(?:y|ies)|rigid (?:rigs?|poses?|props?|constellation)|6 ?(?:dof|deg(?:ree)?s))\b/.test(q)&&
      /\b(?:markers?|constellations?|tracks?|translation|rotation|pose)\b/.test(q)&&
      (h('pinned-motion-batches')||h('rigid-marker-constellation')||/\b(?:export|editable|blender|turnover|handoff|recover|solve)\w*\b/.test(q)),
    local:'node tools/export/export-body-solve.mjs --spec RIG.json --out NEW-directory',
    result:'Replay the original native calibrated pictures and independently held-out cameras, fit proper rigid body translation and rotation, check separate out-of-plane body witnesses from exported coordinates and deliver native Blender-ready poses.',
    limit:'Sampled rigid proxies only. Does not fit scale, certify physical identity, synchronize acquisition, observe motion between keys, or contact the game.' },
  { id:'turn-over-measured-lens', method:'lensTurnover.plan', methods:['lensTurnover.schema'],
    needs:['pinned-distorted-lens-plates','surveyed-lens-controls'],
    should:(q,h)=>!(/\b(?:fish ?eye|anamorph\w*)\b/.test(q))&&/\b(?:lens|optical|radial)\b/.test(q)&&/\b(?:rectify|rectified|rectification|undistort|distortion|stmap|exr)\w*\b/.test(q)&&
      (h('pinned-distorted-lens-plates')||h('surveyed-lens-controls')||/\b(?:plates?|charts?|pngs?|photographs?)\b/.test(q)),
    local:'node tools/export/export-lens-turnover.mjs --spec LENS.json --out NEW-directory',
    result:'From exact supplied photographs, check reserved markers and an entirely withheld viewpoint, then verify the actual rectified exported PNGs and reciprocal Float32 STMaps with explicit evidence coverage.',
    limit:'Radial-only at the supplied FOV and optical center, strictly local. No physical world/game contact, arbitrary camera settings, tangential optics, or confirmed evidence outside the measured radius.' },
  { id:'witness-sampled-world-motion', method:'motionWitness.plan', methods:[],
    needs:['pinned-marker-view-stills','fixed-multiview-calibration'],
    should:q=>/\b(?:multiview|multi view|fixed (?:calibrated )?(?:cameras?|views?)|third (?:view|camera))\b/.test(q)&&/\b(?:3d|triangulat\w*|world track|world coordinates?)\b/.test(q)&&/\b(?:markers?|color signatures?|colour signatures?)\b/.test(q),
    local:'node tools/export/export-motion-witness.mjs --spec MOTION.json --out NEW-directory',
    result:'Recover bounded sampled 3D marker positions only from declared fit cameras, check precise editable outputs against separately held-out views, and export native STEP keys.',
    limit:'Not a camera solve, arbitrary footage tracking, acquisition synchrony, continuous interpolation, world clearance, or actual game evidence.' },
  { id:'reopen-review-archive', method:'reviewDesk.plan', methods:[],
    needs:['review-archive','archive-acceptance'],
    should:q=>!requestsReviewSeal(q)&&!requestsScreening(q)&&!requestsEditionImpact(q)&&/\b(?:reopen|accept|inspect|verify|audit|read|open|receive|recipient|hand ?off|check|test)\w*\b/.test(q)&&
      /\b(?:bag|archive|review package|review bundle|review tar|recipient handoff)\b/.test(q),
    local:'node tools/post/reopen-review-bag.mjs --spec ACCEPTANCE.json --in REVIEW.tar',
    result:'Reopen the independently pinned local review archive, validate linked original media and checked acceptance boundaries.',
    limit:'No supplied byte is opened by help. No bypass through whichever file happens to be nearest; no promotion or approval.' },
];
const exactAllowed = new Set(cards.flatMap(p=>[p.method,...p.methods].filter(Boolean)));
const liveAsk = /\b(?:launch|start|open|load|resume|restart)\s+(?:(?:up|my|a|the|new|actual|real|offline|live|running|fresh|disposable)\s+){0,4}(?:game|story mode|gta(?: vi| 6)?|save)\b|\b(?:spawn|teleport|drive|film|record|shoot|capture|recolour|recolor|paint)\s+(?:(?:me|it|a|the|one|another|an|our|my|new|fresh|live|take|in|story|mode|now|on|your|from|running|game|online|offline)\s+){0,5}(?:game|story mode|new take|new clip|new movie|new video|now|vehicle|ped|npc|character|player)\b|\b(?:move|steer|reposition|control)\w*\s+(?:the |my )?(?:game |live )?camera\s+(?:now|in (?:the game|story mode))\b|\b(?:capture|native)\.[a-z]/;
const denyRuntime = /\b(?:do not|don['’]t|without|no need to|never)\s+(?:also\s+)?(?:launch|start|open|load|resume|restart|spawn|teleport|drive|film|record|shoot|capture|recolour|recolor|paint)\b/;
const normalise = q => q.toLowerCase().replace(/[-_–—]/g,' ').replace(/\s+/g,' ').trim();
const clauseSplit = /\s*;\s*|\b(?:and then|then)\s+(?=(?:also\s+)?(?:prepare|reopen|accept|select|choose|grade|make|export|render|inspect|check|verify|audit|proof|launch|load|open|start|restart|record|shoot|capture|spawn|drive|move)\b)/i;
const knownIntent = /^(?:what sources|available sources|inventory|list|source types|supported kinds|show (?:me )?(?:the )?catalog(?:ue)?)\b/i;

function checkedInventory(sources) {
  if(sources===undefined)return [];
  if(!Array.isArray(sources)||sources.length>suppliedSourceKinds.length||new Set(sources).size!==sources.length||
      sources.some(s=>typeof s!=='string'||!Object.hasOwn(sourceNames,s)))
    throw new Error('sources must contain distinct listed supplied evidence kinds, never file paths, file contents or commands.');
  return [...sources];
}
function runtimeDemand(q){
  for(const sentence of q.split(/\b(?:but|although|except|unless)\b|[,.;!?]/)){
    const ask=denyRuntime.exec(sentence);
    if(liveAsk.test(ask?sentence.slice(0,ask.index):sentence))return true;
  }
  return false;
}
function availableDescription(p,available,inventory){
  const missing=p.needs.filter(k=>!inventory.includes(k));
  return {id:p.id,method:p.method,related:p.methods.filter(n=>available.has(n)),localCommandTemplate:p.local,requires:[...p.needs],
    missing,sourceIntake:missing.map(k=>({kind:k,what:sourceNames[k]})),result:p.result,limit:p.limit};
}
export function suppliedReview({goal,sources}={},registry=[]){
  const inventory=checkedInventory(sources), available=new Map(registry.map(e=>[e.name,e]));
  if(goal!==undefined&&(typeof goal!=='string'||goal.length>1000))throw new Error('A supplied review goal must be text of at most 1000 characters.');
  const base={format:'auteur.supplied-review-guide/1',scope:'supplied-source-only',reportedSources:inventory,filesRead:false,gameContacted:false,executed:false,approval:null};
  const get=goal?.trim()||'';
  if(!get||knownIntent.test(get)){
    return {...base,state:'source-catalog',sourceKinds:sourceNames,
      lanes:cards.filter(p=>!p.method||available.has(p.method)).map(p=>({id:p.id,method:p.method,requires:[...p.needs],result:p.result,limit:p.limit}))};
  }
  if(/^[a-z][\w.]*$/i.test(get)&&get.includes('.')){
    const name=Array.from(exactAllowed).find(n=>n.toLowerCase()===get.toLowerCase()), entry=available.get(name);
    if(entry)return {...base,state:'exact-supplied-method',name:entry.name,signature:entry.sig,returns:entry.returns,summary:entry.summary,example:entry.example};
    return {...base,state:'outside-reviewed-supplied-guide',next:'No exact reviewed supplied-source declaration. Only a description of a supplied-material goal belongs in this mode.'};
  }
  const clauses=get.split(clauseSplit).filter(s=>s.trim());
  if(clauses.length>5)throw new Error('Split the supplied review into at most five independent goals.');
  const stages=clauses.map((text,i)=>{
    const q=normalise(text), count=i+1;
    if(runtimeDemand(q))return {clause:count,state:'outside-supplied-scope',next:'Separate any request for a running game or new capture. This mode will not contact or recommend a live substitute.'};
    const matches=cards.filter(p=>(!p.method||available.has(p.method))&&p.should(q,k=>inventory.includes(k)));
    // A native cut explicitly based on a verified visual witness is a client
    // of motion review, not a second choice for that same requested deliverable.
    const options=(matches.some(p=>p.id==='verify-scoped-edition')?
      matches.filter(p=>p.id!=='reopen-review-archive'):
      matches.some(p=>p.id==='review-recovered-cadence')?
      matches.filter(p=>!['review-motion','finish-witnessed-cut'].includes(p.id)):
      matches.some(p=>p.id==='finish-witnessed-cut')?matches.filter(p=>p.id!=='review-motion'):matches)
      .map(p=>availableDescription(p,available,inventory));
    if(!options.length)return {clause:count,state:'need-a-supplied-evidence-goal',next:'Name the desired review result and the source kind. Review the source catalog before selecting a tool; there is no live fallback.'};
    if(options.length>1)return {clause:count,state:'choose-one-reviewed-result',options,
      next:'These checks have different authority. Name the one output wanted for this clause, or separate them. No option was chosen or run.'};
    return {clause:count,state:options[0].missing.length?'needs-declared-inputs':'contract-offered',route:options[0],
      next:options[0].missing.length?'Describe or provide the missing evidence separately. A type declaration alone is never validation.':
        'Review the exact contract before running it. Supply the actual original bytes or authored values separately.'};
  });
  return {...base,state:'independent-review-routes',stages,
    limit:'Inventory is declared, not checked. Clauses are independent guidance; no outcome is promoted, chained, verified or authorized.'};
}
