import { weekChart, chartExtras } from './chart.js';
import { extendHours } from './outlook.js';
import { renderTides } from './tides.js';
import { createShade } from './shade.js';
import { drawIcon, iconName, skyName, weatherIcon } from './icons.js';
import { currentConditions, pastHours } from './nws.js';
import { setupPull } from './pull.js';
import { summaryLine, upcoming, clock, precipitationKind, withoutChance } from './summary.js';

const SWIPE_PX = 50;
const TAP_PX = 10;
const OLD_AFTER = 2 * 60 * 60_000;
const $ = id => document.getElementById(id);

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const likely = chance => chance >= 10; // smaller chances aren't worth mentioning

/** One narrow column per hour, grouped by day. */
function hourColumns(hours, timeZone, now) {
  const dayName = time => new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone }).format(time);
  const groups = [];
  let day = '';
  for (const hour of upcoming(hours, now).slice(0, 24)) {
    if (dayName(hour.start) !== day) {
      const name = day ? 'Tomorrow' : 'Today';
      day = dayName(hour.start);
      const group = element('div', 'hour-day');
      group.append(element('span', 'day-name', groups.length > 1 ? day : name), element('ul'));
      groups.push(group);
    }
    const column = element('li', 'hour');
    column.append(
      element('span', 'when', hour.start <= now ? 'Now' : clock(hour.start, timeZone)),
      weatherIcon(hour.text, hour.isDay),
      element('span', 'visually-hidden', hour.text),
      element('span', 'degrees', `${hour.temperature}°`),
      element('span', 'chance', likely(hour.chance) ? `${hour.chance}%` : ''),
    );
    groups.at(-1).lastChild.append(column);
  }
  // The first name doubles as the strip's heading, unless today is nearly over and there is no room
  const first = groups[0];
  if (first?.lastChild.children.length >= 3) first.firstChild.textContent = 'Next 24 hours';
  return groups;
}

/** "39% chance of rain, 60% at night"; the night only when it is wetter than the day. */
function dayChance(day) {
  const night = day.night && day.night.chance > (day.chance ?? 0) && likely(day.night.chance) ? day.night : null;
  const words = ({ chance, text }) => {
    const kind = precipitationKind([text]);
    return `${chance}% chance${kind ? ` of ${kind.toLowerCase()}` : ''}`;
  };
  if (!likely(day.chance)) return night ? `${words(night)} at night` : '';
  if (!night) return words(day);
  const sameKind = precipitationKind([night.text]) === precipitationKind([day.text]);
  return `${words(day)}, ${sameKind ? `${night.chance}%` : words(night).replace(' chance of', '')} at night`;
}

function dayRows(days, now) {
  return days.filter(d => d.end > now).slice(0, 7).map(day => {
    const degrees = element('span', 'degrees');
    if (day.high !== null) degrees.append(element('span', '', `High ${day.high}°`));
    if (day.low !== null) degrees.append(element('span', '', `Low ${day.low}°`));
    const item = element('li', 'row');
    item.append(weatherIcon(day.text, day.high !== null), element('span', 'when', day.name), degrees,
      element('span', 'what', likely(day.chance) ? withoutChance(day.text) : day.text),
      element('span', 'chance', dayChance(day)));
    return item;
  });
}

/** What to say where there is nothing to show yet. */
const missing = tried => (tried ? 'Unavailable right now' : 'Loading…');

/** Empty rows of the usual size, so that the page doesn't jump while a place loads. */
function emptyRows(tried) {
  return Array.from({ length: 7 }, (_, i) => {
    const item = element('li', 'row');
    item.append(element('span', 'notice', i ? '' : missing(tried)));
    return item;
  });
}

const HOURS_IN_VIEW = 54; // a bit over two days
let drawChart = () => {};

function renderChart(data, now) {
  const box = $('chart');
  const scroller = $('chart-scroll');
  const hours = extendHours(upcoming(data.hours ?? [], now), data.outlook);
  if (hours.length < 2) {
    drawChart = () => {};
    scroller.replaceChildren(element('span', 'notice', missing(data.tried.forecast)));
    return;
  }
  const past = pastHours(data.readings, hours[0].start, data.rain);
  drawChart = () => {
    if (!scroller.clientWidth) return;
    const position = scroller.scrollLeft;
    const fontSize = parseFloat(getComputedStyle(box).fontSize);
    // Very large text gets wider days, so the labels still fit
    const hourWidth = Math.max(scroller.clientWidth / HOURS_IN_VIEW, fontSize * 0.35);
    scroller.replaceChildren(...weekChart(past, hours, data.timeZone, now, hourWidth, fontSize));
    scroller.scrollLeft = position;
    const { wintry } = chartExtras(past, hours);
    box.querySelector('.key-snow').hidden = !wintry;
    box.querySelector('.key-snow').textContent = wintry;
    // A shorter word when there is one more, so the key stays on one line
    box.querySelector('.key-bar').textContent = wintry ? 'Rain' : 'Rain chance';
    box.querySelector('.key-fell').hidden = !past.some(h => h.fell);
  };
  drawChart();
}

/** "Updated 2:10 PM" once a refresh has failed and older data is still showing. */
function updatedText({ failed, updated, timeZone }) {
  const [name, label] = failed.conditions && updated.conditions ? ['conditions', 'Updated'] : ['forecast', 'Forecast updated'];
  return failed[name] && updated[name] ? `${label} ${clock(updated[name], timeZone, true)}` : '';
}

