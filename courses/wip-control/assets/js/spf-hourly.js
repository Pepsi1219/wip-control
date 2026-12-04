const DEF = window.SPF_DEMO_DATA;
let S = JSON.parse(JSON.stringify(DEF));
let scenarioBase = JSON.parse(JSON.stringify(DEF));
const activeScenarios = new Set(['bAllZero']);
let demoSnapshot = null;
let sel = { i: 0, c: 'tgt' };
let lessonStep = 1;
let lessonRow = 0;
let gameSession = null;
let gameSnapshot = null;
let gameTimerId = null;
let gameSettings = null;
let gameIsOpen = false;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const f = x => Number(x).toLocaleString('en-US', { maximumFractionDigits: 1 });
const N = v => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const SPF_LOGIC = window.SPF_LOGIC;
const { clockValue } = SPF_LOGIC;
const MAX_VALUE_SLIDER_LIMIT = 1000000;
localStorage.removeItem('wip-slider-max');
const STORAGE_KEY = 'spf-hourly-saved-state';
const GAME_STORAGE_KEY = 'spf-hourly-game-session';
let saveFeedbackTimer;
let frontLineStart = 0;
let frontLineLoadBaseline = 0;

function readSavedSnapshot() {
  try {
    const snapshot = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (snapshot?.version !== 1 || !snapshot.settings || !snapshot.state || !Array.isArray(snapshot.state.rows) || !snapshot.state.rows.length) return null;

    const settings = snapshot.settings;
    const shiftStart = Number(settings.shiftStart);
    const shiftEnd = Number(settings.shiftEnd);
    const targetPerHour = Number(settings.targetPerHour);
    const sliderLimit = Number(settings.valueSliderLimit);
    const savedFrontLineStart = Number.isSafeInteger(Number(settings.frontLineStart)) && Number(settings.frontLineStart) >= 0
      ? Number(settings.frontLineStart)
      : 0;
    const savedFrontLineLoadBaseline = Number.isSafeInteger(Number(settings.frontLineLoadBaseline)) && Number(settings.frontLineLoadBaseline) >= 0
      ? Number(settings.frontLineLoadBaseline)
      : 0;
    if (![shiftStart, shiftEnd, targetPerHour, sliderLimit].every(Number.isFinite) || shiftStart < 480 || shiftEnd > 1260 || shiftStart >= shiftEnd || targetPerHour < 0 || !Number.isSafeInteger(sliderLimit) || sliderLimit < 1 || sliderLimit > MAX_VALUE_SLIDER_LIMIT) return null;
    if (!Number.isFinite(Number(snapshot.state.open)) || snapshot.state.rows.some(row => !row || typeof row.l !== 'string')) return null;

    return {
      settings: {
        shiftStart, shiftEnd, targetPerHour, valueSliderLimit: sliderLimit, frontLineStart: savedFrontLineStart,
        frontLineLoadBaseline: savedFrontLineLoadBaseline, displayAllHours: Boolean(settings.displayAllHours)
      },
      state: {
        open: N(snapshot.state.open),
        worker: Number.isFinite(Number(snapshot.state.worker)) ? Math.max(0, Math.round(Number(snapshot.state.worker))) : 10,
        rows: snapshot.state.rows.map(row => ({
          l: row.l, m: N(row.m), b: N(row.b), load: N(row.load), loadEntered: Boolean(row.loadEntered),
          qc: N(row.qc), qcEntered: Boolean(row.qcEntered), fn: N(row.fn), fnEntered: Boolean(row.fnEntered)
        }))
      }
    };
  } catch {
    return null;
  }
}

function readSavedGameState() {
  try {
    const saved = JSON.parse(localStorage.getItem(GAME_STORAGE_KEY));
    const session = saved?.session;
    const rows = session?.challenge?.rows;
    const settings = saved?.settings;
    if (saved?.version !== 1 || !session || !settings || !Array.isArray(rows) || !rows.length) return null;
    if (!Array.isArray(session.entries) || session.entries.length !== rows.length || !Array.isArray(session.answers) || session.answers.length !== rows.length) return null;
    if (!Number.isInteger(session.currentRow) || session.currentRow < 0 || session.currentRow >= rows.length) return null;
    if (!Number.isFinite(Number(session.challenge.open)) || !Number.isFinite(Number(session.targetPerHour))) return null;
    if (!Number.isFinite(Number(settings.openingWip)) || !Number.isFinite(Number(settings.targetPerHour)) || !Number.isFinite(Number(settings.duration))) return null;
    if (!/^\d{2}:\d{2}$/.test(settings.shiftStart) || !/^\d{2}:\d{2}$/.test(settings.shiftEnd) || settings.shiftEnd <= settings.shiftStart) return null;
    if (rows.some(row => !row || typeof row.l !== 'string' || !['m', 'b', 'load', 'qc', 'fn'].every(key => Number.isFinite(Number(row[key]))))) return null;
    const answerFields = ['tl', 'tgt', 'bal'];
    if (session.entries.some(entry => !entry || answerFields.some(field => entry[field] !== null && !Number.isFinite(Number(entry[field]))))) return null;
    if (session.answers.some(answer => !answer || answerFields.some(field => !Number.isFinite(Number(answer[field]))))) return null;
    if (session.started && !session.finished && !Number.isFinite(Number(session.endsAt)) && !Number.isFinite(Number(session.remainingSeconds))) return null;

    const mainSnapshot = saved.mainSnapshot;
    const validMainSnapshot = Boolean(
      mainSnapshot?.state && Array.isArray(mainSnapshot.state.rows) && mainSnapshot.state.rows.length &&
      Array.isArray(mainSnapshot.activeScenarios) &&
      Number.isFinite(Number(mainSnapshot.shiftStart)) && Number.isFinite(Number(mainSnapshot.shiftEnd)) &&
      Number.isFinite(Number(mainSnapshot.targetPerHour)) && Number.isFinite(Number(mainSnapshot.valueSliderLimit)) &&
      Number.isInteger(mainSnapshot.lessonRow) && Number.isInteger(mainSnapshot.lessonStep) &&
      mainSnapshot.selection && typeof mainSnapshot.selection.c === 'string'
    );
    const worker = Number.isFinite(Number(settings.worker)) ? Math.max(0, Math.round(Number(settings.worker))) : 10;
    session.challenge.worker = Number.isFinite(Number(session.challenge.worker))
      ? Math.max(0, Math.round(Number(session.challenge.worker)))
      : worker;
    session.answers = SPF_LOGIC.calculate(session.challenge).rows.map(row => ({ tl: row.tl, tgt: row.target, bal: row.bal }));
    return {
      session,
      settings: { ...settings, worker },
      isOpen: Boolean(saved.isOpen && validMainSnapshot),
      mainSnapshot: validMainSnapshot ? mainSnapshot : null
    };
  } catch {
    return null;
  }
}

function saveGameSession() {
  if (!gameSession || !gameSettings) return;
  try {
    localStorage.setItem(GAME_STORAGE_KEY, JSON.stringify({
      version: 1,
      isOpen: gameIsOpen,
      mainSnapshot: gameIsOpen ? gameSnapshot : null,
      settings: gameSettings,
      session: gameSession
    }));
  } catch {}
}

let valueSliderLimit = 200;
let activeValueCell = null;

function syncCellSlider(input, value) {
  const slider = input.nextElementSibling;
  const active = activeValueCell === input.closest('td');
  slider.max = String(valueSliderLimit);
  slider.step = String(Math.max(1, Math.ceil(valueSliderLimit / 300)));
  const sliderValue = Math.min(N(value), valueSliderLimit);
  slider.value = String(sliderValue);
  slider.style.setProperty('--value-progress', `${valueSliderLimit ? sliderValue / valueSliderLimit * 100 : 0}%`);
  slider.setAttribute('aria-label', window.WIP_I18N.t('metric.' + input.dataset.k));
  slider.setAttribute('aria-hidden', String(!active));
  slider.tabIndex = active ? 0 : -1;
}

function activateValueCell(input) {
  const cell = input.closest('td[data-c]');
  if (!cell) return;
  if (activeValueCell !== cell) {
    deactivateValueCell();
    activeValueCell = cell;
    cell.classList.add('slider-active');
  }
  syncCellSlider(input, input.value);
}

function deactivateValueCell() {
  if (!activeValueCell) return;
  const slider = activeValueCell.querySelector('input.cell-slider');
  activeValueCell.classList.remove('slider-active');
  if (slider) {
    slider.setAttribute('aria-hidden', 'true');
    slider.tabIndex = -1;
  }
  activeValueCell = null;
}
const LESSON_CELLS = ['bal', 'tgt', 'tl', 'load', 'qc', 'bal'];
function fitPickerCalendar(_, __, picker) {
  picker.calendarContainer.style.width = `${Math.ceil(picker.input.getBoundingClientRect().width)}px`;
}

const timePickerOptions = {
  enableTime: true,
  noCalendar: true,
  dateFormat: 'h:i K',
  time_24hr: false,
  minuteIncrement: 5,
  allowInput: false,
  disableMobile: true,
  onOpen: fitPickerCalendar,
  minTime: '08:00',
  maxTime: '21:00'
};
const shiftEndPicker = flatpickr('#shiftEnd', { ...timePickerOptions, defaultDate: '5:00 PM', minTime: '08:05' });

function shiftStartMinutes() {
  const value = $('#shiftStart').value;
  if (!/^\d{2}:\d{2}$/.test(value)) return NaN;
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

function pickerMinutes(picker) {
  const date = picker.selectedDates[0];
  return date ? date.getHours() * 60 + date.getMinutes() : NaN;
}

function setPickerMinutes(picker, minutes) {
  const date = new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60);
  picker.setDate(date, false);
}

function setShiftStartMinutes(minutes) {
  $('#shiftStart').value = clockValue(minutes);
}

