/*
 * app.js - User interface logic of the Cost Manager application.
 * Uses the db.js library (global "db") for all data handling.
 */
(function () {
  'use strict';

  // Default address of the exchange rates JSON (a static file on our server)
  const DEFAULT_RATES_URL = 'rates.json';

  // Local storage key for the user settings
  const SETTINGS_KEY = 'costmanager:settings';

  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  // Colors used by the charts
  const CHART_COLORS = [
    '#4f46e5', '#06b6d4', '#10b981', '#f59e0b',
    '#ef4444', '#8b5cf6', '#ec4899', '#64748b'
  ];

  const CURRENCIES = db.getSupportedCurrencies();
  const costsDb = db.openCostsDB('costsdb', 1);

  let pieChart = null;
  let barChart = null;

  // Shortcut for getting an element by its id
  function byId(id) {
    return document.getElementById(id);
  }

  // Shows a status message with an optional "success" or "error" style
  function showMessage(elementId, text, type) {
    const element = byId(elementId);
    element.textContent = text;
    element.className = 'message' + (type ? ' ' + type : '');
  }

  // Formats a number with two decimals and a currency code
  function formatMoney(sum, currency) {
    return sum.toFixed(2) + ' ' + currency;
  }

  // Reads the user settings from local storage
  function loadSettings() {
    try {
      const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY));
      return stored && typeof stored.ratesUrl === 'string' ? stored : {};
    } catch (error) {
      return {};
    }
  }

  // Saves the user settings to local storage
  function saveSettings(settings) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }

  // Fills a select element with a list of options
  function fillSelect(selectId, options, selectedValue) {
    const select = byId(selectId);
    select.innerHTML = '';
    options.forEach(function (option) {
      const element = document.createElement('option');
      element.value = option.value;
      element.textContent = option.label;
      select.appendChild(element);
    });
    select.value = String(selectedValue);
  }

  // Fills all the selects of the page (currencies, months and years)
  function initSelects() {
    const now = new Date();
    const currencyOptions = CURRENCIES.map(function (currency) {
      return { value: currency, label: currency };
    });
    const monthOptions = MONTH_NAMES.map(function (name, index) {
      return { value: index + 1, label: name };
    });
    const yearOptions = [];
    for (let year = now.getFullYear() - 5; year <= now.getFullYear() + 1; year++) {
      yearOptions.push({ value: year, label: String(year) });
    }

    fillSelect('add-currency', currencyOptions, 'USD');
    ['report', 'chart'].forEach(function (prefix) {
      fillSelect(prefix + '-currency', currencyOptions, 'USD');
      fillSelect(prefix + '-month', monthOptions, now.getMonth() + 1);
      fillSelect(prefix + '-year', yearOptions, now.getFullYear());
    });
  }

  // Switches between the tabs of the application
  function showTab(tabName) {
    document.querySelectorAll('.tab').forEach(function (tab) {
      tab.classList.toggle('active', tab.dataset.tab === tabName);
    });
    document.querySelectorAll('.panel').forEach(function (panel) {
      panel.classList.toggle('active', panel.id === tabName);
    });
    if (tabName === 'report') {
      renderReport();
    } else if (tabName === 'charts') {
      renderCharts();
    } else if (tabName === 'settings') {
      renderRatesTable();
    }
  }

  // Updates the list of category suggestions from the existing cost items
  function refreshCategorySuggestions() {
    const categories = {};
    const now = new Date();
    for (let month = 1; month <= 12; month++) {
      Object.keys(
        costsDb.getCategoryTotals('USD', now.getFullYear(), month)
      ).forEach(function (category) {
        categories[category] = true;
      });
    }
    const list = byId('category-list');
    list.innerHTML = '';
    Object.keys(categories).forEach(function (category) {
      const option = document.createElement('option');
      option.value = category;
      list.appendChild(option);
    });
  }

  // Handles the submit of the "add cost" form
  function handleAddCost(event) {
    event.preventDefault();
    const sum = parseFloat(byId('add-sum').value);
    const currency = byId('add-currency').value;
    const category = byId('add-category').value.trim();
    const description = byId('add-description').value.trim();

    if (!isFinite(sum) || sum <= 0) {
      showMessage('add-message', 'Please enter a sum greater than 0.', 'error');
      return;
    }
    if (category === '' || description === '') {
      showMessage(
        'add-message', 'Please fill in the category and the description.', 'error'
      );
      return;
    }

    try {
      costsDb.addCost({
        sum: sum,
        currency: currency,
        category: category,
        description: description
      });
      byId('add-form').reset();
      byId('add-currency').value = currency;
      showMessage('add-message', 'The cost item was added.', 'success');
      refreshCategorySuggestions();
    } catch (error) {
      showMessage('add-message', error.message, 'error');
    }
  }

  // Creates a table cell with the given text
  function createCell(text, tagName) {
    const cell = document.createElement(tagName || 'td');
    cell.textContent = text;
    return cell;
  }

  // Adds a leading zero to numbers smaller than 10
  function pad(number) {
    return number < 10 ? '0' + number : String(number);
  }

  // Returns the year and the month that come right before a given month
  function getPreviousMonth(year, month) {
    return month === 1
      ? { year: year - 1, month: 12 }
      : { year: year, month: month - 1 };
  }

  // Creates one summary card of the report
  function createSummaryCard(label, value, note, noteClass) {
    const card = document.createElement('div');
    card.className = 'summary-card';
    const labelElement = document.createElement('div');
    labelElement.className = 'summary-label';
    labelElement.textContent = label;
    const valueElement = document.createElement('div');
    valueElement.className = 'summary-value';
    valueElement.textContent = value;
    const noteElement = document.createElement('div');
    noteElement.className = 'summary-note' + (noteClass ? ' ' + noteClass : '');
    noteElement.textContent = note;
    card.appendChild(labelElement);
    card.appendChild(valueElement);
    card.appendChild(noteElement);
    return card;
  }

  // Builds the summary cards: total, items, top category, change vs last month
  function buildSummary(report, currency, year, month) {
    const totals = costsDb.getCategoryTotals(currency, year, month);
    let topCategory = '-';
    let topSum = 0;
    Object.keys(totals).forEach(function (category) {
      if (totals[category] > topSum) {
        topSum = totals[category];
        topCategory = category;
      }
    });

    const previous = getPreviousMonth(year, month);
    const previousTotal =
      costsDb.getReport(currency, previous.year, previous.month).total.sum;
    let changeValue = '-';
    let changeNote = 'No costs last month';
    let changeClass = '';
    if (previousTotal > 0) {
      const change = ((report.total.sum - previousTotal) / previousTotal) * 100;
      changeValue = (change > 0 ? '+' : '') + change.toFixed(1) + '%';
      changeNote = 'Compared to ' + MONTH_NAMES[previous.month - 1];
      changeClass = change > 0 ? 'up' : 'down';
    }

    const grid = document.createElement('div');
    grid.className = 'summary-grid';
    grid.appendChild(createSummaryCard(
      'Total', formatMoney(report.total.sum, currency), 'All cost items'
    ));
    grid.appendChild(createSummaryCard(
      'Items', String(report.costs.length), 'In this month'
    ));
    grid.appendChild(createSummaryCard(
      'Top category', topCategory,
      topSum > 0 ? formatMoney(topSum, currency) : ''
    ));
    grid.appendChild(createSummaryCard(
      'Vs last month', changeValue, changeNote, changeClass
    ));
    return grid;
  }

  // Wraps a value in double quotes so it is safe inside a CSV file
  function escapeCsv(value) {
    let text = String(value);
    // Prevent spreadsheet programs from running text as a formula
    if (/^[=+\-@]/.test(text)) {
      text = "'" + text;
    }
    return '"' + text.replace(/"/g, '""') + '"';
  }

  // Downloads the cost items of the report as a CSV file
  function exportCsv(items, currency, year, month) {
    const lines = [[
      'Date', 'Category', 'Description', 'Sum', 'Currency', 'Sum in ' + currency
    ].map(escapeCsv).join(',')];
    items.forEach(function (item) {
      const converted = db.convertAmount(item.sum, item.currency, currency);
      lines.push([
        year + '-' + pad(month) + '-' + pad(item.date.day),
        item.category,
        item.description,
        item.sum.toFixed(2),
        item.currency,
        converted.toFixed(2)
      ].map(escapeCsv).join(','));
    });

    // The BOM at the start helps spreadsheet programs read non-English text
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;'
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'costs-' + year + '-' + pad(month) + '.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  }

  // Builds the table of the cost items of the report
  function buildReportTable(report, items, currency) {
    const table = document.createElement('table');
    table.className = 'data-table';
    const head = table.createTHead().insertRow();
    ['Day', 'Category', 'Description', 'Sum', 'In ' + currency, '']
      .forEach(function (label) {
        head.appendChild(createCell(label, 'th'));
      });

    const body = table.createTBody();
    items.forEach(function (item) {
      const row = body.insertRow();
      row.appendChild(createCell(item.date.day));
      const categoryCell = row.insertCell();
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = item.category;
      categoryCell.appendChild(tag);
      row.appendChild(createCell(item.description));
      row.appendChild(createCell(formatMoney(item.sum, item.currency)));
      row.appendChild(createCell(formatMoney(
        db.convertAmount(item.sum, item.currency, currency), currency
      )));
      const actionCell = row.insertCell();
      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'delete-button';
      deleteButton.dataset.id = item.id;
      deleteButton.textContent = 'Delete';
      actionCell.appendChild(deleteButton);
    });

    const footRow = table.createTFoot().insertRow();
    footRow.appendChild(createCell('Total'));
    footRow.appendChild(createCell(''));
    footRow.appendChild(createCell(''));
    footRow.appendChild(createCell(''));
    footRow.appendChild(
      createCell(formatMoney(report.total.sum, report.total.currency))
    );
    footRow.appendChild(createCell(''));
    return table;
  }

  // Builds the monthly report and shows it
  function renderReport() {
    const year = parseInt(byId('report-year').value, 10);
    const month = parseInt(byId('report-month').value, 10);
    const currency = byId('report-currency').value;
    const report = costsDb.getReport(currency, year, month);
    const items = costsDb.getDetailedCosts(year, month);
    const output = byId('report-output');
    output.innerHTML = '';

    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'There are no cost items for ' +
        MONTH_NAMES[month - 1] + ' ' + year + '.';
      output.appendChild(empty);
      return;
    }

    output.appendChild(buildSummary(report, currency, year, month));

    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar';
    const title = document.createElement('h3');
    title.textContent = 'Report for ' + MONTH_NAMES[month - 1] + ' ' + year;
    const exportButton = document.createElement('button');
    exportButton.type = 'button';
    exportButton.textContent = 'Export CSV';
    exportButton.addEventListener('click', function () {
      exportCsv(items, currency, year, month);
    });
    toolbar.appendChild(title);
    toolbar.appendChild(exportButton);
    output.appendChild(toolbar);

    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    wrap.appendChild(buildReportTable(report, items, currency));
    output.appendChild(wrap);
  }

  // Deletes a cost item after the user confirms it
  function handleReportClick(event) {
    const button = event.target.closest('button[data-id]');
    if (!button) {
      return;
    }
    if (window.confirm('Delete this cost item?')) {
      costsDb.deleteCost(button.dataset.id);
      renderReport();
      refreshCategorySuggestions();
    }
  }

  // Draws the pie chart (costs by category) and the bar chart (12 months)
  function renderCharts() {
    const year = parseInt(byId('chart-year').value, 10);
    const month = parseInt(byId('chart-month').value, 10);
    const currency = byId('chart-currency').value;

    if (typeof Chart === 'undefined') {
      byId('pie-empty').textContent = 'The charts library could not be loaded.';
      return;
    }

    // Pie chart
    const categoryTotals = costsDb.getCategoryTotals(currency, year, month);
    const categories = Object.keys(categoryTotals);
    byId('pie-title').textContent =
      'Costs by Category - ' + MONTH_NAMES[month - 1] + ' ' + year;
    if (pieChart) {
      pieChart.destroy();
      pieChart = null;
    }
    byId('pie-empty').textContent =
      categories.length === 0 ? 'There are no cost items for this month.' : '';
    if (categories.length > 0) {
      pieChart = new Chart(byId('pie-chart'), {
        type: 'pie',
        data: {
          labels: categories,
          datasets: [{
            data: categories.map(function (category) {
              return categoryTotals[category];
            }),
            backgroundColor: categories.map(function (category, index) {
              return CHART_COLORS[index % CHART_COLORS.length];
            })
          }]
        },
        options: {
          plugins: {
            tooltip: {
              callbacks: {
                label: function (context) {
                  return context.label + ': ' +
                    formatMoney(context.parsed, currency);
                }
              }
            }
          }
        }
      });
    }

    // Bar chart
    byId('bar-title').textContent = 'Costs by Month - ' + year;
    if (barChart) {
      barChart.destroy();
    }
    barChart = new Chart(byId('bar-chart'), {
      type: 'bar',
      data: {
        labels: MONTH_NAMES,
        datasets: [{
          label: 'Total costs (' + currency + ')',
          data: costsDb.getMonthlyTotals(currency, year),
          backgroundColor: '#4f46e5',
          borderRadius: 6
        }]
      },
      options: {
        scales: { y: { beginAtZero: true } },
        plugins: { legend: { display: false } }
      }
    });
  }

  // Shows the currently used exchange rates in the settings screen
  function renderRatesTable() {
    const table = byId('rates-table');
    const rates = db.getRates();
    table.innerHTML = '';
    const head = table.createTHead().insertRow();
    head.appendChild(createCell('Currency', 'th'));
    head.appendChild(createCell('Equals to 1 USD', 'th'));
    const body = table.createTBody();
    CURRENCIES.forEach(function (currency) {
      const row = body.insertRow();
      row.appendChild(createCell(currency));
      row.appendChild(createCell(rates[currency]));
    });
  }

  // Fetches the exchange rates from a URL and stores them using db.js
  function fetchRates(url) {
    return fetch(url)
      .then(function (response) {
        if (!response.ok) {
          throw new Error('The server answered with status ' + response.status);
        }
        return response.json();
      })
      .then(function (rates) {
        db.setRates(rates);
        renderRatesTable();
        return rates;
      });
  }

  // Loads the rates from the saved URL, or from the default URL
  function loadRatesOnStart() {
    const url = loadSettings().ratesUrl || DEFAULT_RATES_URL;
    byId('rates-url').value = loadSettings().ratesUrl || '';
    fetchRates(url).catch(function (error) {
      showMessage(
        'settings-message',
        'Could not load exchange rates (' + error.message +
        '). The last saved rates are used.',
        'error'
      );
    });
  }

  // Handles the submit of the settings form
  function handleSaveSettings(event) {
    event.preventDefault();
    const url = byId('rates-url').value.trim();
    if (url === '') {
      showMessage('settings-message', 'Please enter a URL.', 'error');
      return;
    }
    showMessage('settings-message', 'Loading exchange rates...');
    fetchRates(url)
      .then(function () {
        saveSettings({ ratesUrl: url });
        showMessage(
          'settings-message', 'The URL was saved and the rates were updated.',
          'success'
        );
      })
      .catch(function (error) {
        showMessage(
          'settings-message',
          'Could not load exchange rates from this URL: ' + error.message,
          'error'
        );
      });
  }

  // Goes back to the default rates URL
  function handleResetUrl() {
    saveSettings({});
    byId('rates-url').value = '';
    fetchRates(DEFAULT_RATES_URL)
      .then(function () {
        showMessage(
          'settings-message', 'The default URL is used again.', 'success'
        );
      })
      .catch(function (error) {
        showMessage('settings-message', error.message, 'error');
      });
  }

  // Connects all the event listeners and starts the application
  function init() {
    initSelects();
    refreshCategorySuggestions();
    renderRatesTable();

    byId('tabs').addEventListener('click', function (event) {
      if (event.target.dataset.tab) {
        showTab(event.target.dataset.tab);
      }
    });
    byId('add-form').addEventListener('submit', handleAddCost);
    byId('report-button').addEventListener('click', renderReport);
    byId('report-output').addEventListener('click', handleReportClick);
    byId('chart-button').addEventListener('click', renderCharts);
    byId('settings-form').addEventListener('submit', handleSaveSettings);
    byId('reset-url').addEventListener('click', handleResetUrl);

    loadRatesOnStart();
  }

  init();
})();
