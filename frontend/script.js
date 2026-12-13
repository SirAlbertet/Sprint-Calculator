// ---------------------------------------------------------------------------
// Pure helpers (no DOM) -- unit-testable under plain Node.
// ---------------------------------------------------------------------------
function untag(tagged) {
  const idx = tagged.indexOf('::');
  return { source: tagged.slice(0, idx), key: tagged.slice(idx + 2) };
}

function findEntry(tabKey, taggedValue) {
  return TABS[tabKey].entries.find(e => e.value === taggedValue);
}

/**
 * Builds the request for the "100-200-400" tab. All the bridging logic (direct
 * or two-hop via 200m) now lives server-side in /predict_sprint_400/, so the
 * frontend's only job is to tag every input/target with its family
 * ("sprint::X" or "four_hundred::X") and let the backend figure out how to
 * connect them. "bridge400" entries (the synthetic standalone-style 250/300/
 * 350m) are sent as "sprint::X" too -- the backend's bridge treats anything
 * tagged that way the same, whether or not it's a literal sprint csv column.
 */
function buildRequestSprintFourHundred(taggedTarget, inputRows) {
  const targetEntry = findEntry('100-200-400', taggedTarget);
  if (!targetEntry || !targetEntry.target) return { error: 'Pick a valid target.' };
  const { source: targetSource, key: targetKey } = untag(taggedTarget);
  const backendTarget = `${targetSource}::${targetKey}`;

  const taggedInput = {};
  for (const row of inputRows) {
    const { source: inSource, key: inKey } = untag(row.taggedValue);
    const backendKey = `${inSource}::${inKey}`;
    if (backendKey === backendTarget) {
      return { error: 'The target cannot also be one of the inputs.' };
    }
    taggedInput[backendKey] = row.value;
  }
  if (Object.keys(taggedInput).length === 0) return { error: 'Add at least one input.' };

  return {
    endpoint: 'bridge',
    url: `${API_BASE}/predict_sprint_400/`,
    payload: { input: taggedInput, target: backendTarget },
    targetLabel: targetEntry.label, targetKey,
  };
}

/**
 * Short Hurdles: EVERY entry (60mH, 110mH/100mH, Hurdle 1-10, every interval)
 * can be either input or target, in any combination -- including connecting
 * the two races' own FINAL TIMES to each other (e.g. "60mH" time predicting
 * "110mH" time). All the logic (native prediction, or a two-hop bridge via a
 * shared hurdle when the input and target belong to different races) now
 * lives server-side in /predict_short_hurdles/, so the frontend just strips
 * the tags and passes the raw keys through.
 */
function buildRequestShortHurdles(tabKey, taggedTarget, inputRows) {
  const targetEntry = findEntry(tabKey, taggedTarget);
  if (!targetEntry || !targetEntry.target) return { error: 'Pick a valid target.' };
  const sex = tabKey === 'short_hurdles_m' ? 'm' : 'w';

  const { key: targetKey } = untag(taggedTarget);
  const rawInput = {};
  for (const row of inputRows) {
    const { key } = untag(row.taggedValue);
    if (key === targetKey) return { error: 'The target cannot also be one of the inputs.' };
    rawInput[key] = row.value;
  }
  if (Object.keys(rawInput).length === 0) return { error: 'Add at least one input.' };

  return {
    endpoint: 'short_hurdles',
    url: `${API_BASE}/predict_short_hurdles/`,
    payload: { sex, input: rawInput, target: targetKey },
    targetLabel: targetEntry.label, targetKey,
  };
}

/**
 * Long Hurdles: single event, everything native, no bridging.
 */
function buildRequestLongHurdles(tabKey, taggedTarget, inputRows) {
  const tabDef = TABS[tabKey];
  const targetEntry = findEntry(tabKey, taggedTarget);
  if (!targetEntry || !targetEntry.target) return { error: 'Pick a valid target.' };
  const { key: targetKey } = untag(taggedTarget);

  const nativeInput = {};
  for (const row of inputRows) {
    const { key: inKey } = untag(row.taggedValue);
    nativeInput[inKey] = row.value;
  }
  if (Object.keys(nativeInput).length === 0) return { error: 'Add at least one input.' };
  if (targetKey in nativeInput) return { error: 'The target cannot also be one of the inputs.' };

  return {
    endpoint: 'event',
    url: `${API_BASE}/predict_event/`,
    payload: { event: tabDef.csvEvent, input: nativeInput, target_column: targetKey },
    targetLabel: targetEntry.label, targetKey,
  };
}

function buildRequest(tabKey, taggedTarget, inputRows) {
  if (tabKey === '100-200-400') return buildRequestSprintFourHundred(taggedTarget, inputRows);
  if (tabKey === 'short_hurdles_m' || tabKey === 'short_hurdles_w') return buildRequestShortHurdles(tabKey, taggedTarget, inputRows);
  return buildRequestLongHurdles(tabKey, taggedTarget, inputRows);
}

if (typeof module !== 'undefined') {
  Object.assign(module.exports, { untag, findEntry, buildRequest });
}

