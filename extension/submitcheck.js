// Runs inside an application page for auto-apply: is it safe to submit, then submit and confirm.
// It never touches a CAPTCHA or any bot check: if one is on the page, the job goes to "Needs you".
(function () {
  const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== "hidden";
  const labelOf = (el) => {
    const byFor = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.innerText : "";
    return (byFor || el.closest("label")?.innerText || el.getAttribute("aria-label") || el.name || "a field").replace(/\s+/g, " ").trim().slice(0, 80);
  };
  const BOT_CHECK = [
    'iframe[src*="recaptcha"]', 'iframe[src*="hcaptcha"]', 'iframe[src*="challenges.cloudflare.com"]', 'iframe[src*="arkoselabs"]', 'iframe[src*="funcaptcha"]',
    ".g-recaptcha", ".grecaptcha-badge", ".h-captcha", ".cf-turnstile", "[data-sitekey]",
    'script[src*="recaptcha"]', 'script[src*="hcaptcha"]', 'script[src*="turnstile"]', 'script[src*="arkoselabs"]',
  ].join(",");
  const SUBMIT_WORDS = /\b(submit( application)?|apply( now)?|send application)\b/i;
  const NOT_SUBMIT = /\b(save|draft|linkedin|indeed|autofill|upload|attach|cancel|back|sign in|log in)\b/i;
  const CONFIRMED = /thank you for (applying|your application|your interest)|application (has been |was )?(received|submitted|sent)|we('ve| have) received your application|successfully (applied|submitted)|your application is (complete|in)/i;

  let beforeText = "";

  self.JobMatchCheckSubmit = function () {
    const fields = [...document.querySelectorAll("input, textarea, select")].filter(visible).filter((el) => !["hidden", "submit", "button", "image", "reset"].includes((el.type || "").toLowerCase()));
    if (fields.length < 2) return { hasForm: false, ok: false, reasons: [] };
    const reasons = [];
    if (document.querySelector(BOT_CHECK)) reasons.push("The page has a CAPTCHA or bot check");
    if (document.querySelector('input[type="password"]')) reasons.push("The page asks you to sign in");

    const isRequired = (el) => el.required || el.getAttribute("aria-required") === "true" || /[*✱＊]\s*$/.test(labelOf(el));
    const radioGroups = new Map();
    for (const el of fields) {
      const type = (el.type || "").toLowerCase();
      if (type === "radio") { if (el.name) radioGroups.set(el.name, [...(radioGroups.get(el.name) || []), el]); continue; }
      if (!isRequired(el)) continue;
      const empty = type === "checkbox" ? !el.checked
        : type === "file" ? !(el.files && el.files.length)
        : el.tagName === "SELECT" ? (el.selectedIndex <= 0 && !el.value) || !el.value
        : !String(el.value || "").trim();
      if (empty) reasons.push(`Required and empty: ${labelOf(el)}`);
    }
    for (const radios of radioGroups.values()) {
      if (radios.some(isRequired) && !radios.some((r) => r.checked)) reasons.push(`Required and unanswered: ${(radios[0].closest("fieldset")?.querySelector("legend")?.innerText || labelOf(radios[0])).slice(0, 80)}`);
    }

    const buttons = [...document.querySelectorAll('button, input[type="submit"]')].filter(visible).filter((b) => !b.disabled);
    const text = (b) => (b.innerText || b.value || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
    const submits = buttons.filter((b) => (SUBMIT_WORDS.test(text(b)) || (b.type === "submit" && !text(b))) && !NOT_SUBMIT.test(text(b)));
    const nextOnly = !submits.length && buttons.some((b) => /^(next|continue|save and continue)\b/i.test(text(b)));
    if (nextOnly) reasons.push("Multi-step form (only single-page forms are submitted automatically)");
    else if (submits.length !== 1) reasons.push(submits.length ? "More than one possible Submit button" : "Couldn't find the Submit button");
    document.querySelectorAll("[data-jobmatch-submit]").forEach((b) => b.removeAttribute("data-jobmatch-submit"));
    if (submits.length === 1) submits[0].setAttribute("data-jobmatch-submit", "1");
    return { hasForm: true, ok: reasons.length === 0, reasons: [...new Set(reasons)].slice(0, 5) };
  };

  self.JobMatchSubmit = function () {
    const b = document.querySelector("[data-jobmatch-submit]");
    if (!b) return false;
    beforeText = document.body.innerText;
    b.click();
    return true;
  };

  // After clicking Submit: confirmed (a "thank you" that wasn't there before), errors on the form, or not sure yet.
  self.JobMatchSubmitResult = function () {
    const now = document.body?.innerText || "";
    if (CONFIRMED.test(now) && !CONFIRMED.test(beforeText)) return "confirmed";
    const invalid = [...document.querySelectorAll('[aria-invalid="true"], .error, .field-error, .invalid-feedback, [role="alert"]')].filter(visible).filter((e) => (e.innerText || "").trim() || e.getAttribute("aria-invalid") === "true");
    return invalid.length ? "errors" : "waiting";
  };
})();
