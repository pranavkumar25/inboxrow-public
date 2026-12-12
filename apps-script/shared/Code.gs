/**
 * inboxrow — SHARED sender (enterprise option), thin executor.
 *
 * ONE script, owned by inboxrow, used by every sender who is offered it. It is
 * deployed as a web app that executes as the user accessing it, so each sender
 * authorizes it once under their own Google account and their own triggers
 * then run as them on Google's servers. inboxrow stores no Gmail token for
 * them, and nothing is created in their Drive.
 *
 * Per-user state lives in PropertiesService.getUserProperties():
 *   INBOXROW_SENDER_SECRET  issued by /api/shared-script/register
 * Deployment-wide config lives in Script Properties (set once by inboxrow):
 *   INBOXROW_BASE_URL       e.g. https://app.inboxrow.com
 *
 * Like the individual script, this holds NO sending logic and NO campaign
 * data: the app claims, renders and assembles every message; the script hands
 * each `raw` blob to Gmail one at a time and reports back. Scopes are the two
 * narrow Gmail ones (send + metadata), never full mailbox access.
 *
 * Deploy / update: see SETUP.md section 9. Triggers run the project's latest
 * saved code, so an update reaches every sender at once. Never add a scope in
 * an update: that forces every sender to re-authorize.
 */

var RUN_BUDGET_MS = 4.5 * 60 * 1000;
var SECRET_KEY = 'INBOXROW_SENDER_SECRET';

function baseUrl_() {
  return String(PropertiesService.getScriptProperties().getProperty('INBOXROW_BASE_URL') || '').replace(/\/+$/, '');
}
function secret_() {
  return String(PropertiesService.getUserProperties().getProperty(SECRET_KEY) || '');
}

/**
 * Web-app entry point, opened from inboxrow Settings with a single-use `t`
 * link. Google shows its consent screen before this runs. With granular
 * consent the sender can untick boxes, so check Gmail access works first.
 */
function doGet(e) {
  var info = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL);
  if (info.getAuthorizationStatus() === ScriptApp.AuthorizationStatus.REQUIRED) {
    return page_(needsAllHtml_(info.getAuthorizationUrl()));
  }
  var email = '';
  try {
    email = String(Gmail.Users.getProfile('me').emailAddress || '');
  } catch (err) {
    return page_(needsAllHtml_(null));
  }

  var token = e && e.parameter && e.parameter.t ? String(e.parameter.t) : '';
  if (!token) {
    // Opened without a link (or Google's consent dropped it): already linked
    // senders just see "done"; others are sent back to Settings.
    return page_(secret_() ? doneHtml_(email) : messageHtml_(
      'Almost there',
      'Go back to inboxrow and click Connect again to finish linking ' + esc_(email) + '.'
    ));
  }

  var res;
  try {
    res = UrlFetchApp.fetch(baseUrl_() + '/api/shared-script/register', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ token: token, email: email }),
      muteHttpExceptions: true,
    });
  } catch (err) {
    return page_(messageHtml_('Could not reach inboxrow', 'Try again in a minute.'));
  }
  if (res.getResponseCode() !== 200) {
    return page_(messageHtml_(
      'This link has expired',
      'Links work once and for 15 minutes. Go back to inboxrow and click Connect again.'
    ));
  }
  var secret = String(JSON.parse(res.getContentText()).secret || '');
  if (!secret) return page_(messageHtml_('Something went wrong', 'Go back to inboxrow and try again.'));

  PropertiesService.getUserProperties().setProperty(SECRET_KEY, secret);
  installTriggers_();
  return page_(doneHtml_(email));
}

function installTriggers_() {
  // getProjectTriggers() only returns THIS user's triggers on this script.
  removeTriggers_();
  ScriptApp.newTrigger('processQueue').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('checkReplies').timeBased().everyMinutes(15).create();
}

function removeTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    ScriptApp.deleteTrigger(t);
  });
}

