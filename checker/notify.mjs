/* Tells you about NEW vacancies on your phone.

   Compares the list from before this run with the list after it. Anything new,
   fresh (not a stale copy), trainee-level and in Delhi NCR is sent to you on
   Telegram. No Telegram keys set? It prints what it would have sent.

   Run: node checker/notify.mjs <previous-jobs.json> <jobs.json>
   The workflow copies jobs.json to $RUNNER_TEMP before check.mjs overwrites it, and
   passes that copy as the first argument; run by hand, any earlier copy will do.
   Needs (as GitHub secrets): TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.
   TEST_ALERT=1 sends a short test message so you can see it works. */
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const esc = (s) => String(s || "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
/* The same message with the tags and the entities taken back out, for the run log
   when there is no Telegram to send it to. */
const plain = (s) => String(s || "").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/* Pure: which postings are new and worth a message? */
export function newVacancies(prev, next) {
  if (!prev || !Array.isArray(prev.jobs) || !prev.jobs.length) return []; // first run: never flood
  const had = new Set(prev.jobs.map((j) => j.id));
  return (next.jobs || []).filter((j) =>
    j && !had.has(j.id) && !j.stale && !j.unclear && (j.ncr === true || (j.ncr === undefined && !j.location))
  );
}
export function messageFor(list) {
  const kind = (t) => (t === "articleship" ? "Articleship" : "Industrial training");
  const head = `<b>${list.length} new ${list.length === 1 ? "vacancy" : "vacancies"} in ArticleTrail</b>`;
  const lines = list.slice(0, 10).map((j) =>
    `\n\n<b>${esc(j.company)}</b> · ${kind(j.type)}\n${esc(j.title)}${j.location ? " · " + esc(j.location) : ""}${j.url ? `\n<a href="${esc(j.url)}">Open the posting</a>` : ""}`);
  const more = list.length > 10 ? `\n\n…and ${list.length - 10} more in the app.` : "";
  return head + lines.join("") + more;
}
async function send(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) { console.log("Telegram is not set up (TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is missing). Message would be:\n" + plain(text)); return false; }
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true })
  });
  if (!res.ok) throw new Error("Telegram said HTTP " + res.status + " " + (await res.text()).slice(0, 120));
  return true;
}
async function main() {
  const [prevPath, nextPath] = process.argv.slice(2);
  const read = (p) => { try { return p && existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null; } catch (e) { return null; } };
  if (process.env.TEST_ALERT) {
    const ok = await send("<b>ArticleTrail alerts are on.</b>\nYou will get a message like this when a new articleship or industrial training vacancy appears in Delhi NCR.");
    console.log(ok ? "Test message sent." : "Test message not sent: Telegram is not set up.");
  }
  const list = newVacancies(read(prevPath), read(nextPath) || { jobs: [] });
  if (!list.length) { console.log("No new vacancies to report."); return; }
  const ok = await send(messageFor(list));
  const count = `${list.length} new ${list.length === 1 ? "vacancy" : "vacancies"}`;
  console.log(`${count} ${ok ? "sent to Telegram" : "found (Telegram not set up)"}.`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
