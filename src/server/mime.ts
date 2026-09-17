/**
 * Server-side RFC 2822 message assembly for the pull-model sender.
 *
 * This used to live in the Apps Script (its `sendThreadedReply_` / `mimeWord_` /
 * `mimeSubject_`). Moving it here keeps the sending engine's know-how — how a
 * follow-up is threaded, how headers are encoded — on our servers, out of the
 * script that runs in the user's Google account. The script now just hands the
 * opaque `raw` blob this produces to Gmail's API.
 */
import { randomUUID } from "crypto";

export type RawMimeInput = {
  to: string;
  subject: string;
  html: string;
  plain: string;
  /**
   * From address — a verified send-as alias or the sender's own Gmail. Empty ⇒
   * omit the From header so Gmail defaults to the authenticated (sending) user.
   */
  fromAddr: string;
  fromName?: string | null;
  /**
   * The thread root's RFC Message-ID. Present only for follow-ups — it threads
   * the reply on the recipient's side via In-Reply-To / References. Absent (or a
   * legacy contact with no captured Message-ID) → a plain, unthreaded message;
   * Gmail still groups it on the sender's side via the send-time threadId.
   */
  inReplyTo?: string | null;
  /**
   * Extra raw header lines ("Name: value"), appended before Content-Type.
   * Used by transactional mail for `Auto-Submitted`; campaign sends omit it.
   */
  extraHeaders?: string[];
};

const isAscii = (text: string): boolean => /^[\x20-\x7E]*$/.test(text);

/** RFC 2047-encode a Subject only when it carries non-ASCII characters. */
function encodeSubject(text: string): string {
  if (isAscii(text)) return text;
  return `=?UTF-8?B?${Buffer.from(text, "utf8").toString("base64")}?=`;
}

/** RFC 2047-encode a display name; quote plain-ASCII names, B-encode the rest. */
function encodeDisplayName(text: string): string {
  if (isAscii(text) && !text.includes('"')) return `"${text}"`;
  return `=?UTF-8?B?${Buffer.from(text, "utf8").toString("base64")}?=`;
}

/** base64 a UTF-8 string, wrapped at 76 chars per RFC 2045. */
function base64Body(text: string): string {
  return Buffer.from(text, "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
}

/**
 * Build a ready-to-send message and return it base64url-encoded for the Gmail
 * API's `raw` field. multipart/alternative (plain + HTML) for deliverability.
 */
export function buildRawMime(input: RawMimeInput): string {
  const boundary = `=_inboxrow_${randomUUID()}`;
  const headers = [`To: ${input.to}`, `Subject: ${encodeSubject(input.subject)}`];
  if (input.fromAddr) {
    headers.unshift(
      `From: ${
        input.fromName
          ? `${encodeDisplayName(String(input.fromName))} <${input.fromAddr}>`
          : input.fromAddr
      }`,
    );
  }
  headers.push("MIME-Version: 1.0");
  if (input.inReplyTo) {
    headers.push(`In-Reply-To: ${input.inReplyTo}`);
    headers.push(`References: ${input.inReplyTo}`);
  }
  for (const line of input.extraHeaders ?? []) headers.push(line);
  headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);

  const body = [
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64Body(input.plain),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64Body(input.html),
    `--${boundary}--`,
  ];

  const mime = headers.join("\r\n") + "\r\n\r\n" + body.join("\r\n");
  return Buffer.from(mime, "utf8").toString("base64url");
}
