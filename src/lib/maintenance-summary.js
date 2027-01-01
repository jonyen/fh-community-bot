// The daily maintenance reminder: what on the Maintenance Request tab still
// needs someone to act. Pure formatting; services/maintenanceSummary.js posts it.

const MAX_URGENT = 10; // new and critical
const MAX_UNASSIGNED = 5; // a short nudge each day; the sheet has the rest
const MAX_ISSUE_CHARS = 110;
const DAY_MS = 24 * 60 * 60 * 1000;
const CLOSED = new Set(["done", "completed", "resolved", "won't do"]);
const PRIORITY_RANK = { critical: 0, medium: 1, minor: 2 };

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const norm = (s) => s.trim().toLowerCase().replace(/’/g, "'");

const isCritical = (issue) => norm(issue.priority) === "critical";
// A blank status is a row nobody has triaged, unless someone is in charge.
const needsAssigning = (issue) =>
  norm(issue.status) === "need to assign" || (!issue.status.trim() && !issue.inCharge.trim());

function ageDays(issue) {
  const n = parseInt(issue.daysSinceFiled, 10);
  return Number.isFinite(n) ? n : null;
}

// The thread ts is exact. The DATE column is a UTC date, so an evening report
// carries tomorrow's; it is only the fallback for rows typed in by hand.
function isNew(issue, now) {
  const ts = Number(issue.slackRef);
  if (ts > 0) return now.getTime() - ts * 1000 < DAY_MS;
  const age = ageDays(issue);
  return age !== null && age <= 1;
}

// The tab is split by heading rows (BACKLOG, IN PROGRESS, COMPLETED) that fill
// only column A. Rows filed under COMPLETED are finished whatever their status
// cell still says.
export function actionableIssues(issues) {
  const completed = issues.findIndex((i) => norm(i.date) === "completed" && !i.description.trim());
  return (completed === -1 ? issues : issues.slice(0, completed)).filter(
    (i) => i.description.trim() && !CLOSED.has(norm(i.status))
  );
}

function byUrgency(a, b) {
  const rank = (i) => PRIORITY_RANK[norm(i.priority)] ?? 3;
  return (
    Number(needsAssigning(b)) - Number(needsAssigning(a)) ||
    rank(a) - rank(b) ||
    (ageDays(a) ?? Infinity) - (ageDays(b) ?? Infinity)
  );
}

function line(issue) {
  const flat = issue.description.replace(/\s+/g, " ").trim().replace(/^[-•]\s+/, "");
  const chars = [...flat];
  const text = chars.length > MAX_ISSUE_CHARS ? `${chars.slice(0, MAX_ISSUE_CHARS - 1).join("").trimEnd()}…` : flat;
  const age = ageDays(issue);
  const details = [
    issue.priority.trim(),
    age === null ? "" : age <= 0 ? "today" : `${age}d`,
    needsAssigning(issue) ? "unassigned" : issue.inCharge.replace(/\s+/g, " ").trim() || issue.status.trim(),
  ].filter(Boolean);
  const link = /^https:\/\/\S+$/.test(issue.slackLink) ? ` <${issue.slackLink}|thread>` : "";
  return `• ${esc(text)} _(${esc(details.join(", "))})_${link}`;
}

function section(title, issues, max) {
  if (issues.length === 0) return null;
  const lines = issues.slice(0, max).map(line);
  const more = issues.length - lines.length;
  if (more > 0) lines.push(`_…and ${more} more_`);
  return `*${title} (${issues.length})*\n${lines.join("\n")}`;
}

// Each issue is listed once, in the first section it fits.
export function formatMaintenanceSummary(issues, { now, sheetUrl }) {
  const open = actionableIssues(issues).sort(byUrgency);
  const day = now.toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York",
  });
  const title = `:wrench: *FH maintenance: ${day}*`;
  const sheet = `<${sheetUrl}|Open the sheet>`;
  if (open.length === 0) return `${title}\nNothing open. ${sheet}`;

  const fresh = open.filter((i) => isNew(i, now));
  const older = open.filter((i) => !isNew(i, now));
  const critical = older.filter(isCritical);
  const unassigned = older.filter((i) => !isCritical(i) && needsAssigning(i));
  const underway = older.length - critical.length - unassigned.length;

  return [
    `${title}\n${open.length} open, ${open.filter(needsAssigning).length} need assigning. ${sheet}`,
    section("New in the last 24 hours", fresh, MAX_URGENT),
    section("Critical", critical, MAX_URGENT),
    section("Needs assigning", unassigned, MAX_UNASSIGNED),
    underway > 0 ? `_Plus ${underway} already assigned or in progress._` : null,
  ].filter(Boolean).join("\n\n");
}
