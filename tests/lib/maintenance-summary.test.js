import { describe, it, expect } from "vitest";
import { actionableIssues, formatMaintenanceSummary } from "../../src/lib/maintenance-summary.js";

const NOW = new Date("2026-12-31T13:00:00Z"); // 8 AM New York
const issue = (o) => ({
  date: "12/1/2026", submitter: "Sam", description: "Leak", priority: "Minor", daysSinceFiled: "30",
  inCharge: "", status: "Need to Assign", slackRef: "", slackLink: "", ...o,
});
const heading = (date) => issue({ date, description: "", priority: "", daysSinceFiled: "", status: "" });
const format = (issues) => formatMaintenanceSummary(issues, { now: NOW, sheetUrl: "https://sheet" });

describe("actionableIssues", () => {
  it("drops headings, closed statuses and everything under COMPLETED", () => {
    const kept = actionableIssues([
      heading("BACKLOG"),
      issue({ description: "open" }),
      issue({ description: "blank status", status: "" }),
      issue({ status: "Done" }), issue({ status: "Won't Do" }), issue({ status: "Won’t do " }),
      heading("IN PROGRESS"),
      issue({ description: "underway", status: "In Progress" }),
      heading("COMPLETED"),
      issue({ description: "stale status", status: "Need to Assign" }),
    ]);
    expect(kept.map((i) => i.description)).toEqual(["open", "blank status", "underway"]);
  });
});

describe("formatMaintenanceSummary", () => {
  it("lists each issue once, in the first section it fits", () => {
    const text = format([
      issue({ description: "old minor" }),
      issue({ description: "old critical", priority: "Critical", status: "In Progress", inCharge: "Fred" }),
      issue({ description: "new critical", priority: "Critical", slackRef: String(NOW.getTime() / 1000 - 3600), daysSinceFiled: "0" }),
      issue({ description: "assigned", status: "Assigned", inCharge: "Del" }),
    ]);
    expect(text).toContain("FH maintenance: Thu, Dec 31");
    expect(text).toContain("4 open, 2 need assigning.");
    expect(text).toContain("*New in the last 24 hours (1)*\n• new critical _(Critical, today, unassigned)_");
    expect(text).toContain("*Critical (1)*\n• old critical _(Critical, 30d, Fred)_");
    expect(text).toContain("*Needs assigning (1)*\n• old minor");
    expect(text).toContain("Plus 1 already assigned or in progress");
    expect(text).not.toContain("• assigned");
  });

  it("uses the thread time over the sheet date, and the date when there is no thread", () => {
    const text = format([
      issue({ description: "25h ago", slackRef: String(NOW.getTime() / 1000 - 25 * 3600), daysSinceFiled: "0" }),
      issue({ description: "typed in", daysSinceFiled: "1" }),
    ]);
    expect(text).toContain("*New in the last 24 hours (1)*\n• typed in");
  });

  it("puts higher priority first, then newest, and caps a section", () => {
    const text = format([
      ...Array.from({ length: 11 }, (_, i) => issue({ description: `minor ${i}`, daysSinceFiled: String(50 - i) })),
      issue({ description: "medium", priority: "Medium", daysSinceFiled: "90" }),
    ]);
    expect(text).toContain("*Needs assigning (12)*\n• medium");
    expect(text.indexOf("minor 10")).toBeLessThan(text.indexOf("minor 9"));
    expect(text).toContain("_…and 7 more_");
  });

  it("flattens, shortens and escapes report text, and links the thread", () => {
    const text = format([issue({ description: `- <!channel> a\nb ${"x".repeat(200)}`, slackLink: "https://slack/p1" })]);
    expect(text).toContain("• &lt;!channel&gt; a b xxx");
    expect(text).toContain("x… _(Minor, 30d, unassigned)_ <https://slack/p1|thread>");
  });

  it("says so when nothing is open", () => {
    expect(format([issue({ status: "Done" })])).toContain("Nothing open.");
  });
});