function normalizeShiftPickers(changedPicker) {
  let start = shiftStartMinutes();
  let end = pickerMinutes(shiftEndPicker);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;

  if (start >= end && changedPicker === $('#shiftStart')) {
    end = start + 5;
    if (end > 21 * 60) {
      start = 21 * 60 - 5;
      end = 21 * 60;
      setShiftStartMinutes(start);
    }
    setPickerMinutes(shiftEndPicker, end);
  } else if (start >= end && changedPicker === shiftEndPicker) {
    start = end - 5;
    if (start < 8 * 60) {
      start = 8 * 60;
      end = start + 5;
      setPickerMinutes(shiftEndPicker, end);
    }
    setShiftStartMinutes(start);
  }

  return shiftStartMinutes() < pickerMinutes(shiftEndPicker);
}

function currentShiftData(source) {
  return SPF_LOGIC.makeShiftData(source, clockValue(shiftStartMinutes()), clockValue(pickerMinutes(shiftEndPicker)), N($('#targetPerHour').value));
}

function initialShiftData() {
  const initialData = { ...DEF, rows: DEF.rows.map(row => ({ ...row, load: 0, loadEntered: false, qcEntered: false, fnEntered: false })) };
  return currentShiftData(initialData);
}

function visibleRowCount() {
  if ($('#displayAllHours').checked) return S.rows.length;
  let count = 1;
  while (count < S.rows.length && S.rows[count - 1].qcEntered && S.rows[count - 1].fnEntered) count++;
  return count;
}

function updateShiftSettings(changedPicker) {
  normalizeShiftPickers(changedPicker);
  const start = shiftStartMinutes();
  const end = pickerMinutes(shiftEndPicker);
  const valid = Number.isFinite(start) && Number.isFinite(end) && start >= 8 * 60 && end <= 21 * 60 && end > start;
  $('#shiftError').hidden = valid;
  $('#shiftStart').setAttribute('aria-invalid', String(!valid));
  $('#shiftEnd').setAttribute('aria-invalid', String(!valid));
  if (!valid) return;

  const oldLesson = S.rows[lessonRow]?.l;
  scenarioBase = currentShiftData(S);
  S = JSON.parse(JSON.stringify(scenarioBase));
  activeScenarios.clear();
  demoSnapshot = null;
  const nextLesson = S.rows.findIndex(row => row.l === oldLesson);
  lessonRow = nextLesson >= 0 ? nextLesson : 0;
  build();
  updateScenarioButtons();
  update();
}

function calc() {
  return SPF_LOGIC.calculate(S);
}

function totalActualLoad() {
  return S.rows.reduce((total, row) => total + N(row.load), 0);
}

function currentFrontLine() {
  return frontLineStart - (totalActualLoad() - frontLineLoadBaseline);
}

