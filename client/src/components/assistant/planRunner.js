import { recordPath } from './recordContext';
/**
 * Carries out a plan from the server, one step at a time: open the page, fill
 * the page's declared controls, press at most one of its declared buttons.
 *
 * A button that saves or sends is pressed only after `confirm` resolves true,
 * and the page's summary is read again just before pressing: if anything
 * changed since the user confirmed, they are asked again. Any failure stops the
 * plan and leaves the form as it is. Plain JavaScript, so it can be tested
 * without React or a browser.
 *
 * @param {Array<object>} plan - steps: { path?, state?, fill?: { page, fields }, press?: { page, id, label, effect, sideEffect? } }
 * @param {object} io
 * @param {(path: string, state?: object) => void} io.navigate
 * @param {(page: string, context?: { patientId: string }) => Promise<object>} io.waitFor - the page's registered actions, for that record when given
 * @param {(ms: number) => Promise<void>} io.pause
 * @param {() => Promise<void>} io.settle - lets the page re-render after a fill
 * @param {(ids: string[]) => void} io.highlight
 * @param {(card: { label: string, rows: Array<{label: string, value: string}>, sideEffect?: string, changed: boolean }) => Promise<boolean>} io.confirm
 * @param {(page: string, button: string, outcome: string, errorCode?: string) => void} io.report
 * @param {(index: number, result: object) => void} io.progress
 * @param {() => boolean} io.stopped
 * @param {(action: object) => void} [io.pageAction] - runs one action on an element read from the page (throws if it changed)
 * @param {string} [io.pageId] - names the open page in the action log
 * @returns {Promise<'done'|'stopped'|'cancelled'|'failed'>}
 */
export function createTrackState(plan = [], trackId = null) {
  const now = Date.now();
  return {
    trackId: trackId || `track_${now}`,
    currentStepIndex: 0,
    stepStatuses: plan.map((step, idx) => ({
      stepId: step?.actionId || step?.press?.id || `step_${idx}`,
      label: step?.label || `Step ${idx + 1}`,
      status: 'pending',
      ...(step?.path ? { route: step.path } : {}),
      updatedAt: now,
    })),
    lastConfirmedRoute: null,
    lastExecutedActionId: null,
  };
}

export function getResumeIndex(track) {
  if (!track || !Array.isArray(track.stepStatuses) || track.stepStatuses.length === 0) return 0;
  const idx = track.stepStatuses.findIndex((s) => s.status !== 'done' && s.status !== 'skipped');
  return idx === -1 ? track.stepStatuses.length : idx;
}

