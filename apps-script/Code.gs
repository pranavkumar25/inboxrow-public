/**
 * inboxrow — standalone sender (pull model), thin executor.
 *
 * ONE script per sender: every campaign the sender runs is listed in the
 * injected `CFG`, so the sender authorizes Gmail once and later campaigns start
 * with no popup at all. The app re-pushes this file (with a fresh `CFG`) whenever
 * a campaign joins or leaves; triggers and the authorization survive that.
 *
 * This script holds NO sending logic and NO campaign data. Every message is
 * assembled server-side; the script only asks the app "what should I send right
 * now?", hands each ready-made `raw` message to Gmail one at a time, and reports
 * the result.
 *
 * Injected `CFG`: { baseUrl, campaigns: [{ id, secret }] }.
 *
 * Only the Gmail advanced service is used (never GmailApp), so the manifest can
 * ask for `gmail.modify` instead of the full `mail.google.com` scope — the
 * consent screen no longer says "permanently delete all your email".
 */

/** Apps Script kills a run at 6 min; stop starting work well before that. */
var RUN_BUDGET_MS = 4.5 * 60 * 1000;

/** The injected config. `CFG` is defined by the generated header at deploy time. */
function getConfig_() {
  var cfg = typeof CFG !== 'undefined' && CFG ? CFG : {};
  return { baseUrl: cfg.baseUrl || '', campaigns: cfg.campaigns || [] };
}

/**
 * Web-app entry point. Deployed executeAs USER_ACCESSING / access MYSELF, so
 * only the sender can open it and it runs as them. Google shows its consent
 * screen before doGet runs. With granular consent the sender can untick boxes,
 * so check every scope was granted before calling this "authorized".
 */
function doGet() {
  var info = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL);
  if (info.getAuthorizationStatus() === ScriptApp.AuthorizationStatus.REQUIRED) {
    return page_(needsAllHtml_(info.getAuthorizationUrl()));
  }
  try {
    Gmail.Users.getProfile('me'); // fails if the Gmail box was left unticked
    installTriggers();
  } catch (e) {
    return page_(needsAllHtml_(null));
  }
  var cfg = getConfig_();
  for (var i = 0; i < cfg.campaigns.length; i++) {
    postEvent_(cfg.campaigns[i], { type: 'AUTHORIZED' }); // flip the app UI to "live"
  }
  return page_(AUTHORIZE_DONE_HTML);
}

function page_(html) {
  return HtmlService.createHtmlOutput(html)
    .setTitle('inboxrow sending')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

var PAGE_HEAD =
  '<!doctype html><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<style>' +
  'html,body{margin:0;height:100%}' +
  'body{display:flex;align-items:center;justify-content:center;' +
  'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;' +
  'background:#0b0d12;color:#e6e8ee}' +
  '.card{text-align:center;padding:40px 32px;max-width:340px}' +
  '.icon{width:56px;height:56px;border-radius:9999px;margin:0 auto 20px;' +
  'display:flex;align-items:center;justify-content:center;font-size:30px;color:#fff}' +
  'h1{font-size:19px;margin:0 0 8px}p{margin:0;color:#9aa0ac;font-size:14px;line-height:1.5}' +
  'a.btn{display:inline-block;margin-top:20px;padding:10px 18px;border-radius:8px;' +
  'background:#3b6cf6;color:#fff;text-decoration:none;font-size:14px}' +
  '</style>';

var AUTHORIZE_DONE_HTML =
  PAGE_HEAD +
  '<div class="card"><div class="icon" style="background:#1f7a3d">&#10003;</div>' +
  '<h1>Sending authorized</h1>' +
  '<p>You won\'t be asked again for future campaigns. You can close this window.</p></div>' +
  '<script>try{if(window.opener)window.opener.postMessage("inboxrow:authorized","*");}catch(e){}</script>';

function needsAllHtml_(retryUrl) {
  var url = String(retryUrl || ScriptApp.getService().getUrl()).replace(/"/g, '&quot;');
  return (
    PAGE_HEAD +
    '<div class="card"><div class="icon" style="background:#b7791f">!</div>' +
    '<h1>All permissions are needed</h1>' +
    '<p>Sending, follow-ups and reply detection each need one of the boxes. ' +
    'Choose <b>Select all</b> on the next screen.</p>' +
    '<a class="btn" target="_top" href="' + url + '">Try again</a></div>'
  );
}

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('processQueue').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('checkReplies').timeBased().everyMinutes(15).create();
}

/** The sender's campaigns, starting at a different one each run so none starves. */
function rotatedCampaigns_() {
  var list = getConfig_().campaigns;
  if (!list.length) return list;
  var start = Math.floor(Date.now() / (5 * 60 * 1000)) % list.length;
  return list.slice(start).concat(list.slice(0, start));
}

function campaignUrl_(c, path) {
  return getConfig_().baseUrl + '/api/campaigns/' + encodeURIComponent(c.id) + '/' + path;
}

// ── Sending ─────────────────────────────────────────────────────────────────
function processQueue() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return; // another run already in progress

  var started = Date.now();
  var gapMs = 10 * 1000;
  try {
    var campaigns = rotatedCampaigns_();
    for (var c = 0; c < campaigns.length; c++) {
      // Only claim what this run can still send, so nothing sits claimed-but-
      // unsent until the claim expires.
      var left = RUN_BUDGET_MS - (Date.now() - started);
      var max = Math.floor(left / (gapMs + 2000));
      if (max < 1) return;

      // The app applies status, send window and the per-campaign + per-account
      // daily caps, renders each mail AND assembles the full MIME.
      var batch = getJson_(campaigns[c], campaignUrl_(campaigns[c], 'next-batch?max=' + max));
      if (!batch || !batch.sends || !batch.sends.length) continue;
      gapMs = (Number(batch.gapSeconds) || 10) * 1000;

      for (var i = 0; i < batch.sends.length; i++) {
        var s = batch.sends[i];
        if (Date.now() - started > RUN_BUDGET_MS) return;
        if (i > 0) Utilities.sleep(gapMs); // pace: one at a time, never a burst

        try {
          var result = sendRaw_(s);
          postEvent_(campaigns[c], {
            type: 'SENT', contactId: s.contactId, email: s.email,
            stepOrder: s.stepOrder, threadId: result.threadId, messageId: result.messageId,
          });
        } catch (err) {
          // Quota / rate / transient error is not this contact's fault — stop the
          // run and let the app re-offer the send after the claim expires. Never
          // burn the contact or spam FAILED events.
          if (isTransientError_(err)) return;
          postEvent_(campaigns[c], {
            type: 'FAILED', contactId: s.contactId, email: s.email,
            stepOrder: s.stepOrder, error: String(err),
          });
        }
      }
      if (c < campaigns.length - 1) Utilities.sleep(gapMs); // keep pacing across campaigns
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
      out.messageId = header_(meta, 'message-id');
    } catch (e) {}
  }
  return out;
}

