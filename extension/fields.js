// Decides which profile answer belongs in a form field, from the field's label text.
// Pure logic (no page access), so it can be tested on its own: node --test extension/test/*.test.cjs
(function (root) {
  // Questions we never answer for you. These are voluntary and personal.
  const NEVER = /\b(gender|sex\b|race|ethnic|hispanic|latino|veteran|disab|pronoun|sexual orientation|transgender|lgbt)/i;

  // Checked in order: the first match wins. Sponsorship comes before "authorized"
  // because sponsorship questions often mention authorization too.
  const RULES = [
    ["needsSponsorship", /sponsor|visa status|h-?1b|require.*visa|immigration/i],
    ["authorizedToWork", /authori[sz]ed to work|eligible to work|legally (able|permitted)|right to work|work authori[sz]ation/i],
    ["linkedin", /linked\s?in/i],
    ["github", /git\s?hub/i],
    ["portfolio", /portfolio|personal (site|website)|^website\b|\bwebsite$|other website|blog/i],
    ["email", /e-?mail/i],
    ["phone", /phone|mobile|cell/i],
    ["firstName", /first name|given name|preferred (first )?name/i],
    ["lastName", /last name|surname|family name/i],
    ["fullName", /^\s*(full |legal |your )?name\s*\*?$/i],
    ["school", /school|university|college|institution/i],
    ["degree", /\bdegree\b/i],
    ["major", /major|discipline|field of study|area of study/i],
    ["gradDate", /graduat/i],
    ["currentCompany", /current (company|employer)|most recent (company|employer)|^company$/i],
    ["currentTitle", /current (job )?title|current role|most recent title/i],
    ["howHeard", /how did you (hear|find|learn)|where did you (hear|find)|referral source|source of application/i],
    ["city", /\b(city|location|where are you (based|located)|current address)\b/i],
  ];

  // Returns the profile key for a label, "never" for personal questions, or null if unknown.
  function fieldFor(label) {
    const text = String(label || "").replace(/\s+/g, " ").trim();
    if (!text) return null;
    if (NEVER.test(text)) return "never";
    for (const [key, pattern] of RULES) if (pattern.test(text)) return key;
    return null;
  }

  // The value to type for a key (fullName is built from first + last).
  function valueFor(key, profile) {
    if (key === "fullName") return [profile.firstName, profile.lastName].filter(Boolean).join(" ");
    return profile[key] || "";
  }

  // Picks the dropdown option that best matches an answer ("Yes" -> "Yes, I am authorized").
  function pickOption(options, answer) {
    const a = String(answer || "").trim().toLowerCase();
    if (!a) return -1;
    const texts = options.map((o) => String(o).trim().toLowerCase());
    let i = texts.findIndex((t) => t === a);
    if (i === -1) i = texts.findIndex((t) => t.startsWith(a));
    if (i === -1 && a.length > 3) i = texts.findIndex((t) => t.includes(a));
    return i;
  }

  const api = { fieldFor, valueFor, pickOption };
  root.JobMatchFields = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
