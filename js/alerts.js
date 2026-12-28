// Official warnings from the National Weather Service. A check that failed must never look
// like "no alerts", so `state()` keeps the two apart.
import { getJson } from './net.js';
import { clock } from './summary.js';

const SEVERITY = ['Extreme', 'Severe', 'Moderate', 'Minor'];
const URGENCY = ['Immediate', 'Expected', 'Future', 'Past'];
const TRUSTED_FOR = 10 * 60_000; // how long one good answer counts
const $ = id => document.getElementById(id);

/** Throws if the answer isn't a list of alerts, so that nonsense counts as a failed check. */
export function parseAlerts(json) {
  return json.features
    .map(({ properties: p }) => p)
    .filter(p => p.status === 'Actual' && p.messageType !== 'Cancel' && p.response !== 'AllClear')
    .map(p => ({
      id: p.id,
      event: p.event,
      severity: p.severity,
      urgency: p.urgency,
      start: Date.parse(p.onset ?? p.effective),
      end: p.ends ? Date.parse(p.ends) : null, // unknown for some, such as river floods
      expires: Date.parse(p.ends ?? p.expires),
      headline: p.headline || '',
      description: p.description || '',
      instruction: p.instruction || '',
    }));
}

const rank = (list, value) => (list.includes(value) ? list.indexOf(value) : list.length);

/** The alerts still in force or to come, most severe first. */
export function current(alerts, now) {
  return alerts.filter(a => !(a.expires <= now)).sort((a, b) =>
    rank(SEVERITY, a.severity) - rank(SEVERITY, b.severity)
    || rank(URGENCY, a.urgency) - rank(URGENCY, b.urgency)
    || a.start - b.start);
}

/** "Until 7 PM", "Until 3 AM tomorrow", "Starts 4 PM Tuesday", or "" if the end isn't known. */
export function whenText({ start, end }, timeZone, now) {
  const date = time => new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone }).format(time);
  const at = time => {
    const hour = clock(time, timeZone, new Date(time).getUTCMinutes() !== 0);
    if (date(time) === date(now)) return hour;
    if (date(time) === date(now + 24 * 60 * 60_000)) return `${hour} tomorrow`;
    return `${hour} ${new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone }).format(time)}`;
  };
  if (start > now) return `Starts ${at(start)}`;
  return end ? `Until ${at(end)}` : '';
}

/** Undoes the fixed-width line breaks, and turns "* WHAT...Heavy snow" into a labeled paragraph. */
export function paragraphs(text) {
  return text.split(/\n\s*\n|\n(?=\* )/).map(part => {
    const line = part.replace(/\s+/g, ' ').trim();
    const [, label, rest] = line.match(/^\* ([A-Z][A-Z /]+?)\.\.\.\s*(.*)$/) ?? [];
    if (label) return { label: label[0] + label.slice(1).toLowerCase(), text: rest };
    return { label: '', text: line.replace(/^\* /, '').replace(/^\.(?=\w)/, '').replace(/^\.{3}|\.{3}$/g, '') };
  }).filter(p => p.text);
}

export const isWarning = alert => ['Extreme', 'Severe'].includes(alert.severity) && /warning|emergency/i.test(alert.event);

export function createAlerts(place, onChange) {
  let alerts = [];
  let checked = -Infinity;
  let failed = false;
  return {
    /** { list, unavailable } as of now. */
    state(now) {
      return { list: current(alerts, now), unavailable: failed && now - checked > TRUSTED_FOR };
    },
    async refresh() {
      try {
        alerts = parseAlerts(await getJson(`https://api.weather.gov/alerts/active?point=${place.lat},${place.lon}`));
        checked = Date.now();
        failed = false;
      } catch {
        failed = true;
      }
      onChange();
      return !failed;
    },
  };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function card({ alert, title, when }, isOpen, onToggle) {
  const box = element('details', isWarning(alert) ? 'alert warning' : 'alert');
  box.open = isOpen;
  const summary = element('summary');
  const heading = element('span', 'alert-text');
  heading.append(element('strong', '', title), element('span', '', when));
  summary.append(heading);
  const body = element('div', 'alert-body');
  const add = (label, text) => {
    const p = element('p');
    if (label) p.append(element('strong', '', `${label}: `));
    p.append(text);
    body.append(p);
  };
  for (const { label, text } of paragraphs(alert.description)) add(label, text);
  paragraphs(alert.instruction).forEach(({ text }, i) => add(i ? '' : 'What to do', text));
  if (alert.headline) body.append(element('p', 'alert-source', alert.headline));
  box.append(summary, body);
  box.addEventListener('toggle', () => onToggle(box.open));
  return box;
}

const opened = new Set(); // IDs of the alerts being read
let shownKey = '';
let topId = null;

/** `items` is [{ alert, place, timeZone }], most severe first; `place` is '' for the usual case. */
export function renderAlerts(items, now) {
  const shown = items.map(({ alert, place, timeZone }) => ({
    alert, title: place ? `${place}: ${alert.event}` : alert.event, when: whenText(alert, timeZone, now),
  }));
  const key = JSON.stringify(shown);
  if (key === shownKey) return; // leave it alone while someone is reading
  shownKey = key;
  topId = shown[0]?.alert.id ?? null;

  const banner = $('alert-banner');
  banner.hidden = !shown.length;
  if (shown.length) {
    const more = shown.length > 1 ? `+${shown.length - 1} more` : '';
    banner.classList.toggle('warning', isWarning(shown[0].alert));
    const text = element('span', 'alert-text');
    text.append(element('strong', '', shown[0].title), element('span', '', [shown[0].when, more].filter(Boolean).join(', ')));
    banner.replaceChildren(text);
  }

  // Keep whatever is being looked at below in place when alerts come and go
  const scroller = $('details-scroll');
  const list = $('alerts');
  const before = list.offsetHeight;
  const top = scroller.scrollTop; // read first, since the browser limits it as the list shrinks
  list.replaceChildren(...shown.map(item => card(item, opened.has(item.alert.id),
    isOpen => opened[isOpen ? 'add' : 'delete'](item.alert.id))));
  if (top > before) scroller.scrollTop = top + list.offsetHeight - before;
}

/** Opens the full text of the alert named in the banner. */
export function expandTop() {
  if (topId) opened.add(topId);
  const first = $('alerts').querySelector('details');
  if (first) first.open = true;
}
