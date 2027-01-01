import { describe, it, expect, vi } from "vitest";
import { createMaintenanceSummary } from "../../src/services/maintenanceSummary.js";

describe("maintenance summary", () => {
  const make = (getAllIssues) => {
    const client = { chat: { postMessage: vi.fn().mockResolvedValue({ ok: true }) } };
    return { client, summary: createMaintenanceSummary({ client, sheetsService: { getAllIssues }, channelId: "CSUM", spreadsheetId: "SID" }) };
  };

  it("posts to the summary channel without link previews", async () => {
    const { client, summary } = make(vi.fn().mockResolvedValue([]));
    await summary.post();
    expect(client.chat.postMessage).toHaveBeenCalledWith({
      channel: "CSUM", text: expect.stringContaining("spreadsheets/d/SID"), unfurl_links: false, unfurl_media: false,
    });
  });

  it("fails loudly when the sheet can't be read", async () => {
    const { client, summary } = make(vi.fn().mockRejectedValue(new Error("invalid_grant")));
    await expect(summary.post()).rejects.toThrow("invalid_grant");
    expect(client.chat.postMessage).not.toHaveBeenCalled();
  });
});
