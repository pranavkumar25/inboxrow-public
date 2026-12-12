import type { gmail_v1 } from "googleapis";
import type { PreparedSend } from "@/server/sendBatch";
import { SEND_KEY_HEADER } from "@/server/sendBatch";
import { headerValue } from "@/server/gmail/classify";
import { isNotFound } from "@/server/gmail/errors";

export type SendResult = {
  gmailId: string;
  threadId: string;
  /** RFC Message-ID, captured for initial sends so follow-ups thread. */
  messageId: string | null;
};

/** The RFC Message-ID Gmail assigned to a sent message (null if unreadable). */
async function readMessageId(gmail: gmail_v1.Gmail, id: string): Promise<string | null> {
  try {
    const { data } = await gmail.users.messages.get({
      userId: "me",
      id,
      format: "metadata",
      metadataHeaders: ["Message-ID"],
    });
    return headerValue(data, "message-id") || null;
  } catch {
    return null;
  }
}

/**
 * Hand one server-assembled message to Gmail. Exactly what the Apps Script
 * does today (Gmail.Users.Messages.send with the same `raw`), just from the
 * server, so the delivered message is identical.
 *
 * A follow-up whose thread the user has since deleted would fail with 404;
 * it is resent once without the threadId (it still threads on the recipient's
 * side through In-Reply-To / References in `raw`).
 */
export async function sendPrepared(
  gmail: gmail_v1.Gmail,
  s: PreparedSend,
): Promise<SendResult> {
  const threadId = s.threadId || undefined;
  let data: gmail_v1.Schema$Message;
  try {
    ({ data } = await gmail.users.messages.send({
      userId: "me",
      requestBody: { raw: s.raw, ...(threadId ? { threadId } : {}) },
    }));
  } catch (err) {
    if (!threadId || !isNotFound(err)) throw err;
    ({ data } = await gmail.users.messages.send({
      userId: "me",
      requestBody: { raw: s.raw },
    }));
  }
  const gmailId = String(data.id ?? "");
  const out: SendResult = {
    gmailId,
    threadId: String(data.threadId ?? threadId ?? ""),
    messageId: null,
  };
  if (!s.isFollowup && gmailId) out.messageId = await readMessageId(gmail, gmailId);
  return out;
}

/** How far back the Sent-mail check looks, and how many recent sends it reads. */
const LOOKUP_SLACK_MS = 2 * 60 * 1000;
const LOOKUP_MAX = 25;

/**
 * Was a message carrying this X-Inboxrow-Send key already sent? Used before
 * re-sending a contact whose previous attempt ended with no clear answer.
 *
 * gmail.metadata can't search (`q`), so this reads the newest SENT messages,
 * newest first, and stops once it passes the attempt time.
 */
export async function findSentByKey(
  gmail: gmail_v1.Gmail,
  key: string,
  attemptAt: Date,
): Promise<SendResult | null> {
  const { data } = await gmail.users.messages.list({
    userId: "me",
    labelIds: ["SENT"],
    maxResults: LOOKUP_MAX,
  });
  const floor = attemptAt.getTime() - LOOKUP_SLACK_MS;
  for (const m of data.messages ?? []) {
    if (!m.id) continue;
    let meta: gmail_v1.Schema$Message;
    try {
      ({ data: meta } = await gmail.users.messages.get({
        userId: "me",
        id: m.id,
        format: "metadata",
        metadataHeaders: [SEND_KEY_HEADER, "Message-ID"],
      }));
    } catch {
      continue;
    }
    if (Number(meta.internalDate ?? 0) < floor) break;
    if (headerValue(meta, SEND_KEY_HEADER) === key) {
      return {
        gmailId: m.id,
        threadId: String(meta.threadId ?? m.threadId ?? ""),
        messageId: headerValue(meta, "message-id") || null,
      };
    }
  }
  return null;
}
