const RACES = [
  { key: "100m", label: "100m" },
  { key: "200m", label: "200m" },
  { key: "400m", label: "400m" },
  { key: "60h_m", label: "60m Hurdles — Men's" },
  { key: "110h_m", label: "110m Hurdles — Men's" },
  { key: "60h_w", label: "60m Hurdles — Women's" },
  { key: "100h_w", label: "100m Hurdles — Women's" },
  { key: "400h_m", label: "400m Hurdles — Men's" },
  { key: "400h_w", label: "400m Hurdles — Women's" },
];

let sourcesData = null;

function ordinal(n) {
  const rounded = Math.round(n);
  const mod100 = rounded % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${rounded}th`;
  switch (rounded % 10) {
    case 1: return `${rounded}st`;
    case 2: return `${rounded}nd`;
    case 3: return `${rounded}rd`;
    default: return `${rounded}th`;
  }
}

async function loadSources() {
  try {
    const res = await fetch(`${API_BASE}/percentile_sources/`);
    if (!res.ok) throw new Error(`Server responded with ${res.status}`);
    sourcesData = await res.json();
    buildRaceSelect();
    buildColumnSelect();
  } catch (err) {
    document.getElementById('errorMessage').textContent =
      `Couldn't load the list of races/splits from the server: ${err.message}. Check that the backend is running and reachable.`;
    document.getElementById('error').style.display = 'block';
  }
}

function buildRaceSelect() {
  const select = document.getElementById('raceSelect');
  select.innerHTML = '';
  RACES.forEach(r => {
    const opt = document.createElement('option');
    opt.value = r.key;
    opt.textContent = r.label;
    select.appendChild(opt);
  });
  select.addEventListener('change', buildColumnSelect);
}

function buildColumnSelect() {
  const raceKey = document.getElementById('raceSelect').value;
  const columnSelect = document.getElementById('columnSelect');
  columnSelect.innerHTML = '';
  if (!sourcesData || !sourcesData[raceKey]) return;
  // Trust the backend's label as-is: it already handles Run-In exclusion,
  // H5-200m/200m-H6 exclusion, "*"-stripping, disambiguation, race-name
  // substitution for "Official Time", and ordering (race name first).
  sourcesData[raceKey].columns.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.column;
    opt.textContent = c.label;
    columnSelect.appendChild(opt);
  });
}

function renderResult(data) {
  document.getElementById('resultPct').textContent = ordinal(data.percentile);
  document.getElementById('resultText').textContent = `You are in the ${ordinal(data.percentile)} percentile of speed.`;
  document.getElementById('resultBar').style.width = `${data.percentile}%`;
  document.getElementById('result').style.display = 'block';
}

document.getElementById('percentileForm').addEventListener('submit', async function (event) {
  event.preventDefault();
  document.getElementById('error').style.display = 'none';

  const source = document.getElementById('raceSelect').value;
  const column = document.getElementById('columnSelect').value;
  const value = parseFloat(document.getElementById('valueInput').value);

  try {
    const response = await fetch(`${API_BASE}/percentile/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source, column, value }),
    });
    const data = await response.json();
    if (!response.ok) {
      document.getElementById('errorMessage').textContent = data.detail;
      document.getElementById('error').style.display = 'block';
      document.getElementById('result').style.display = 'none';
      return;
    }
    renderResult(data); // replaces the single result box, never stacks
  } catch (err) {
    document.getElementById('errorMessage').textContent = `Server error: ${err.message}`;
    document.getElementById('error').style.display = 'block';
  }
});

loadSources();
