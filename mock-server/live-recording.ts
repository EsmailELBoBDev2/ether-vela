// Live TV recording from the guide (features.liveRecording): GET/POST /live/recordings and the two
// deletes, over an in-memory schedule per viewer. Statuses follow the clock: scheduled before the
// airing, recording during it, completed after. VELA_MOCK_LIVE_RECORDING: `absent` (an older Ether),
// `off` (no DVR folder), `not_allowed`, `no_series`, or `legacy`; otherwise offers v2 with series. VELA_MOCK_OLD=1
// is also an Ether without it.
import type { LiveRecording, LiveRecordingFeature, LiveRecordingRule, LiveRecordingsResponse, LiveRecordResult, LiveRecordRuleResult, Programme, ProtocolError } from '@vela/protocol/types';

type Fail = (cls: ProtocolError['class'], code: string, message: string) => never;

const DAY = 86400000;
const MAX_WINDOW = 7 * DAY;

export function liveRecordingFeature(): LiveRecordingFeature | undefined {
  const mode = process.env.VELA_MOCK_LIVE_RECORDING ?? '';
  if (mode === 'absent' || process.env.VELA_MOCK_OLD === '1') return undefined;
  if (mode === 'off') return { available: false, reason: 'dvr_off', series: false };
  if (mode === 'not_allowed') return { available: false, reason: 'not_allowed', series: false };
  const series = mode !== 'no_series';
  return { available: true, series, ...(mode === 'legacy' ? {} : { version: 2, rules: series, bodylessDelete: true }) };
}

interface Job { recording: LiveRecording; stopped?: boolean }
interface Schedule { jobs: Map<string, Job>; rules: Map<string, LiveRecordingRule>; removed: Set<string> }
const schedules = new Map<string, Schedule>();
let serial = 0;

function schedule(viewerId: string): Schedule {
  let value = schedules.get(viewerId);
  if (!value) schedules.set(viewerId, value = { jobs: new Map(), rules: new Map(), removed: new Set() });
  return value;
}

/** The status the clock gives a job; a stopped one keeps what was recorded. */
function current(job: Job, now: number): LiveRecording {
  const start = Date.parse(job.recording.start), end = Date.parse(job.recording.end);
  const status = job.stopped ? 'partial' : now >= end ? 'completed' : now >= start ? 'recording' : 'scheduled';
  return { ...job.recording, status };
}

function jobFor(programme: Programme, ruleId?: string): Job {
  return { recording: { id: `rec-${++serial}`, programmeId: programme.id, channelId: programme.channelId, name: programme.name,
    start: programme.start, end: programme.end, status: 'scheduled', ...(ruleId ? { ruleId } : {}) } };
}

/**
 * Answers a recording route, or undefined for any other path. `programme` finds a guide programme by
 * id; `airings` lists a channel's programmes in a window (a series rule plans the coming week).
 */
