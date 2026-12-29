// node --test extension/test/*.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const Q = require("../queue.js");

const APP = "https://jobmatch-uw55.onrender.com";
const job = (n) => ({ id: `greenhouse:${n}`, url: `https://boards.greenhouse.io/acme/jobs/${n}`, title: `Engineer ${n}`, company: "Acme" });

test("only web links are accepted, at most 25, only the fields we use", () => {
  const jobs = Q.cleanJobs([
    job(1),
    { url: "javascript:alert(1)", title: "x" },
    { url: "file:///etc/passwd" },
    { url: "not a url" },
    { ...job(2), extra: "ignored", title: "T".repeat(1000) },
    null,
  ]);
  assert.deepEqual(jobs.map((j) => j.id), ["greenhouse:1", "greenhouse:2"]);
  assert.equal(jobs[1].title.length, 300);
  assert.equal("extra" in jobs[1], false);
  assert.equal(Q.cleanJobs(Array.from({ length: 40 }, (_, i) => job(i))).length, 25);
  assert.deepEqual(Q.cleanJobs("nope"), []);
});

test("only the JobMatch sites can start a queue", () => {
  assert.throws(() => Q.start("https://evil.example", [job(1)]), /Unknown/);
  assert.throws(() => Q.start(APP, [{ url: "javascript:x" }]), /No jobs/);
  assert.equal(Q.start("http://localhost:5173", [job(1)]).total, 1);
});

test("goes through the jobs in order and knows when it's done", () => {
  let s = Q.start(APP, [job(1), job(2), job(3)]);
  let r = Q.next(s);
  assert.equal(r.job.id, "greenhouse:1");
  assert.equal(Q.label({ ...r.state.current }), "Engineer 1 at Acme (1 of 3)");
  r = Q.next(r.state);
  r = Q.next(r.state);
  assert.equal(r.job.id, "greenhouse:3");
  assert.equal(r.state.current.index, 3);
  r = Q.next(r.state);
  assert.equal(r.job, null);
  assert.equal(r.state.current, null);
});

test("fills each page of the job's tab once", () => {
  let { state } = Q.next(Q.start(APP, [job(1)]));
  state.current.tabId = 7;
  const url = "https://jobs.lever.co/acme/1/apply";
  assert.equal(Q.shouldFill(state, 7, url), true);
  assert.equal(Q.shouldFill(state, 8, url), false);            // another tab
  assert.equal(Q.shouldFill(state, 7, "chrome://newtab"), false);
  state = Q.markFilled(state, url);
  assert.equal(Q.shouldFill(state, 7, `${url}#section`), false); // same page
  assert.equal(Q.shouldFill(state, 7, "https://jobs.lever.co/acme/1/apply?step=2"), true);
});

test("auto-apply only on company application forms", () => {
  for (const url of ["https://boards.greenhouse.io/acme/jobs/1", "https://job-boards.greenhouse.io/acme/jobs/2", "https://jobs.lever.co/acme/123", "https://jobs.ashbyhq.com/acme/abc", "https://apply.workable.com/acme/j/1", "https://acme.com/careers?gh_jid=5"])
    assert.equal(Q.autoApplicable(url), true, url);
  for (const url of ["https://www.adzuna.com/details/123", "https://acme.wd1.myworkdayjobs.com/x/job/1", "https://careers-acme.icims.com/jobs/1", "https://www.linkedin.com/jobs/view/1", "not a url"])
    assert.equal(Q.autoApplicable(url), false, url);
  assert.equal(Q.siteOf("https://www.adzuna.com/details/1"), "adzuna.com");
});
