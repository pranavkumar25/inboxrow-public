/**
 * inboxrow — standalone sender (pull model), thin executor.
 *
 * This script holds NO sending logic and NO campaign data. Its configuration
 * (the app's API URLs + this campaign's ingest secret) is injected as a `CFG`
 * object in a generated header prepended ABOVE this code at deploy time, and
 * every message is assembled server-side. The script only asks the app "what
 * should I send right now?", hands each ready-made `raw` message to Gmail one at
 * a time, and reports the result. There is no template, schedule, MIME/threading
 * logic, or audience in this file — nothing here is worth reading.
 *
 * Injected `CFG` keys: campaignId, nextBatchUrl, threadsUrl, ingestUrl,
 * ingestSecret.
 */

/** The injected config. `CFG` is defined by the generated header at deploy time. */
function getConfig_() {
  return typeof CFG !== 'undefined' && CFG ? CFG : {};
}

/**
 * Web-app entry point. Deployed executeAs USER_ACCESSING / access MYSELF, so
 * only the sender can open it and it runs as them. Google shows its consent
 * screen before doGet runs; by the time we're here the Gmail scopes are granted,
 * so we install the triggers and tell the app.
 */
function doGet() {
  authorizeCore_();
  try {
    postEvent_({ type: 'AUTHORIZED' }); // flip the app UI to "live"
  } catch (e) {}
  return HtmlService.createHtmlOutput(AUTHORIZE_DONE_HTML)
    .setTitle('Sending authorized')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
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
    // per-campaign + per-account daily caps, renders each mail AND assembles the
    // full MIME — the script only sends what it's handed.
    var batch = getJson_(cfg.nextBatchUrl);
    if (!batch || !batch.sends || !batch.sends.length) return;

    var gapMs = (Number(batch.gapSeconds) || 10) * 1000;
    for (var i = 0; i < batch.sends.length; i++) {
      var s = batch.sends[i];
      if (i > 0) Utilities.sleep(gapMs); // pace: one at a time, never a burst

      try {
        var result = sendRaw_(s);
        postEvent_({
          type: 'SENT', contactId: s.contactId, email: s.email,
          stepOrder: s.stepOrder, threadId: result.threadId, messageId: result.messageId,
        });
      } catch (err) {
        // Quota / rate / transient error is not this contact's fault — stop the
        // run and let the app re-offer the send after the claim expires. Never
        // burn the contact or spam FAILED events.
        if (isTransientError_(err)) return;
        postEvent_({
          type: 'FAILED', contactId: s.contactId, email: s.email,
          stepOrder: s.stepOrder, error: String(err),
        });
      }
    }
  } finally {
    lock.releaseLock();
  }
}

/**
 * Send a server-assembled message. `s.raw` is a complete base64url MIME blob —
 * the script neither builds nor inspects it. Returns the Gmail threadId, plus
 * (for an initial send) the message's RFC Message-ID so the app can thread later
 * follow-ups on the recipient's side.
 */
function sendRaw_(s) {
  var resource = { raw: s.raw };
  if (s.threadId) resource.threadId = String(s.threadId);
  var sent = Gmail.Users.Messages.send(resource, 'me');

  var out = {
    threadId: sent && sent.threadId ? String(sent.threadId) : String(s.threadId || ''),
    messageId: '',
  };
  if (!s.isFollowup && sent && sent.id) {
    // One metadata read to capture the real Message-ID Gmail assigned, so the
    // app can build In-Reply-To / References for this contact's follow-ups.
    try {
      var meta = Gmail.Users.Messages.get('me', sent.id, {
        format: 'metadata',
        metadataHeaders: ['Message-ID'],
      });
      var hs = (meta.payload && meta.payload.headers) || [];
      for (var i = 0; i < hs.length; i++) {
        if (String(hs[i].name).toLowerCase() === 'message-id') {
          out.messageId = hs[i].value;
          break;
        }
      }
    } catch (e) {}
  }
  return out;
}

// ── Reply / bounce detection ─────────────────────────────────────────────────
function checkReplies() {
  var cfg = getConfig_();
  if (!cfg.threadsUrl) return;

  var data = getJson_(cfg.threadsUrl);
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
    if (replied) postEvent_({ type: 'REPLY', contactId: t.contactId, email: t.email });
    else if (bounced) postEvent_({ type: 'BOUNCE', contactId: t.contactId, email: t.email });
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

// ── HTTP plumbing ────────────────────────────────────────────────────────────
function getJson_(url) {
  var cfg = getConfig_();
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

function postEvent_(payload) {
  var cfg = getConfig_();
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
