import { formatMaintenanceSummary } from "../lib/maintenance-summary.js";

// Posts the daily maintenance reminder. Errors propagate so the Lambda fails
// and the digest alarm fires, rather than a morning passing silently.
export function createMaintenanceSummary({ client, sheetsService, channelId, spreadsheetId, clock = () => new Date() }) {
  async function post() {
    const issues = await sheetsService.getAllIssues();
    const text = formatMaintenanceSummary(issues, {
      now: clock(),
      sheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
    });
    await client.chat.postMessage({ channel: channelId, text, unfurl_links: false, unfurl_media: false });
  }
  return { post };
}
