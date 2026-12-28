import { describe, expect, it } from "vitest";
import { daysAgo, fetchJobs, siteFromBoard, workdayFromUrl } from "../src/sources/workday.js";
import { discoverBoards } from "../src/sources/simplify.js";

describe("Workday", () => {
  it("reads career-site links", () => {
    expect(workdayFromUrl("https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara/Software-Engineer_JR1")).toEqual({ board: "nvidia.wd5/NVIDIAExternalCareerSite", jobId: "Software-Engineer_JR1" });
    expect(workdayFromUrl("https://kla.wd1.myworkdayjobs.com/en-US/Search")).toEqual({ board: "kla.wd1/Search", jobId: null });
    expect(workdayFromUrl("https://jobs.lever.co/x/1")).toBeNull();
    expect(siteFromBoard("nvidia.wd5/NVIDIAExternalCareerSite")).toEqual({ host: "nvidia.wd5.myworkdayjobs.com", tenant: "nvidia", site: "NVIDIAExternalCareerSite" });
    expect(siteFromBoard("nonsense")).toBeNull();
  });

  it("understands 'Posted …' labels", () => {
    expect(daysAgo("Posted Today")).toBe(0);
    expect(daysAgo("Posted Yesterday")).toBe(1);
    expect(daysAgo("Posted 4 Days Ago")).toBe(4);
    expect(daysAgo("Posted 30+ Days Ago")).toBe(30);
    expect(daysAgo(undefined)).toBeNull();
  });

  it("collects recent tech jobs with details, newest pages only", async () => {
    const page = (offset: number) => Array.from({ length: 20 }, (_, i) => {
      const n = offset + i;
      return {
        title: n % 2 ? "Account Executive" : `Software Engineer ${n}`,
        externalPath: `/job/Austin-TX/Software-Engineer_R${n}`,
        locationsText: "Austin, TX",
        postedOn: offset < 40 ? `Posted ${n % 5} Days Ago` : "Posted 30+ Days Ago",
      };
    });
    const calls: string[] = [];
    const fetchFn = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (init?.method === "POST") {
        const { offset, limit } = JSON.parse(String(init.body));
        expect(limit).toBe(20);                                   // Workday rejects more than 20
        return new Response(JSON.stringify({ total: 500, jobPostings: page(offset) }));
      }
      if (url.endsWith("_R2")) return new Response("no", { status: 500 });   // one detail fails
      return new Response(JSON.stringify({ jobPostingInfo: {
        jobDescription: "<p>Build <b>React</b> apps. 0-2 years.</p>", location: "Austin, TX", additionalLocations: ["Remote, US"],
        startDate: "2026-12-20", externalUrl: `https://acme.wd1.myworkdayjobs.com/Careers${url.split("/Careers")[1]}`,
      } }));
    }) as unknown as typeof fetch;

    const jobs = await fetchJobs("acme.wd1/Careers", "Acme", fetchFn);
    const posts = calls.filter((c) => c.startsWith("POST"));
    expect(posts).toHaveLength(3);                                 // page 3 is all 30+ days old: stop
    expect(posts[0]).toBe("POST https://acme.wd1.myworkdayjobs.com/wday/cxs/acme/Careers/jobs");
    expect(jobs).toHaveLength(20);                                 // only the 20 engineering jobs of pages 1-2
    expect(jobs.every((j) => j.title.startsWith("Software Engineer"))).toBe(true);
    const ok = jobs.find((j) => j.externalId === "Software-Engineer_R0")!;
    expect(ok).toMatchObject({ source: "workday", company: "Acme", location: "Austin, TX · Remote, US", remote: true, postedAt: new Date("2026-12-20T12:00:00Z") });
    expect(ok.description).toContain("Build React apps");
    const failed = jobs.find((j) => j.externalId === "Software-Engineer_R2")!;
    expect(failed.description).toBe("");                           // still listed without details
    expect(failed.url).toBe("https://acme.wd1.myworkdayjobs.com/Careers/job/Austin-TX/Software-Engineer_R2");
  });

  it("reports a site that refuses", async () => {
    const fetchFn = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
    await expect(fetchJobs("acme.wd1/Careers", "Acme", fetchFn)).rejects.toThrow("HTTP 404");
  });

  it("auto-discovers Workday companies with their own cap", () => {
    const e = (company: string, url: string) => ({ id: url, company_name: company, title: "SWE", url, date_posted: 1 });
    const found = discoverBoards([
      e("NVIDIA", "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/x/SWE_1"),
      e("Micron", "https://micron.wd1.myworkdayjobs.com/External/job/x/SWE_2"),
      e("Ramp", "https://jobs.ashbyhq.com/ramp/1"),
    ], [], 120, 1);
    expect(found.map((c) => c.ats)).toEqual(["ashby", "workday"]);
    expect(found[1]).toMatchObject({ ats: "workday", board: "nvidia.wd5/NVIDIAExternalCareerSite", discovered: true });
  });
});
