import { weekChart, chartExtras } from './chart.js';
import { weatherIcon } from './icons.js';
import { currentConditions, pastHours } from './nws.js';
import { summaryLine, upcoming, clock, precipitationKind } from './summary.js';

const SWIPE_PX = 50;
const TAP_PX = 10;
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

function row(when, isDay, temperatures, text, chance) {
  const item = element('li', 'row');
  const description = element('span', 'what', text);
  const likely = chanceText(chance, text);
  if (likely) description.append(element('span', 'chance', likely));
  const time = element('span', 'when', when);
  time.append(weatherIcon(text, isDay));
  item.append(time, description, temperatures);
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
    items.push(row(hour.start <= now ? 'Now' : clock(hour.start, timeZone), hour.isDay,
      element('span', 'degrees', `${hour.temperature}°`), hour.text, hour.chance));
  }
  return items;
}

function dayRows(days, now) {
  return days.filter(d => d.end > now).slice(0, 7).map(day => {
    const degrees = element('span', 'degrees');
    if (day.high !== null) degrees.append(element('span', '', `High ${day.high}°`));
    if (day.low !== null) degrees.append(element('span', '', `Low ${day.low}°`));
    const item = row(day.name, day.high !== null, degrees, day.text, day.chance);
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

const HOURS_IN_VIEW = 54; // a bit over two days
let drawChart = () => {};

function renderChart(data, now) {
  const box = $('chart');
  const scroller = $('chart-scroll');
  const hours = upcoming(data.hours ?? [], now);
  box.hidden = hours.length < 2;
  const past = box.hidden ? [] : pastHours(data.readings, hours[0].start, data.rain);
  drawChart = () => {
    if (!scroller.clientWidth) return;
    const position = scroller.scrollLeft;
    const fontSize = parseFloat(getComputedStyle(box).fontSize);
    // Very large text gets wider days, so the labels still fit
    const hourWidth = Math.max(scroller.clientWidth / HOURS_IN_VIEW, fontSize * 0.35);
    scroller.replaceChildren(...weekChart(past, hours, data.timeZone, now, hourWidth, fontSize));
    scroller.scrollLeft = position;
    const { freezing, wintry } = chartExtras(past, hours);
    box.querySelector('.key-freezing').hidden = !freezing;
    box.querySelector('.key-snow').hidden = !wintry;
    box.querySelector('.key-snow').textContent = wintry;
    const fell = past.map(h => h.fell).filter(Boolean);
    const key = box.querySelector('.key-fell');
    key.hidden = !fell.length;
    key.textContent = fell.some(kind => kind === 'Snow' || kind === 'Ice') ? 'Rain or snow fell' : 'Rain fell';
  };
  if (!box.hidden) drawChart();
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
  $('details-source').textContent = ready ? current.source ?? '' : '';

  $('bar-summary').textContent = data.hours || data.tried.forecast
    ? summaryLine(data.hours, data.timeZone, now) : 'Loading forecast…';

  renderChart(data, now);
  fill($('hours'), data.hours ? hourRows(data.hours, data.timeZone, now) : [], data.tried.forecast);
  fill($('days'), data.days ? dayRows(data.days, now) : [], data.tried.forecast);
}

/**
 * Like a click listener, but it also works while a list is still coasting from a flick.
 * Browsers use that first tap only to stop the list, and never send a click for it.
 */
export function onTap(button, action) {
  let down = null;
  let tapped = -Infinity;
  button.addEventListener('pointerdown', event => { down = event.isPrimary ? event : null; });
  button.addEventListener('pointercancel', () => { down = null; });
  button.addEventListener('pointerup', event => {
    if (!down || event.pointerType !== 'touch') return;
    if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > TAP_PX) return;
    tapped = event.timeStamp;
    action();
  });
  button.addEventListener('click', event => {
    if (event.timeStamp - tapped > 700) action(); // else it's the click for the tap just handled
  });
}

const isSideways = (dx, dy) => Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy);

/**
 * Reports finger movement that starts on `strip`; `move` returns true to finish early.
 * Needs touch-action: none, or pan-y with `scrolls` for an area that also scrolls.
 */
function onDrag(strip, { move, end = () => {}, scrolls = false }) {
  let startX = 0;
  let startY = null;
  strip.addEventListener('pointerdown', event => { 
    if (!event.isPrimary) return;
    startX = event.clientX;
    startY = event.clientY;
  });
  strip.addEventListener('pointermove', event => {
    if (startY === null || !event.isPrimary) return;
    if (move(event.clientY - startY, event.clientX - startX)) startY = null;
  });
  const finish = event => {
    if (startY === null || !event.isPrimary) return;
    const distance = event.type === 'pointerup' ? event.clientY - startY : 0;
    startY = null;
    end(distance);
  };
  strip.addEventListener('pointerup', finish);
  strip.addEventListener('pointercancel', finish);
  // Without this Chrome treats a quick swipe as a coasting scroll and ignores the next tap.
  if (!scrolls) strip.addEventListener('touchmove', event => event.preventDefault(), { passive: false });
}

/** Opening adds one history entry, and every way of closing goes back over it. */
export function setupDetails(stepPlace) {
  const pane = $('details');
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
      $('chart-scroll').scrollLeft = 0;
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

  function show() {
    if (open) return;
    history.pushState({ details: true }, '');
    sync();
  }

  let stepped = false; // a sideways mouse drag also ends in a click
  $('bar').addEventListener('pointerdown', () => { stepped = false; });
  $('bar').addEventListener('click', () => { if (!stepped) show(); });
  onTap($('back'), close);
  addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  addEventListener('popstate', sync);

  // Swipes start only on the fixed strips, so they can't interfere with scrolling:
  // down on the location bar opens, up on either end of the pane closes, and sideways changes place.
  const follow = dy => { pane.style.transform = dy < 0 ? `translateY(${dy}px)` : ''; };
  onDrag($('bar'), {
    move(dy, dx) {
      if (isSideways(dx, dy)) {
        stepped = true;
        stepPlace(dx < 0 ? 1 : -1);
        return true;
      }
      if (dy > SWIPE_PX) {
        show();
        return true;
      }
    },
  });
  for (const strip of [$('details-header'), $('details-footer')]) {
    onDrag(strip, {
      move(dy, dx) {
        if (leaving) return;
        if (isSideways(dx, dy)) {
          pane.classList.remove('dragging');
          follow(0);
          stepPlace(dx < 0 ? 1 : -1);
          return true;
        }
        pane.classList.add('dragging');
        follow(dy);
      },
      end(dy) {
        pane.classList.remove('dragging');
        if (dy < -SWIPE_PX) close();
        else follow(0);
      },
    });
  }

  // The lists change place too, but the graph keeps its own sideways scrolling.
  let onChart = false;
  $('details-scroll').addEventListener('pointerdown', event => { onChart = $('chart').contains(event.target); });
  onDrag($('details-scroll'), {
    scrolls: true,
    move(dy, dx) {
      if (onChart || !isSideways(dx, dy)) return;
      stepPlace(dx < 0 ? 1 : -1);
      return true;
    },
  });

  let chartWidth = 0;
  new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === chartWidth) return;
    chartWidth = entry.contentRect.width;
    drawChart();
  }).observe($('details-scroll'));

  sync(); // a reload keeps the history entry, so reopen if it was open
}
