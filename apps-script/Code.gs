/**
 * Gmail Campaigns — bound Apps Script sender (pull model).
 *
 * The web app (its database) owns the schedule and the audience. This script is
 * a thin executor: every few minutes it asks the app "what should I send RIGHT
 * NOW?", sends those mails ONE AT A TIME with a pause between each, and reports
 * every result back. It renders nothing and stores no contact state locally —
 * so the app can add or remove people and time follow-ups freely, and the
 * script can never bulk-blast, duplicate, or mis-send.
 *
 * Behavior:
 *   • Sends are individual + paced (`gapSeconds` between each, from the app).
 *   • A quota / rate / transient error STOPS the run. The contact is neither
 *     failed nor re-sent — the app re-offers it once its claim expires.
 *   • Only genuine per-recipient errors report FAILED (→ auto-exit in the app).
 *
 * Config tab keys used: campaignId, nextBatchUrl, threadsUrl, ingestUrl,
 * ingestSecret, fromName, fromAlias.
 */

var CONFIG_SHEET = 'Config';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Campaign')
    .addItem('Authorize + install triggers', 'authorize')
    .addItem('Send now (process queue)', 'processQueue')
    .addItem('Check replies', 'checkReplies')
    .addToUi();
}

/**
 * Web-app entry point. This script is deployed as a web app (executeAs the
 * accessing user, access = owner only) so the sender can authorize sending from
 * a popup INSIDE the app — no need to open the Sheet and hunt the menu. Google
 * shows its consent screen before doGet runs; by the time we're here the Gmail
 * scopes are granted, so we just install the triggers and tell the app.
 */
function doGet() {
  authorizeCore_();
  try {
    postEvent_(getConfig_(), { type: 'AUTHORIZED' }); // flip the app UI to "live"
  } catch (e) {}
  return HtmlService.createHtmlOutput(AUTHORIZE_DONE_HTML)
    .setTitle('Sending authorized')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** First-run from the Sheet menu: same effect as the popup, with a toast. */
function authorize() {
  authorizeCore_();
  SpreadsheetApp.getActiveSpreadsheet().toast('Authorized. Sending is now live.', 'Campaign', 5);
}

/** Forces OAuth consent for Gmail (via getAliases) and schedules the triggers. */
function authorizeCore_() {
  GmailApp.getAliases();
  installTriggers();
}

var AUTHORIZE_DONE_HTML =
  '<!doctype html><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<style>' +
  'html,body{margin:0;height:100%}' +
  'body{display:flex;align-items:center;justify-content:center;' +
  'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;' +
  'background:#0b0d12;color:#e6e8ee}' +
  '.card{text-align:center;padding:40px 32px;max-width:340px}' +
  '.check{width:56px;height:56px;border-radius:9999px;margin:0 auto 20px;' +
  'background:#1f7a3d;display:flex;align-items:center;justify-content:center;' +
  'font-size:30px;color:#fff}' +
  'h1{font-size:19px;margin:0 0 8px}p{margin:0;color:#9aa0ac;font-size:14px;line-height:1.5}' +
  '</style>' +
  '<div class="card"><div class="check">&#10003;</div>' +
  '<h1>Sending authorized</h1>' +
  '<p>Your campaign is now live. You can close this window and return to the app.</p></div>' +
  '<script>try{if(window.opener)window.opener.postMessage("inboxrow:authorized","*");}catch(e){}</script>';

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('processQueue').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('checkReplies').timeBased().everyMinutes(15).create();
}