/** "Old data: forecast from 2:10 PM" when it is over 2 hours old, else "". */
export function oldDataText({ updated, timeZone }, now) {
  if (!updated.forecast || now - updated.forecast <= OLD_AFTER) return '';
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone });
  const when = day.format(updated.forecast) === day.format(now) ? '' : ` ${day.format(updated.forecast)}`;
  return `Old data: forecast from ${clock(updated.forecast, timeZone, true)}${when}`;
}

/** A rough guess, for when the forecast isn't there to say. */
function isDaytime(time, timeZone) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(time));
  return hour >= 7 && hour < 18;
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
  const isDay = current?.isDay ?? isDaytime(now, data.timeZone);
  const picture = ready && current.text ? iconName(current.text, isDay) : '';
  // While a new place loads, the last sky stays, so the bar doesn't flash
  for (const strip of document.querySelectorAll('.sky')) {
    if (picture) strip.dataset.sky = skyName(picture, isDay);
    else if (failed) delete strip.dataset.sky;
  }
  for (const icon of document.querySelectorAll('.now-icon')) {
    if (icon.dataset.name === picture) continue;
    icon.dataset.name = picture;
    icon.replaceChildren(...picture ? [drawIcon(picture)] : []);
  }
  // When updates fail, how old the reading is matters more than the wind
  $('details-wind').textContent = updatedText(data) || (ready ? current.wind : '');
  $('details-source').textContent = ready ? current.source ?? '' : '';

  $('bar-summary').textContent = data.hours || data.tried.forecast
    ? summaryLine(data.hours, data.timeZone, now) : 'Loading forecast…';

  renderChart(data, now);
  const columns = data.hours ? hourColumns(data.hours, data.timeZone, now) : [];
  $('hours').replaceChildren(...columns.length ? columns : [element('span', 'notice', missing(data.tried.forecast))]);
  renderTides(data.tides, data.timeZone, now);
  const rows = data.days ? dayRows(data.days, now) : [];
  $('days').replaceChildren(...rows.length ? rows : emptyRows(data.tried.forecast));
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
export function setupDetails(stepPlace, refresh) {
  const pane = $('details');
  let open = false;
  let leaving = false;
  const shade = createShade({ pane, page: $('details-page'), header: $('details-header'), footer: $('details-footer'), bar: $('top') });

  function sync(animate = true) {
    const wanted = Boolean(history.state?.details);
    leaving = false;
    if (wanted === open) return;
    open = wanted;
    shade.settle(open, animate);
    pane.classList.toggle('open', open);
    $('app').inert = open;
    if (open) {
      $('details-scroll').scrollTop = 0;
      $('chart-scroll').scrollLeft = $('hours').scrollLeft = $('tide-scroll').scrollLeft = 0;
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
  addEventListener('popstate', () => sync());

  // Swipes start only on the fixed strips, so they can't interfere with scrolling:
  // down on the location bar or the alert above it opens, up on either end of the pane closes, and sideways changes place.
  // The page follows the finger, and lets go either way when the finger lifts.
  for (const strip of [$('bar'), $('alert-banner')]) {
    let pulling = false;
    onDrag(strip, {
      move(dy, dx) {
        if (!pulling && isSideways(dx, dy)) {
          stepped = true;
          stepPlace(dx < 0 ? 1 : -1);
          return true;
        }
        if (dy > TAP_PX && dy > Math.abs(dx)) pulling = true;
        if (pulling) shade.follow(dy, false);
      },
      end(dy) {
        if (!pulling) return;
        pulling = false;
        stepped = true; // a mouse sends a click right after this
        setTimeout(() => { stepped = false; });
        if (dy > SWIPE_PX) show();
        else shade.settle(false);
      },
    });
  }
  for (const strip of [$('details-header'), $('details-footer')]) {
    onDrag(strip, {
      move(dy, dx) {
        if (leaving) return;
        if (isSideways(dx, dy)) {
          shade.settle(true, false);
          stepPlace(dx < 0 ? 1 : -1);
          return true;
        }
        shade.follow(Math.min(0, dy), true);
      },
      end(dy) {
        if (leaving) return;
        if (dy < -SWIPE_PX) close();
        else shade.settle(true);
      },
    });
  }

  // The rest changes place too, except the graphs and the hours, which scroll sideways themselves.
  let scrollsItself = false;
  $('details-scroll').addEventListener('pointerdown', event => {
    scrollsItself = [$('chart'), $('hours'), $('tide-scroll')].some(part => part.contains(event.target));
  });
  onDrag($('details-scroll'), {
    scrolls: true,
    move(dy, dx) {
      if (scrollsItself || !isSideways(dx, dy)) return;
      stepPlace(dx < 0 ? 1 : -1);
      return true;
    },
  });

  setupPull({ page: $('details-page'), scroller: $('details-scroll'), header: $('details-header'), strip: $('pull'), refresh });

  let chartWidth = 0;
  new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === chartWidth) return;
    chartWidth = entry.contentRect.width;
    drawChart();
    renderTides.redraw();
  }).observe($('details-scroll'));

  sync(false); // a reload keeps the history entry, so reopen if it was open
  return { show };
}