const cells = {};
function build() {
  deactivateValueCell();
  const tb = $('#tb');
  tb.innerHTML = '';
  Object.keys(cells).forEach(key => delete cells[key]);
  const openingRow = document.createElement('tr');
  openingRow.className = 'opening-wip-row';
  openingRow.innerHTML = `<th scope="row"></th>
    <td class="work-minutes-column" aria-hidden="true"></td>
    <td aria-hidden="true"></td>
    <td aria-hidden="true"></td>
    <td aria-hidden="true"></td>
    <td aria-hidden="true"></td>
    <td><span id="openingWipValue"></span></td>
    <td aria-hidden="true"></td>`;
  tb.appendChild(openingRow);
  S.rows.forEach((r, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<th data-i="${i}">${r.l}</th>
      <td class="work-minutes-column" data-i="${i}" data-c="minutes"><span></span></td>
      <td data-i="${i}" data-c="tl"><span></span></td>
      <td data-i="${i}" data-c="load"><div class="cellwrap"><input class="cell w5" type="number" min="0" data-k="load" data-i="${i}"><input class="cell-slider" type="range" min="0" max="200" step="1" tabindex="-1" aria-hidden="true"></div></td>
      <td data-i="${i}" data-c="tgt"><span></span></td>
      <td data-i="${i}" data-c="qc"><div class="cellwrap"><input class="cell" type="number" min="0" data-k="qc" data-i="${i}"><input class="cell-slider" type="range" min="0" max="200" step="1" tabindex="-1" aria-hidden="true"><small class="diff"></small></div></td>
      <td data-i="${i}" data-c="bal"><span></span></td>
      <td data-i="${i}" data-c="fn"><div class="cellwrap"><input class="cell" type="number" min="0" data-k="fn" data-i="${i}"><input class="cell-slider" type="range" min="0" max="200" step="1" tabindex="-1" aria-hidden="true"><small class="diff"></small></div></td>`;
    tb.appendChild(tr);
  });
  $$('td[data-c]').forEach(td => { cells[td.dataset.i + '_' + td.dataset.c] = td; });
  const t = window.WIP_I18N.t;
  $('#setRows').innerHTML = S.rows.map((row, i) => `<tr><td>${row.l}</td><td><input class="schedule-minute-input" type="number" min="0" max="${SPF_LOGIC.periodDuration(row.l)}" step="1" value="${N(row.m)}" data-schedule-minute="${i}" aria-label="${t('schedule.minutesFor', { period: row.l })}"></td><td>${f(row.b)}</td></tr>`).join('');
  syncScheduleTable();
  $('#lessonPeriod').innerHTML = S.rows.map((r, i) => `<option value="${i}">${r.l}</option>`).join('');
  lessonRow = Math.min(lessonRow, S.rows.length - 1);
  $('#lessonPeriod').value = String(lessonRow);
}
function syncScheduleTable() {
  const minutesTotal = S.rows.reduce((total, row) => total + N(row.m), 0);
  const baseTotal = S.rows.reduce((total, row) => total + N(row.b), 0);
  $('#targetPerDay').textContent = f(Math.round(N($('#targetPerHour').value) * minutesTotal / 60));
  S.rows.forEach((row, i) => {
    const input = $(`input[data-schedule-minute="${i}"]`);
    if (input) {
      input.max = String(SPF_LOGIC.periodDuration(row.l));
      input.setAttribute('aria-label', window.WIP_I18N.t('schedule.minutesFor', { period: row.l }));
      if (document.activeElement !== input) input.value = String(N(row.m));
    }
    const baseCell = $('#setRows').rows[i]?.cells[2];
    if (baseCell) baseCell.textContent = f(row.b);
  });
  $('#setMinutesTotal').textContent = f(minutesTotal);
  $('#setBaseTotal').textContent = f(baseTotal);
}
function syncInputs() {
  S.rows.forEach((r, i) => {
    $$(`input[data-i="${i}"]`).forEach(inp => {
      const entered = inp.dataset.k === 'load' ? r.loadEntered : inp.dataset.k === 'qc' ? r.qcEntered : r.fnEntered;
      if (document.activeElement !== inp) inp.value = entered ? r[inp.dataset.k] : '';
    });
  });
  if (document.activeElement !== $('#open')) $('#open').value = S.open;
  if (document.activeElement !== $('#worker')) $('#worker').value = S.worker;
}
function arrow(d) {
  if (!d) return '';
  return d < 0 ? `<span aria-hidden="true">↓</span>${f(Math.abs(d))}` : `<span aria-hidden="true">↑</span>${f(d)}`;
}
function renderLesson(R) {
  const t = window.WIP_I18N.t;
  const x = R.rows[lessonRow], row = S.rows[lessonRow], previous = S.rows[lessonRow - 1];
  const targetCalculation = x.isForecast
    ? `${t('forecast.actualQc')}: ${f(x.completedQc)} | ${t('forecast.remaining')}: ${f(x.remainingNeed)}
${t('schedule.minutes')}: ${f(x.m)} / ${t('forecast.remainingMinutes')}: ${f(x.remainingMinutes)}
${x.remainingMinutes > 0 ? `${f(x.remainingNeed)} × ${f(x.m)} ÷ ${f(x.remainingMinutes)} = ${f(x.raw)}` : t('lesson.noTime')} → ${t('metric.tgt')} ${f(x.target)} (${f(x.extra)} ${t('forecast.adjustment')})`
    : t('forecast.completedTarget', { base: f(x.b), target: f(x.target) });
  const steps = [
    {
      title: t('lesson.startTitle'),
      description: t(lessonRow === 0 ? 'lesson.startDescFirst' : 'lesson.startDescNext'),
      calculation: lessonRow === 0
        ? t('lesson.startCalcFirst', { open: f(S.open), period: row.l, balance: f(x.balBefore) })
        : t('lesson.startCalcNext', { previous: previous.l, period: row.l, balance: f(x.balBefore) })
    },
    {
      title: t('lesson.targetTitle'),
      description: t('lesson.targetDesc'),
      calculation: targetCalculation
    },
    {
      title: t('lesson.loadTitle'),
      description: t(lessonRow === 0 ? 'lesson.loadDescFirst' : 'lesson.loadDesc'),
      calculation: t(lessonRow === 0 ? 'lesson.loadCalcFirst' : 'lesson.loadCalc', { target: f(x.target), balance: f(x.balBefore), worker: f(S.worker), maxWip: f(x.maxWip), load: f(x.tl) })
    },
    {
      title: t('lesson.actualTitle'),
      description: t('lesson.actualDesc'),
      calculation: t('lesson.actualCalc', { period: row.l, load: f(x.load), balance: f(x.balBefore), afterLoad: f(x.balBefore + x.load) })
    },
    {
      title: t('lesson.qcTitle'),
      description: t('lesson.qcDesc'),
      calculation: t('lesson.qcCalc', { period: row.l, qc: f(x.qc) })
    },
    {
      title: t('lesson.balanceTitle'),
      description: t(lessonRow < S.rows.length - 1 ? 'lesson.balanceDescNext' : 'lesson.balanceDescLast'),
      calculation: lessonRow < S.rows.length - 1
        ? t('lesson.balanceCalcNext', { balanceBefore: f(x.balBefore), load: f(x.load), qc: f(x.qc), balance: f(x.bal), next: S.rows[lessonRow + 1].l })
        : t('lesson.balanceCalcLast', { balanceBefore: f(x.balBefore), load: f(x.load), qc: f(x.qc), balance: f(x.bal), period: row.l })
    }
  ];
  const step = steps[lessonStep];
  $('#lessonProgress').textContent = t('lesson.progress', { step: lessonStep + 1, total: steps.length, period: row.l });
  $('#lessonTitle').textContent = step.title;
  $('#lessonDescription').textContent = step.description;
  $('#lessonCalculation').textContent = step.calculation;
  $$('.lesson-step').forEach((button, index) => {
    button.setAttribute('aria-current', index === lessonStep ? 'step' : 'false');
  });
  $('#lessonPrev').disabled = lessonStep === 0;
  $('#lessonNext').disabled = lessonStep === steps.length - 1;
}
function selectLessonCell(R) {
  sel = { i: lessonRow, c: LESSON_CELLS[lessonStep] };
  paint(R);
}
function update() {
  if (gameIsOpen && gameSession) { renderGameBoard(); return; }
  const R = calc();
  $('.opening-wip-row th').textContent = window.WIP_I18N.t('common.openingWip');
  $('#openingWipValue').textContent = f(S.open);
  $('#maxWipValue').textContent = f(R.rows[0] ? R.rows[0].maxWip : 0);
  const frontLineInput = $('#frontLineStart');
  if (document.activeElement !== frontLineInput) frontLineInput.value = String(currentFrontLine());
  $('#forecastDailyTarget').textContent = f(R.forecast.dailyTarget);
  $('#forecastActualQc').textContent = f(R.forecast.actualQcToDate);
  $('#forecastRemaining').textContent = f(R.forecast.requiredRemaining);
  $('#forecastProjected').textContent = f(R.forecast.projectedEndOfDayQc);
  syncScheduleTable();
  const shownCount = visibleRowCount();
  R.rows.forEach(x => {
    const i = x.i, g = c => cells[i + '_' + c];
    const rowElement = g('tl').parentElement;
    const pending = i >= shownCount;
    rowElement.classList.toggle('row-pending', pending);
    rowElement.setAttribute('aria-hidden', String(pending));
    rowElement.inert = pending;
    g('tl').firstElementChild.textContent = f(x.tl);
    const ld = g('load').querySelector('input'); ld.className = 'cell w5 ' + x.loadCls;
    syncCellSlider(ld, x.load);
    const t = g('tgt'); t.className = x.extra > 0 ? 'warn' : ''; t.firstElementChild.textContent = f(x.target);
    const qi = g('qc').querySelector('input'); qi.className = 'cell ' + (x.qc > x.target ? 'pos' : '');
    syncCellSlider(qi, x.qc);
    const qd = g('qc').querySelector('small'); qd.className = 'diff' + (x.qcDiff > 0 ? ' up' : ''); qd.innerHTML = arrow(x.qcDiff);
    g('bal').firstElementChild.textContent = f(x.bal);
    const fi = g('fn').querySelector('input'); fi.className = 'cell ' + (x.fn > 0 && x.fn >= x.target ? 'pos' : '');
    syncCellSlider(fi, x.fn);
    const fd = g('fn').querySelector('small'); fd.className = 'diff' + (x.fnDiff > 0 ? ' up' : ''); fd.innerHTML = arrow(x.fnDiff);
  });
  const shownRows = R.rows.slice(0, shownCount);
  const T = { tl: 0, load: 0, tgt: 0, qc: 0, fn: 0, b: 0, extra: 0 };
  shownRows.forEach(row => {
    T.tl += row.tl; T.load += row.load; T.tgt += row.target;
    T.qc += row.qc; T.fn += row.fn; T.b += row.b; T.extra += row.extra;
  });
  T.bal = shownRows.at(-1).bal;
  T.qcDiff = shownRows.at(-1).qcDiff;
  T.fnDiff = shownRows.at(-1).fnDiff;
  T.loadCls = T.load < T.tl ? 'lo' : (T.load > 1.25 * T.tl ? 'hi' : '');
  const g = c => cells['-1_' + c];
  g('tl').textContent = f(T.tl);
  g('load').innerHTML = `<span class="${T.loadCls}">${f(T.load)}</span>`;
  g('tgt').innerHTML = `<span class="${T.extra > 0 ? 'warn' : ''}">${f(T.tgt)}</span>`;
  g('qc').innerHTML = `<div class="cellwrap"><span class="${T.qc > T.tgt ? 'pos' : ''}">${f(T.qc)}</span><small class="diff${T.qcDiff > 0 ? ' up' : ''}">${arrow(T.qcDiff)}</small></div>`;
  g('bal').textContent = f(T.bal);
  g('fn').innerHTML = `<div class="cellwrap"><span class="${T.fn > 0 && T.fn >= T.tgt ? 'pos' : ''}">${f(T.fn)}</span><small class="diff${T.fnDiff > 0 ? ' up' : ''}">${arrow(T.fnDiff)}</small></div>`;
  syncInputs();
  paint(R);
  renderLesson(R);
}

function td(i, c) { return cells[i + '_' + c]; }
function paint(R) {
  $$('.sel').forEach(e => e.classList.remove('sel'));
  $$('.dep').forEach(e => e.classList.remove('dep'));
  const { i, c } = sel, n = S.rows.length, d = [];
  const addC = (ii, cc) => { const e = td(ii, cc); if (e) d.push(e); };
  const addS = k => { const e = document.querySelector(`[data-setting="${k}"]`); if (e) d.push(e); };
  const s = td(i, c); if (s) s.classList.add('sel');
  if (i === -1) { for (let j = 0; j < n; j++) addC(j, c); if (c === 'bal') addC(n - 1, 'bal'); }
  else if (c === 'tl') { addC(i, 'tgt'); addS('worker'); if (i > 0) addC(i - 1, 'bal'); else d.push($('#open').parentElement); }
  else if (c === 'tgt') { for (let j = 0; j < i; j++) addC(j, 'qc'); addS('shiftStart'); addS('shiftEnd'); addS('targetPerHour'); }
  else if (c === 'bal') { if (i > 0) addC(i - 1, 'bal'); else d.push($('#open').parentElement); addC(i, 'load'); addC(i, 'qc'); }
  else if (c === 'qc' || c === 'fn') { for (let j = 0; j <= i; j++) { addC(j, c); addC(j, 'tgt'); } }
  else if (c === 'load') addC(i, 'tl');
  d.forEach(e => { if (e !== s) e.classList.add('dep'); });
  $('#selectedExplanation').innerHTML = explain(R, i, c);
  $$('.formula-summary-item').forEach(item => {
    item.hidden = item.dataset.formula !== c;
  });
  $('#side').scrollTop = 0;
}
function explain(R, i, c) {
  const t = window.WIP_I18N.t;
  if (i === -1) return explainSum(R, c);
  const x = R.rows[i], r = S.rows[i], lab = r.l;
  const head = `<h2>${t('metric.' + c)}</h2><div class="sub"><span class="tag">${t('explain.rowTag', { period: lab })}</span></div>`;
  if (c === 'tl') {
    const formula = `${t('metric.tl')} = max(0, min(${t('metric.tgt')}, Worker × 10 − ${t('explain.balanceBefore')}))`;
    const calculation = `Worker = ${f(S.worker)}
maxWip = max(0, ${f(S.worker)} × 10) = ${f(x.maxWip)}
${t('metric.tgt')} = ${f(x.target)}
${t('explain.balanceBefore')} = ${f(x.balBefore)} ${i === 0 ? t('explain.opening') : t('explain.previousRow')}
max(0, min(${f(x.target)}, ${f(x.maxWip)} − ${f(x.balBefore)})) = ${f(x.tl)}`;
    return head + `<div class="formula">${formula}</div>
    <div class="calc">${calculation}</div>
    ${x.tl === 0 ? `<div class="note">${t('explain.tlNote')}</div>` : ''}`;
  }
  if (c === 'load') {
    const lim = 1.25 * x.tl;
    const why = x.loadCls === 'hi' ? t('explain.loadHigh') : x.loadCls === 'lo' ? t('explain.loadLow') : t('explain.loadNormal');
    return head + `<div class="formula">${t('metric.load')} = period_wip_line</div>
    <div class="calc">${f(x.load)} | ${t('metric.tl')} = ${f(x.tl)} | 1.25 × ${f(x.tl)} = ${f(lim)}</div>
    <div class="why">${t('explain.loadInput')}<br><br>${why}</div>`;
  }
  if (c === 'tgt') {
    const formula = `${t('metric.tgt')} = ${t('schedule.baseTarget')} + EXTRA<br>EXTRA = round(ยอดค้างต้องผลิต × นาทีคาบ ÷ นาทีที่เหลือ)`;
    const completedQc = x.isForecast ? x.completedQc : x.cumQBefore;
    const remainingNeed = x.isForecast
      ? x.remainingNeed
      : Math.max(0, Math.round(R.T.b - completedQc));
    const allocation = x.remainingMinutes > 0
      ? `${f(remainingNeed)} × ${f(x.m)} ÷ ${f(x.remainingMinutes)} = ${f(x.raw)}`
      : t('lesson.noTime');
    const calculation = `${t('forecast.actualQc')}: ${f(completedQc)} | ${t('forecast.remaining')}: ${f(remainingNeed)}<br>${t('forecast.allocation')}: ${allocation}<br>${t('metric.tgt')}: ${f(x.target)} (${f(x.extra)} ${t('forecast.adjustment')})`;
    return head + `<div class="formula">${formula}</div><div class="calc">${calculation}</div>`;
  }
  if (c === 'qc') {
    const arrowMeaning = x.qcDiff < 0 ? t('explain.qcBehind', { amount: f(Math.abs(x.qcDiff)) }) : x.qcDiff > 0 ? t('explain.qcAhead', { amount: f(x.qcDiff) }) : t('explain.qcEqual');
    return head + `<div class="formula">${t('metric.qc')} = period_qc_pass<br>${t('explain.qcArrow')} = Σ${t('metric.qc')} − Σ${t('schedule.baseTarget')}</div>
    <div class="calc">${t('metric.qc')} = ${f(x.qc)} | Σ${t('metric.qc')} = ${f(x.cumQ)} | Σ${t('schedule.baseTarget')} = ${f(x.cumT)}<br>${arrowMeaning}</div>`;
  }
  if (c === 'bal') {
    return head + `<div class="formula">${t('metric.bal')} = ${t('explain.balanceBefore')} + ${t('metric.load')} − ${t('metric.qc')}</div>
    <div class="calc">${t('explain.balanceBefore')}: ${f(x.balBefore)} | ${t('metric.load')}: ${f(x.load)} | ${t('metric.qc')}: ${f(x.qc)}<br>${t('metric.bal')}: ${f(x.balBefore)} + ${f(x.load)} − ${f(x.qc)} = ${f(x.bal)}</div>
    <div class="why">${t('explain.balanceWhy')}</div>`;
  }
  if (c === 'fn') {
    return head + `<div class="formula">${t('metric.fn')} = period_fn_qty<br>${t('explain.qcArrow')} = Σ${t('metric.fn')} − Σ${t('schedule.baseTarget')}</div>
    <div class="calc">${t('metric.fn')} = ${f(x.fn)} | Σ${t('metric.fn')} = ${f(x.cumF)} | Σ${t('schedule.baseTarget')} = ${f(x.cumT)}<br>${t('metric.fn')} − ${t('schedule.baseTarget')} = ${f(x.fnDiff)}</div>`;
  }
}
function explainSum(R, c) {
  const t = window.WIP_I18N.t;
  const T = R.T, head = `<h2>${t('common.summary')}: ${t('metric.' + c)}</h2><div class="sub"><span class="tag">${t('explain.summaryTag')}</span></div>`;
  const list = k => R.rows.map(x => f(x[k])).join(' + ');
  if (c === 'tl') return head + `<div class="formula">${t('explain.sumRows')}</div><div class="calc">${list('tl')} = ${f(T.tl)}</div>`;
  if (c === 'load') return head + `<div class="formula">Σ ${t('metric.load')}</div><div class="calc">${list('load')} = ${f(T.load)}</div><div class="why">${t('explain.sumLoadColor', { limit: f(1.25 * T.tl), status: t(T.loadCls === 'hi' ? 'explain.statusHigh' : T.loadCls === 'lo' ? 'explain.statusLow' : 'explain.statusOk') })}</div>`;
  if (c === 'tgt') return head + `<div class="formula">Σ ${t('metric.tgt')}</div><div class="calc">${list('target')} = ${f(T.tgt)}<br>${t('explain.sumTarget', { base: f(T.b), extra: f(T.extra) })}<br>${t('forecast.projected')}: ${f(R.forecast.projectedEndOfDayQc)}</div><div class="why">${t('explain.extraWhy')}</div>`;
  if (c === 'qc') return head + `<div class="formula">Σ ${t('metric.qc')} | ${t('explain.qcArrow')} = Σ${t('metric.qc')} − Σ${t('schedule.baseTarget')}</div><div class="calc">${list('qc')} = ${f(T.qc)}<br>${f(T.qc)} − ${f(T.cumT)} = ${f(T.qcDiff)}</div>`;
  if (c === 'bal') return head + `<div class="formula">${t('explain.sumBalance')}</div><div class="calc">= ${f(T.bal)}</div>`;
  if (c === 'fn') return head + `<div class="formula">Σ ${t('metric.fn')} | ${t('explain.qcArrow')} = Σ${t('metric.fn')} − Σ${t('schedule.baseTarget')}</div><div class="calc">${list('fn')} = ${f(T.fn)}<br>${f(T.fn)} − ${f(T.cumT)} = ${f(T.fnDiff)}</div>`;
}

document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'frontLineStart') {
    frontLineStart = Math.max(0, Math.round(N(t.value)));
    frontLineLoadBaseline = totalActualLoad();
    t.value = String(frontLineStart);
    update();
    return;
  }
  if (t.matches('input[data-schedule-minute]')) {
    const rowIndex = Number(t.dataset.scheduleMinute);
    const maxMinutes = SPF_LOGIC.periodDuration(S.rows[rowIndex].l);
    const minutes = Math.min(maxMinutes, Math.max(0, Math.round(N(t.value))));
    t.value = String(minutes);
    S.rows[rowIndex].m = minutes;
    SPF_LOGIC.distributeBaseTargets(S.rows, N($('#targetPerHour').value));
    clearScenarioSelectionForManualEdit();
    update();
    return;
  }
  if (t.matches('input.cell-slider')) {
    const valueInput = t.previousElementSibling;
    valueInput.value = t.value;
    valueInput.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  if (t.id === 'open') { S.open = N(t.value); clearScenarioSelectionForManualEdit(); update(); return; }
  if (t.id === 'worker') {
    S.worker = Math.max(0, Math.round(N(t.value)));
    clearScenarioSelectionForManualEdit();
    update();
    return;
  }
  if (t.id === 'targetPerHour') { updateShiftSettings(); return; }
  if (t.dataset && t.dataset.k) {
    S.rows[t.dataset.i][t.dataset.k] = N(t.value);
    if (t.dataset.k === 'load') S.rows[t.dataset.i].loadEntered = t.value !== '';
    if (t.dataset.k === 'qc') S.rows[t.dataset.i].qcEntered = t.value !== '';
    if (t.dataset.k === 'fn') S.rows[t.dataset.i].fnEntered = t.value !== '';
    lessonRow = Number(t.dataset.i);
    $('#lessonPeriod').value = String(lessonRow);
    if (t.closest('td[data-c]')) sel = { i: +t.dataset.i, c: t.closest('td').dataset.c };
    clearScenarioSelectionForManualEdit();
    update();
  }
});
$('#shiftStart').addEventListener('change', () => updateShiftSettings($('#shiftStart')));
$('#shiftEnd').addEventListener('change', () => updateShiftSettings(shiftEndPicker));
$('#displayAllHours').addEventListener('change', update);
$('#valueSliderMaxSetting').value = String(valueSliderLimit);
$('#valueSliderMaxSetting').addEventListener('change', e => {
  const max = Number(e.target.value);
  if (!Number.isSafeInteger(max) || max < 1) {
    e.target.value = String(valueSliderLimit);
    return;
  }
  valueSliderLimit = Math.min(max, MAX_VALUE_SLIDER_LIMIT);
  e.target.value = String(valueSliderLimit);
  update();
});
$('#languageSelect').addEventListener('change', e => {
  window.WIP_I18N.setLanguage(e.target.value);
  update();
});
$$('input[name="theme"]').forEach(input => input.addEventListener('change', e => {
  if (e.target.checked) window.WIP_I18N.setTheme(e.target.value);
}));
function pick(e) {
  if (gameIsOpen) return;
  const c = e.target.closest('td[data-c]');
  if (c) {
    sel = { i: +c.dataset.i, c: c.dataset.c };
    const stepForCell = { tgt: 1, tl: 2, load: 3, qc: 4, bal: 5 }[c.dataset.c];
    if (+c.dataset.i >= 0 && stepForCell !== undefined) {
      lessonRow = +c.dataset.i;
      lessonStep = stepForCell;
      $('#lessonPeriod').value = String(lessonRow);
      renderLesson(calc());
    }
    paint(calc());
  }
}
document.addEventListener('click', pick);
document.addEventListener('focusin', e => {
  pick(e);
  const input = e.target.closest('input.cell[data-k]');
  if (input) activateValueCell(input);
  else if (e.target.matches('input.cell-slider')) activateValueCell(e.target.previousElementSibling);
  else if (activeValueCell && !activeValueCell.contains(e.target)) deactivateValueCell();
});
document.addEventListener('click', e => {
  const input = e.target.closest('input.cell[data-k]');
  if (input) activateValueCell(input);
  else if (e.target.matches('input.cell-slider')) activateValueCell(e.target.previousElementSibling);
  else if (activeValueCell && !activeValueCell.contains(e.target)) deactivateValueCell();
});
$('#valueSliderMaxSetting').addEventListener('input', e => {
  const max = Number(e.target.value);
  if (!Number.isSafeInteger(max) || max < 1) return;
  valueSliderLimit = Math.min(max, MAX_VALUE_SLIDER_LIMIT);
  update();
});
document.addEventListener('keydown', e => {
  const settingsMenu = $('.settings-menu');
  if (e.key === 'Escape' && settingsMenu.open) {
    settingsMenu.open = false;
    $('.settings-toggle').focus();
  }
});
function updateScenarioButtons() {
  $$('.scenario-button:not(#bRefresh)').forEach(button => {
    button.setAttribute('aria-pressed', String(activeScenarios.has(button.id)));
  });
}
function applyScenarioSelection() {
  S = JSON.parse(JSON.stringify(scenarioBase));
  if (activeScenarios.has('bQcTarget')) {
    for (let i = 0; i < S.rows.length; i++) {
      S.rows[i].qc = calc().rows[i].target;
      S.rows[i].qcEntered = true;
    }
  }
  if (activeScenarios.has('bQcZero')) S.rows.forEach(row => { row.qc = 0; row.qcEntered = false; });

  if (activeScenarios.has('bAllZero')) {
    S.rows.forEach(row => { row.qc = 0; row.fn = 0; });
  } else {
    const targets = calc().rows.map(row => row.target);
    if (activeScenarios.has('bFnTarget')) S.rows.forEach((row, i) => { row.fn = targets[i]; row.fnEntered = true; });
    if (activeScenarios.has('bFnZero')) S.rows.forEach(row => { row.fn = 0; row.fnEntered = false; });
  }
  if (activeScenarios.has('bLoadTarget')) {
    for (let i = 0; i < S.rows.length; i++) {
      S.rows[i].load = calc().rows[i].tl;
      S.rows[i].loadEntered = true;
    }
  }
  if (activeScenarios.has('bLoadZero')) S.rows.forEach(row => { row.load = 0; row.loadEntered = true; });
  updateScenarioButtons();
  update();
}
function clearScenarioSelectionForManualEdit() {
  scenarioBase = JSON.parse(JSON.stringify(S));
  activeScenarios.clear();
  updateScenarioButtons();
}
function toggleScenario(scenarioId) {
  if (scenarioId === 'bReset') {
    if (activeScenarios.has('bReset') && demoSnapshot) {
      scenarioBase = JSON.parse(JSON.stringify(demoSnapshot.base));
      activeScenarios.clear();
      demoSnapshot.active.forEach(id => activeScenarios.add(id));
      demoSnapshot = null;
      applyScenarioSelection();
      return;
    }

    demoSnapshot = {
      base: JSON.parse(JSON.stringify(scenarioBase)),
      active: [...activeScenarios]
    };
    const demoData = { ...DEF, rows: DEF.rows.map(row => ({ ...row, qcEntered: true, fnEntered: true })) };
    scenarioBase = currentShiftData(demoData);
    activeScenarios.clear();
    activeScenarios.add('bReset');
    applyScenarioSelection();
    return;
  }

  if (activeScenarios.has(scenarioId)) {
    activeScenarios.delete(scenarioId);
    if (scenarioId === 'bLoadTarget') activeScenarios.add('bLoadZero');
    if (scenarioId === 'bQcTarget') activeScenarios.add('bQcZero');
    if (scenarioId === 'bFnTarget') activeScenarios.add('bFnZero');
    applyScenarioSelection();
    return;
  }

  demoSnapshot = null;
  activeScenarios.delete('bReset');
  if (scenarioId === 'bLoadTarget') activeScenarios.delete('bLoadZero');
  if (scenarioId === 'bLoadZero') activeScenarios.delete('bLoadTarget');
  if (scenarioId === 'bQcTarget') activeScenarios.delete('bQcZero');
  if (scenarioId === 'bQcZero') activeScenarios.delete('bQcTarget');
  if (scenarioId === 'bFnTarget') activeScenarios.delete('bFnZero');
  if (scenarioId === 'bFnZero') activeScenarios.delete('bFnTarget');
  if (scenarioId === 'bAllZero') {
    ['bQcTarget', 'bQcZero', 'bFnTarget', 'bFnZero'].forEach(id => activeScenarios.delete(id));
  } else if (scenarioId !== 'bLoadTarget') {
    activeScenarios.delete('bAllZero');
  }
  activeScenarios.add(scenarioId);

  if (scenarioId === 'bLoadTarget' && activeScenarios.has(scenarioId)) sel = { i: 0, c: 'load' };
  applyScenarioSelection();
}
['bReset', 'bLoadTarget', 'bQcTarget', 'bFnTarget'].forEach(id => {
  $('#' + id).onclick = () => toggleScenario(id);
});
$('#bRefresh').onclick = () => {
  try { localStorage.removeItem(STORAGE_KEY); } catch {}
  setShiftStartMinutes(8 * 60);
  setPickerMinutes(shiftEndPicker, 17 * 60);
  $('#targetPerHour').value = '75';
  $('#worker').value = '10';
  $('#displayAllHours').checked = false;
  valueSliderLimit = 200;
  $('#valueSliderMaxSetting').value = String(valueSliderLimit);
  $('#shiftStart').setAttribute('aria-invalid', 'false');
  $('#shiftEnd').setAttribute('aria-invalid', 'false');
  $('#shiftError').hidden = true;
  demoSnapshot = null;
  activeScenarios.clear();
  activeScenarios.add('bAllZero');
  S = initialShiftData();
  frontLineStart = 0;
  frontLineLoadBaseline = 0;
  $('#frontLineStart').value = '0';
  scenarioBase = JSON.parse(JSON.stringify(S));
  sel = { i: 0, c: 'tgt' };
  lessonRow = 0;
  lessonStep = 1;
  build();
  applyScenarioSelection();
};
$('#bSave').onclick = () => {
  const button = $('#bSave');
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      state: S,
      settings: {
        shiftStart: shiftStartMinutes(),
        shiftEnd: pickerMinutes(shiftEndPicker),
        targetPerHour: N($('#targetPerHour').value),
        displayAllHours: $('#displayAllHours').checked,
        valueSliderLimit,
        frontLineStart,
        frontLineLoadBaseline
      }
    }));
    button.textContent = window.WIP_I18N.t('button.saved');
  } catch {
    button.textContent = window.WIP_I18N.t('button.saveFailed');
  }
  clearTimeout(saveFeedbackTimer);
  saveFeedbackTimer = setTimeout(() => { button.textContent = window.WIP_I18N.t('button.save'); }, 1500);
};
$('#lessonPeriod').addEventListener('change', e => {
  lessonRow = Number(e.target.value);
  selectLessonCell(calc());
  renderLesson(calc());
});
$$('.lesson-step').forEach(button => button.addEventListener('click', () => {
  lessonStep = Number(button.dataset.lessonStep);
  selectLessonCell(calc());
  renderLesson(calc());
}));
$('#lessonPrev').onclick = () => {
  if (lessonStep > 0) lessonStep--;
  selectLessonCell(calc());
  renderLesson(calc());
};
$('#lessonNext').onclick = () => {
  if (lessonStep < LESSON_CELLS.length - 1) lessonStep++;
  selectLessonCell(calc());
  renderLesson(calc());
};
const savedSnapshot = readSavedSnapshot();
if (savedSnapshot) {
  setShiftStartMinutes(savedSnapshot.settings.shiftStart);
  setPickerMinutes(shiftEndPicker, savedSnapshot.settings.shiftEnd);
  $('#targetPerHour').value = String(savedSnapshot.settings.targetPerHour);
  frontLineStart = savedSnapshot.settings.frontLineStart;
  frontLineLoadBaseline = savedSnapshot.settings.frontLineLoadBaseline;
  $('#displayAllHours').checked = savedSnapshot.settings.displayAllHours;
  valueSliderLimit = savedSnapshot.settings.valueSliderLimit;
  $('#valueSliderMaxSetting').value = String(valueSliderLimit);
  S = savedSnapshot.state;
  $('#frontLineStart').value = String(currentFrontLine());
  scenarioBase = JSON.parse(JSON.stringify(S));
  activeScenarios.clear();
} else {
  S = initialShiftData();
  scenarioBase = JSON.parse(JSON.stringify(S));
}
build();
if (savedSnapshot) {
  updateScenarioButtons();
  update();
} else {
  applyScenarioSelection();
}
const tableCard = $('.tblcard');
const sidePanel = $('#side');
const settingsPanel = $('.settings-panel');
const sideToolbar = $('.side-toolbar');
const syncSideHeight = () => {
  const tableCardBottom = tableCard.getBoundingClientRect().bottom;
  const sidePanelTop = sidePanel.getBoundingClientRect().top;
  sidePanel.style.height = `${Math.max(0, tableCardBottom - sidePanelTop)}px`;
  const sideRect = sidePanel.getBoundingClientRect();
  settingsPanel.style.width = `${sideRect.width}px`;
};
if ('ResizeObserver' in window) {
  const sideHeightObserver = new ResizeObserver(syncSideHeight);
  sideHeightObserver.observe(tableCard);
  sideHeightObserver.observe(sideToolbar);
  sideHeightObserver.observe(sidePanel);
} else {
  window.addEventListener('resize', syncSideHeight);
}
syncSideHeight();

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function randomGameTarget(previousTarget) {
  const configuredTarget = Math.max(1, Math.round(N($('#targetPerHour').value)));
  const minTarget = Math.max(1, Math.floor(configuredTarget * 0.8));
  const maxTarget = Math.max(minTarget + 1, Math.ceil(configuredTarget * 1.2));
  const target = randomInt(minTarget, maxTarget);
  return target === previousTarget ? (target === maxTarget ? minTarget : target + 1) : target;
}
function createGameChallenge(settings) {
  const [startHour, startMinute] = settings.shiftStart.split(':').map(Number);
  const [endHour, endMinute] = settings.shiftEnd.split(':').map(Number);
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  const open = settings.openingWip;
  const targetPerHour = settings.targetPerHour;
  const challenge = SPF_LOGIC.makeShiftData({ open, worker: settings.worker, rows: settings.schedule || [] }, clockValue(start), clockValue(end), targetPerHour);
  let runningWip = open;
  challenge.rows.forEach(row => {
    const maxLoad = Math.round(row.b * 1.35);
    const minLoad = Math.min(maxLoad, Math.round(row.b * 0.45));
    row.load = randomInt(minLoad, maxLoad);
    const available = runningWip + row.load;
    const maxQc = Math.min(available, Math.round(row.b * 1.15));
    row.qc = randomInt(Math.min(maxQc, Math.round(row.b * 0.2)), maxQc);
    row.fn = randomInt(0, Math.round(row.b * 1.25));
    row.loadEntered = row.qcEntered = row.fnEntered = true;
    runningWip = available - row.qc;
  });
  return { challenge, start, end, targetPerHour };
}
function gameText(key, values) {
  return window.WIP_I18N.t(key, values);
}
function formatGameDuration(seconds) {
  const elapsed = Math.max(0, Math.floor(N(seconds)));
  return gameText('game.elapsed', { minutes: Math.floor(elapsed / 60), seconds: elapsed % 60 });
}
function gameDurationSeconds() {
  return gameSettings.duration * 60;
}
function formatGameClock(seconds) {
  const safeSeconds = Math.max(0, seconds);
  return `${String(Math.floor(safeSeconds / 60)).padStart(2, '0')}:${String(safeSeconds % 60).padStart(2, '0')}`;
}
function updateGameFacts() {
  if (!gameSession) return;
  const { challenge, start, end, targetPerHour } = gameSession;
  const startText = clockValue(start), endText = clockValue(end);
  $('#gameFacts').innerHTML = [
    ['settings.wip', `${f(challenge.open)} ${gameText('common.pieces')}`],
    ['settings.worker', f(challenge.worker)],
    ['settings.hourlyTarget', `${f(targetPerHour)} ${gameText('common.pieces')}`],
    ['settings.shiftStart', startText],
    ['settings.shiftEnd', endText]
  ].map(([label, value]) => `<div class="game-fact"><span>${gameText(label)}</span><strong>${value}</strong></div>`).join('');
  $('#gameRoundLabel').textContent = gameText('game.periodCount', { count: challenge.rows.length });
}
function gameFieldInput(rowIndex, field, value, locked, explainable = false) {
  const valueText = value === null ? '' : String(value);
  const lockAttribute = explainable ? 'readonly aria-haspopup="dialog"' : locked ? 'disabled' : '';
  return `<input class="game-answer-input" type="number" min="0" step="1" inputmode="numeric" data-game-field="${field}" data-game-row="${rowIndex}" aria-label="${gameText(`metric.${field === 'tl' ? 'tl' : field === 'tgt' ? 'tgt' : 'bal'}`)} ${gameText('common.row')} ${rowIndex + 1}" placeholder="?" value="${valueText}" ${lockAttribute}>`;
}
function updateGameSummary() {
  const visibleCount = gameSession.finished ? gameSession.entries.length : gameSession.currentRow + 1;
  const visibleEntries = gameSession.entries.slice(0, visibleCount);
  const sumField = field => {
    const values = visibleEntries.map(entry => entry[field]).filter(value => value !== null);
    return values.length ? f(values.reduce((sum, value) => sum + value, 0)) : '—';
  };
  cells['-1_tl'].textContent = sumField('tl');
  cells['-1_tgt'].textContent = sumField('tgt');
  const lastBalance = [...visibleEntries].reverse().find(entry => entry.bal !== null);
  cells['-1_bal'].textContent = lastBalance ? f(lastBalance.bal) : '—';
  cells['-1_minutes'].textContent = f(S.rows.slice(0, visibleCount).reduce((sum, row) => sum + N(row.m), 0));
  ['load', 'qc', 'fn'].forEach(field => {
    const total = S.rows.slice(0, visibleCount).reduce((sum, row) => sum + N(row[field]), 0);
    cells[`-1_${field}`].textContent = f(total);
  });
}
function updateGameProgress() {
  let answered = 0;
  const totalAnswers = gameSession.entries.length * 3;
  gameSession.entries.forEach(entry => {
    ['tl', 'tgt', 'bal'].forEach(field => { if (entry[field] !== null) answered++; });
  });
  $('#gameProgress').style.width = `${totalAnswers ? answered / totalAnswers * 100 : 0}%`;
  $('#gameProgressText').textContent = `${answered} / ${totalAnswers}`;
  $('#tbl').tFoot.hidden = false;
}
function advanceGameHourWhenComplete() {
  const currentEntry = gameSession.entries[gameSession.currentRow];
  if (!['tl', 'tgt', 'bal'].every(field => currentEntry[field] !== null)) return false;
  if (gameSession.currentRow === gameSession.entries.length - 1) {
    $('#gameStatus').textContent = gameText('game.allComplete');
    return false;
  }
  gameSession.currentRow++;
  renderGameBoard();
  $(`input[data-game-row="${gameSession.currentRow}"][data-game-field="tl"]`)?.focus({ preventScroll: true });
  return true;
}
function commitGameAnswer(input) {
  if (!gameSession || !gameSession.started || gameSession.finished) return false;
  const row = Number(input.dataset.gameRow), field = input.dataset.gameField;
  const value = input.value === '' ? null : Math.max(0, Math.round(N(input.value)));
  gameSession.entries[row][field] = value;
  input.value = value === null ? '' : String(value);
  updateGameSummary();
  const advanced = advanceGameHourWhenComplete();
  if (!advanced) updateGameProgress();
  saveGameSession();
  return advanced;
}
function renderGameBoard() {
  if (!gameSession) return;
  $('.opening-wip-row th').textContent = gameText('common.openingWip');
  $('#openingWipValue').textContent = f(gameSession.challenge.open);
  const result = SPF_LOGIC.calculate(gameSession.challenge);
  const locked = !gameSession.started || gameSession.finished;
  result.rows.forEach((row, index) => {
    const entry = gameSession.entries[index];
    const unrevealed = !gameSession.finished && index > gameSession.currentRow;
    const rowElement = cells[`${index}_tl`]?.parentElement;
    if (rowElement) {
      rowElement.hidden = false;
      rowElement.classList.toggle('game-row-unrevealed', unrevealed);
      rowElement.inert = false;
      rowElement.setAttribute('aria-hidden', 'false');
    }
    const output = {
      tl: row.tl,
      tgt: row.target,
      bal: row.bal,
      load: row.load,
      qc: row.qc,
      fn: row.fn
    };
    cells[`${index}_minutes`].firstElementChild.textContent = f(row.m);
    ['tl', 'tgt', 'bal', 'load', 'qc', 'fn'].forEach(field => {
      const cell = cells[`${index}_${field}`];
      if (!cell) return;
      if (unrevealed) {
        cell.replaceChildren();
        return;
      }
      if (field === 'tl' || field === 'tgt' || field === 'bal') {
        const answer = gameSession.answers[index][field];
        let feedback = '';
        let inputClass = '';
        if (gameSession.finished) {
          const difference = Math.abs((entry[field] ?? NaN) - answer);
          const grade = difference === 0 ? 'is-correct' : difference <= 1 ? 'is-close' : 'is-wrong';
          inputClass = difference === 0 ? 'game-correct' : difference <= 1 ? 'game-close' : 'game-wrong';
          feedback = `<small class="game-answer-feedback ${grade}">${gameText(difference === 0 ? 'game.correct' : difference <= 1 ? 'game.close' : 'game.answer', { answer: f(answer) })}</small>`;
        }
        const explainable = gameSession.finished;
        cell.innerHTML = gameFieldInput(index, field, entry[field], locked || index !== gameSession.currentRow, explainable).replace('game-answer-input"', `game-answer-input ${inputClass}"`) + feedback;
      } else {
        cell.innerHTML = `<span class="game-given">${f(output[field])}</span>`;
      }
    });
  });
  updateGameSummary();
  updateGameProgress();
  updateGameFacts();
}
function refreshGameTimer() {
  if (!gameSession || !gameSession.started || gameSession.finished) return;
  const remaining = Math.max(0, Math.ceil((gameSession.endsAt - Date.now()) / 1000));
  gameSession.remainingSeconds = remaining;
  $('#gameTimer').textContent = formatGameClock(remaining);
  $('#gameTimer').classList.toggle('is-urgent', remaining <= 30);
  if (remaining === 0) finishGame();
}
function startGame() {
  if (!gameSession || gameSession.finished) return;
  const seconds = gameDurationSeconds();
  gameSession.started = true;
  gameSession.remainingSeconds = seconds;
  $('#gameStart').hidden = true;
  $('#gameFinish').hidden = false;
  $('#gameSettingsOpen').disabled = true;
  $('#gameStatus').textContent = gameText('game.playing');
  renderGameBoard();
  resumeGameTimer();
}
function resumeGameTimer() {
  if (!gameSession?.started || gameSession.finished) return;
  if (!gameSession.endsAt) {
    const remaining = Math.max(0, Math.ceil(gameSession.remainingSeconds ?? gameDurationSeconds()));
    gameSession.endsAt = Date.now() + remaining * 1000;
  }
  refreshGameTimer();
  if (!gameSession.finished && !gameTimerId) gameTimerId = setInterval(refreshGameTimer, 250);
  saveGameSession();
}
function finishGame() {
  if (!gameSession || gameSession.finished) return;
  gameSession.finished = true;
  gameSession.started = true;
  gameSession.remainingSeconds = Math.max(0, Math.ceil((gameSession.endsAt - Date.now()) / 1000));
  gameSession.endsAt = null;
  gameSession.currentRow = gameSession.entries.length - 1;
  clearInterval(gameTimerId);
  gameTimerId = null;
  let points = 0;
  const total = gameSession.entries.length * 3;
  gameSession.entries.forEach((entry, index) => {
    ['tl', 'tgt', 'bal'].forEach(field => {
      const difference = Math.abs((entry[field] ?? NaN) - gameSession.answers[index][field]);
      if (difference === 0) points += 1;
      else if (difference <= 1) points += 0.5;
    });
  });
  const maxPoints = total;
  const accuracy = total ? Math.round(points / maxPoints * 100) : 0;
  const rank = accuracy >= 90 ? 'game.rankTop' : accuracy >= 70 ? 'game.rankGood' : accuracy >= 45 ? 'game.rankWarm' : 'game.rankTry';
  const elapsedSeconds = Math.max(0, gameDurationSeconds() - gameSession.remainingSeconds);
  $('#gameTimer').textContent = formatGameClock(gameSession.remainingSeconds);
  $('#gameTimer').classList.remove('is-urgent');
  $('#gameStatus').textContent = gameText('game.done');
  $('#gameStart').hidden = true;
  $('#gameFinish').hidden = true;
  $('#gameSettingsOpen').disabled = false;
  gameSession.result = { points, maxPoints, accuracy, rank, elapsedSeconds };
  if (gameIsOpen) {
    renderGameResult();
    renderGameBoard();
  }
  saveGameSession();
}
function renderGameResult() {
  if (!gameSession?.result) return;
  const { points, maxPoints, accuracy, rank } = gameSession.result;
  const elapsedSeconds = gameSession.result.elapsedSeconds ?? Math.max(0, gameDurationSeconds() - gameSession.remainingSeconds);
  $('#gameResult').innerHTML = `<div class="game-result-score">${f(points)}<small> / ${maxPoints}</small></div><div class="game-result-copy"><strong>${gameText(rank)}</strong><span>${gameText('game.resultSummary', { accuracy })} · ${formatGameDuration(elapsedSeconds)}</span></div><div class="game-result-actions"><button id="gameSaveScore" class="game-secondary-button" type="button" ${gameSession.result.saved ? 'disabled' : ''}>${gameText(gameSession.result.saved ? 'game.scoreSaved' : 'game.saveScore')}</button><button id="gameReplay" class="game-primary-button" type="button">${gameText('game.replay')}</button></div>`;
  $('#gameResult').hidden = false;
  $('#gameReplay').addEventListener('click', () => {
    gameSettings.targetPerHour = randomGameTarget(gameSettings.targetPerHour);
    createGameSession();
  });
  $('#gameSaveScore').addEventListener('click', () => {
    $('#gamePlayerName').value = '';
    $('#gameSaveStatus').hidden = true;
    $('#gameSaveDialog').showModal();
    $('#gamePlayerName').focus();
  });
}
function createGameSession() {
  const generated = createGameChallenge(gameSettings);
  S = generated.challenge;
  gameSession = {
    ...generated,
    started: false,
    finished: false,
    remainingSeconds: gameDurationSeconds(),
    currentRow: 0,
    entries: S.rows.map(() => ({ tl: null, tgt: null, bal: null })),
    answers: []
  };
  gameSession.answers = SPF_LOGIC.calculate(gameSession.challenge).rows.map(row => ({ tl: row.tl, tgt: row.target, bal: row.bal }));
  $('#gameResult').hidden = true;
  $('#gameResult').innerHTML = '';
  $('#gameSettingsOpen').disabled = false;
  $('#gameTimer').textContent = formatGameClock(gameDurationSeconds());
  $('#gameTimer').classList.remove('is-urgent');
  $('#gameStart').hidden = false;
  $('#gameFinish').hidden = true;
  $('#gameStatus').textContent = gameText('game.ready');
  build();
  renderGameBoard();
  saveGameSession();
}
$('#gameSaveClose').addEventListener('click', () => $('#gameSaveDialog').close());
$('#gameSaveCancel').addEventListener('click', () => $('#gameSaveDialog').close());
$('#gameSaveForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!gameSession?.result || gameSession.result.saved) return;
  const nickname = $('#gamePlayerName').value.trim();
  if (!nickname) return;
  const submit = $('#gameSaveSubmit');
  const status = $('#gameSaveStatus');
  submit.disabled = true;
  status.hidden = false;
  status.classList.remove('is-error');
  status.textContent = gameText('game.savingScore');
  try {
    const leaderboard = await window.WIP_LEADERBOARD_READY;
    const elapsedSeconds = gameSession.result.elapsedSeconds ?? Math.max(0, gameDurationSeconds() - gameSession.remainingSeconds);
    await leaderboard.save({ nickname, ...gameSession.result, elapsedSeconds });
    $('#gameSaveDialog').close();
    gameSettings.targetPerHour = randomGameTarget(gameSettings.targetPerHour);
    createGameSession();
  } catch {
    status.classList.add('is-error');
    status.textContent = gameText('game.scoreSaveError');
  } finally {
    submit.disabled = false;
  }
});
function openGame(previousTarget = null, previousSettings = null) {
  if (gameIsOpen) return;
  if (!gameSnapshot) gameSnapshot = captureMainSnapshot();
  if (!gameSession) {
    gameSettings = {
      openingWip: 0,
      worker: previousSettings?.worker ?? N($('#worker').value),
      targetPerHour: randomGameTarget(previousTarget),
      shiftStart: previousSettings?.shiftStart || clockValue(shiftStartMinutes()),
      shiftEnd: previousSettings?.shiftEnd || clockValue(pickerMinutes(shiftEndPicker)),
      duration: previousSettings?.duration || 5,
      schedule: previousSettings?.schedule || S.rows.map(({ l, m, b }) => ({ l, m, b }))
    };
  }
  gameIsOpen = true;
  $('header').hidden = true;
  $('.wrap').hidden = true;
  $('.lower').hidden = true;
  $('#gameScreen').hidden = false;
  $('#gameTableSlot').appendChild(tableCard);
  if (!gameSession) {
    createGameSession();
    $('#gameStart').focus();
    return;
  }
  S = gameSession.challenge;
  build();
  $('#gameStart').hidden = gameSession.started || gameSession.finished;
  $('#gameFinish').hidden = !gameSession.started || gameSession.finished;
  $('#gameSettingsOpen').disabled = gameSession.started && !gameSession.finished;
  $('#gameResult').hidden = !gameSession.finished;
  if (gameSession.finished) renderGameResult();
  renderGameBoard();
  if (gameSession.started && !gameSession.finished) resumeGameTimer();
  saveGameSession();
}
function captureMainSnapshot() {
  return {
    state: JSON.parse(JSON.stringify(S)),
    scenarioBase: JSON.parse(JSON.stringify(scenarioBase)),
    activeScenarios: [...activeScenarios],
    demoSnapshot: demoSnapshot ? JSON.parse(JSON.stringify(demoSnapshot)) : null,
    shiftStart: shiftStartMinutes(),
    shiftEnd: pickerMinutes(shiftEndPicker),
    targetPerHour: $('#targetPerHour').value,
    frontLineStart,
    frontLineLoadBaseline,
    displayAllHours: $('#displayAllHours').checked,
    valueSliderLimit,
    lowerHidden: $('.lower').hidden,
    lessonRow,
    lessonStep,
    selection: { ...sel }
  };
}
function restoreMainSnapshot(snapshot) {
  S = snapshot.state;
  S.worker = Number.isFinite(Number(S.worker)) ? Math.max(0, Math.round(Number(S.worker))) : 10;
  scenarioBase = snapshot.scenarioBase;
  activeScenarios.clear();
  snapshot.activeScenarios.forEach(id => activeScenarios.add(id));
  demoSnapshot = snapshot.demoSnapshot;
  setShiftStartMinutes(snapshot.shiftStart);
  setPickerMinutes(shiftEndPicker, snapshot.shiftEnd);
  $('#targetPerHour').value = snapshot.targetPerHour;
  frontLineStart = Math.max(0, Number.isFinite(Number(snapshot.frontLineStart)) ? Number(snapshot.frontLineStart) : 0);
  frontLineLoadBaseline = Math.max(0, Number.isFinite(Number(snapshot.frontLineLoadBaseline)) ? Number(snapshot.frontLineLoadBaseline) : 0);
  $('#frontLineStart').value = String(currentFrontLine());
  $('#worker').value = String(S.worker);
  $('#displayAllHours').checked = snapshot.displayAllHours;
  valueSliderLimit = snapshot.valueSliderLimit;
  $('#valueSliderMaxSetting').value = String(valueSliderLimit);
  $('.lower').hidden = snapshot.lowerHidden ?? true;
  lessonRow = snapshot.lessonRow;
  lessonStep = snapshot.lessonStep;
  sel = snapshot.selection;
}
function closeGame() {
  if (!gameIsOpen) return;
  gameIsOpen = false;
  $('#gameScreen').hidden = true;
  $('.table-column').insertBefore(tableCard, $('.forecast-strip'));
  $('header').hidden = false;
  $('.wrap').hidden = false;
  if (gameSnapshot) {
    restoreMainSnapshot(gameSnapshot);
  } else {
    $('.lower').hidden = true;
  }
  gameSnapshot = null;
  tableCard.classList.remove('game-table-card');
  build();
  updateScenarioButtons();
  update();
  $('#bGame').focus();
  saveGameSession();
}
$('#bGame').addEventListener('click', openGame);
$('#gameExit').addEventListener('click', closeGame);
$('#gameStart').addEventListener('click', startGame);
$('#gameFinish').addEventListener('click', finishGame);
function openGameSettings() {
  if (!gameSession || gameSession.started && !gameSession.finished) return;
  $('#gameOpeningWip').value = String(gameSettings.openingWip);
  $('#gameWorker').value = String(gameSettings.worker);
  $('#gameTargetPerHour').value = String(gameSettings.targetPerHour);
  $('#gameShiftStart').value = gameSettings.shiftStart;
  $('#gameShiftEnd').value = gameSettings.shiftEnd;
  $('#gameDurationSetting').value = String(gameSettings.duration);
  syncGameShiftTimeConstraints();
  syncGameScheduleTable();
  $('#gameSettingsDialog').showModal();
}

