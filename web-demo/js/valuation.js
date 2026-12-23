/* Price lookup: estimates a car's auction price from the most similar past sales.
 * Pure calculation, no DOM access, so it can also run under Node for testing. */
(function (root) {
  const MIN_GROUP = 10;      // smallest group we are willing to estimate from
  const NEIGHBOURS = 20;     // comparable sales used for the estimate
  const MIN_PRICE = 100;     // $1-style placeholder prices are not real sales
  const SUSPICIOUS_PCT = -30;

  function quantile(sorted, q) {
    const position = (sorted.length - 1) * q;
    const low = Math.floor(position);
    const high = Math.ceil(position);
    return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
  }
  const key = (make, model, year) => `${make}|${model}|${year}`;

  function createIndex(records) {
    const index = new Map();
    records.forEach((row) => {
      if (row.sellingprice < MIN_PRICE || !row.make || !row.model) return;
      const k = key(row.make, row.model, row.year);
      if (!index.has(k)) index.set(k, []);
      index.get(k).push(row);
    });
    return index;
  }

  /* Tries the most specific group first and widens it only when there are too few sales. */
  function findGroup(index, query, excludeVin) {
    const usable = (rows) => (excludeVin ? rows.filter((row) => row.vin !== excludeVin) : rows);
    const sameYear = usable(index.get(key(query.make, query.model, query.year)) || []);
    if (query.trim) {
      const sameTrim = sameYear.filter((row) => row.trim === query.trim);
      if (sameTrim.length >= MIN_GROUP) return { level: "trim", rows: sameTrim };
    }
    if (sameYear.length >= MIN_GROUP) return { level: "year", rows: sameYear };
    const nearYears = [query.year - 1, query.year + 1]
      .flatMap((year) => usable(index.get(key(query.make, query.model, year)) || []))
      .concat(sameYear);
    if (nearYears.length >= MIN_GROUP) return { level: "nearYear", rows: nearYears };
    return null;
  }

  function estimate(index, query, excludeVin) {
    const group = findGroup(index, query, excludeVin);
    if (!group) return null;
    const comparables = group.rows.slice()
      .sort((a, b) => Math.abs(a.odometer - query.odometer) - Math.abs(b.odometer - query.odometer))
      .slice(0, NEIGHBOURS);
    const prices = comparables.map((row) => row.sellingprice).sort((a, b) => a - b);
    const odometers = group.rows.map((row) => row.odometer).sort((a, b) => a - b);
    return {
      level: group.level,
      groupRows: group.rows,
      comparables,
      price: quantile(prices, 0.5),
      low: quantile(prices, 0.1),
      high: quantile(prices, 0.9),
      q1: quantile(prices, 0.25),
      q3: quantile(prices, 0.75),
      odometerOutOfRange: query.odometer < odometers[0] || query.odometer > odometers[odometers.length - 1]
    };
  }

  function judge(result, askingPrice) {
    const differencePct = (askingPrice - result.price) / result.price * 100;
    const cheaper = result.comparables.filter((row) => row.sellingprice < askingPrice).length;
    let verdict = "fair";
    if (askingPrice < result.low && differencePct <= SUSPICIOUS_PCT) verdict = "suspicious";
    else if (askingPrice < result.q1) verdict = "cheap";
    else if (askingPrice > result.high) verdict = "expensive";
    else if (askingPrice > result.q3) verdict = "slightlyExpensive";
    return { verdict, difference: askingPrice - result.price, differencePct, cheaper, total: result.comparables.length };
  }

  /* Re-prices past sales as if they were unknown (every sale of the same VIN is hidden). */
  function backtest(records, index, sampleSize = 5000) {
    const valid = records.filter((row) => row.sellingprice >= MIN_PRICE);
    const step = Math.max(1, Math.floor(valid.length / sampleSize));
    const errors = [];
    const mmrErrors = [];
    let tested = 0;
    let inRange = 0;
    for (let i = 0; i < valid.length && tested < sampleSize; i += step) {
      const row = valid[i];
      tested += 1;
      const result = estimate(index, row, row.vin);
      if (!result) continue;
      errors.push(Math.abs(result.price - row.sellingprice) / row.sellingprice);
      mmrErrors.push(Math.abs(row.mmr - row.sellingprice) / row.sellingprice);
      if (row.sellingprice >= result.low && row.sellingprice <= result.high) inRange += 1;
    }
    const share = (list, limit) => list.filter((value) => value <= limit).length / list.length;
    const median = (list) => quantile(list.slice().sort((a, b) => a - b), 0.5);
    return {
      tested, estimated: errors.length, coverage: errors.length / tested,
      medianError: median(errors), within10: share(errors, 0.1), within20: share(errors, 0.2),
      inRange: inRange / errors.length,
      mmrMedianError: median(mmrErrors), mmrWithin10: share(mmrErrors, 0.1), mmrWithin20: share(mmrErrors, 0.2)
    };
  }

  function sellerRanking(records) {
    const sellers = new Map();
    records.forEach((row) => {
      if (!row.seller) return;
      if (!sellers.has(row.seller)) sellers.set(row.seller, []);
      sellers.get(row.seller).push(row);
    });
    return Array.from(sellers, ([seller, rows]) => {
      const differences = rows.filter((row) => row.mmr > 0)
        .map((row) => (row.sellingprice - row.mmr) / row.mmr * 100).sort((a, b) => a - b);
      const years = rows.map((row) => row.year).sort((a, b) => a - b);
      const odometers = rows.map((row) => row.odometer).sort((a, b) => a - b);
      return {
        seller, rows, count: rows.length,
        total: rows.reduce((sum, row) => sum + row.sellingprice, 0),
        medianDiffPct: differences.length ? quantile(differences, 0.5) : 0,
        belowMmr: rows.filter((row) => row.sellingprice < row.mmr).length / rows.length,
        medianYear: Math.round(quantile(years, 0.5)),
        medianOdometer: quantile(odometers, 0.5)
      };
    });
  }

  const api = Object.freeze({ createIndex, estimate, judge, backtest, sellerRanking, MIN_GROUP, NEIGHBOURS });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.VehicleValuation = api;
})(typeof window === "undefined" ? globalThis : window);
