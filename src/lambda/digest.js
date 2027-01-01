// src/lambda/digest.js
// Two kinds of scheduled post, chosen by the schedule's input.
// Daily 8 AM ("maintenance"): the open-maintenance reminder.
// Monday and Friday 8 AM: posts the weekday (Mon–Thu) or weekend (Fri–Sun)
// living digest. Later bookings edit it in
// place (see services/livingDigest.js).
import { getDeps } from "./clients.js";
import { log } from "../lib/logger.js";

export async function handler(event) {
  const { livingDigest, maintenanceSummary } = getDeps();
  if (event?.period === "maintenance") {
    if (!maintenanceSummary) {
      log.warn("maintenance summary skipped: MAINTENANCE_SUMMARY_CHANNEL not set");
      return;
    }
    await maintenanceSummary.post();
    return;
  }
  if (!livingDigest) {
    log.warn("digest skipped: RESERVATIONS_CHANNEL_ID not set");
    return;
  }
  await livingDigest.post(event?.period === "weekend" ? "weekend" : "weekday");
}