/** The app no longer knows this sender (disconnected or switched): stop for good. */
function revoke_() {
  removeTriggers_();
  PropertiesService.getUserProperties().deleteProperty(SECRET_KEY);
}

// ── Sending ─────────────────────────────────────────────────────────────────
function processQueue() {
  if (!secret_()) return removeTriggers_();
  var lock = LockService.getUserLock();
  if (!lock.tryLock(30000)) return; // this sender's previous run is still going

  var started = Date.now();
  var gapMs = 10 * 1000;
  try {
    var max = Math.floor(RUN_BUDGET_MS / (gapMs + 2000));
    var batch = call_('get', '/api/shared-script/next-batch?max=' + max);
    if (!batch || !batch.sends || !batch.sends.length) return;
    gapMs = (Number(batch.gapSeconds) || 10) * 1000;

    for (var i = 0; i < batch.sends.length; i++) {
      var s = batch.sends[i];
      if (Date.now() - started > RUN_BUDGET_MS) return;
      if (i > 0) Utilities.sleep(gapMs);
      try {
        var result = sendRaw_(s);
        call_('post', '/api/shared-script/ingest', {
          campaignId: s.campaignId, type: 'SENT', contactId: s.contactId,
          stepOrder: s.stepOrder, threadId: result.threadId, messageId: result.messageId,
        });
      } catch (err) {
        // Quota / rate / transient: not this contact's fault. Stop the run; the
        // app re-offers the send once the claim expires.
        if (isTransientError_(err)) return;
        call_('post', '/api/shared-script/ingest', {
          campaignId: s.campaignId, type: 'FAILED', contactId: s.contactId,
          stepOrder: s.stepOrder, error: String(err),
        });
      }
    }
  } finally {
    lock.releaseLock();
  }
}

