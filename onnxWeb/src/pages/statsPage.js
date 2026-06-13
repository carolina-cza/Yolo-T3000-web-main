import Chart from 'chart.js/auto';
import { loadStatistics } from '../services/statsService.js';

let mounted = false;
let elements = null;

let trendChart = null;
let classChart = null;

let currentDays = 7;
let currentGrouping = 'day'; // 'day' | 'week'

function getMarkup() {
  return `
    <section class="section-head">
      <h2>Statistik</h2>
      <p>Gespeicherte Erkennungen nach Zeitraum und Klasse.</p>
    </section>

    <div class="stats-toolbar">
      <div class="stats-toolbar-group">
        <span class="stats-label">Zeitraum</span>
        <div class="stats-toggle-group">
          <button class="secondary-btn stats-range-btn active" data-days="7">Letzte 7 Tage</button>
          <button class="secondary-btn stats-range-btn" data-days="30">Letzte 30 Tage</button>
        </div>
      </div>

      <div class="stats-toolbar-group">
        <span class="stats-label">Darstellung</span>
        <div class="stats-toggle-group">
          <button class="secondary-btn stats-group-btn active" data-grouping="day">Tageswerte</button>
          <button class="secondary-btn stats-group-btn" data-grouping="week">Wochenwerte</button>
        </div>
      </div>

      <div class="stats-toolbar-group">
        <button id="refreshStatsBtn" class="primary-btn">Statistik laden</button>
      </div>
    </div>

    <div class="results-grid">
      <article class="panel">
        <div class="panel-head">
          <h3>Verlauf</h3>
        </div>

        <div id="trendStatsCards" class="summary-cards">
          <div class="summary-card empty-card">
            <span>Noch keine Statistik geladen.</span>
          </div>
        </div>

        <div class="chart-wrapper">
          <canvas id="trendChart"></canvas>
        </div>

        <h4 class="stats-subtitle">Rohdaten</h4>
        <pre id="dailyStatsRaw">Noch keine Statistik geladen.</pre>
      </article>

      <article class="panel">
        <div class="panel-head">
          <h3>Klassenverteilung</h3>
        </div>

        <div id="classStatsCards" class="summary-cards">
          <div class="summary-card empty-card">
            <span>Noch keine Statistik geladen.</span>
          </div>
        </div>

        <div class="chart-wrapper">
          <canvas id="classChart"></canvas>
        </div>

        <h4 class="stats-subtitle">Rohdaten</h4>
        <pre id="classStatsRaw">Noch keine Statistik geladen.</pre>
      </article>
    </div>
  `;
}

function getWeekKey(dateString) {
  const date = new Date(dateString);
  const firstDayOfYear = new Date(date.getFullYear(), 0, 1);
  const pastDays = Math.floor((date - firstDayOfYear) / 86400000);
  const week = Math.ceil((pastDays + firstDayOfYear.getDay() + 1) / 7);
  return `${date.getFullYear()}-KW${String(week).padStart(2, '0')}`;
}

function groupRows(rows, grouping) {
  if (grouping === 'day') {
    return rows.map((row) => ({
      label: row.day,
      total: Number(row.total),
    }));
  }

  const byWeek = rows.reduce((acc, row) => {
    const weekKey = getWeekKey(row.day);
    acc[weekKey] = (acc[weekKey] || 0) + Number(row.total);
    return acc;
  }, {});

  return Object.entries(byWeek).map(([label, total]) => ({
    label,
    total,
  }));
}

function renderTrendCards(groupedRows, grouping) {
  if (!elements) return;

  if (!groupedRows.length) {
    elements.trendStatsCards.innerHTML = `
      <div class="summary-card empty-card">
        <span>Keine ${grouping === 'day' ? 'Tagesdaten' : 'Wochenwerte'} gefunden.</span>
      </div>
    `;
    return;
  }

  elements.trendStatsCards.innerHTML = groupedRows
    .map((row) => `
      <div class="summary-card">
        <span>${row.label}</span>
        <strong>${row.total}</strong>
        <span>${grouping === 'day' ? 'Objekte / Tag' : 'Objekte / Woche'}</span>
      </div>
    `)
    .join('');
}

function renderClassCards(rows) {
  if (!elements) return;

  if (!rows.length) {
    elements.classStatsCards.innerHTML = `
      <div class="summary-card empty-card">
        <span>Keine Klassendaten gefunden.</span>
      </div>
    `;
    return;
  }

  elements.classStatsCards.innerHTML = rows
    .map((row) => `
      <div class="summary-card">
        <span>${row.class_name}</span>
        <strong>${row.total}</strong>
        <span>gespeichert</span>
      </div>
    `)
    .join('');
}

