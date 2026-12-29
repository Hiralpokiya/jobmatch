// Decides which profile answer belongs in a form field, from the field's label text.
// Pure logic (no page access), so it can be tested on its own: node --test extension/test/*.test.cjs
(function (root) {
  // Questions we never answer for you. These are voluntary and personal.
  // (Veteran and disability status are answered only if YOU chose an answer on the Profile page.)
  const NEVER = /\b(gender|sex\b|race|ethnic|hispanic|latino|pronoun|sexual orientation|transgender|lgbt)/i;
  const SELF_ID = [
    ["veteranStatus", /veteran/i],
    ["disabilityStatus", /disab/i],
  ];

  // Checked in order: the first match wins. Sponsorship comes before "authorized"
  // because sponsorship questions often mention authorization too.
  const RULES = [
    ["needsSponsorship", /sponsor|visa status|h-?1b|require.*visa|immigration/i],
    ["authorizedToWork", /authori[sz]ed to work|eligible to work|legally (able|permitted)|right to work|work authori[sz]ation/i],
    ["yearsExperience", /how many years|years of (relevant|professional|work|industry|post[- ]?college)?[ ,a-z-]*experience/i],  // before "school": "post college" mentions college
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
    ["howHeard", /how (did )?you (hear|heard|find|found|learn|learned)|where did you (hear|find)|heard about (this|us|the)|referral source|source of application/i],
    ["city", /\b(city|location|where are you (based|located)|current address)\b/i],
  ];

  // Returns the profile key for a label, "never" for personal questions, or null if unknown.
  // "Full name ✱" / "Email *" / "Phone (required)" -> "Full name" / "Email" / "Phone"
  function clean(label) {
    return String(label || "")
      .replace(/[*✱＊]/g, " ")
      .replace(/\((required|optional)\)/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function fieldFor(label) {
    const text = clean(label);
    if (!text) return null;
    for (const [key, pattern] of SELF_ID) if (pattern.test(text)) return key;
    if (NEVER.test(text)) return "never";
    for (const [key, pattern] of RULES) if (pattern.test(text)) return key;
    return null;
  }

  // The value to type for a key (fullName is built from first + last).
  function valueFor(key, profile) {
    if (key === "fullName") return [profile.firstName, profile.lastName].filter(Boolean).join(" ");
    return profile[key] || "";
  }

  // "California State University-Fullerton" and "California State University, Fullerton" compare equal.
  const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9+]+/g, " ").trim();

  // Picks the dropdown option that best matches an answer ("Yes" -> "Yes, I am authorized").
  function pickOption(options, answer) {
    const a = norm(answer);
    if (!a) return -1;
    const texts = options.map(norm);
    let i = texts.findIndex((t) => t === a);
    if (i === -1) i = texts.findIndex((t) => t.startsWith(a));
    if (i === -1 && a.length > 3) i = texts.findIndex((t) => t.includes(a));
    if (i === -1 && a.length > 3) {
      // every meaningful word of the answer appears in the option
      const words = a.split(" ").filter((w) => w.length > 2 && !["the", "and", "of", "at"].includes(w));
      if (words.length) i = texts.findIndex((t) => words.every((w) => t.split(" ").includes(w)));
    }
    return i;
  }

  // Picks the range that contains your years: "Less than 1 year", "1-2 years", "3 to 5", "5+".
  function pickYears(options, years) {
    const n = Number.parseFloat(String(years));
    if (Number.isNaN(n)) return -1;
    return options.findIndex((raw) => {
      const t = String(raw).toLowerCase();
      const nums = (t.match(/\d+(\.\d+)?/g) || []).map(Number);
      if (!nums.length) return false;
      if (/less than|under|fewer than|<\s*\d/.test(t)) return n < nums[0];
      if (/\+|more than|over|or more|at least|>/.test(t)) return n >= nums[0];
      if (nums.length >= 2) return n >= nums[0] && n <= nums[1];
      return Math.round(n) === nums[0];
    });
  }

  // Your chosen self-identification answer ("No" / "Yes" / "Decline") -> the form's wording for it.
  function pickSelfId(options, key, choice) {
    const texts = options.map((o) => String(o).toLowerCase());
    const find = (re, not) => texts.findIndex((t) => re.test(t) && !(not && not.test(t)));
    if (choice === "Decline") return find(/(don.?t|do not|not) (wish|want) to|decline|prefer not|choose not/);
    if (key === "veteranStatus") {
      if (choice === "No") return find(/not a (protected )?veteran|i am not|^no\b/);
      if (choice === "Yes") return find(/identify as|i am a (protected )?veteran|^yes\b/, /not a|don.?t|do not/);
    }
    if (key === "disabilityStatus") {
      if (choice === "No") return find(/no,? i (don.?t|do not) have|^no\b/);
      if (choice === "Yes") return find(/yes,? i have|^yes\b/);
    }
    return -1;
  }

  // Inside an "Employment" block: which part of a job a field asks for.
  const WORK_RULES = [
    ["current", /currently work|current(ly)? (employed|job|role|position)|i work here|present/i],
    ["start", /^(from|start)( date)?$|start date|from date|date started|^from\b|^start\b/i],
    ["end", /^(to|end)( date)?$|end date|to date|date (left|ended)|^to\b|^end\b/i],
    ["company", /company|employer|organi[sz]ation/i],
    ["title", /title|position|role/i],
    ["location", /location|city/i],
  ];
  function workFieldFor(label) {
    const text = clean(label);
    if (!text) return null;
    for (const [key, pattern] of WORK_RULES) if (pattern.test(text)) return key;
    return null;
  }

  // "2024-01" in the shape a date box wants: month boxes "2024-01", date boxes "2024-01-01",
  // text boxes by their placeholder ("MM/YYYY" -> "01/2024", "MM/DD/YYYY" -> "01/01/2024").
  function formatMonth(ym, type, placeholder) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ""));
    if (!m) return "";
    const [, y, mo] = m;
    if (type === "month") return `${y}-${mo}`;
    if (type === "date") return `${y}-${mo}-01`;
    const ph = String(placeholder || "").toLowerCase();
    if (/yyyy-mm/.test(ph)) return `${y}-${mo}`;
    if (/mm\s*\/\s*dd/.test(ph)) return `${mo}/01/${y}`;
    if (/mm\s*-\s*yyyy/.test(ph)) return `${mo}-${y}`;
    return `${mo}/${y}`;
  }

  // Dropdown month or year pickers ("January" / "Jan" / "01", "2024").
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  function pickMonth(options, ym) {
    const mo = Number(String(ym || "").slice(5, 7));
    if (!mo) return -1;
    return options.findIndex((o) => {
      const t = String(o).trim().toLowerCase();
      return t.startsWith(MONTHS[mo - 1]) || Number(t) === mo;
    });
  }
  function pickYear(options, ym) {
    const y = String(ym || "").slice(0, 4);
    return y ? options.findIndex((o) => String(o).trim() === y) : -1;
  }

  const api = { fieldFor, valueFor, pickOption, pickYears, pickSelfId, clean, workFieldFor, formatMonth, pickMonth, pickYear };
  root.JobMatchFields = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