export async function runPlan(
  plan,
  io,
  { stepDelayMs = 500, startIndex = 0, initialTrack = null, onTrackUpdate } = {}
) {
  const track = initialTrack
    ? {
        ...initialTrack,
        stepStatuses: (initialTrack.stepStatuses || []).map((s) => ({ ...s })),
      }
    : createTrackState(plan);

  const emitTrack = () => {
    if (typeof onTrackUpdate === 'function') {
      onTrackUpdate({
        ...track,
        stepStatuses: track.stepStatuses.map((s) => ({ ...s })),
      });
    }
  };

  const setStepStatus = (index, status, extra = {}) => {
    if (!track.stepStatuses[index]) return;
    track.stepStatuses[index] = {
      ...track.stepStatuses[index],
      status,
      ...extra,
      updatedAt: Date.now(),
    };
    track.currentStepIndex = index;
    emitTrack();
  };

  const beginAt = initialTrack ? getResumeIndex(track) : Math.max(0, startIndex);

  for (let i = beginAt; i < plan.length; i += 1) {
    const existingStatus = track.stepStatuses[i]?.status;
    if (existingStatus === 'done' || existingStatus === 'skipped') continue;

    if (io.stopped()) {
      setStepStatus(i, 'pending');
      return 'stopped';
    }

    const { state, fill, press, page } = plan[i];
    const path = plan[i].recordTarget ? recordPath(plan[i].recordTarget) : plan[i].path;
    const result = {};

    setStepStatus(i, 'in_progress', path ? { route: path } : {});

    // No path: the page is already open, and what the user chose on it stays.
    if (path) {
      io.navigate(path, state);
      const arrived = io.arrive ? await io.arrive(path) : false;
      io.record?.({ actionId: plan[i].actionId, result: arrived ? 'ok' : 'no_change' });
      if (io.arrive && !arrived) {
        setStepStatus(i, 'failed');
        return 'failed';
      }
      if (arrived || !io.arrive) {
        track.lastConfirmedRoute = path;
      }
    }
    for (const refused of page?.refused || []) io.record?.({ actionId: refused.actionId, result: 'refused' });

    if (page) {
      const outcome = await runPageActions(page.actions, io, i, result);
      if (outcome !== 'done') {
        setStepStatus(i, outcome === 'failed' ? 'failed' : 'pending');
        return outcome;
      }
    }

    let actions = null;
    if (fill || press) {
      try {
        // With a context, only that record's page will do (never the one open before).
        const { page, context } = fill || press;
        actions = await io.waitFor(page, context);
        const boundContext = JSON.stringify(actions.context?.() ?? null);
        const registered = actions;
        actions = { ...registered, contextStillValid: () => JSON.stringify(registered.context?.() ?? null) === boundContext };

      } catch {
        if (fill) for (const id of Object.values(fill.actionIds || {})) io.record?.({ actionId: id, result: 'not_found' });
        if (press) io.record?.({ actionId: press.actionId, result: 'not_found' });
        result[fill ? 'fill' : 'press'] = 'failed';
        io.progress(i, result);
        setStepStatus(i, 'failed');
        return 'failed';
      }
    }

    if (fill) {
      if (io.stopped()) {
        setStepStatus(i, 'pending');
        return 'stopped';
      }
      const outcome = await fillFields(actions, fill, io, i, result);
      if (outcome !== 'done') {
        setStepStatus(i, outcome === 'failed' ? 'failed' : 'pending');
        return outcome;
      }
    }

    if (press) {
      if (io.stopped()) {
        setStepStatus(i, 'pending');
        return 'stopped';
      }
      const outcome = await pressButton(actions, press, io, i, result);
      if (outcome !== 'done') {
        setStepStatus(i, outcome === 'failed' ? 'failed' : 'pending');
        return outcome;
      }
    }

    if (plan[i].actionId || press?.actionId) {
      track.lastExecutedActionId = plan[i].actionId || press.actionId;
    }
    setStepStatus(i, 'done');
    io.progress(i, result);
    if (i < plan.length - 1) await io.pause(stepDelayMs);
  }
  return 'done';
}

// Logged when the user confirms fields that save as soon as they are filled.
const SAVE_DETAILS = 'save_details';
// Logged for a confirmed action on an element read from the page.
const PAGE_ACTION = 'page_action';

const VERB = { click: 'Press', type: 'Type in', append: 'Add to', replace: 'Change in', select: 'Choose in', check: 'Tick' };
const SIDE_EFFECT = {
  send: 'The patient will be able to see this.',
  save: 'This is saved as soon as it is done.',
};

/**
 * Actions on elements read from the page, in order. Harmless ones run at once;
 * the rest wait for the user's Confirm. Any failure or Cancel stops the plan.
 */
// How each kind of change reads on a Confirm card, so "adds" and "replaces" are never confused.
const ROW_VALUE = {
  check: () => 'tick',
  append: (a) => `adds: ${a.value}`,
  type: (a) => `replaces the text with: ${a.value}`,
  replace: (a) => `changes “${a.find}” to “${a.value}”`,
};

