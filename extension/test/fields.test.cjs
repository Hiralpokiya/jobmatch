// Run from the jobmatch folder: node --test extension/test/*.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const { fieldFor, valueFor, pickOption } = require("../fields.js");

test("recognises common application questions", () => {
  const cases = {
    "First Name *": "firstName",
    "Last name": "lastName",
    "Full name": "fullName",
    "Email address": "email",
    "Phone number": "phone",
    "LinkedIn Profile": "linkedin",
    "GitHub URL": "github",
    "Portfolio or personal website": "portfolio",
    "Which university did you attend?": "school",
    "Expected graduation date": "gradDate",
    "Are you legally authorized to work in the United States?": "authorizedToWork",
    "Will you now or in the future require sponsorship for employment visa status (e.g., H-1B)?": "needsSponsorship",
    "How did you hear about us?": "howHeard",
    "Current location (city)": "city",
    "Favourite colour": null,
  };
  for (const [label, expected] of Object.entries(cases)) assert.equal(fieldFor(label), expected, label);
});

test("never answers personal / voluntary self-identification questions", () => {
  for (const label of ["Gender", "Race / Ethnicity", "Are you Hispanic or Latino?", "Veteran status", "Disability status", "Pronouns"]) {
    assert.equal(fieldFor(label), "never", label);
  }
});

test("builds the full name and picks dropdown options", () => {
  assert.equal(valueFor("fullName", { firstName: "Ada", lastName: "Lovelace" }), "Ada Lovelace");
  assert.equal(pickOption(["Select...", "Yes, I am authorized", "No"], "Yes"), 1);
  assert.equal(pickOption(["Select...", "Yes", "No"], "No"), 2);
  assert.equal(pickOption(["Select...", "LinkedIn", "Company website"], "Company website"), 2);
  assert.equal(pickOption(["A", "B"], "Yes"), -1);
});
