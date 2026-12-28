import { currentConditions } from './nws.js';
import { summaryLine, upcoming, clock, precipitationKind } from './summary.js';

const SWIPE_CLOSE_PX = 90;
const $ = id => document.getElementById(id);

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function chanceText(chance, text) {
  if (!chance || chance < 10) return '';
  const kind = precipitationKind([text]);
  return `${chance}% chance${kind ? ` of ${kind.toLowerCase()}` : ''}`;
}

function row(when, temperatures, text, chance) {
  const item = element('li', 'row');
  const description = element('span', 'what', text);
  const likely = chanceText(chance, text);
  if (likely) description.append(element('span', 'chance', likely));
  item.append(element('span', 'when', when), description, temperatures);
  return item;
}

function hourRows(hours, timeZone, now) {
  const dayName = time => new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone }).format(time);
  const items = [];
  let day = dayName(now);
  for (const hour of upcoming(hours, now).slice(0, 24)) {
    if (dayName(hour.start) !== day && hour.start > now) {
      day = dayName(hour.start);
      items.push(element('li', 'day-break', day));
    }
    items.push(row(hour.start <= now ? 'Now' : clock(hour.start, timeZone),
      element('span', 'degrees', `${hour.temperature}°`), hour.text, hour.chance));
  }
  return items;
}

function dayRows(days, now) {
  return days.filter(d => d.end > now).slice(0, 7).map(day => {
    const degrees = element('span', 'degrees');
    if (day.high !== null) degrees.append(element('span', '', `High ${day.high}°`));
    if (day.low !== null) degrees.append(element('span', '', `Low ${day.low}°`));
    const item = row(day.name, degrees, day.text, day.chance);
    // Mention the night only when it is wetter than the day
    const night = day.night && day.night.chance > (day.chance ?? 0) ? chanceText(day.night.chance, day.night.text) : '';
    if (night) item.querySelector('.what').append(element('span', 'chance', `${night} at night`));
    return item;
  });
}

function fill(list, items, tried) {
  if (!items.length) items = [element('li', 'notice', tried ? 'Unavailable right now' : 'Loading…')];
  list.replaceChildren(...items);
}

/** Fills in both the location bar and the details pane. */
export function render(data) {
  const now = Date.now();
  const current = currentConditions(data.observation, data.hours, now);
  // Until the real reading has been tried, don't flash a forecast in its place.
  const ready = current && (!current.isForecast || data.tried.conditions);
  const failed = data.tried.conditions && data.tried.forecast;

  const temperature = ready ? `${current.temperature}°` : '';
  const text = ready ? [current.isForecast ? 'Forecast:' : '', current.text].filter(Boolean).join(' ')
    : failed ? 'Conditions unavailable' : 'Loading…';
  $('bar-temperature').textContent = $('details-temperature').textContent = temperature;
  $('bar-text').textContent = $('details-text').textContent = text;
  $('details-wind').textContent = ready ? current.wind : '';

  $('bar-summary').textContent = data.hours || data.tried.forecast
    ? summaryLine(data.hours, data.timeZone, now) : 'Loading forecast…';

  fill($('hours'), data.hours ? hourRows(data.hours, data.timeZone, now) : [], data.tried.forecast);
  fill($('days'), data.days ? dayRows(data.days, now) : [], data.tried.forecast);
}

/** Opening adds one history entry, and every way of closing goes back over it. */
export function setupDetails() {
  const pane = $('details');
  const header = $('details-header');
  let open = false;
  let leaving = false;

  function sync() {
    const wanted = Boolean(history.state?.details);
    leaving = false;
    if (wanted === open) return;
    open = wanted;
    pane.style.transform = '';
    pane.classList.toggle('open', open);
    $('app').inert = open;
    if (open) {
      $('details-scroll').scrollTop = 0;
      $('details-name').focus({ preventScroll: true });
    } else {
      $('bar').focus({ preventScroll: true });
    }
  }

  function close() {
    if (!open || leaving) return; // a double tap must not leave the app
    leaving = true;
    history.back();
  }

  $('bar').addEventListener('click', () => {
    if (open) return;
    history.pushState({ details: true }, '');
    sync();
  });
  $('back').addEventListener('click', close);
  addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  addEventListener('popstate', sync);

  // Swipe down, starting on the header only so it can't interfere with scrolling
  let startY = null;
  header.addEventListener('pointerdown', event => {
    if (!event.isPrimary || leaving) return;
    startY = event.clientY;
    header.setPointerCapture(event.pointerId);
    pane.classList.add('dragging');
  });
  header.addEventListener('pointermove', event => {
    if (startY !== null && event.isPrimary) {
      pane.style.transform = `translateY(${Math.max(0, event.clientY - startY)}px)`;
    }
  });
  const release = event => {
    if (startY === null || !event.isPrimary) return;
    const distance = event.type === 'pointerup' ? event.clientY - startY : 0;
    startY = null;
    pane.classList.remove('dragging');
    if (distance > SWIPE_CLOSE_PX) close();
    else pane.style.transform = '';
  };
  // Without this Chrome treats a quick swipe as a coasting scroll and ignores the next tap.
  header.addEventListener('touchmove', event => event.preventDefault(), { passive: false });
  header.addEventListener('pointerup', release);
  header.addEventListener('pointercancel', release);

  sync(); // a reload keeps the history entry, so reopen if it was open
}
