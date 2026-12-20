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

  // Builds the monthly report table and shows it
  function renderReport() {
    const year = parseInt(byId('report-year').value, 10);
    const month = parseInt(byId('report-month').value, 10);
    const currency = byId('report-currency').value;
    const report = costsDb.getReport(currency, year, month);
    const output = byId('report-output');
    output.innerHTML = '';

    const title = document.createElement('h3');
    title.textContent = 'Report for ' + MONTH_NAMES[month - 1] + ' ' + year;
    output.appendChild(title);

    if (report.costs.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'message';
      empty.textContent = 'There are no cost items for this month.';
      output.appendChild(empty);
      return;
    }

    const table = document.createElement('table');
    table.className = 'data-table';
    const head = table.createTHead().insertRow();
    ['Day', 'Category', 'Description', 'Sum'].forEach(function (label) {
      head.appendChild(createCell(label, 'th'));
    });

    const body = table.createTBody();
    report.costs.forEach(function (cost) {
      const row = body.insertRow();
      row.appendChild(createCell(cost.date.day));
      row.appendChild(createCell(cost.category));
      row.appendChild(createCell(cost.description));
      row.appendChild(createCell(formatMoney(cost.sum, cost.currency)));
    });

    const footRow = table.createTFoot().insertRow();
    footRow.appendChild(createCell('Total'));
    footRow.appendChild(createCell(''));
    footRow.appendChild(createCell(''));
    footRow.appendChild(
      createCell(formatMoney(report.total.sum, report.total.currency))
    );
    output.appendChild(table);
  }

  // Draws the pie chart (costs by category) and the bar chart (12 months)
  function renderCharts() {
    const year = parseInt(byId('chart-year').value, 10);
    const month = parseInt(byId('chart-month').value, 10);
    const currency = byId('chart-currency').value;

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
          backgroundColor: '#1e3a8a'
        }]
      },
      options: {
        scales: { y: { beginAtZero: true } }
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
    byId('chart-button').addEventListener('click', renderCharts);
    byId('settings-form').addEventListener('submit', handleSaveSettings);
    byId('reset-url').addEventListener('click', handleResetUrl);

    loadRatesOnStart();
  }

  init();
})();
