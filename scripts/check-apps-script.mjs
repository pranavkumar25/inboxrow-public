// Self-check for apps-script/Code.gs: runs the engine in a VM against stubbed
// Google services and a fake clock. No deps. Run: pnpm check:script
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CODE = readFileSync(join(root, "apps-script/Code.gs"), "utf8");

function load({ campaigns, batches = {}, threads = {}, authRequired = false }) {
  let now = 1_700_000_000_000;
  const log = { fetches: [], events: [], sent: [], triggers: [] };
  const ctx = {
    CFG: { baseUrl: "https://app.test", campaigns },
    Date: { now: () => now },
    Math, JSON, String, Number, Object,
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { sleep: (ms) => { now += ms; } },
    UrlFetchApp: {
      fetch(url, opts) {
        const secret = opts.headers["X-Ingest-Secret"];
        if (opts.method === "post") {
          log.events.push({ secret, ...JSON.parse(opts.payload) });
          return { getResponseCode: () => 200, getContentText: () => "{}" };
        }
        log.fetches.push({ url, secret });
        const id = url.split("/api/campaigns/")[1].split("/")[0];
        const body = url.includes("next-batch")
          ? { gapSeconds: 10, sends: batches[id] || [] }
          : { threads: threads[id] || [] };
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(body) };
      },
    },
    Gmail: {
      Users: {
        getProfile: () => ({}),
        Messages: {
          send(r) { now += 1000; log.sent.push(r.raw); return { id: "m" + log.sent.length, threadId: "t" + log.sent.length }; },
          get: () => ({ payload: { headers: [{ name: "Message-ID", value: "<x@y>" }] } }),
        },
        Threads: {
          get: (_me, id) => ({ messages: [{ payload: { headers: [{ name: "From", value: id === "replied" ? "Lead <lead@x.com>" : "me@gmail.com" }] } }] }),
        },
      },
    },
    ScriptApp: {
      AuthMode: { FULL: "FULL" },
      AuthorizationStatus: { REQUIRED: "REQUIRED", NOT_REQUIRED: "NOT_REQUIRED" },
      getAuthorizationInfo: () => ({
        getAuthorizationStatus: () => (authRequired ? "REQUIRED" : "NOT_REQUIRED"),
        getAuthorizationUrl: () => "https://auth.test/?a=1&b=2",
      }),
      getService: () => ({ getUrl: () => "https://script.test/exec" }),
      getProjectTriggers: () => [],
      deleteTrigger() {},
      newTrigger: (fn) => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => log.triggers.push(fn) }) }) }),
    },
    HtmlService: {
      XFrameOptionsMode: { ALLOWALL: 1 },
      createHtmlOutput: (html) => ({ html, setTitle() { return this; }, setXFrameOptionsMode() { return this; } }),
    },
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  return { ctx, log, elapsed: () => now - 1_700_000_000_000 };
}

const A = { id: "a", secret: "sa" };
const B = { id: "b", secret: "sb" };
const sends = (n, p) => Array.from({ length: n }, (_, i) => ({ contactId: p + i, email: `${p}${i}@x.com`, raw: p + i, stepOrder: 0 }));

// Each campaign is polled with ITS OWN secret, with a `max`, and SENT is reported per campaign.
{
  const { ctx, log } = load({ campaigns: [A, B], batches: { a: sends(2, "a"), b: sends(2, "b") } });
  ctx.processQueue();
  assert.equal(log.sent.length, 4);
  for (const f of log.fetches) {
    assert.match(f.url, /next-batch\?max=\d+$/);
    assert.equal(f.secret, f.url.includes("/a/") ? "sa" : "sb");
  }
  for (const e of log.events) assert.equal(e.secret, e.campaignId === "a" ? "sa" : "sb");
}

// A run never goes past the budget, even with more work queued than fits.
{
  const { ctx, log, elapsed } = load({ campaigns: [A, B], batches: { a: sends(40, "a"), b: sends(40, "b") } });
  ctx.processQueue();
  assert.ok(elapsed() <= 4.5 * 60 * 1000 + 11_000, `ran ${elapsed()}ms`);
  assert.ok(log.sent.length > 0 && log.sent.length < 80);
}

// doGet: partial consent shows the "allow all" page and does NOT report authorized.
{
  const { ctx, log } = load({ campaigns: [A, B], authRequired: true });
  const out = ctx.doGet();
  assert.match(out.html, /All permissions are needed/);
  assert.equal(log.events.length, 0);
  assert.equal(log.triggers.length, 0);
}

// doGet: full consent installs triggers and reports AUTHORIZED for every campaign.
{
  const { ctx, log } = load({ campaigns: [A, B] });
  const out = ctx.doGet();
  assert.match(out.html, /Sending authorized/);
  assert.deepEqual(log.triggers, ["processQueue", "checkReplies"]);
  assert.deepEqual(log.events.map((e) => [e.campaignId, e.type, e.secret]), [["a", "AUTHORIZED", "sa"], ["b", "AUTHORIZED", "sb"]]);
}

// checkReplies: a reply from the contact is reported; a thread with only our mail is not.
{
  const { ctx, log } = load({
    campaigns: [A],
    threads: { a: [{ threadId: "replied", contactId: "c1", email: "lead@x.com" }, { threadId: "quiet", contactId: "c2", email: "other@x.com" }] },
  });
  ctx.checkReplies();
  assert.deepEqual(log.events.map((e) => [e.contactId, e.type]), [["c1", "REPLY"]]);
}

console.log("apps-script engine: all checks passed");
