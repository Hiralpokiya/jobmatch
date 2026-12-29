const test = require("node:test");
const assert = require("node:assert");
const F = require("../fields.js");

test("employment labels map to job parts", () => {
  assert.equal(F.workFieldFor("Job Title *"), "title");
  assert.equal(F.workFieldFor("Company *"), "company");
  assert.equal(F.workFieldFor("Type your company name..."), "company");
  assert.equal(F.workFieldFor("From Date *"), "start");
  assert.equal(F.workFieldFor("To Date *"), "end");
  assert.equal(F.workFieldFor("I currently work here"), "current");
  assert.equal(F.workFieldFor("Start date"), "start");
  assert.equal(F.workFieldFor("Favorite color"), null);
});

test("dates come out in the shape each box wants", () => {
  assert.equal(F.formatMonth("2024-07", "month"), "2024-07");
  assert.equal(F.formatMonth("2024-07", "date"), "2024-07-01");
  assert.equal(F.formatMonth("2024-07", "text", "MM/YYYY"), "07/2024");
  assert.equal(F.formatMonth("2024-07", "text", "MM/DD/YYYY"), "07/01/2024");
  assert.equal(F.formatMonth("2024-07", "text", ""), "07/2024");
  assert.equal(F.formatMonth("", "month"), "");
});

test("month and year dropdowns", () => {
  assert.equal(F.pickMonth(["Month", "January", "February", "March"], "2024-03"), 3);
  assert.equal(F.pickMonth(["--", "01", "02"], "2024-02"), 2);
  assert.equal(F.pickYear(["Year", "2025", "2024"], "2024-03"), 2);
});
