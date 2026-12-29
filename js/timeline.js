// The strip under the map: one mark per radar picture, with a dot on the one showing.
// An invisible slider on top does the dragging, and works with a keyboard and screen readers.
import { whenLabel } from './radar.js';
import { clock } from './summary.js';

const $ = id => document.getElementById(id);

/** Index of the ready time nearest to `wanted`, or -1. */
export function nearestReady(times, isReady, wanted) {
  let best = -1;
  times.forEach((time, i) => {
    if (isReady(time) && (best < 0 || Math.abs(i - wanted) <= Math.abs(best - wanted))) best = i;
  });
  return best;
}

export function setupTimeline(onPick) {
  const slider = $('slider');
  let frame = { times: [], ready: new Set() };
  slider.addEventListener('input', () => {
    const i = nearestReady(frame.times, t => frame.ready.has(t), Number(slider.value));
    if (i >= 0) onPick(frame.times[i]);
  });

  /** `next` is { time, times, ready, measured, playing }: the picture showing, all that belong on the line, and how many of them are measured, not predicted. */
  return function draw(next, timeZone) {
    frame = next;
    const { time, times, ready, measured, playing } = next;
    const at = Math.max(0, times.indexOf(time));
    const when = clock(time, timeZone, true);
    const age = whenLabel(time, Date.now());
    if ($('frame-time').textContent !== when) $('frame-time').textContent = when;
    if ($('age').textContent !== age) $('age').textContent = age;

    const marks = $('marks');
    if (marks.childElementCount !== times.length) marks.replaceChildren(...times.map(() => document.createElement('i')));
    times.forEach((t, i) => { marks.children[i].className = [!ready.has(t) ? 'missing' : i <= at ? 'past' : '', i >= measured ? 'ahead' : '', i === measured - 1 ? 'latest' : ''].join(' ').trim(); });

    const share = at / Math.max(1, times.length - 1);
    const line = $('line');
    line.classList.toggle('jump', share < Number(line.style.getPropertyValue('--at') || 0)); // glide forward only
    line.style.setProperty('--at', share);
    slider.max = times.length - 1;
    slider.value = at;
    slider.ariaValueText = `${when}, ${age}${at >= measured ? ', predicted' : ''}`;
    $('timeline').classList.add('ready');
    $('now').ariaPressed = String(!playing && time === times.findLast((t, i) => i < measured && ready.has(t)));
  };
}
