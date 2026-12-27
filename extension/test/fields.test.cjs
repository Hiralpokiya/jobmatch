// Run from the jobmatch folder: node --test extension/test/*.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const { fieldFor, valueFor, pickOption, pickYears, pickSelfId } = require("../fields.js");

test("recognises common application questions", () => {
  const cases = {
    "First Name *": "firstName",
    "Last name": "lastName",
    "Full name": "fullName",
    "Full name ✱": "fullName",
    "Email *": "email",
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
    "Please tell us how you heard about this opportunity.": "howHeard",
    "How many years of relevant, post college work experience do you have?": "yearsExperience",
    "Which university are you currently attending or did you last attend?": "school",
    "Veteran status": "veteranStatus",
    "Disability status": "disabilityStatus",
    "Current location (city)": "city",
    "Favourite colour": null,
  };
  for (const [label, expected] of Object.entries(cases)) assert.equal(fieldFor(label), expected, label);
});

test("never answers personal / voluntary self-identification questions", () => {
  for (const label of ["Gender", "Race / Ethnicity", "Are you Hispanic or Latino?", "Pronouns"]) {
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

test("matches university names written differently", () => {
  const opts = ["Select...", "California State University-Fresno", "California State University-Fullerton", "University of California-Irvine"];
  assert.equal(pickOption(opts, "California State University, Fullerton"), 2);
});

test("picks the years-of-experience range", () => {
  const opts = ["Select...", "Less than 1 year", "1-2 years", "3-5 years", "5+ years"];
  assert.equal(pickYears(opts, "1.5"), 2);
  assert.equal(pickYears(opts, "0.5"), 1);
  assert.equal(pickYears(opts, "7"), 4);
});

test("maps self-identification choices to each form's wording", () => {
  const vet = ["Select...", "I identify as one or more of the classifications of protected veteran", "I am not a protected veteran", "I don't wish to answer"];
  assert.equal(pickSelfId(vet, "veteranStatus", "No"), 2);
  assert.equal(pickSelfId(vet, "veteranStatus", "Yes"), 1);
  assert.equal(pickSelfId(vet, "veteranStatus", "Decline"), 3);
  const dis = ["Select...", "Yes, I have a disability (or previously had a disability)", "No, I do not have a disability", "I do not want to answer"];
  assert.equal(pickSelfId(dis, "disabilityStatus", "No"), 2);
  assert.equal(pickSelfId(dis, "disabilityStatus", "Decline"), 3);
});
