/* One place for the checker's HTTP.

   Two government sites, CBIC's Tax Information portal and the ICAI NIRC vacancy
   board, send only their own leaf certificate and leave out the intermediate.
   A normal fetch then fails with UNABLE_TO_VERIFY_LEAF_SIGNATURE, which is what
   showed up in jobs.json and updates.json as "fetch failed".

   For those two hosts only, the intermediate their certificate authority
   publishes is trusted in addition to Node's own root store. Certificate and
   hostname checks stay fully on, nothing is disabled, and every other host uses
   the ordinary fetch path with no extra trust. If either site changes CA, the
   fetch fails again and the checker says so instead of guessing.
*/
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import https from "node:https";
import tls from "node:tls";

const HERE = dirname(fileURLToPath(import.meta.url));

const EXTRA_CA = {
  "taxinformation.cbic.gov.in": join(HERE, "certs", "sectigo-public-server-auth-ov-r36.pem"),
  "nirc.icai.org": join(HERE, "certs", "zerossl-rsa-dv-ca2.pem")
};

export async function getText(url, { headers = {}, timeoutMs = 25000 } = {}) {
  const caFile = EXTRA_CA[new URL(url).hostname];
  if (!caFile) {
    const res = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.text();
  }
  return scopedGet(url, caFile, headers, timeoutMs, 0);
}

function scopedGet(url, caFile, headers, timeoutMs, hop) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers,
      ca: [...tls.rootCertificates, readFileSync(caFile, "utf8")],
      rejectUnauthorized: true,
      timeout: timeoutMs
    }, (res) => {
      const code = res.statusCode || 0;
      if (code >= 300 && code < 400 && res.headers.location && hop < 3) {
        res.resume();
        resolve(scopedGet(new URL(res.headers.location, url).toString(), caFile, headers, timeoutMs, hop + 1));
        return;
      }
      if (code !== 200) { res.resume(); reject(new Error("HTTP " + code)); return; }
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => resolve(body));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
  });
}