function header_(message, name) {
  var hs = (message && message.payload && message.payload.headers) || [];
  for (var i = 0; i < hs.length; i++) {
    if (String(hs[i].name).toLowerCase() === name) return String(hs[i].value || '');
  }
  return '';
}

// ── Reply / bounce detection ─────────────────────────────────────────────────
function checkReplies() {
  var started = Date.now();
  var campaigns = rotatedCampaigns_();
  for (var c = 0; c < campaigns.length; c++) {
    var data = getJson_(campaigns[c], campaignUrl_(campaigns[c], 'threads-to-check'));
    if (!data || !data.threads || !data.threads.length) continue;

    for (var i = 0; i < data.threads.length; i++) {
      if (Date.now() - started > RUN_BUDGET_MS) return;
      var t = data.threads[i];
      if (!t.threadId) continue;

      var thread;
      try {
        thread = Gmail.Users.Threads.get('me', String(t.threadId), {
          format: 'metadata',
          metadataHeaders: ['From'],
        });
      } catch (e) {
        continue; // thread deleted or unreadable
      }

      var contactEmail = String(t.email || '').toLowerCase();
      var msgs = (thread && thread.messages) || [];
      var replied = false, bounced = false;
      for (var m = 0; m < msgs.length; m++) {
        var from = header_(msgs[m], 'from').toLowerCase();
        if (from.indexOf('mailer-daemon') !== -1 || from.indexOf('postmaster') !== -1) {
          bounced = true;
        } else if (contactEmail && from.indexOf(contactEmail) !== -1) {
          replied = true;
          break;
        }
      }
      // REPLY / BOUNCE auto-exit the contact from all remaining follow-ups.
      if (replied) postEvent_(campaigns[c], { type: 'REPLY', contactId: t.contactId, email: t.email });
      else if (bounced) postEvent_(campaigns[c], { type: 'BOUNCE', contactId: t.contactId, email: t.email });
    }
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
// Every call carries the campaign's OWN secret, so each campaign stays
// separately authenticated even though they share one script.
function getJson_(campaign, url) {
  if (!getConfig_().baseUrl) return null;
  try {
    var res = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: { 'X-Ingest-Secret': String(campaign.secret || '') },
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() !== 200) return null;
    return JSON.parse(res.getContentText());
  } catch (e) {
    return null;
  }
}

function postEvent_(campaign, payload) {
  var base = getConfig_().baseUrl;
  if (!base) return;
  try {
    UrlFetchApp.fetch(base + '/api/ingest', {
      method: 'post',
      contentType: 'application/json',
      headers: { 'X-Ingest-Secret': String(campaign.secret || '') },
      payload: JSON.stringify(Object.assign({ campaignId: campaign.id }, payload)),
      muteHttpExceptions: true,
    });
  } catch (e) {}
}