// ── Sending ─────────────────────────────────────────────────────────────────
function processQueue() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return; // another run already in progress

  try {
    var cfg = getConfig_();
    if (!cfg.nextBatchUrl) return;

    // Ask the app what's due right now. It applies status, send window and the
    // per-campaign + per-account daily caps, and hands back rendered mail.
    var batch = getJson_(cfg.nextBatchUrl, cfg);
    if (!batch || !batch.sends || !batch.sends.length) return;

    var gapMs = (Number(batch.gapSeconds) || 10) * 1000;
    for (var i = 0; i < batch.sends.length; i++) {
      var s = batch.sends[i];
      if (i > 0) Utilities.sleep(gapMs); // pace: one at a time, never a burst

      try {
        var threadId = sendOne_(cfg, s);
        postEvent_(cfg, {
          type: 'SENT', contactId: s.contactId, email: s.email,
          stepOrder: s.stepOrder, threadId: threadId,
        });
      } catch (err) {
        // Quota / rate / transient error is not this contact's fault — stop the
        // run and let the app re-offer the send after the claim expires. Never
        // burn the contact or spam FAILED events.
        if (isTransientError_(err)) return;
        postEvent_(cfg, {
          type: 'FAILED', contactId: s.contactId, email: s.email,
          stepOrder: s.stepOrder, error: String(err),
        });
      }
    }
  } finally {
    lock.releaseLock();
  }
}

function sendOne_(cfg, s) {
  var options = { htmlBody: s.html };
  if (cfg.fromName) options.name = String(cfg.fromName);
  if (cfg.fromAlias) options.from = String(cfg.fromAlias); // verified send-as

  // Follow-ups thread into the existing conversation but must still be addressed
  // TO the contact. GmailApp's thread.reply() replies to the *sender of the last
  // message* — which, until the contact replies, is US — so it would mail the
  // follow-up back to ourselves. Send an explicit reply to s.email instead,
  // threaded via the Gmail API's threadId + In-Reply-To/References headers.
  if (s.isFollowup && s.threadId) {
    var thread = GmailApp.getThreadById(String(s.threadId));
    if (thread) {
      sendThreadedReply_(cfg, s, thread);
      return String(s.threadId);
    }
  }

  // Initial send via a draft so Gmail hands back the message — and therefore the
  // thread id — deterministically.
  var sentMsg = GmailApp.createDraft(s.email, s.subject, s.plain, options).send();
  try {
    return sentMsg.getThread().getId();
  } catch (e) {
    var found = GmailApp.search('in:sent to:' + s.email + ' newer_than:1d', 0, 1);
    return found && found.length ? found[0].getId() : '';
  }
}

/**
 * Send a follow-up addressed to the contact (s.email) while keeping it inside
 * the original thread. Uses the Gmail advanced service so we can set the To,
 * From (verified send-as), and RFC threading headers explicitly — GmailApp's
 * thread.reply() can't target an arbitrary recipient, and always replies to the
 * last sender (us), which is what mailed follow-ups back to the account owner.
 */
function sendThreadedReply_(cfg, s, thread) {
  var msgs = thread.getMessages();
  var last = msgs[msgs.length - 1];

  // Pull the RFC Message-ID / References off the last message so the follow-up
  // threads on the recipient's side too, not just via Gmail's threadId.
  var meta = Gmail.Users.Messages.get('me', last.getId(), {
    format: 'metadata',
    metadataHeaders: ['Message-ID', 'References', 'Subject'],
  });
  var headers = {};
  var hs = (meta.payload && meta.payload.headers) || [];
  for (var i = 0; i < hs.length; i++) {
    headers[String(hs[i].name).toLowerCase()] = hs[i].value;
  }

  var msgId = headers['message-id'] || '';
  var references = (headers['references'] ? headers['references'] + ' ' : '') + msgId;
  var subject = headers['subject'] || last.getSubject() || '';
  if (!/^\s*re:/i.test(subject)) subject = 'Re: ' + subject;

  // Own address for the From header when no verified alias is set. Read it via
  // the Gmail API (covered by the granted mail scope) — NOT Session.getActiveUser(),
  // which needs userinfo.email (not granted) and throws on every send.
  var fromAddr = cfg.fromAlias ? String(cfg.fromAlias) : Gmail.Users.getProfile('me').emailAddress;
  var fromHeader = cfg.fromName
    ? mimeWord_(String(cfg.fromName)) + ' <' + fromAddr + '>'
    : fromAddr;

  var lines = [
    'From: ' + fromHeader,
    'To: ' + s.email,
    'Subject: ' + mimeSubject_(subject),
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ];
  if (msgId) {
    lines.push('In-Reply-To: ' + msgId);
    lines.push('References: ' + references);
  }
  var raw = lines.join('\r\n') + '\r\n\r\n' +
    Utilities.base64Encode(s.html, Utilities.Charset.UTF_8);

  Gmail.Users.Messages.send(
    {
      raw: Utilities.base64EncodeWebSafe(raw, Utilities.Charset.UTF_8),
      threadId: String(s.threadId),
    },
    'me'
  );
}