// ---------------------------------------------------------------------------
// DOM wiring
// ---------------------------------------------------------------------------
if (typeof document !== 'undefined') {

const toggleTextButton = document.getElementById('toggleTextButton');
const extraTextDiv = document.getElementById('extraText');
if (toggleTextButton && extraTextDiv) {
  toggleTextButton.addEventListener('click', function () {
    extraTextDiv.style.display = extraTextDiv.style.display === 'none' ? 'block' : 'none';
    this.style.display = 'none';
  });
  const closeBtn = document.getElementById('closeHelpButton');
  if (closeBtn) closeBtn.addEventListener('click', function () {
    extraTextDiv.style.display = 'none';
    toggleTextButton.style.display = 'block';
  });
}

let activeTab = '100-200-400';
let rowCount = 0;

function activeModeGroup() {
  return MODE_GROUPS.find(g => Object.values(g.tabs).includes(activeTab)) || MODE_GROUPS[0];
}

function renderTabs() {
  const modeNav = document.getElementById('modeNav');
  const subNav = document.getElementById('subNav');
  modeNav.innerHTML = '';
  subNav.innerHTML = '';
  const currentGroup = activeModeGroup();

  MODE_GROUPS.forEach(group => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mode-btn' + (group.key === currentGroup.key ? ' active' : '');
    btn.textContent = group.label;
    btn.addEventListener('click', () => { activeTab = Object.values(group.tabs)[0]; onTabChanged(); });
    modeNav.appendChild(btn);
  });

  const subEntries = Object.entries(currentGroup.tabs);
  if (subEntries.length > 1) {
    subNav.style.display = 'flex';
    subEntries.forEach(([subLabel, tabKey]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sub-btn' + (tabKey === activeTab ? ' active' : '');
      btn.textContent = subLabel;
      btn.addEventListener('click', () => { activeTab = tabKey; onTabChanged(); });
      subNav.appendChild(btn);
    });
  } else {
    subNav.style.display = 'none';
  }
}

// Fill a <select> with entries, grouped in <optgroup>s when the tab defines groups
function fillEntrySelect(select, entries) {
  select.innerHTML = '';
  let og = null, cur = null;
  entries.forEach(e => {
    const opt = document.createElement('option');
    opt.value = e.value;
    opt.textContent = e.label;
    if (e.bold) opt.style.fontWeight = '700';
    if (e.group && typeof SPRINT_GROUPS !== 'undefined') {
      if (e.group !== cur) { og = document.createElement('optgroup'); og.label = SPRINT_GROUPS[e.group]; select.appendChild(og); cur = e.group; }
      og.appendChild(opt);
    } else select.appendChild(opt);
  });
}

function buildTargetSelect() {
  const select = document.getElementById('targetColumn');
  fillEntrySelect(select, TABS[activeTab].entries.filter(e => e.target));
  select.value = TABS[activeTab].defaultTarget;
  updateTargetTimingState();
}

function updateTargetTimingState() {
  const targetTimingEl = document.getElementById('targetTiming');
  if (!targetTimingEl) return;
  const { key } = untag(document.getElementById('targetColumn').value);
  const isInterval = key.includes('-');
  targetTimingEl.disabled = isInterval;
  targetTimingEl.style.backgroundColor = isInterval ? 'lightgray' : '';
}

function buildInputSelect(select) {
  // Everything is a valid input candidate -- 60mH/110mH/400mH included,
  // so e.g. "input=60mH, target=Hurdle 3" works just like the reverse.
  fillEntrySelect(select, TABS[activeTab].entries);
}

function onTabChanged() {
  renderTabs();
  document.getElementById('columnInputs').innerHTML = '';
  rowCount = 0;
  buildTargetSelect();
  addColumnInput();
  document.getElementById('result').style.display = 'none';
  document.getElementById('error').style.display = 'none';
}

function addColumnInput() {
  const container = document.getElementById('columnInputs');
  const div = document.createElement('div');
  div.classList.add('column-input');

  const select = document.createElement('select');
  buildInputSelect(select);
  div.appendChild(select);

  const input = document.createElement('input');
  input.setAttribute('type', 'number');
  input.setAttribute('placeholder', 'Time');
  input.setAttribute('step', 'any');
  input.required = true;
  div.appendChild(input);

  const sliderDiv = document.createElement('div');
  sliderDiv.classList.add('slider-container');
  const timingSelect = document.createElement('select');
  timingSelect.id = `timingSelect${rowCount}`;
  timingSelect.innerHTML = `
    <option value="" disabled selected>Timing</option>
    <option value="hand">Hand timing</option>
    <option value="electronic_no_rt">Electronic timing (no RT)</option>
    <option value="electronic_with_rt">Competition Timing</option>
  `;
  sliderDiv.appendChild(timingSelect);
  div.appendChild(sliderDiv);

  const deleteButton = document.createElement('button');
  deleteButton.textContent = 'Clean';
  deleteButton.type = 'button';
  deleteButton.onclick = () => div.remove();
  div.appendChild(deleteButton);

  container.appendChild(div);
  rowCount++;

  select.addEventListener('change', function () {
    const { key } = untag(select.value);
    const isInterval = key.includes('-');
    timingSelect.disabled = isInterval;
    timingSelect.style.backgroundColor = isInterval ? 'lightgray' : '';
  });
}


