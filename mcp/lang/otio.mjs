// The parts of an OpenTimelineIO file, the timeline that editors of any kind read. Everything here that writes one builds it from these.
// A time is a count at a rate, frames or samples; nothing is rounded.
export const time = (value, rate) => ({ OTIO_SCHEMA: 'RationalTime.1', rate, value });
export const range = (start, length, rate, lengthRate = rate) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: time(start, rate), duration: time(length, lengthRate) });
export const item = (type, name, source_range = null, metadata = {}) => ({ OTIO_SCHEMA: type, name, source_range, metadata, effects: [], markers: [], enabled: true, color: null });
export const external = (target_url, available_range, name = target_url, metadata = {}) => ({ OTIO_SCHEMA: 'ExternalReference.1', name, metadata, available_range, available_image_bounds: null, target_url });
export const missing = (available_range, name) => ({ OTIO_SCHEMA: 'MissingReference.1', name, metadata: {}, available_range, available_image_bounds: null });
// Numbered pictures: folder + prefix + number + suffix.
export const pictures = (target_url_base, available_range, { name, prefix = '', suffix, first = 0, digits, rate, metadata = {} }) => ({ OTIO_SCHEMA: 'ImageSequenceReference.1', name, metadata, available_range, available_image_bounds: null, target_url_base,
  name_prefix: prefix, name_suffix: suffix, start_frame: first, frame_step: 1, rate, frame_zero_padding: digits, missing_frame_policy: 'error' });
export const clip = (name, source_range, reference, metadata = {}) => ({ ...item('Clip.2', name, source_range, metadata), media_references: { DEFAULT_MEDIA: reference }, active_media_reference_key: 'DEFAULT_MEDIA' });
export const gap = (length, rate) => item('Gap.1', '', range(0, length, rate));
export const dissolve = (before, after, rate) => ({ OTIO_SCHEMA: 'Transition.1', name: '', metadata: {}, transition_type: 'SMPTE_Dissolve', in_offset: time(before, rate), out_offset: time(after, rate) });
export const marker = (name, marked_range, metadata = {}, { color = 'GREEN', comment = '' } = {}) => ({ OTIO_SCHEMA: 'Marker.2', name, color, comment, marked_range, metadata });
export const track = (name, kind, children, { markers = [], metadata = {} } = {}) => ({ ...item('Track.1', name, null, metadata), kind, children, markers });
export const timeline = (name, tracks, { start = 0, rate, metadata = {}, stack = 'Tracks' }) => ({ OTIO_SCHEMA: 'Timeline.1', name, global_start_time: time(start, rate), metadata, tracks: { ...item('Stack.1', stack), children: tracks } });