/** RFC 2047-encode a display name only when it isn't plain ASCII. */
function mimeWord_(text) {
  if (/^[\x20-\x7E]*$/.test(text) && text.indexOf('"') === -1) {
    return '"' + text + '"';
  }
  return '=?UTF-8?B?' + Utilities.base64Encode(text, Utilities.Charset.UTF_8) + '?=';
}

/** RFC 2047-encode a Subject only when it carries non-ASCII characters. */
function mimeSubject_(text) {
  if (/^[\x20-\x7E]*$/.test(text)) return text;
  return '=?UTF-8?B?' + Utilities.base64Encode(text, Utilities.Charset.UTF_8) + '?=';
}

// ── Reply / bounce detection ─────────────────────────────────────────────────
function checkReplies() {
  var cfg = getConfig_();
  if (!cfg.threadsUrl) return;

  var data = getJson_(cfg.threadsUrl, cfg);
  if (!data || !data.threads || !data.threads.length) return;

  for (var i = 0; i < data.threads.length; i++) {
    var t = data.threads[i];
    if (!t.threadId) continue;

    var thread = GmailApp.getThreadById(String(t.threadId));
    if (!thread) continue;

    var contactEmail = String(t.email || '').toLowerCase();
    var msgs = thread.getMessages();
    var replied = false, bounced = false;
    for (var m = 0; m < msgs.length; m++) {
      var from = msgs[m].getFrom().toLowerCase();
      if (from.indexOf('mailer-daemon') !== -1 || from.indexOf('postmaster') !== -1) {
        bounced = true;
      } else if (contactEmail && from.indexOf(contactEmail) !== -1) {
        replied = true;
        break;
      }
    }
    // REPLY / BOUNCE auto-exit the contact from all remaining follow-ups.
    if (replied) postEvent_(cfg, { type: 'REPLY', contactId: t.contactId, email: t.email });
    else if (bounced) postEvent_(cfg, { type: 'BOUNCE', contactId: t.contactId, email: t.email });
  }
}

// ── Transient error detection ────────────────────────────────────────────────
function isTransientError_(err) {
  var m = String(err).toLowerCase();
  return (
    m.indexOf('too many times') !== -1 ||   // "Service invoked too many times ..."
    m.indexOf('limit exceeded') !== -1 ||
    m.indexOf('quota') !== -1 ||
    m.indexOf('rate') !== -1 ||
    m.indexOf('try again later') !== -1 ||
    m.indexOf('timed out') !== -1 ||
    m.indexOf('timeout') !== -1 ||
    m.indexOf('temporarily') !== -1 ||
    m.indexOf('server error') !== -1 ||
    m.indexOf('service unavailable') !== -1
  );
}

// ── HTTP + config plumbing ───────────────────────────────────────────────────
function getJson_(url, cfg) {
  try {
    var res = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: { 'X-Ingest-Secret': String(cfg.ingestSecret || '') },
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() !== 200) return null;
    return JSON.parse(res.getContentText());
  } catch (e) {
    return null;
  }
}

function postEvent_(cfg, payload) {
  if (!cfg.ingestUrl) return;
  try {
    UrlFetchApp.fetch(cfg.ingestUrl, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'X-Ingest-Secret': String(cfg.ingestSecret || '') },
      payload: JSON.stringify(Object.assign({ campaignId: cfg.campaignId }, payload)),
      muteHttpExceptions: true,
    });
  } catch (e) {}
}

function getConfig_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG_SHEET);
  var rows = sh.getDataRange().getValues();
  var cfg = {};
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] !== '' && rows[i][0] != null) cfg[String(rows[i][0]).trim()] = rows[i][1];
  }
  return cfg;
}
