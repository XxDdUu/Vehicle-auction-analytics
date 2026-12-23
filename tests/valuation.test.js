/* Tests for web-demo/js/valuation.js. Run: node --test tests/valuation.test.js */
const test = require("node:test");
const assert = require("node:assert");
const V = require("../web-demo/js/valuation.js");

const car = (over = {}) => ({
  vin: Math.random().toString(), make: "Ford", model: "Fusion", trim: "SE", year: 2012,
  odometer: 50000, sellingprice: 10000, mmr: 10000, seller: "a", ...over
});
const query = { make: "Ford", model: "Fusion", trim: "SE", year: 2012, odometer: 50000 };
const many = (n, over) => Array.from({ length: n }, (_, i) => car(typeof over === "function" ? over(i) : over));

test("uses the 20 sales closest in mileage", () => {
  const near = many(20, (i) => ({ odometer: 50000 + i, sellingprice: 10000 }));
  const far = many(30, { odometer: 150000, sellingprice: 3000 });
  const result = V.estimate(V.createIndex([...far, ...near]), query);
  assert.equal(result.comparables.length, 20);
  assert.equal(result.price, 10000);
  assert.equal(result.level, "trim");
});

test("widens the group only when there are too few sales", () => {
  const sameYear = V.createIndex([...many(3), ...many(10, { trim: "SEL" })]);
  assert.equal(V.estimate(sameYear, query).level, "year");
  const nearYear = V.createIndex([...many(3), ...many(8, { year: 2013 })]);
  assert.equal(V.estimate(nearYear, query).level, "nearYear");
  assert.equal(V.estimate(V.createIndex(many(9)), query), null);
});

test("ignores placeholder prices and the excluded VIN", () => {
  const index = V.createIndex([...many(10), car({ sellingprice: 1 }), ...many(5, { vin: "x", sellingprice: 99999 })]);
  const result = V.estimate(index, query, "x");
  assert.equal(result.groupRows.length, 10);
  assert.equal(result.high, 10000);
});

test("judges an asking price against comparable sales", () => {
  const index = V.createIndex(many(20, (i) => ({ sellingprice: 9000 + i * 100 })));
  const result = V.estimate(index, query);
  const verdict = (price) => V.judge(result, price).verdict;
  assert.equal(verdict(4000), "suspicious");
  assert.equal(verdict(9200), "cheap");
  assert.equal(verdict(9950), "fair");
  assert.equal(verdict(10600), "slightlyExpensive");
  assert.equal(verdict(15000), "expensive");
});

test("flags mileage outside the observed range", () => {
  const index = V.createIndex(many(12));
  assert.equal(V.estimate(index, { ...query, odometer: 900000 }).odometerOutOfRange, true);
  assert.equal(V.estimate(index, query).odometerOutOfRange, false);
});

test("ranks sellers by median difference from MMR", () => {
  const [a] = V.sellerRanking([car({ sellingprice: 8000 }), car({ sellingprice: 9000 }), car({ sellingprice: 20000 })]);
  assert.equal(a.count, 3);
  assert.equal(a.medianDiffPct, -10);
  assert.equal(a.total, 37000);
});
