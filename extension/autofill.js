// Runs inside the job application page when you click Autofill.
// Fills empty fields it recognises, outlines them in green, and never submits anything.
(function () {
  const F = self.JobMatchFields;

  // The question text for a field: walk up a few levels until we find a label-like element
  // that isn't the field itself (Lever puts the question in a sibling ".application-label").
  function questionText(el) {
    let node = el.parentElement;
    for (let i = 0; i < 6 && node; i++, node = node.parentElement) {
      const cand = node.querySelector("legend, label, .application-label, [class*='label'], [class*='question'], h3, h4");
      if (cand && !cand.contains(el) && cand.innerText.trim()) return cand.innerText;
    }
    return "";
  }

  // Everything that describes a field: its <label>, aria labels, placeholder, or the question around it.
  function describe(el) {
    const parts = [];
    if (el.id) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (label) parts.push(label.innerText);
    }
    const wrapping = el.closest("label");
    if (wrapping) parts.push(wrapping.innerText);
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) for (const id of labelledBy.split(/\s+/)) parts.push(document.getElementById(id)?.innerText || "");
    parts.push(el.getAttribute("aria-label") || "", el.getAttribute("placeholder") || "");
    if (!parts.join("").trim()) parts.push(questionText(el));
    // The same question often comes from two places (its <label> and its aria-label): keep it once,
    // and drop a part that's already inside a longer one.
    const unique = [...new Set(parts.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean))];
    let text = unique.filter((t) => !unique.some((o) => o !== t && o.toLowerCase().includes(t.toLowerCase()))).join(" ");
    // A <select> inside its <label> drags all its option texts along; remove them.
    if (el.tagName === "SELECT") for (const o of el.options) text = text.replace(o.text, " ");
    return text.replace(/\s+/g, " ").trim();
  }

  const isRequired = (el, label) => el.required || el.getAttribute("aria-required") === "true" || /[*✱＊]/.test(label);

  // React/Vue forms ignore a plain `el.value = x`; use the browser's own setter and fire the events they listen for.
  function setValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  const visible = (el) => !el.disabled && el.type !== "hidden" && el.offsetParent !== null;
  const mark = (el) => { el.style.outline = "2px solid #16a34a"; el.style.outlineOffset = "2px"; };
  const short = (s) => {
    const t = F.clean(s) || "A question on this form";
    return t.length > 80 ? `${t.slice(0, 77)}…` : t;
  };

  const SELF_ID = ["veteranStatus", "disabilityStatus"];
  // Picks the option index for a key: years use ranges, self-ID uses each form's wording, others match text.
  function choose(key, optionTexts, value) {
    if (key === "yearsExperience") return F.pickYears(optionTexts, value);
    if (SELF_ID.includes(key)) return F.pickSelfId(optionTexts, key, value);
    return F.pickOption(optionTexts, value);
  }

  // Open questions ("Why do you want to work here?") that the AI can draft: long text fields we don't recognise.
  const frameTag = Math.random().toString(36).slice(2, 7);
  let questionCount = 0;

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const inputsIn = (root) => [...root.querySelectorAll("input, textarea, select")].filter(visible);
  const isTitleBox = (el) => el.type !== "checkbox" && F.workFieldFor(describe(el)) === "title";

  // "Employment" blocks: the biggest box around each Job Title field that holds no other Job Title field
  // and does hold a Company field. Returned in page order.
  function employmentBlocks() {
    const titles = inputsIn(document).filter(isTitleBox);
    const blocks = [];
    for (const t of titles) {
      let block = null;
      for (let node = t.parentElement; node && node !== document.body; node = node.parentElement) {
        if (inputsIn(node).filter(isTitleBox).length > 1) break;
        if (inputsIn(node).some((el) => el !== t && F.workFieldFor(describe(el)) === "company")) block = node;
      }
      if (block && !blocks.includes(block)) blocks.push(block);
    }
    return blocks;
  }

  // The "Add" / "Add another" button that makes a new employment block (searched near the last block).
  function addButtonAfter(block) {
    const isAdd = (b) => visible(b) && /^\+?\s*add(\s+(another|more|new))?(\s+(job|employment|experience|position|work( experience)?))?\s*\+?$/i.test((b.innerText || b.getAttribute("aria-label") || "").trim());
    for (let node = block.parentElement, i = 0; node && i < 4; node = node.parentElement, i++) {
      const b = [...node.querySelectorAll("button, [role=button], a")].find(isAdd);
      if (b) return b;
    }
    return null;
  }

  // Typeahead company boxes ("Type your company name…"): type it, then press Enter to keep it.
  async function typeAndEnter(el, value) {
    el.focus();
    setValue(el, value);
    await wait(400);
    for (const type of ["keydown", "keypress", "keyup"]) {
      el.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
    }
    await wait(150);
  }

  async function fillJob(block, job, handled, filled, needsYou) {
    const fields = inputsIn(block);
    for (const el of fields) handled.add(el);
    const current = fields.find((el) => el.type === "checkbox" && F.workFieldFor(describe(el)) === "current");
    if (current && current.checked !== job.current) { current.click(); await wait(150); }
    if (current) { mark(current.closest("label") || current); }
    // Some forms hide or disable "To date" once "I currently work here" is ticked: look again.
    for (const el of inputsIn(block)) {
      handled.add(el);
      if (el.type === "checkbox" || el.type === "radio" || el.type === "file") continue;
      const label = describe(el);
      const part = F.workFieldFor(label);
      if (!part || part === "current") continue;
      if (el.value && el.tagName !== "SELECT") continue;
      const ym = part === "start" ? job.start : part === "end" ? job.end : "";
      if (part === "end" && job.current) continue;
      let done = false;
      if (part === "title" || part === "company" || part === "location") {
        const value = job[part];
        if (!value) continue;
        if (el.tagName === "SELECT") {
          const i = F.pickOption([...el.options].map((o) => o.text), value);
          if (i >= 0) { setValue(el, el.options[i].value); done = true; }
        } else if (el.getAttribute("role") === "combobox" || el.getAttribute("aria-autocomplete")) {
          await typeAndEnter(el, value); done = true;
        } else { setValue(el, value); done = true; }
      } else if (ym) {
        if (el.tagName === "SELECT") {
          const texts = [...el.options].map((o) => o.text);
          const i = /year/i.test(label) ? F.pickYear(texts, ym) : F.pickMonth(texts, ym) >= 0 ? F.pickMonth(texts, ym) : F.pickYear(texts, ym);
          if (i >= 0) { setValue(el, el.options[i].value); done = true; }
        } else {
          const v = F.formatMonth(ym, (el.type || "").toLowerCase(), el.getAttribute("placeholder"));
          if (v) { setValue(el, v); done = true; }
        }
      }
      if (done) { mark(el); filled.push(`${short(label)} (${job.company})`); }
      else if (isRequired(el, label)) needsYou.push(`${short(label)} (${job.company})`);
    }
  }

  // Fills each Employment block with one job from your work history (newest first), clicking "Add" for more.
  async function fillEmployment(history, handled, filled, needsYou) {
    let blocks = employmentBlocks();
    if (!blocks.length) return;
    if (!history.length) {
      for (const b of blocks) for (const el of inputsIn(b)) handled.add(el);
      needsYou.push("Employment: add your work history on JobMatch's Profile page and it's filled for you");
      return;
    }
    for (let i = 0; i < history.length; i++) {
      if (i >= blocks.length) {
        const add = addButtonAfter(blocks[blocks.length - 1]);
        if (!add) { needsYou.push(`Employment: add ${history.length - i} more job(s) yourself (no "Add" button found)`); break; }
        add.click();
        await wait(600);
        const next = employmentBlocks();
        if (next.length <= blocks.length) { needsYou.push(`Employment: add ${history.length - i} more job(s) yourself`); break; }
        blocks = next;
      }
      await fillJob(blocks[i], history[i], handled, filled, needsYou);
    }
  }

  self.JobMatchAutofill = async function (profile) {
    const filled = [];
    const needsYou = [];
    const skippedPersonal = [];
    const openQuestions = [];

    // 0. Employment history blocks (Job Title / Company / From / To, repeated)
    const handled = new Set();
    try {
      await fillEmployment(Array.isArray(profile.workHistory) ? profile.workHistory : [], handled, filled, needsYou);
    } catch (err) {
      needsYou.push("Employment: couldn't fill this section, please fill it yourself");
    }

    // 1. Text boxes and dropdowns
    const fields = [...document.querySelectorAll("input, textarea, select")].filter((el) => visible(el) && !handled.has(el));
    for (const el of fields) {
      const type = (el.type || "").toLowerCase();
      if (["submit", "button", "checkbox", "radio", "file", "password", "search", "image", "reset"].includes(type)) continue;
      const label = describe(el);
      const key = F.fieldFor(label);
      if (key === "never") { skippedPersonal.push(short(label)); continue; }
      if (el.value && el.tagName !== "SELECT") continue; // don't overwrite what's already there
      const required = isRequired(el, label);
      if (!key) {
        // A long unrecognised question in a text box: offer an AI draft instead of "needs you"
        const isOpen = el.tagName === "TEXTAREA" || (F.clean(label).length > 25 && type !== "email" && type !== "tel" && type !== "number");
        if (isOpen && F.clean(label)) {
          el.dataset.jobmatchQ ||= `${frameTag}-${questionCount++}`;
          openQuestions.push({ id: el.dataset.jobmatchQ, question: F.clean(label).slice(0, 500) });
        } else if (required) needsYou.push(short(label));
        continue;
      }
      const value = F.valueFor(key, profile);
      if (!value) {
        if (SELF_ID.includes(key)) skippedPersonal.push(short(label));
        else if (required) needsYou.push(short(label)); // optional + empty in your profile: leave it
        continue;
      }

      if (el.tagName === "SELECT") {
        if (el.selectedIndex > 0) continue; // already chosen
        const opts = [...el.options];
        const i = choose(key, opts.map((o) => o.text), value);
        if (i < 0) { needsYou.push(short(label)); continue; }
        setValue(el, opts[i].value);
      } else {
        setValue(el, value);
      }
      mark(el);
      filled.push(short(label));
    }

    // 2. Radio questions: work authorization, sponsorship, years, and self-ID if you chose answers
    const groups = new Map();
    for (const r of document.querySelectorAll("input[type=radio]")) {
      if (visible(r) && r.name && !handled.has(r)) groups.set(r.name, [...(groups.get(r.name) || []), r]);
    }
    for (const radios of groups.values()) {
      if (radios.some((r) => r.checked)) continue;
      const question = (questionText(radios[0]) || radios[0].closest("fieldset, li")?.innerText || "").slice(0, 300);
      const key = F.fieldFor(question);
      if (key === "never") { skippedPersonal.push(short(question)); continue; }
      if (!["authorizedToWork", "needsSponsorship", "yearsExperience", ...SELF_ID].includes(key)) continue;
      const answer = profile[key];
      if (!answer) { if (SELF_ID.includes(key)) skippedPersonal.push(short(question)); continue; }
      const labelOf = (r) => (document.querySelector(`label[for="${CSS.escape(r.id)}"]`)?.innerText || r.closest("label")?.innerText || r.value || "");
      const i = choose(key, radios.map(labelOf), answer);
      if (i < 0) { needsYou.push(short(question)); continue; }
      radios[i].click();
      mark(radios[i].closest("label") || radios[i]);
      filled.push(short(question));
    }

    const hasFileInput = [...document.querySelectorAll("input[type=file]")].length > 0;
    return {
      filled,
      needsYou: [...new Set(needsYou)],
      skippedPersonal: [...new Set(skippedPersonal)],
      openQuestions,
      hasFileInput,
    };
  };

  // Types an approved AI answer into the question box it belongs to.
  // warn = true outlines it in orange: the answer mentions something not on your resume, so check it.
  self.JobMatchInsert = function (id, text, warn) {
    const el = document.querySelector(`[data-jobmatch-q="${CSS.escape(id)}"]`);
    if (!el) return false;
    if (el.value.trim()) return false; // you already wrote something: keep it
    setValue(el, text);
    el.style.outline = `2px solid ${warn ? "#ea580c" : "#16a34a"}`;
    el.style.outlineOffset = "2px";
    return true;
  };

  // Attaches the resume PDF to the form's resume upload (the one labelled resume/CV, else the first one).
  self.JobMatchAttach = function (base64, filename) {
    const inputs = [...document.querySelectorAll("input[type=file]")];
    if (!inputs.length) return null;
    const label = (el) => (describe(el) + " " + (el.name || "") + " " + (el.id || "")).toLowerCase();
    const target = inputs.find((el) => /resume|cv\b|curriculum/.test(label(el)) && !/cover/.test(label(el)))
      || inputs.find((el) => !/cover/.test(label(el)))
      || inputs[0];
    if (target.files && target.files.length) return "already";
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const file = new File([bytes], filename, { type: "application/pdf" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    target.files = transfer.files;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    mark(target.closest("label, div") || target);
    return "attached";
  };
})();