function destroyCharts() {
  if (trendChart) {
    trendChart.destroy();
    trendChart = null;
  }

  if (classChart) {
    classChart.destroy();
    classChart = null;
  }
}

function renderTrendChart(groupedRows, grouping) {
  if (!elements?.trendChartCanvas) return;

  if (trendChart) {
    trendChart.destroy();
  }

  trendChart = new Chart(elements.trendChartCanvas, {
    type: 'line',
    data: {
      labels: groupedRows.map((row) => row.label),
      datasets: [
        {
          label: grouping === 'day' ? 'Erkennungen pro Tag' : 'Erkennungen pro Woche',
          data: groupedRows.map((row) => row.total),
          tension: 0.3,
          fill: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
    },
  });
}

function renderClassChart(rows) {
  if (!elements?.classChartCanvas) return;

  if (classChart) {
    classChart.destroy();
  }

  classChart = new Chart(elements.classChartCanvas, {
    type: 'bar',
    data: {
      labels: rows.map((row) => row.class_name),
      datasets: [
        {
          label: 'Gespeicherte Objekte',
          data: rows.map((row) => Number(row.total)),
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
    },
  });
}

function updateActiveButtons() {
  document.querySelectorAll('.stats-range-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.days) === currentDays);
  });

  document.querySelectorAll('.stats-group-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.grouping === currentGrouping);
  });
}

export function mountStatsPage() {
  if (mounted) return;

  const root = document.getElementById('page-stats');
  if (!root) return;

  root.innerHTML = getMarkup();

  elements = {
    root,
    refreshBtn: document.getElementById('refreshStatsBtn'),
    trendStatsCards: document.getElementById('trendStatsCards'),
    classStatsCards: document.getElementById('classStatsCards'),
    dailyStatsRaw: document.getElementById('dailyStatsRaw'),
    classStatsRaw: document.getElementById('classStatsRaw'),
    trendChartCanvas: document.getElementById('trendChart'),
    classChartCanvas: document.getElementById('classChart'),
  };

  elements.refreshBtn?.addEventListener('click', async () => {
    await refreshStatsPage();
  });

  document.querySelectorAll('.stats-range-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      currentDays = Number(btn.dataset.days);
      updateActiveButtons();
      await refreshStatsPage();
    });
  });

  document.querySelectorAll('.stats-group-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      currentGrouping = btn.dataset.grouping;
      updateActiveButtons();
      await refreshStatsPage();
    });
  });

  mounted = true;
  updateActiveButtons();
  refreshStatsPage().catch(console.error);
}

export async function refreshStatsPage(setStatus = null) {
  try {
    if (setStatus) {
      setStatus('Lade Statistik ...');
    }

    const stats = await loadStatistics(currentDays);

    const groupedTrendRows = groupRows(stats.daily, currentGrouping);

    renderTrendCards(groupedTrendRows, currentGrouping);
    renderClassCards(stats.classes);

    renderTrendChart(groupedTrendRows, currentGrouping);
    renderClassChart(stats.classes);

    if (elements?.dailyStatsRaw) {
      elements.dailyStatsRaw.textContent = JSON.stringify(groupedTrendRows, null, 2);
    }

    if (elements?.classStatsRaw) {
      elements.classStatsRaw.textContent = JSON.stringify(stats.classes, null, 2);
    }

    if (setStatus) {
      setStatus(`Statistik geladen (${stats.dateFrom} bis ${stats.dateTo}).`);
    }
  } catch (error) {
    destroyCharts();

    if (setStatus) {
      setStatus(`Statistik-Fehler: ${error.message}`);
    }

    if (elements?.trendStatsCards) {
      elements.trendStatsCards.innerHTML = `
        <div class="summary-card empty-card">
          <span>Fehler beim Laden der Statistik.</span>
        </div>
      `;
    }

    if (elements?.classStatsCards) {
      elements.classStatsCards.innerHTML = `
        <div class="summary-card empty-card">
          <span>Fehler beim Laden der Statistik.</span>
        </div>
      `;
    }

    if (elements?.dailyStatsRaw) {
      elements.dailyStatsRaw.textContent = error.message;
    }

    if (elements?.classStatsRaw) {
      elements.classStatsRaw.textContent = error.message;
    }

    console.error(error);
  }
}