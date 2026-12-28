// Reads autofill details from resume text: name, email, phone, city, links, school, degree, graduation.
// Only what's actually in the resume; anything it can't find stays empty for you to fill in.
import type { Profile } from "./profile.js";

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const PHONE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/;
const LINKEDIN = /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[\w%-]+/i;
const GITHUB = /(?:https?:\/\/)?(?:www\.)?github\.com\/(?!orgs\/)[\w-]+/i;
const URL = /\bhttps?:\/\/[^\s)|,]+|\b[\w-]+\.(?:dev|io|me|app|vercel\.app|netlify\.app)(?:\/[^\s)|,]*)?/i;
const CITY = /\b([A-Z][a-zA-Z]+(?: [A-Z][a-zA-Z]+)*), ?([A-Z]{2})\b/; // spaces only: never across lines
const SCHOOL = /([A-Z][\w.&'-]*(?:\s(?:of|at|the|and|[A-Z][\w.&'-]*))*\s(?:University|College|Institute(?:\sof\s[A-Z][\w]+)?)(?:,?\s(?:of\s)?[A-Z][\w]+(?:\s[A-Z][\w]+)*)?|University\sof\s[A-Z][\w]+(?:\s[A-Z][\w]+)*)/;
const DEGREE = /\b(Ph\.?\s?D\.?|M\.?\s?S\.?|M\.?\s?Sc\.?|M\.?\s?Tech|M\.?\s?E\.?|MBA|B\.?\s?S\.?|B\.?\s?Sc\.?|B\.?\s?Tech|B\.?\s?E\.?|B\.?\s?A\.?|Master(?:'s)?(?: of [A-Z]\w+)?|Bachelor(?:'s)?(?: of [A-Z]\w+)?)(?=[\s,]|$)[,\s]*(?:in\s)?([A-Z][A-Za-z&]+(?:\s(?:and|&|[A-Z][A-Za-z&]+))*)?/;
const MONTH_YEAR = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+(20\d{2})\b|\b(20\d{2})\b/g;

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const withHttps = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u.replace(/^www\./i, "www.")}`);

export function profileFromResume(text: string): Profile {
  const out: Profile = {};
  const lines = text.split(/\r?\n/).map(clean).filter(Boolean);
  const head = lines.slice(0, 6).join("\n");

  // Name: the first line, if it looks like a name (2-4 words, letters only).
  const first = lines[0] ?? "";
  // Every word capitalized ("Alex Rivera" or "ALEX RIVERA"), so a sentence isn't mistaken for a name.
  if (/^[A-Z][A-Za-z.'-]*( [A-Z][A-Za-z.'-]*){1,3}$/.test(first) && !/resume|curriculum/i.test(first)) {
    const words = first.split(" ").map((w) => (w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w));
    out.firstName = words[0];
    out.lastName = words.slice(1).join(" ");
  }

  const email = text.match(EMAIL)?.[0];
  if (email) out.email = email.toLowerCase();
  const phone = head.match(PHONE)?.[0] ?? text.match(PHONE)?.[0];
  if (phone) out.phone = phone.trim();
  const city = lines.slice(0, 6).map((l) => l.match(CITY)).find(Boolean);
  if (city) out.city = `${city[1]}, ${city[2]}`;
  const linkedin = text.match(LINKEDIN)?.[0];
  if (linkedin) out.linkedin = withHttps(linkedin);
  const github = text.match(GITHUB)?.[0];
  if (github) out.github = withHttps(github);
  const site = [...text.matchAll(new RegExp(URL, "gi"))].map((m) => m[0]).find((u) => !/linkedin|github|@/i.test(u));
  if (site) out.portfolio = withHttps(site.replace(/[.)]+$/, ""));

  // Education: the first school-looking line, and the degree / year nearest to it.
  const eduStart = lines.findIndex((l) => /^education\b/i.test(l));
  const eduLines = eduStart >= 0 ? lines.slice(eduStart + 1, eduStart + 8) : lines;
  const schoolLine = eduLines.find((l) => SCHOOL.test(l));
  if (schoolLine) {
    // Drop a date that runs on after the name ("Fullerton Aug 2024 – May 2026").
    out.school = clean(schoolLine.match(SCHOOL)![0]).replace(/\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?$/, "").replace(/[,\s]+$/, "");
    const near = eduLines.slice(Math.max(0, eduLines.indexOf(schoolLine) - 1), eduLines.indexOf(schoolLine) + 3).join(" ");
    const degree = near.match(DEGREE);
    if (degree) {
      out.degree = clean(degree[1]);
      if (degree[2] && !/University|College|Institute|GPA/.test(degree[2])) out.major = clean(degree[2]);
    }
    const years = [...near.matchAll(MONTH_YEAR)].map((m) => m[0]);
    if (years.length) out.gradDate = clean(years[years.length - 1]); // the end date of the range
  }
  return out;
}