function syncGameScheduleTable() {
  const start = timeInputMinutes($('#gameShiftStart').value);
  const end = timeInputMinutes($('#gameShiftEnd').value);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];

  const body = $('#gameScheduleRows');
  const currentRows = [...body.rows].map(row => ({
    l: row.cells[0].textContent,
    m: N(row.querySelector('[data-game-schedule-minute]')?.value)
  }));
  const sourceRows = currentRows.length ? currentRows : gameSettings.schedule || gameSession?.challenge.rows || S.rows;
  const schedule = SPF_LOGIC.makeShiftData(
    { open: N($('#gameOpeningWip').value), worker: N($('#gameWorker').value), rows: sourceRows },
    clockValue(start),
    clockValue(end),
    Math.max(1, N($('#gameTargetPerHour').value))
  ).rows;

  const needsRebuild = schedule.length !== body.rows.length || schedule.some((row, i) => body.rows[i]?.cells[0].textContent !== row.l);
  if (needsRebuild) {
    body.innerHTML = schedule.map((row, i) => `<tr><td>${row.l}</td><td><input class="schedule-minute-input" type="number" min="0" max="${SPF_LOGIC.periodDuration(row.l)}" step="1" value="${N(row.m)}" data-game-schedule-minute="${i}" aria-label="${gameText('schedule.minutesFor', { period: row.l })}"></td><td></td></tr>`).join('');
  }
  schedule.forEach((row, i) => {
    const input = body.rows[i].querySelector('[data-game-schedule-minute]');
    input.max = String(SPF_LOGIC.periodDuration(row.l));
    if (document.activeElement !== input) input.value = String(row.m);
    body.rows[i].cells[2].textContent = f(row.b);
  });
  $('#gameScheduleMinutesTotal').textContent = f(schedule.reduce((total, row) => total + row.m, 0));
  $('#gameScheduleBaseTotal').textContent = f(schedule.reduce((total, row) => total + row.b, 0));
  return schedule;
}

