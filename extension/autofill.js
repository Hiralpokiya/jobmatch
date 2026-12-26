// Runs inside the job application page when you click Autofill.
// Fills empty fields it recognises, outlines them in green, and never submits anything.
(function () {
  const F = self.JobMatchFields;

  // Everything that could describe a field: its <label>, aria labels, placeholder, name, and the question around it.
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
    if (!parts.join("").trim()) {
      // No label at all: use the nearest question text above the field
      const box = el.closest("fieldset, .field, .application-question, [class*='question'], [class*='field'], li");
      const legend = box?.querySelector("legend, label, h3, h4, .label, [class*='label']");
      parts.push(legend?.innerText || "", el.name || "", el.id || "");
    }
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }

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
  const short = (s) => (s.length > 70 ? `${s.slice(0, 67)}…` : s);

  self.JobMatchAutofill = function (profile) {
    const filled = [];
    const needsYou = [];
    const skippedPersonal = [];

    // 1. Text boxes and dropdowns
    const fields = [...document.querySelectorAll("input, textarea, select")].filter(visible);
    for (const el of fields) {
      const type = (el.type || "").toLowerCase();
      if (["submit", "button", "checkbox", "radio", "file", "password", "search", "image", "reset"].includes(type)) continue;
      const label = describe(el);
      const key = F.fieldFor(label);
      if (key === "never") { skippedPersonal.push(short(label)); continue; }
      if (el.value && el.tagName !== "SELECT") continue; // don't overwrite what's already there
      if (!key) { if (el.required) needsYou.push(short(label || el.name || "Unlabelled field")); continue; }
      const value = F.valueFor(key, profile);
      if (!value) { needsYou.push(short(label)); continue; }

      if (el.tagName === "SELECT") {
        if (el.selectedIndex > 0) continue; // already chosen
        const opts = [...el.options];
        const i = F.pickOption(opts.map((o) => o.text), value);
        if (i < 0) { needsYou.push(short(label)); continue; }
        setValue(el, opts[i].value);
      } else {
        setValue(el, value);
      }
      mark(el);
      filled.push(short(label));
    }

    // 2. Yes/No radio questions (work authorization, sponsorship)
    const groups = new Map();
    for (const r of document.querySelectorAll("input[type=radio]")) {
      if (visible(r) && r.name) groups.set(r.name, [...(groups.get(r.name) || []), r]);
    }
    for (const radios of groups.values()) {
      if (radios.some((r) => r.checked)) continue;
      const box = radios[0].closest("fieldset, .field, .application-question, [class*='question'], li") || radios[0].parentElement;
      const question = (box?.querySelector("legend, label, .label, [class*='label']")?.innerText || box?.innerText || "").slice(0, 300);
      const key = F.fieldFor(question);
      if (key === "never") { skippedPersonal.push(short(question)); continue; }
      if (key !== "authorizedToWork" && key !== "needsSponsorship") continue;
      const answer = profile[key];
      const labelOf = (r) => (document.querySelector(`label[for="${CSS.escape(r.id)}"]`)?.innerText || r.closest("label")?.innerText || r.value || "");
      const i = F.pickOption(radios.map(labelOf), answer);
      if (i < 0) { needsYou.push(short(question)); continue; }
      radios[i].click();
      mark(radios[i].closest("label") || radios[i]);
      filled.push(short(question));
    }

    // 3. Resume upload: browsers don't let extensions pick files for you safely, so you attach it
    if ([...document.querySelectorAll("input[type=file]")].length) needsYou.unshift("Attach your resume (PDF)");

    return { filled, needsYou: [...new Set(needsYou)], skippedPersonal: [...new Set(skippedPersonal)] };
  };
})();
