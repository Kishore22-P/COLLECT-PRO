const chartInstances = new Map();

export function destroyChart(canvasId) {
  const existing = chartInstances.get(canvasId);
  if (existing) {
    existing.destroy();
    chartInstances.delete(canvasId);
  }
}

export function destroyAllCharts() {
  for (const chart of chartInstances.values()) {
    chart.destroy();
  }
  chartInstances.clear();
}

function getChartLib() {
  return window.Chart || null;
}

const inrTickFormatter = (val) => {
  if (val >= 100000) return `₹${(val / 100000).toFixed(1)}L`;
  if (val >= 1000) return `₹${(val / 1000).toFixed(0)}k`;
  return `₹${val}`;
};

export function renderDailyCollectionChart(canvasId, series) {
  const ChartLib = getChartLib();
  const canvas = document.getElementById(canvasId);
  if (!ChartLib || !canvas) return;
  destroyChart(canvasId);

  const chart = new ChartLib(canvas, {
    type: 'bar',
    data: {
      labels: series.map((d) => d.label),
      datasets: [
        {
          label: 'Collected (₹)',
          data: series.map((d) => d.collected),
          backgroundColor: 'rgba(14, 159, 76, 0.85)',
          borderRadius: 6,
          maxBarThickness: 28
        },
        {
          label: 'Money Given (₹)',
          data: series.map((d) => d.given),
          backgroundColor: 'rgba(21, 94, 239, 0.72)',
          borderRadius: 6,
          maxBarThickness: 28
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8 } },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ₹${Number(ctx.parsed.y || 0).toLocaleString('en-IN')}`
          }
        }
      },
      scales: {
        x: { grid: { display: false } },
        y: {
          beginAtZero: true,
          ticks: { callback: inrTickFormatter },
          grid: { color: '#E2E8F0' }
        }
      }
    }
  });

  chartInstances.set(canvasId, chart);
}

export function renderMonthlyTrendChart(canvasId, series, includeExpenses = true) {
  const ChartLib = getChartLib();
  const canvas = document.getElementById(canvasId);
  if (!ChartLib || !canvas) return;
  destroyChart(canvasId);

  const datasets = [
    {
      label: 'Collections (₹)',
      data: series.map((m) => m.collected),
      backgroundColor: 'rgba(14, 159, 76, 0.85)',
      borderColor: '#0E9F4C',
      borderRadius: 6,
      maxBarThickness: 26
    },
    {
      label: 'Money Given (₹)',
      data: series.map((m) => m.given),
      backgroundColor: 'rgba(21, 94, 239, 0.75)',
      borderColor: '#155EEF',
      borderRadius: 6,
      maxBarThickness: 26
    }
  ];

  if (includeExpenses) {
    datasets.push({
      label: 'Expenses (₹)',
      data: series.map((m) => m.expenses),
      backgroundColor: 'rgba(245, 158, 11, 0.82)',
      borderColor: '#F59E0B',
      borderRadius: 6,
      maxBarThickness: 26
    });
  }

  const chart = new ChartLib(canvas, {
    type: 'bar',
    data: {
      labels: series.map((m) => m.label),
      datasets
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8 } },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ₹${Number(ctx.parsed.y || 0).toLocaleString('en-IN')}`
          }
        }
      },
      scales: {
        x: { grid: { display: false } },
        y: {
          beginAtZero: true,
          ticks: { callback: inrTickFormatter },
          grid: { color: '#E2E8F0' }
        }
      }
    }
  });

  chartInstances.set(canvasId, chart);
}

export function renderDoughnutChart(canvasId, items, labelKey = 'mode', valueKey = 'total') {
  const ChartLib = getChartLib();
  const canvas = document.getElementById(canvasId);
  if (!ChartLib || !canvas) return;
  destroyChart(canvasId);

  const palette = ['#155EEF', '#0E9F4C', '#F59E0B', '#0B1F4B', '#EA580C', '#06B6D4', '#64748B'];

  const chart = new ChartLib(canvas, {
    type: 'doughnut',
    data: {
      labels: items.map((i) => i[labelKey]),
      datasets: [
        {
          data: items.map((i) => i[valueKey]),
          backgroundColor: items.map((_, idx) => palette[idx % palette.length]),
          borderWidth: 2,
          borderColor: '#FFFFFF'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '64%',
      plugins: {
        legend: { position: 'bottom', labels: { usePointStyle: true, padding: 14 } },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.label}: ₹${Number(ctx.parsed || 0).toLocaleString('en-IN')}`
          }
        }
      }
    }
  });

  chartInstances.set(canvasId, chart);
}