/** The Confirm card for one action, or for several fields of one section filled together. */
function cardFor(group) {
  const [first] = group;
  if (group.length === 1 && !first.group?.startsWith('fields:')) {
    return {
      label: `${VERB[first.op]} "${first.name}"`,
      rows: [
        ...(first.section ? [{ label: 'Where', value: first.section }] : []),
        ...(first.op === 'replace' ? [{ label: 'Change', value: first.find }, { label: 'To', value: first.value }] : []),
        ...(first.op === 'type' ? [{ label: 'Replaces the text with', value: first.value }] : []),
        ...(first.op !== 'replace' && first.op !== 'type' && first.value !== undefined ? [{ label: 'Value', value: first.value }] : []),
      ],
      sideEffect: SIDE_EFFECT[first.effect] || 'This presses the button on the page for you.',
      changed: false,
    };
  }
  return {
    label: `Fill ${first.section || 'these fields'}`,
    rows: group.map((a) => ({ label: a.name, value: ROW_VALUE[a.op]?.(a) ?? a.value })),
    sideEffect: SIDE_EFFECT[first.effect] || 'This is saved as soon as it is done.',
    changed: false,
  };
}

async function runPageActions(actions, io, index, result) {
  result.page = [];
  const show = () => io.progress(index, { ...result, page: [...result.page] });
  for (let j = 0; j < actions.length;) {
    if (io.stopped()) return 'stopped';
    // Consecutive fields of one section that save are confirmed together.
    const group = [actions[j]];
    if (actions[j].risk === 'confirm' && actions[j].group?.startsWith('fields:')) {
      while (actions[j + group.length]?.group === actions[j].group) group.push(actions[j + group.length]);
    }
    const confirming = actions[j].risk === 'confirm';
    if (confirming) {
      group.forEach((_, k) => { result.page[j + k] = 'confirming'; });
      show();
      const yes = await io.confirm(cardFor(group));
      if (!yes || io.stopped()) {
        group.forEach(a => io.record?.({ actionId: a.actionId, result: 'cancelled' }));
        io.report(io.pageId, PAGE_ACTION, 'cancelled');
        group.forEach((_, k) => { result.page[j + k] = 'cancelled'; });
        show();
        return 'cancelled';
      }
      io.report(io.pageId, PAGE_ACTION, 'confirmed');
    }
    for (let k = 0; k < group.length; k += 1) {
      if (io.stopped()) return 'stopped';
      try {
        const actual = await io.pageAction(group[k]);
        io.record?.({ actionId: group[k].actionId, result: actual?.result || 'no_change' });
        if (actual && actual.result !== 'ok') {
          result.page[j + k] = 'failed'; show(); return 'failed';
        }
      } catch (err) {
        io.record?.({ actionId: group[k].actionId, result: 'refused' });
        if (confirming) io.report(io.pageId, PAGE_ACTION, 'failed', err?.code || 'PAGE_ACTION_FAILED');
        result.page[j + k] = 'failed';
        show();
        return 'failed';
      }
      result.page[j + k] = 'done';
      show();
      // Let the page react (a panel opening, a new row, a button enabling) before the next action.
      await io.settle();
    }
    if (confirming) io.report(io.pageId, PAGE_ACTION, 'done');
    j += group.length;
  }
  return 'done';
}

/**
 * Fills the page's controls. Where the page says these fields save the moment
 * they change (a patient's record), the user confirms them first.
 */