document.getElementById('predictionForm').addEventListener('submit', async function (event) {
  event.preventDefault();
  document.getElementById('result').style.display = 'none';
  document.getElementById('error').style.display = 'none';

  const inputRows = [];
  let validTiming = true;
  document.querySelectorAll('.column-input').forEach(row => {
    const select = row.querySelector('select');
    let value = parseFloat(row.querySelector('input').value);
    const timingSelect = row.querySelector('select[id^="timingSelect"]');
    const timingValue = timingSelect.value;
    if (!timingSelect.disabled && !timingValue) {
      validTiming = false;
      timingSelect.style.border = '2px solid red';
    } else {
      timingSelect.style.border = '';
    }
    if (timingValue === 'hand') value += 0.45;
    else if (timingValue === 'electronic_no_rt') value += 0.2;
    inputRows.push({ taggedValue: select.value, value });
  });
  if (!validTiming) return;

  const taggedTarget = document.getElementById('targetColumn').value;
  const req = buildRequest(activeTab, taggedTarget, inputRows);

  if (req.error) {
    document.getElementById('errorMessage').textContent = req.error;
    document.getElementById('error').style.display = 'block';
    return;
  }

  try {
    const response = await fetch(req.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.payload),
    });
    const data = await response.json();
    if (!response.ok) {
      document.getElementById('errorMessage').textContent = data.detail;
      document.getElementById('error').style.display = 'block';
      return;
    }

    let pred = data.prediction;
    const mae = data.mean_absolute_error;
    const targetTimingEl = document.getElementById('targetTiming');
    if (targetTimingEl && !targetTimingEl.disabled) {
      const targetTiming = targetTimingEl.value;
      // Same adjustments used for inputs, applied to the OUTPUT: the model's
      // raw prediction is on competition-timing terms (0 offset), so showing
      // it "as hand timing" or "as electronic no-RT" means adding the same
      // offset the other direction would have subtracted.
      if (targetTiming === 'hand') pred += 0.45;
      else if (targetTiming === 'electronic_no_rt') pred += 0.2;
    }
    document.getElementById('resultTime').textContent = `${pred.toFixed(2)}s`;
    document.getElementById('resultLabel').textContent = req.targetLabel;
    document.getElementById('resultMae').textContent = `± ${mae.toFixed(2)}s (MAE)`;
    const warningEl = document.getElementById('resultWarning');
    if (warningEl) {
      warningEl.textContent = data.warning || '';
      warningEl.style.display = data.warning ? 'block' : 'none';
      warningEl.classList.toggle('severe', data.warning_level === 'severe');
    }
    document.getElementById('result').style.display = 'block';
  } catch (err) {
    document.getElementById('errorMessage').textContent = `Server error: ${err.message}`;
    document.getElementById('error').style.display = 'block';
  }
});

document.getElementById('addInputBtn').addEventListener('click', addColumnInput);
document.getElementById('targetColumn').addEventListener('change', updateTargetTimingState);

renderTabs();
buildTargetSelect();
addColumnInput();

const englishFlag = document.getElementById('englishFlag');
const spanishFlag = document.getElementById('spanishFlag');
if (englishFlag && spanishFlag && extraTextDiv) {
  const title = extraTextDiv.querySelector('h3');
  const descriptionText = extraTextDiv.querySelectorAll('p');
  const listItems = extraTextDiv.querySelectorAll('ul li p');
  const translations = {
    en: {
      title: "How to use the Sprint Calculator",
      description: ["Welcome to Sprint Calculator. Please follow the instructions below:",
        "Input: enter the time in seconds for the selected distance/split.",
        "Target: select the distance you'd like to predict.", "Timing Menu:"],
      list: ["Hand Timing: Adds 0.45 seconds to the entered value.",
        "Electronic Timing (No Reaction Time): Adds 0.2 seconds. Ideal for tools like Freelap or video software.",
        "Electronic Timing (With Reaction Time): Competition timing."]
    },
    es: {
      title: "Cómo usar Sprint Calculator",
      description: ["Bienvenido a Sprint Calculator. Sigue las instrucciones:",
        "Input: introduce el tiempo en segundos.", "Target: selecciona la distancia a predecir.", "Timing Menu:"],
      list: ["Hand Timing: Añade 0.45 segundos.", "Electronic Timing (No RT): Añade 0.2 segundos.",
        "Electronic Timing (With RT): Tiempo de competición."]
    }
  };
  function changeLanguage(language) {
    title.textContent = translations[language].title;
    descriptionText.forEach((p, i) => { p.textContent = translations[language].description[i]; });
    listItems.forEach((li, i) => { li.textContent = translations[language].list[i]; });
  }
  englishFlag.addEventListener('click', () => changeLanguage('en'));
  spanishFlag.addEventListener('click', () => changeLanguage('es'));
}

} // end DOM-only block
