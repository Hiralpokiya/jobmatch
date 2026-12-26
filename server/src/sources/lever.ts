// YOUR EXERCISE: Lever public postings API
// GET https://api.lever.co/v0/postings/{site}?mode=json
//
// Follow src/sources/greenhouse.ts. Look at test/fixtures/lever.json to see the real shape.
// Lever differences to watch for:
//   - the response is an ARRAY (not { jobs: [...] })
//   - title is in `text`, link is `hostedUrl`, location is `categories.location`
//   - description is already plain text: `descriptionPlain`
//   - createdAt is a number of MILLISECONDS since 1970 -> new Date(ms)
//   - remote if workplaceType === "remote" OR the location says remote
// Then run: npm test   (test/lever.test.ts will tell you what's still wrong)
import type { Fetcher, Job } from "../models.js";
import { htmlToReadableText, looksRemote } from "../text.js";

interface LeverPosting {
  id: string;
  text: string;                       // the job title
  hostedUrl: string;
  categories?: { location?: string };
  workplaceType?: string;
  descriptionPlain?: string;          // the intro only
  lists?: { text?: string; content?: string }[]; // "What you'll do", "Requirements" ... (content is HTML)
  additionalPlain?: string;           // closing section (benefits, EEO)
  createdAt?: number;                 // milliseconds since 1970
}

export function normalize(company: string, payload: LeverPosting[]): Job[] {
  return payload.map((item) => {
    const location = item.categories?.location ?? "";
    return {
      source: "lever",
      externalId: item.id,
      company,
      title: item.text.trim(),
      location,
      remote: item.workplaceType === "remote" || looksRemote(location),
      url: item.hostedUrl,
      // Lever splits the posting into intro + titled lists + closing; join them back together.
      description: [
        item.descriptionPlain ?? "",
        ...(item.lists ?? []).map((l) => `${l.text ?? ""}\n${htmlToReadableText(l.content)}`),
        item.additionalPlain ?? "",
      ].map((part) => part.trim()).filter(Boolean).join("\n\n"),
      postedAt: item.createdAt ? new Date(item.createdAt) : null,
    };
  });
}

export const fetchJobs: Fetcher = async (site, company, fetchFn = fetch) => {
  const res = await fetchFn(`https://api.lever.co/v0/postings/${site}?mode=json`);
  if (!res.ok) throw new Error(`Lever ${site}: HTTP ${res.status}`);
  return normalize(company, (await res.json()) as LeverPosting[]);
};