function sendRaw_(s) {
  var resource = { raw: s.raw };
  if (s.threadId) resource.threadId = String(s.threadId);
  var sent = Gmail.Users.Messages.send(resource, 'me');
  var out = {
    threadId: sent && sent.threadId ? String(sent.threadId) : String(s.threadId || ''),
    messageId: '',
  };
  if (!s.isFollowup && sent && sent.id) {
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
  if (!secret_()) return removeTriggers_();
  var started = Date.now();
  var data = call_('get', '/api/shared-script/threads-to-check');
  if (!data || !data.threads || !data.threads.length) return;
  var me = '';
  try { me = String(Gmail.Users.getProfile('me').emailAddress || '').toLowerCase(); } catch (e) {}

  for (var i = 0; i < data.threads.length; i++) {
    if (Date.now() - started > RUN_BUDGET_MS) return;
    var t = data.threads[i];
    if (!t.threadId) continue;
    var thread;
    try {
      thread = Gmail.Users.Threads.get('me', String(t.threadId), {
        format: 'metadata',
        metadataHeaders: ['From', 'X-Failed-Recipients'],
      });
    } catch (e) {
      continue; // thread deleted or unreadable
    }
    var contactEmail = String(t.email || '').toLowerCase();
    var msgs = (thread && thread.messages) || [];
    var replied = false, bounced = false;
    for (var m = 0; m < msgs.length; m++) {
      if ((msgs[m].labelIds || []).indexOf('SENT') !== -1) continue;
      var from = header_(msgs[m], 'from').toLowerCase();
      if (me && from.indexOf(me) !== -1) continue;
      var failed = header_(msgs[m], 'x-failed-recipients').toLowerCase();
      if ((contactEmail && failed.indexOf(contactEmail) !== -1) ||
          from.indexOf('mailer-daemon') !== -1 || from.indexOf('postmaster') !== -1) {
        bounced = true;
      } else if (contactEmail && from.indexOf(contactEmail) !== -1) {
        replied = true;
        break;
      }
    }
    if (replied) call_('post', '/api/shared-script/ingest', { campaignId: t.campaignId, type: 'REPLY', contactId: t.contactId });
    else if (bounced) call_('post', '/api/shared-script/ingest', { campaignId: t.campaignId, type: 'BOUNCE', contactId: t.contactId });
  }
}

function isTransientError_(err) {
  var m = String(err).toLowerCase();
  return (
    m.indexOf('too many times') !== -1 ||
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
/** Call the app with this sender's secret. A 401 means we've been disconnected. */
function call_(method, path, payload) {
  var base = baseUrl_();
  var secret = secret_();
  if (!base || !secret) return null;
  var opts = {
    method: method,
    headers: { 'X-Sender-Secret': secret },
    muteHttpExceptions: true,
  };
  if (payload) {
    opts.contentType = 'application/json';
    opts.payload = JSON.stringify(payload);
  }
  try {
    var res = UrlFetchApp.fetch(base + path, opts);
    var code = res.getResponseCode();
    if (code === 401) {
      // Only an explicit "revoked" from inboxrow uninstalls; a stray 401 (a
      // proxy, a misdeploy) must not make every sender re-authorize.
      var body = {};
      try { body = JSON.parse(res.getContentText()) || {}; } catch (e) {}
      if (body.revoked === true) revoke_();
      return null;
    }
    if (code !== 200) return null;
    return JSON.parse(res.getContentText());
  } catch (e) {
    return null;
  }
}

// ── Pages ────────────────────────────────────────────────────────────────────
function page_(html) {
  return HtmlService.createHtmlOutput(html)
    .setTitle('inboxrow sending')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function esc_(s) {
  return String(s).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
}

var PAGE_HEAD =
  '<!doctype html><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<style>' +
  'html,body{margin:0;height:100%}' +
  'body{display:flex;align-items:center;justify-content:center;' +
  'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;' +
  'background:#0b0d12;color:#e6e8ee}' +
  '.card{text-align:center;padding:40px 32px;max-width:360px}' +
  '.icon{width:56px;height:56px;border-radius:9999px;margin:0 auto 20px;' +
  'display:flex;align-items:center;justify-content:center;font-size:30px;color:#fff}' +
  'h1{font-size:19px;margin:0 0 8px}p{margin:0;color:#9aa0ac;font-size:14px;line-height:1.5}' +
  'a.btn{display:inline-block;margin-top:20px;padding:10px 18px;border-radius:8px;' +
  'background:#3b6cf6;color:#fff;text-decoration:none;font-size:14px}' +
  '</style>';

function backButton_() {
  var base = baseUrl_();
  return base
    ? '<a class="btn" target="_top" href="' + esc_(base + '/settings/google?google=connected&mode=shared') + '">Back to inboxrow</a>'
    : '';
}

function doneHtml_(email) {
  return (
    PAGE_HEAD +
    '<div class="card"><div class="icon" style="background:#1f7a3d">&#10003;</div>' +
    '<h1>Sending connected</h1>' +
    '<p>' + esc_(email) + ' is linked to inboxrow. Campaigns you launch will send from it.</p>' +
    backButton_() + '</div>' +
    '<script>try{if(window.opener)window.opener.postMessage("inboxrow:authorized","*");}catch(e){}</script>'
  );
}

function messageHtml_(title, body) {
  return (
    PAGE_HEAD +
    '<div class="card"><div class="icon" style="background:#b7791f">!</div>' +
    '<h1>' + esc_(title) + '</h1><p>' + body + '</p></div>'
  );
}

function needsAllHtml_(retryUrl) {
  var url = String(retryUrl || ScriptApp.getService().getUrl()).replace(/"/g, '&quot;');
  return (
    PAGE_HEAD +
    '<div class="card"><div class="icon" style="background:#b7791f">!</div>' +
    '<h1>All permissions are needed</h1>' +
    '<p>Sending and reply detection each need one of the boxes. ' +
    'Choose <b>Select all</b> on the next screen.</p>' +
    '<a class="btn" target="_top" href="' + url + '">Try again</a></div>'
  );
}
