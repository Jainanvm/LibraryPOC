const dns = require("dns").promises;
const https = require("https");
const net = require("net");

const MAX_URL_LENGTH = 2048;
const MAX_HTML_BYTES = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

function isPublicIPv4(address) {
  if (net.isIP(address) !== 4) return false;
  const octets = address.split(".").map(Number);
  const first = octets[0];
  const second = octets[1];
  const third = octets[2];

  if (
    first === 0 || first === 10 || first === 127 || first >= 224 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && (second === 168 || (second === 0 && third === 0) || (second === 0 && third === 2) ||
      (second === 88 && third === 99) || (second === 175 && third === 48))) ||
    (first === 198 && (second === 18 || second === 19 || (second === 51 && third === 100))) ||
    (first === 203 && second === 0 && third === 113)
  ) return false;

  return true;
}

async function resolvePublicIPv4(hostname) {
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") || net.isIP(hostname)) {
    throw new Error("Only public website hostnames can be scanned.");
  }
  const addresses = await dns.lookup(hostname, { all: true, verbatim: true });
  const ipv4Addresses = addresses.filter((address) => address.family === 4);
  if (!ipv4Addresses.length || ipv4Addresses.some((address) => !isPublicIPv4(address.address))) {
    throw new Error("This hostname does not resolve exclusively to public IPv4 addresses.");
  }
  return ipv4Addresses[0].address;
}

async function validatePageURL(value) {
  if (typeof value !== "string" || value.length > MAX_URL_LENGTH) {
    throw new Error(`URL must be a string no longer than ${MAX_URL_LENGTH} characters.`);
  }
  let url;
  try {
    url = new URL(value);
  } catch (error) {
    throw new Error("Enter a valid public HTTPS webpage URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") {
    throw new Error("Only public HTTPS URLs on the standard port can be scanned.");
  }
  url.hash = "";
  const address = await resolvePublicIPv4(url.hostname);
  return { url, address };
}

function requestPage(url, address) {
  return new Promise((resolve, reject) => {
    const request = https.request({
      hostname: url.hostname,
      servername: url.hostname,
      port: 443,
      path: url.pathname + url.search,
      method: "GET",
      headers: {
        "user-agent": "PersonalizationUseCaseLibrary/1.0 (public-page assessment)",
        accept: "text/html,application/xhtml+xml",
        "accept-encoding": "identity",
      },
      lookup(hostname, options, callback) {
        const lookupOptions = typeof options === "function" ? {} : options;
        const done = typeof options === "function" ? options : callback;
        if (lookupOptions && lookupOptions.all) {
          done(null, [{ address, family: 4 }]);
          return;
        }
        done(null, address, 4);
      },
    }, (response) => {
      const status = response.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = response.headers.location;
        response.resume();
        if (!location) reject(new Error("Page returned a redirect with no location."));
        else resolve({ redirect: location });
        return;
      }
      if (status < 200 || status >= 300) {
        response.resume();
        reject(new Error(`Page returned HTTP ${status}.`));
        return;
      }
      const contentType = String(response.headers["content-type"] || "").toLowerCase();
      if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
        response.resume();
        reject(new Error("The URL did not return an HTML page."));
        return;
      }
      const contentEncoding = String(response.headers["content-encoding"] || "identity").toLowerCase();
      const contentLength = Number(response.headers["content-length"] || 0);
      if (contentEncoding !== "identity" || contentLength > MAX_HTML_BYTES) {
        response.resume();
        reject(new Error("The page is compressed or too large to scan safely."));
        return;
      }

      const chunks = [];
      let totalBytes = 0;
      response.on("data", (chunk) => {
        totalBytes += Buffer.byteLength(chunk);
        if (totalBytes > MAX_HTML_BYTES) {
          response.destroy(new Error("The page is larger than the 1 MB scan limit."));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => resolve({ html: Buffer.concat(chunks).toString("utf8") }));
      response.on("error", reject);
    });

    request.setTimeout(REQUEST_TIMEOUT_MS, () => request.destroy(new Error("Page request timed out.")));
    request.on("error", reject);
    request.end();
  });
}

async function fetchPublicPage(value) {
  let current = value;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const { url, address } = await validatePageURL(current);
    const result = await requestPage(url, address);
    if (!Object.prototype.hasOwnProperty.call(result, "redirect")) {
      return { url: url.href, html: result.html };
    }
    if (redirects === MAX_REDIRECTS) throw new Error("The page redirected too many times.");
    current = new URL(result.redirect, url).href;
  }
  throw new Error("The page could not be fetched.");
}

function decodeEntities(value) {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return value
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, entity) => {
      if (entity[0] !== "#") return named[entity.toLowerCase()] || match;
      const hex = entity[1].toLowerCase() === "x";
      const point = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : match;
    });
}

function visibleText(markup) {
  return decodeEntities(markup
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|svg|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " "))
    .trim();
}

function getAttribute(tag, attribute) {
  const match = tag.match(new RegExp(`\\b${attribute}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match ? decodeEntities(match[1] || match[2] || match[3] || "").trim() : "";
}

function extractPageSignals(html) {
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  let description = "";
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const name = (getAttribute(tag, "name") || getAttribute(tag, "property")).toLowerCase();
    if (name === "description" || name === "og:description") {
      description = getAttribute(tag, "content");
      if (description) break;
    }
  }

  const headings = [];
  const headingPattern = /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]\s*>/gi;
  let heading;
  while ((heading = headingPattern.exec(html)) && headings.length < 8) {
    const text = visibleText(heading[1]);
    if (text && !headings.includes(text)) headings.push(text.slice(0, 180));
  }

  const callsToAction = [];
  const ctaPattern = /<(?:a|button)\b[^>]*>([\s\S]*?)<\/(?:a|button)\s*>/gi;
  let cta;
  while ((cta = ctaPattern.exec(html)) && callsToAction.length < 12) {
    const text = visibleText(cta[1]);
    if (text && text.length <= 90 && !callsToAction.includes(text)) callsToAction.push(text);
  }

  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i);
  const text = visibleText(bodyMatch ? bodyMatch[1] : html).slice(0, 7000);
  return {
    title: titleMatch ? visibleText(titleMatch[1]).slice(0, 180) : "",
    description: description.slice(0, 320),
    headings,
    callsToAction,
    text,
  };
}

function pageFetchError(error) {
  if (["SELF_SIGNED_CERT_IN_CHAIN", "DEPTH_ZERO_SELF_SIGNED_CERT", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"].includes(error.code)) {
    return "The HTTPS certificate chain could not be verified. If your network uses TLS inspection, configure Node to trust your organization’s CA certificate. Do not disable certificate verification.";
  }
  return error.message || "Could not scan this page.";
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers: { Allow: "POST" }, body: JSON.stringify({ error: "Use POST." }) };
  }

  let body;
  if (typeof event.body === "string" && event.body.length > 8192) {
    return { statusCode: 413, body: JSON.stringify({ error: "Request body is too large." }) };
  }
  try {
    body = JSON.parse(event.body || "{}");
  } catch (error) {
    return { statusCode: 400, body: JSON.stringify({ error: "Malformed JSON body." }) };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { statusCode: 400, body: JSON.stringify({ error: "Request body must be a JSON object." }) };
  }

  try {
    const page = await fetchPublicPage(body.url);
    return {
      statusCode: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
      body: JSON.stringify({ url: page.url, ...extractPageSignals(page.html) }),
    };
  } catch (error) {
    return {
      statusCode: 400,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
      body: JSON.stringify({ error: pageFetchError(error) }),
    };
  }
};