async function fillFields(actions, fill, io, index, result) {
  if (io.stopped() || actions.contextStillValid?.() === false) return 'stopped';
  const gate = actions.confirmFill?.(fill.fields);
  if (gate?.ids?.length) {
    const rows = (fill.filled || []).filter((f) => gate.ids.includes(f.id)).map(({ label, value }) => ({ label, value }));
    result.fill = 'confirming';
    io.progress(index, { ...result });
    const yes = await io.confirm({ label: 'Save to record', rows, sideEffect: gate.sideEffect, changed: false });
    if (!yes || io.stopped()) {
      for (const id of Object.values(fill.actionIds || {})) io.record?.({ actionId: id, result: 'cancelled' });
      io.report(fill.page, SAVE_DETAILS, 'cancelled');
      result.fill = 'cancelled';
      io.progress(index, result);
      return 'cancelled';
    }
    io.report(fill.page, SAVE_DETAILS, 'confirmed');
  }

  if (io.stopped() || actions.contextStillValid?.() === false) return 'stopped';
  const before = Object.fromEntries(Object.keys(fill.fields).map(id => [id, actions.get?.(id)]));
  try {
    if (io.stopped() || actions.contextStillValid?.() === false) return 'stopped';
    // If the actual bridge state already equals the requested value, the goal
    // is satisfied. Do not invoke a setter or trigger another autosave.
    const changes = Object.fromEntries(Object.entries(fill.fields).filter(([id, value]) => before[id] === undefined || String(before[id]) !== String(value)));
    if (Object.keys(changes).length) await actions.fill(changes);
  } catch {
    for (const id of Object.values(fill.actionIds || {})) io.record?.({ actionId: id, result: 'refused' });
    if (gate?.ids?.length) io.report(fill.page, SAVE_DETAILS, 'failed', 'FILL_FAILED');
    result.fill = 'failed';
    io.progress(index, result);
    return 'failed';
  }
  if (gate?.ids?.length) io.report(fill.page, SAVE_DETAILS, 'done');
  // Let the page render what was filled (a new-patient fill shows new fields) before outlining it.
  await io.settle();
  for (const [id, value] of Object.entries(fill.fields)) {
    const after = actions.get?.(id);
    const result = after !== undefined && String(after) === String(value) ? 'ok' : 'no_change';
    io.record?.({ actionId: fill.actionIds?.[id], result });
  }
  io.highlight(Object.keys(fill.fields));
  result.fill = 'filled';
  io.progress(index, { ...result });
  return 'done';
}

async function pressButton(actions, press, io, index, result) {
  const fail = (state = 'failed') => {
    io.record?.({ actionId: press.actionId, result: state === 'unavailable' ? 'disabled' : 'refused' });
    result.press = state;
    io.progress(index, result);
    return 'failed';
  };
  await io.settle();
  if (io.stopped() || actions.contextStillValid?.() === false) return 'stopped';
  // The page decides whether the button can be pressed now (for example, no patient chosen yet).
  if (!actions.hasButton(press.id)) return fail('unavailable');

  if (press.effect === 'ui') {
    try {
      const before = io.capture?.();
      if (io.stopped() || actions.contextStillValid?.() === false) return 'stopped';
      const ok = await actions.press(press.id);
      await io.settle();
      io.record?.({ actionId: press.actionId, result: ok === true || (before !== undefined && io.capture?.() !== before) ? 'ok' : 'no_change' });
    } catch {
      return fail();
    }
    result.press = 'done';
    return 'done';
  }

  // Saves or sends: the user confirms exactly what the page will submit.
  let changed = false;
  for (;;) {
    if (io.stopped() || actions.contextStillValid?.() === false) return 'stopped';
    const rows = actions.summary(press.id);
    result.press = 'confirming';
    io.progress(index, { ...result });
    const yes = await io.confirm({ label: press.label, rows, sideEffect: press.sideEffect, changed });
    if (!yes || io.stopped()) {
      io.record?.({ actionId: press.actionId, result: 'cancelled' });
      io.report(press.page, press.id, 'cancelled');
      result.press = 'cancelled';
      io.progress(index, result);
      return 'cancelled';
    }
    await io.settle();
    if (io.stopped() || actions.contextStillValid?.() === false) return 'stopped';
    if (JSON.stringify(actions.summary(press.id)) === JSON.stringify(rows)) break;
    changed = true;
  }

  if (io.stopped() || actions.contextStillValid?.() === false) return 'stopped';
  io.report(press.page, press.id, 'confirmed');
  let ok;
  const before = io.capture?.();
  try {
    if (io.stopped() || actions.contextStillValid?.() === false) return 'stopped';
    ok = await actions.press(press.id);
  } catch {
    ok = false;
  }
  if (ok === false) {
    io.report(press.page, press.id, 'failed', 'SUBMIT_FAILED');
    return fail();
  }
  await io.settle();
  io.record?.({ actionId: press.actionId, result: ok === true || (before !== undefined && io.capture?.() !== before) ? 'ok' : 'no_change' });
  io.report(press.page, press.id, 'done');
  result.press = 'done';
  return 'done';
}
