/*
 * db.js - Vanilla JavaScript library that wraps the use of localStorage
 * for the Cost Manager application.
 *
 * The library adds a single "db" property to the global object.
 * All functions are synchronous, so they can be used as shown in the
 * testing code sample of the project document.
 */
(function (global) {
  'use strict';

  // The four currencies the application supports (these are also the symbols)
  const SUPPORTED_CURRENCIES = ['USD', 'ILS', 'GBP', 'EURO'];

  // Exchange rates used when no rates were ever loaded (units per 1 USD)
  const DEFAULT_RATES = { USD: 1, GBP: 0.6, EURO: 0.7, ILS: 3.4 };

  // Local storage keys
  const RATES_KEY = 'costmanager:rates';
  const DB_KEY_PREFIX = 'costmanager:db:';

  // Rounds a number to two decimal places
  function roundToTwoDecimals(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  // Creates a unique id for a cost item
  function createId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // Checks that a value is a non-empty string
  function isNonEmptyString(value) {
    return typeof value === 'string' && value.trim().length > 0;
  }

  // Checks that a currency is one of the supported currencies
  function isSupportedCurrency(currency) {
    return SUPPORTED_CURRENCIES.indexOf(currency) !== -1;
  }

  // Reads and parses a JSON value from local storage (null when missing)
  function readJson(key) {
    try {
      const raw = global.localStorage.getItem(key);
      return raw === null ? null : JSON.parse(raw);
    } catch (error) {
      return null;
    }
  }

  // Serializes a value to JSON and writes it to local storage
  function writeJson(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      throw new Error('Unable to write to local storage: ' + error.message);
    }
  }

  // Checks that an object is a valid rates object
  function isValidRates(rates) {
    if (rates === null || typeof rates !== 'object') {
      return false;
    }
    return SUPPORTED_CURRENCIES.every(function (currency) {
      return typeof rates[currency] === 'number' &&
        isFinite(rates[currency]) &&
        rates[currency] > 0;
    });
  }

  // Returns the stored exchange rates, or the defaults when none are stored
  function getRates() {
    const stored = readJson(RATES_KEY);
    const source = isValidRates(stored) ? stored : DEFAULT_RATES;
    const copy = {};
    SUPPORTED_CURRENCIES.forEach(function (currency) {
      copy[currency] = source[currency];
    });
    return copy;
  }

  // Stores new exchange rates (each value means: units per 1 USD)
  function setRates(rates) {
    if (!isValidRates(rates)) {
      throw new Error(
        'Rates must include a positive number for: ' +
        SUPPORTED_CURRENCIES.join(', ')
      );
    }
    const clean = {};
    SUPPORTED_CURRENCIES.forEach(function (currency) {
      clean[currency] = rates[currency];
    });
    writeJson(RATES_KEY, clean);
    return clean;
  }

  // Converts an amount between two supported currencies
  function convertAmount(amount, fromCurrency, toCurrency, rates) {
    const activeRates = rates || getRates();
    return (amount / activeRates[fromCurrency]) * activeRates[toCurrency];
  }

  // Validates the object received by addCost, throws an Error when invalid
  function validateCost(cost) {
    if (cost === null || typeof cost !== 'object') {
      throw new Error('A cost item must be an object');
    }
    if (typeof cost.sum !== 'number' || !isFinite(cost.sum) || cost.sum <= 0) {
      throw new Error('sum must be a positive number');
    }
    if (!isSupportedCurrency(cost.currency)) {
      throw new Error(
        'currency must be one of: ' + SUPPORTED_CURRENCIES.join(', ')
      );
    }
    if (!isNonEmptyString(cost.category)) {
      throw new Error('category must be a non-empty string');
    }
    if (typeof cost.description !== 'string') {
      throw new Error('description must be a string');
    }
  }

  // Validates the year and month arguments of the report functions
  function validateYearAndMonth(year, month) {
    if (!Number.isInteger(year) || year < 1970 || year > 9999) {
      throw new Error('year must be a valid number');
    }
    if (month !== undefined && (!Number.isInteger(month) ||
        month < 1 || month > 12)) {
      throw new Error('month must be a number between 1 and 12');
    }
  }

  // Validates the currency argument of the report functions
  function validateCurrency(currency) {
    if (!isSupportedCurrency(currency)) {
      throw new Error(
        'currency must be one of: ' + SUPPORTED_CURRENCIES.join(', ')
      );
    }
  }

  // Creates the object that represents a specific database
  function createDatabase(databaseName, databaseVersion) {
    const storageKey = DB_KEY_PREFIX + databaseName;

    // Loads the database record, creating or upgrading it when needed
    function loadRecord() {
      let record = readJson(storageKey);
      if (record === null || !Array.isArray(record.costs)) {
        record = { version: databaseVersion, costs: [] };
        writeJson(storageKey, record);
      } else {
        let changed = false;
        if (record.version < databaseVersion) {
          record.version = databaseVersion;
          changed = true;
        }
        // Give an id to items that were saved without one
        record.costs.forEach(function (item) {
          if (!item.id) {
            item.id = createId();
            changed = true;
          }
        });
        if (changed) {
          writeJson(storageKey, record);
        }
      }
      return record;
    }

    // Make sure the database exists as soon as it is opened
    loadRecord();

    // Adds a new cost item, the date is the date of the moment of adding
    function addCost(cost) {
      validateCost(cost);
      const now = new Date();
      const record = loadRecord();
      const item = {
        id: createId(),
        sum: cost.sum,
        currency: cost.currency,
        category: cost.category.trim(),
        description: cost.description,
        date: {
          year: now.getFullYear(),
          month: now.getMonth() + 1,
          day: now.getDate()
        }
      };
      record.costs.push(item);
      writeJson(storageKey, record);
      return {
        sum: item.sum,
        currency: item.currency,
        category: item.category,
        description: item.description
      };
    }

    // Returns the cost items of a given month and year
    function getCostsOfMonth(year, month) {
      return loadRecord().costs.filter(function (item) {
        return item.date.year === year && item.date.month === month;
      });
    }

    // Returns a detailed report for a month and year in a given currency
    function getReport(currency, year, month) {
      const now = new Date();
      const reportCurrency = currency === undefined ? 'USD' : currency;
      const reportYear = year === undefined ? now.getFullYear() : year;
      const reportMonth = month === undefined ? now.getMonth() + 1 : month;

      validateCurrency(reportCurrency);
      validateYearAndMonth(reportYear, reportMonth);

      const rates = getRates();
      const items = getCostsOfMonth(reportYear, reportMonth)
        .sort(function (first, second) {
          return first.date.day - second.date.day;
        });

      let total = 0;
      const costs = items.map(function (item) {
        total += convertAmount(item.sum, item.currency, reportCurrency, rates);
        return {
          sum: item.sum,
          currency: item.currency,
          category: item.category,
          description: item.description,
          date: { day: item.date.day }
        };
      });

      return {
        year: reportYear,
        month: reportMonth,
        costs: costs,
        total: { currency: reportCurrency, sum: roundToTwoDecimals(total) }
      };
    }

    // Returns an object of total costs per category for a month and year
    function getCategoryTotals(currency, year, month) {
      validateCurrency(currency);
      validateYearAndMonth(year, month);
      const rates = getRates();
      const totals = {};
      getCostsOfMonth(year, month).forEach(function (item) {
        const converted = convertAmount(
          item.sum, item.currency, currency, rates
        );
        totals[item.category] = (totals[item.category] || 0) + converted;
      });
      Object.keys(totals).forEach(function (category) {
        totals[category] = roundToTwoDecimals(totals[category]);
      });
      return totals;
    }

    // Returns an array of 12 totals, one for each month of the given year
    function getMonthlyTotals(currency, year) {
      validateCurrency(currency);
      validateYearAndMonth(year);
      const rates = getRates();
      const totals = new Array(12).fill(0);
      loadRecord().costs.forEach(function (item) {
        if (item.date.year === year) {
          totals[item.date.month - 1] += convertAmount(
            item.sum, item.currency, currency, rates
          );
        }
      });
      return totals.map(roundToTwoDecimals);
    }

    // Returns the cost items of a month together with their ids (for the UI)
    function getDetailedCosts(year, month) {
      validateYearAndMonth(year, month);
      return getCostsOfMonth(year, month)
        .map(function (item) {
          return Object.assign({}, item);
        })
        .sort(function (first, second) {
          return first.date.day - second.date.day;
        });
    }

    // Deletes a cost item by its id, returns true when an item was removed
    function deleteCost(id) {
      const record = loadRecord();
      const remaining = record.costs.filter(function (item) {
        return item.id !== id;
      });
      if (remaining.length === record.costs.length) {
        return false;
      }
      record.costs = remaining;
      writeJson(storageKey, record);
      return true;
    }

    return {
      name: databaseName,
      version: databaseVersion,
      addCost: addCost,
      getReport: getReport,
      getCategoryTotals: getCategoryTotals,
      getMonthlyTotals: getMonthlyTotals,
      getDetailedCosts: getDetailedCosts,
      deleteCost: deleteCost
    };
  }

  // Opens (and creates when needed) a costs database
  function openCostsDB(databaseName, databaseVersion) {
    if (!isNonEmptyString(databaseName)) {
      throw new Error('databaseName must be a non-empty string');
    }
    if (typeof databaseVersion !== 'number' || !isFinite(databaseVersion) ||
        databaseVersion < 1) {
      throw new Error('databaseVersion must be a number greater than 0');
    }
    return createDatabase(databaseName, databaseVersion);
  }

  // Expose the library on the global object
  global.db = {
    openCostsDB: openCostsDB,
    getRates: getRates,
    setRates: setRates,
    convertAmount: convertAmount,
    getSupportedCurrencies: function () {
      return SUPPORTED_CURRENCIES.slice();
    }
  };
})(typeof window !== 'undefined' ? window : this);