function syncGameShiftTimeConstraints() {
  const startInput = $('#gameShiftStart');
  const endInput = $('#gameShiftEnd');
  const start = timeInputMinutes(startInput.value);
  const end = timeInputMinutes(endInput.value);

  endInput.min = Number.isFinite(start) ? clockValue(Math.max(8 * 60, start + 1)) : '08:00';
  startInput.max = Number.isFinite(end) ? clockValue(Math.min(20 * 60 + 55, end - 1)) : '20:55';

  const valid = Number.isFinite(start) && Number.isFinite(end) && start >= 8 * 60 && start <= 20 * 60 + 55 && end >= 8 * 60 && end <= 21 * 60 && end > start && !startInput.validity.rangeUnderflow && !startInput.validity.rangeOverflow && !endInput.validity.rangeUnderflow && !endInput.validity.rangeOverflow;
  $('#gameSettingsError').hidden = valid;
  startInput.setAttribute('aria-invalid', String(!valid && (!Number.isFinite(start) || startInput.validity.rangeUnderflow || startInput.validity.rangeOverflow)));
  endInput.setAttribute('aria-invalid', String(!valid && (!Number.isFinite(end) || endInput.validity.rangeUnderflow || endInput.validity.rangeOverflow || end <= start)));
}

function timeInputMinutes(value) {
  if (!/^\d{2}:\d{2}$/.test(value)) return NaN;
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

$('#gameSettingsOpen').addEventListener('click', openGameSettings);
$('#gameSettingsClose').addEventListener('click', () => $('#gameSettingsDialog').close());
$('#gameSettingsCancel').addEventListener('click', () => $('#gameSettingsDialog').close());
$('#gameShiftStart').addEventListener('input', syncGameShiftTimeConstraints);
$('#gameShiftEnd').addEventListener('input', syncGameShiftTimeConstraints);
$('#gameShiftStart').addEventListener('input', syncGameScheduleTable);
$('#gameShiftEnd').addEventListener('input', syncGameScheduleTable);
$('#gameTargetPerHour').addEventListener('input', syncGameScheduleTable);
$('#gameWorker').addEventListener('input', syncGameScheduleTable);
$('#gameScheduleRows').addEventListener('input', syncGameScheduleTable);
$('#gameSettingsForm').addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  const start = $('#gameShiftStart').value;
  const end = $('#gameShiftEnd').value;
  syncGameShiftTimeConstraints();
  if (!Number.isFinite(timeInputMinutes(start)) || !Number.isFinite(timeInputMinutes(end)) || end <= start || !form.reportValidity()) return;
  gameSettings = {
    openingWip: Math.round(N($('#gameOpeningWip').value)),
    worker: Math.max(0, Math.round(N($('#gameWorker').value))),
    targetPerHour: Math.round(N($('#gameTargetPerHour').value)),
    shiftStart: start,
    shiftEnd: end,
    duration: Math.round(N($('#gameDurationSetting').value)),
    schedule: syncGameScheduleTable().map(({ l, m, b }) => ({ l, m, b }))
  };
  $('#gameSettingsDialog').close();
  createGameSession();
});
document.addEventListener('input', event => {
  const input = event.target.closest('input[data-game-field]');
  if (!input || !gameSession || !gameSession.started || gameSession.finished) return;
  const row = Number(input.dataset.gameRow), field = input.dataset.gameField;
  gameSession.entries[row][field] = input.value === '' ? null : Math.max(0, Math.round(N(input.value)));
  updateGameSummary();
  updateGameProgress();
  saveGameSession();
});
document.addEventListener('change', event => {
  const input = event.target.closest('input[data-game-field]');
  if (!input || !gameSession || !gameSession.started || gameSession.finished) return;
  commitGameAnswer(input);
});
document.addEventListener('keydown', event => {
  const input = event.target.closest('input[data-game-field]');
  if (input && gameSession?.finished && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    openGameAnswerExplanation(input);
    return;
  }
  if (input && event.key === 'Enter' && gameSession?.started && !gameSession.finished) {
    event.preventDefault();
    const row = Number(input.dataset.gameRow), field = input.dataset.gameField;
    const advanced = commitGameAnswer(input);
    if (!advanced && gameSession.currentRow === row) {
      const currentEntry = gameSession.entries[row];
      const nextField = ['tl', 'tgt', 'bal'].find(candidate => currentEntry[candidate] === null);
      if (nextField) $(`input[data-game-row="${row}"][data-game-field="${nextField}"]`)?.focus({ preventScroll: true });
    }
    return;
  }
  if (!gameIsOpen || event.key !== 'Escape') return;
  if ($('#gameAnswerDialog').open || $('#gameSettingsDialog').open) return;
  closeGame();
});
function openGameAnswerExplanation(input) {
  if (!gameSession?.finished || !input.matches('.game-correct, .game-wrong, .game-close')) return;
  const rowIndex = Number(input.dataset.gameRow), field = input.dataset.gameField;
  const row = SPF_LOGIC.calculate(gameSession.challenge).rows[rowIndex];
  const answer = gameSession.answers[rowIndex][field];
  const userValue = gameSession.entries[rowIndex][field];
  const isCorrect = userValue !== null && userValue === answer;
  let formula, calculation, reason;
  if (field === 'tl') {
    const first = rowIndex === 0;
    const balanceLabel = gameText(first ? 'game.explain.openingWip' : 'game.explain.balanceBefore');
    formula = gameText('game.explain.tl');
    calculation = [
      `${gameText('metric.tgt')}: ${f(row.target)}`,
      `${balanceLabel}: ${f(row.balBefore)}`,
      `Worker: ${f(gameSession.challenge.worker)}`,
      `maxWip = max(0, ${f(gameSession.challenge.worker)} × 10) = ${f(row.maxWip)}`,
      `${gameText('metric.tl')}: max(0, min(${f(row.target)}, ${f(row.maxWip)} − ${f(row.balBefore)})) = ${f(answer)}`
    ].join('\n');
    reason = gameText(first ? 'game.explain.tlFirstWhy' : 'game.explain.tlWhy');
  } else if (field === 'tgt') {
    formula = gameText('game.explain.tgt');
    const period = S.rows[rowIndex].l;
    calculation = row.isForecast
      ? [
          `${gameText('game.explain.baseTarget', { period })}: ${f(row.b)}`,
          `${gameText('forecast.actualQc')}: ${f(row.completedQc)}`,
          `${gameText('forecast.remaining')}: ${f(row.remainingNeed)}`,
          `${gameText('forecast.allocation')}: ${f(row.remainingNeed)} × ${f(row.m)} ÷ ${f(row.remainingMinutes)} = ${f(row.raw)}`,
          `${gameText('metric.tgt')}: ${f(answer)}`
        ].join('\n')
      : gameText('forecast.completedTarget', { base: f(row.b), target: f(answer) });
    reason = gameText('game.explain.tgtWhy');
  } else {
    formula = gameText('game.explain.bal');
    const balanceLabel = gameText(rowIndex === 0 ? 'game.explain.openingWip' : 'game.explain.balanceBefore');
    calculation = [
      `${balanceLabel}: ${f(row.balBefore)}`,
      `${gameText('metric.load')}: ${f(row.load)}`,
      `${gameText('metric.qc')}: ${f(row.qc)}`,
      `${gameText('metric.bal')}: ${f(row.balBefore)} + ${f(row.load)} − ${f(row.qc)} = ${f(answer)}`
    ].join('\n');
    reason = gameText('game.explain.balWhy');
  }
  $('#gameAnswerPeriod').textContent = gameText('game.explain.period', { period: S.rows[rowIndex].l });
  $('#gameAnswerTitle').textContent = gameText(`metric.${field}`);
  $('#gameAnswerDetails').innerHTML = `<p class="game-answer-verdict ${isCorrect ? 'is-correct' : 'is-review'}">${gameText(isCorrect ? 'game.explain.correct' : 'game.explain.review')}</p><p class="game-answer-outcome${isCorrect ? ' is-correct' : ''}">${gameText('game.explain.outcome', {
    entered: userValue === null ? gameText('game.explain.blank') : f(userValue), answer: f(answer)
  })}</p><p class="game-answer-formula">${formula}</p><pre class="game-answer-calculation">${calculation}</pre><p class="game-answer-reason">${reason}</p>`;
  $('#gameAnswerDialog').showModal();
}
document.addEventListener('click', event => {
  const input = event.target.closest('input.game-answer-input.game-correct, input.game-answer-input.game-wrong, input.game-answer-input.game-close');
  if (input) openGameAnswerExplanation(input);
});
$('#gameAnswerClose').addEventListener('click', () => $('#gameAnswerDialog').close());

function restoreSavedGame() {
  const saved = readSavedGameState();
  if (!saved) return;
  gameSession = saved.session;
  gameSettings = saved.settings;
  if (saved.isOpen && saved.mainSnapshot) {
    gameSnapshot = saved.mainSnapshot;
    restoreMainSnapshot(gameSnapshot);
    openGame();
  } else if (gameSession.started && !gameSession.finished) {
    resumeGameTimer();
  }
}
window.addEventListener('pagehide', saveGameSession);
restoreSavedGame();