export function liveRecordingRoute(method: string, path: string, url: URL, body: any, viewerId: string, fail: Fail,
  programme: (id: string) => Programme | undefined, airings: (channelId: string, from: number, until: number) => Programme[],
  now = Date.now()): LiveRecordingsResponse | LiveRecordResult | LiveRecordRuleResult | { accepted: true } | undefined {
  const recordingMatch = /^\/live\/recordings\/([^/]+)$/.exec(path);
  const ruleMatch = /^\/live\/recording-rules\/([^/]+)$/.exec(path);
  const createRule = path === '/live/recording-rules' && method === 'POST';
  if (path !== '/live/recordings' && !createRule && !recordingMatch && !ruleMatch) return undefined;
  const feature = liveRecordingFeature();
  if (!feature?.available || (createRule && !feature.rules)) fail('policy', 'feature_unavailable', 'Live TV recording is unavailable');
  const mine = schedule(viewerId);

  if (method === 'GET' && path === '/live/recordings') {
    const from = Date.parse(url.searchParams.get('from') ?? ''), until = Date.parse(url.searchParams.get('until') ?? '');
    if (!Number.isFinite(from) || !Number.isFinite(until) || until <= from || until - from > MAX_WINDOW) fail('request', 'invalid_window', 'Window must be positive and at most 7 days');
    const items = [...mine.jobs.values()].filter(job => Date.parse(job.recording.start) < until && Date.parse(job.recording.end) > from)
      .map(job => current(job, now)).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    return { items, rules: [...mine.rules.values()] };
  }

  if (method === 'POST' && (path === '/live/recordings' || createRule)) {
    if (typeof body?.programmeId !== 'string' || !body.programmeId || (body.series !== undefined && typeof body.series !== 'boolean')) fail('request', 'invalid_request', 'programmeId required');
    const found = programme(body.programmeId);
    if (!found) fail('not-found', 'not_found', 'Programme not found');
    if (Date.parse(found.end) <= now) fail('request', createRule ? 'programme_ended' : 'recording_refused', 'The programme has ended');
    if (createRule || body.series) {
      if (!feature.series) fail('policy', 'feature_unavailable', 'Series recording is unavailable');
      if (found.seriesEligible === false) fail('request', 'recording_refused', 'This programme has no series');
      let rule = [...mine.rules.values()].find(r => r.name === found.name && r.channelId === found.channelId);
      if (!rule) {
        rule = { id: `rule-${++serial}`, name: found.name, channelId: found.channelId, programmeId: found.id };
        mine.rules.set(rule.id, rule);
      }
      // The mock plans the rule at once: every airing of the same name on the channel in the coming week.
      const planned = new Set([...mine.jobs.values()].map(job => job.recording.programmeId));
      for (const airing of airings(found.channelId, now, now + MAX_WINDOW)) {
        if (airing.name === found.name && Date.parse(airing.end) > now && !planned.has(airing.id)) {
          const job = jobFor(airing, rule.id);
          mine.jobs.set(job.recording.id, job);
        }
      }
      if (!createRule) return { rule };
      const selected = [...mine.jobs.values()].find(job => job.recording.programmeId === found.id);
      if (selected && !selected.stopped && selected.recording.ruleId === rule.id) {
        return { rule, recording: { ...current(selected, now), ruleId: rule.id } };
      }
      return { rule, outcome: selected?.stopped ? 'already_recorded' : 'not_selected' };
    }
    const existing = [...mine.jobs.values()].find(job => job.recording.programmeId === found.id && !job.stopped);
    const job = existing ?? jobFor(found);
    mine.jobs.set(job.recording.id, job);
    return { recording: current(job, now) };
  }

  if (method === 'DELETE' && recordingMatch) {
    const id = decodeURIComponent(recordingMatch[1]!);
    const job = mine.jobs.get(id);
    if (!job) {
      if (feature.bodylessDelete && mine.removed.has(id)) return { accepted: true };
      fail('not-found', 'not_found', 'Recording not found');
    }
    const status = current(job, now).status;
    if (status === 'recording') job.stopped = true;
    else if (status === 'scheduled' || status === 'conflict') {
      mine.jobs.delete(id);
      mine.removed.add(id);
    }
    return { accepted: true };
  }

  if (method === 'DELETE' && ruleMatch) {
    const id = decodeURIComponent(ruleMatch[1]!);
    if (!mine.rules.delete(id)) {
      if (feature.bodylessDelete && mine.removed.has(id)) return { accepted: true };
      fail('not-found', 'not_found', 'Rule not found');
    }
    mine.removed.add(id);
    for (const [jobId, job] of mine.jobs) {
      if (job.recording.ruleId === id && Date.parse(job.recording.start) > now) {
        mine.jobs.delete(jobId);
        mine.removed.add(jobId);
      }
    }
    return { accepted: true };
  }
  fail('request', 'method_not_allowed', 'Unsupported method');
}
