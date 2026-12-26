import { describe, expect, it } from "vitest";
import { companyKey, parseConnectionsCsv, sameCompany } from "../src/connections.js";

const CSV = `Notes:
"When exporting your connection data, you may notice that some of the email addresses are missing."

First Name,Last Name,URL,Email Address,Company,Position,Connected On
Priya,Itawala,https://www.linkedin.com/in/priya,,Wayfair,Software Engineer,12 May 2026
Abhilash,Rao,https://www.linkedin.com/in/abhilash,,"Salesforce, Inc.","Manager, Release Engineering",01 Dec 2026
`;

describe("parseConnectionsCsv", () => {
  it("skips LinkedIn's notes and reads quoted fields", () => {
    const rows = parseConnectionsCsv(CSV);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual({
      firstName: "Abhilash", lastName: "Rao", url: "https://www.linkedin.com/in/abhilash", email: null,
      company: "Salesforce, Inc.", position: "Manager, Release Engineering", connectedOn: "01 Dec 2026",
    });
  });
  it("rejects a file that isn't the connections export", () => {
    expect(() => parseConnectionsCsv("name,phone\nx,y")).toThrow(/Connections.csv/);
  });
});

describe("company matching", () => {
  it("normalises names", () => {
    expect(companyKey("Salesforce, Inc.")).toBe("salesforce");
    expect(companyKey("Amazon Web Services (AWS)")).toBe("amazon web services");
  });
  it.each([
    ["Salesforce", "Salesforce, Inc.", true],
    ["Scale AI", "Scale", true],
    ["Stripe", "Stripe", true],
    ["Ramp", "Rampart Security", false],
    ["Meta", "Metabase", false],
  ])("%s vs %s -> %s", (a, b, expected) => {
    expect(sameCompany(a as string, b as string)).toBe(expected);
  });
});
