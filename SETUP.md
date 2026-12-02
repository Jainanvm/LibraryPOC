# Setup guide: repo, hosting, AI features, and maintaining the library at scale

The site itself is a **static site** — HTML/CSS/JS, no database. AI-powered
problem matching and webpage analysis call a small serverless function that
in turn calls an LLM. Those features have usage-based costs; see the cost
summary at the bottom. Everything else stays at €0.

Everything below assumes basic git/GitHub familiarity, but no deeper
backend experience — there's nothing to run or babysit, only to configure
once.

---

## 1. Get the code into a GitHub repo

1. Create a new repository on GitHub (e.g. `personalization-use-case-library`).
2. Push this project to it:

   ```bash
   cd personalization-library
   git init
   git add .
   git commit -m "Initial personalization use case library"
   git branch -M main
   git remote add origin https://github.com/<your-org-or-user>/<repo-name>.git
   git push -u origin main
   ```

That's the entire "backend setup" for the code itself — GitHub is just
where the source lives; hosting happens in step 2.

---

## 2. Hosting: two supported paths

### Path A — Netlify (recommended for AI features)

AI-powered problem matching and page analysis need a server-side function
(so your Generative Engine API key never ends up in the browser). GitHub Pages can't
run server code, so if you want those features, host on Netlify instead — it
serves the static site **and** the function together, still deploys straight
from your GitHub repo, and is still free at this scale.

1. Go to [app.netlify.com](https://app.netlify.com) and sign up (free —
   GitHub login works).
2. **Add a new site → Import an existing project → GitHub**, pick this repo.
3. Build settings: leave the build command **empty**, publish directory
   `.` (these are already set in `netlify.toml`, so Netlify should
   pre-fill them correctly).
4. Deploy. You'll get a URL like `https://your-site-name.netlify.app`
   within about a minute.
5. Every push to `main` redeploys automatically, including the function.

This also gives you free deploy previews for every pull request — handy
for reviewing a batch of new use cases before they go live.

### Path B — GitHub Pages (simpler, but no AI features)

If you don't want the AI features (the free keyword search and all
the filters still work great without it), GitHub Pages is the simplest
option and needs no third-party sign-up:

1. In the repo, go to **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **Deploy from a branch**.
3. Branch: **main**, folder: **/ (root)**. Save.
4. Wait ~1 minute for the live URL to appear at the top of that page.

You can switch from Path B to Path A later at any time without changing
any code — the AI matching and URL analysis features simply fail gracefully (with a message
pointing back to this doc) until it's deployed on a platform that runs
the function and has the API key configured.

**Other free alternatives to Netlify** that also run serverless functions:
Vercel and Cloudflare Pages both work, but the function in this repo is
written specifically for Netlify's function format. Porting it to Vercel
or Cloudflare Pages Functions is a small, mechanical change (same fetch
call to the Generative Engine API, different request/response wrapper) if you'd
rather standardize on one of those instead.

### Optional: custom domain

Both Netlify and GitHub Pages support a custom domain
(e.g. `personalization.yourfirm.com`) for free — you only pay if you don't
already own the domain.

---

## 3. AI-powered matching — setup

This powers both the optional **Match my situation** action beside the
library search and the URL-to-opportunity scan. Problem matching ranks
library cases from a written challenge. URL analysis sends the extracted
public page title, description, headings, calls to action, and text to
Capgemini Generative Engine to rank library cases and suggest a few
page-personalization changes. Avoid scanning pages containing confidential information. The
page content is not saved by this app.

### How it works

`netlify/functions/diagnose.js` is a small serverless function. It sends
the problem text or page snapshot and a structured use-case catalog to
Capgemini Generative Engine through its OpenAI-compatible Chat Completions
API. A tool call returns structured JSON: ranked use-case ids
with rationales, and for page analysis a few actionable personalization
ideas grounded in the page snapshot and catalog. Page analysis uses web
cases and includes their tactics, customer moments, data needs, tools, and
KPIs to make the recommendations more concrete.

Your API key lives only in the server-side runtime environment (Netlify's
environment variables in production), never in the browser or the repo.

### Setup steps

1. Request a `GENERATIVE_ENGINE_API_KEY` and the exact model or deployment
   id enabled for your account from your Generative Engine administrator or
   platform team.
2. Check with that team for your account's usage limits and pricing. The
   integration uses the OpenAI-compatible endpoint and sends the key as a
   Bearer token.
3. In Netlify: **Site configuration → Environment variables → Add a
   variable**, and add both:
   - `GENERATIVE_ENGINE_API_KEY` — the key from step 1
   - `GENERATIVE_ENGINE_MODEL` — the model/deployment id from step 1
4. Redeploy (Netlify → **Deploys → Trigger deploy**), so the function
   picks up the new environment variables.
5. Test it: open the live site, try **Match my situation**, and scan a
   public webpage to confirm both features return results.

If either variable is missing, the function returns a clear error
message (visible in the UI) rather than failing silently.

### Testing locally before you deploy

```bash
read -rsp "Generative Engine API key: " GENERATIVE_ENGINE_API_KEY
printf '\n'
export GENERATIVE_ENGINE_API_KEY
export GENERATIVE_ENGINE_MODEL="your-enabled-model-or-deployment-id"
npx --yes netlify-cli dev                  # serves the site + function locally, e.g. http://localhost:8888
```

`netlify dev` runs the exact same function code locally that will run in
production, so this is a faithful test, not a simulation. These local
environment variables do not require Netlify login or site linking. The
key is read without echoing it or putting it in shell history; set the
variables again in each new terminal session.
Using `npx` avoids a system-wide CLI installation that may fail with an
`EACCES` permissions error. For repeated use, installing Node.js through a
user-owned version manager also allows a normal global Netlify CLI install.

### What if I never set this up?

The AI matching action and URL-based recommendations show a clear inline
error if the AI function or API key is unavailable. Static browsing,
keyword search, filters, and the "Browse by business problem" chips keep
working without AI configuration. The URL scan can still fetch and display
page observations, but it won’t return matches or suggested changes.

---

## 4. URL-to-opportunity scan

The **What could this page personalize?** flow reads a public webpage and
shows its title, description, headings, and calls to action, then sends the
page snapshot to the AI matching function. The AI returns relevant web use
cases with concise rationales and several actionable personalization
changes. Recommendations are possibilities to explore, not claims about the
site's current capabilities, audience, or available customer data.

This feature requires Netlify (or another host configured to run the
Netlify-compatible function in `netlify/functions/scan-page.js`). URL
scanning and AI recommendations both require the Netlify functions and the
`GENERATIVE_ENGINE_API_KEY` and `GENERATIVE_ENGINE_MODEL` variables from
section 3. The feature is unavailable on GitHub Pages unless the functions
are separately hosted and the browser endpoints are updated.

For safety, the scanner accepts HTTPS URLs on the standard port, resolves
and pins a public IPv4 address, rejects private/reserved destinations, and
revalidates every redirect (up to three). It fetches HTML only, caps the
response at 1 MB, and times out after eight seconds. It does not execute
JavaScript, use cookies, or sign into websites; pages that require those
features may not scan successfully. The scan endpoint fetches the submitted
URL on the visitor’s behalf, so deploy it only on a trusted host and consider
adding platform-level rate limiting before making it broadly available.

### Local WSL: untrusted or self-signed certificate

The scanner verifies HTTPS certificates by default. If your organization
inspects HTTPS traffic, Node may not trust the organization’s certificate
authority even when your browser does. Ask your IT team for the approved
root CA certificate in PEM format, save it somewhere in your WSL home
directory, then start Netlify Dev with that CA added:

```bash
NODE_EXTRA_CA_CERTS="$HOME/certs/organization-root-ca.pem" npx --yes netlify-cli dev
```

`NODE_EXTRA_CA_CERTS` must point to a trusted CA certificate (not a site
certificate) and is read when Node starts. Keep certificate verification
enabled; do not use `NODE_TLS_REJECT_UNAUTHORIZED=0`. If the website itself
has an invalid certificate chain, the scanner correctly refuses to fetch it.

---

## 5. How the app works (so maintenance makes sense)

- `index.html` loads `assets/js/app.js`, which `fetch()`es
  `data/use-cases.json`, `data/business-problems.json`, and
  `data/industries.json`, and renders everything client-side.
- **Keyword search** is a small dependency-free fuzzy/keyword scorer in
  `app.js`, with a synonym dictionary (so "mobile app" matches things
  tagged `app`, "newsletter" matches `email`, "rewards" matches `loyalty`,
  etc. — extend `SYNONYM_WORDS`/`SYNONYM_PHRASES` at the top of `app.js`
  as you notice more gaps), common filler-word removal, partial term
  matching, relevance ranking, and typo tolerance on longer words.
- **AI matching** (optional, see section 3) handles open-ended problems and
  webpage context where semantic matching and tailored rationales are useful.
- **Filters** (industry, business problem, channel, funnel stage,
  complexity, CDP maturity needed, quick win) are generated automatically
  from whatever values exist in the data files — you don't need to touch
  `app.js` to add a new *use case*, only if you want to add a new *filter
  category*.

---

## 6. Adding and tagging use cases at scale

This is the part designed for "lots of contributors, lots of use cases,
without it turning into a mess."

### The data model

Every use case is one JSON object in `data/use-cases.json`, validated
against `data/schema.json`. Required fields:

| Field | Purpose |
|---|---|
| `id` | Unique URL-safe slug, e.g. `browse-abandonment-recall` |
| `title`, `oneLiner` | What shows on the card |
| `channels` | `web`, `app`, and/or `email` — drives the channel filter |
| `funnelStage` | Awareness / Consideration / Onboarding / Conversion / Retention / Loyalty / Reactivation |
| `personalizationTactic` | Short label, e.g. "Behavioral retargeting" |
| `cdpDataUsed` | List of the CDP data points the use case relies on |
| `businessProblems` | Ids from `data/business-problems.json` — the client-facing problems this case addresses. This is what both the "Browse by business problem" filter and the AI search key off of. |
| `industries` | Ids from `data/industries.json` — which of the six industries this case is relevant for. Powers the "Industry" filter and the AI search. |
| `dataCategories` | Optional. Ids from `data/data-categories.json` — the kinds of CDP data the use case needs (e.g. `purchase-history`, `loyalty-membership`). Powers the "Data you already have" readiness filter; entries without it are never hidden by that filter. |
| `dataMaturity` | Foundational / Intermediate / Advanced — how much CDP capability a client needs first |
| `complexity` | Low / Medium / High implementation effort |
| `quickWin` | `true`/`false` — powers the "Quick wins only" filter |
| `customerTrigger` | A concise (5–120 character) customer action or event that starts the journey |
| `journey`, `exampleBefore`, `exampleAfter` | The full tangible story and copy example |
| `kpis.primary`, `kpis.secondary` | Impact metrics |
| `toolsNeeded` | What has to exist to build it |
| `tags` | Free-form keywords for keyword search (see tagging convention below) |

### The business-problem taxonomy

`data/business-problems.json` holds the canonical list of problems (`id`,
`label`, `description`) — things like `low-email-open-rate` or
`low-loyalty-engagement`. When you add a use case, reference existing
problem ids where they fit before adding a new one, the same way you'd
reuse an existing tag. If a genuinely new problem type comes up often
enough to be worth its own entry, add it to this file first (the schema's
enum list in `data/schema.json` needs the new id added too), then
reference it from use cases.

### The industry taxonomy

`data/industries.json` holds the six industries a visitor can filter by:
Retail & Consumer Goods, Financial Services, Telecom/Media/Technology,
Travel & Hospitality, Automotive & Manufacturing, and Healthcare/Public
Sector/Utilities. Every use case's `industries` array says which of these
it's actually relevant for — this is a judgment call (e.g. a fit/size
recommendation is fashion-specific; a churn/win-back journey applies to
almost every subscription-style business), so review and adjust it as the
library grows and you learn more about what does or doesn't land per
industry. Adding a seventh industry works the same way as adding a
business problem: add it to `data/industries.json`, add the id to the
`industries` enum in `data/schema.json`, then reference it from use cases.

### Tagging convention (keep this consistent as the library grows)

Reuse existing tags before inventing new ones — check
`data/use-cases.json` for what's already used. A consistent pattern:

- **Channel** (redundant with `channels` but helps search): `web`, `app`, `email`
- **Data type**: `behavioral data`, `transactional data`, `declared data`,
  `zero-party data`, `predictive`
- **Tactic**: `retargeting`, `segmentation`, `dynamic content`,
  `triggered journey`, `search personalization`
- **Effort**: `quick win`, `low complexity`, `medium complexity`, `high complexity`
- **Funnel**: matches `funnelStage`, lowercase

All tags lowercase, no punctuation, 2–4 words max. This keeps the search
scoring meaningful — a huge pile of inconsistent one-off tags dilutes it.

### Option A — add one use case by hand

Copy an existing entry in `data/use-cases.json` as a template, edit it,
then validate:

```bash
pip install jsonschema   # once
python3 scripts/validate.py
```

The validator catches missing fields, wrong types, duplicate ids, and
invalid enum values (e.g. a typo'd `complexity` or an unrecognized
`businessProblems` id) before it ever reaches the live site.

### Option B — bulk import from a spreadsheet (recommended at scale)

This is the path for "a consultant collects 30 use cases from client
workshops and wants them all added at once" without anyone hand-editing
JSON:

1. Open `scripts/import_template.csv` in Excel/Google Sheets — it has the
   exact columns needed, with one filled-in example row.
2. Provide `customerTrigger` as a short customer action or event that starts
   the journey; keep the longer story in `journey`. Add rows. For list-type columns (`channels`, `cdpDataUsed`,
   `businessProblems`, `kpiSecondary`, `toolsNeeded`, `tags`), separate
   multiple values with `|` in the same cell, e.g. `web|app`.
3. Export as CSV.
4. Run:

   ```bash
   python3 scripts/import_csv.py your_file.csv --dry-run   # preview first
   python3 scripts/import_csv.py your_file.csv              # then apply
   python3 scripts/validate.py
   ```

   Rows whose `id` already exists update that entry in place; new ids are
   appended. This makes the script safe to re-run as a spreadsheet evolves.

### Reviewing and publishing new cases

Recommended flow once more than one or two people are contributing:

1. Contributor opens a pull request with their new/updated entries
   (whether hand-edited or via the CSV importer).
2. `.github/workflows/validate.yml` runs automatically on the PR and fails
   the check if anything doesn't match the schema — this is entirely free
   on GitHub's Actions minutes for a repo this size.
3. A reviewer skims the PR diff (JSON diffs are readable — you can see
   exactly what changed) and merges.
4. The site republishes automatically within about a minute (Netlify) —
   including the AI function picking up the updated catalog immediately,
   since it reads the data files fresh at deploy time.

For a small team, branch protection on `main` requiring the validation
check to pass (Settings → Branches → add rule) prevents a bad entry from
ever going live, with no extra tooling.

---

## 7. Research crawler — find and draft new use cases

The optional crawler searches public web pages for personalization case
studies, extracts readable page text, and asks the selected generation
provider to turn each suitable page into one or more drafts matching
`data/schema.json`. If
a page describes several distinct, independently supported customer cases or
personalization activities, each is saved as a separate draft with its own
source-grounded summary. The crawler requests up to eight cases from one page.
Each draft includes its source title, URL, retrieval time, and search query.

The crawler is a research assistant, not an automatic importer. It writes
to `data/use-case-crawl-drafts.json` by default, never to the live
`data/use-cases.json` catalog. The crawler uses concrete page facts as its
grounding guardrail, skips pages that are too vague or lack relevant
personalization, and does not request or store supporting quotations. These
checks do not guarantee that every claim is accurate: review the source and
every field before importing, and treat recommendations as proposals rather
than reported facts. The crawler may skip pages because of access
restrictions, unsupported content, duplicate cases, or network/API errors.

### Configure credentials

You need:

1. A Brave Search API subscription and API key. The crawler uses Brave's
   web search API to find candidate URLs.
2. A draft-generation provider and its API key/model:
   - Anthropic (the default): `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL`.
   - Capgemini Generative Engine: `GENERATIVE_ENGINE_API_KEY` and
     `GENERATIVE_ENGINE_MODEL`. The crawler uses its OpenAI-compatible
     Chat Completions endpoint at
     `https://openai.generative.engine.capgemini.com/v1/chat/completions`.
     Ask your Generative Engine administrator/platform team how to obtain an
     API key and the exact model/deployment id available to you. The
     integration sends the key as a Bearer token.
3. Python 3 and the existing `jsonschema` dependency used by the
   validation and import scripts.

Install the dependency if it is not already available:

```powershell
python -m pip install jsonschema
```

Set the Brave key and the credentials for the selected provider in your
terminal before running the script. In PowerShell, Anthropic (the default):

```powershell
$env:BRAVE_SEARCH_API_KEY = "your-brave-search-api-key"
$env:ANTHROPIC_API_KEY = "your-anthropic-api-key"
$env:ANTHROPIC_MODEL = "your-enabled-model-id"
```

For Capgemini Generative Engine:

```powershell
$env:BRAVE_SEARCH_API_KEY = "your-brave-search-api-key"
$env:GENERATIVE_ENGINE_API_KEY = "your-generative-engine-api-key"
$env:GENERATIVE_ENGINE_MODEL = "your-enabled-model-or-deployment-id"
```

In Bash or zsh, export the variables for the provider you selected. For
Generative Engine:

```bash
export BRAVE_SEARCH_API_KEY="your-brave-search-api-key"
export GENERATIVE_ENGINE_API_KEY="your-generative-engine-api-key"
export GENERATIVE_ENGINE_MODEL="your-enabled-model-or-deployment-id"
```

For Anthropic, use `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` instead.

These are environment variables for the current terminal session. Set
them again in a new terminal as needed. Do not put keys in the repository,
source files, draft output, or command-line arguments; do not commit them.
Check your provider's access and pricing documentation.

### Run a search

From the repository root, provide a focused query describing the type of
case study you want. The default creates up to 20 reviewable drafts:

```powershell
python scripts/crawl_use_cases.py "retail loyalty personalization case study"
```

To use Capgemini Generative Engine instead of Anthropic:

```powershell
python scripts/crawl_use_cases.py "retail loyalty personalization case study" `
  --provider generative-engine
```

The default draft bundle is `data/use-case-crawl-drafts.json`. Set `--limit`
to the desired number of reviewable drafts (maximum 200); this counts cases,
not source pages. Skipped or duplicate cases do not count toward this number,
so the crawler paginates through additional search results as needed. Search
is limited to ten pages of up to 20 results each (200 results total). You can
also set the request timeout, the minimum delay between requests to the same
site, and the output path:

```powershell
python scripts/crawl_use_cases.py "travel customer lifecycle personalization" `
  --limit 8 `
  --timeout 30 `
  --delay 2 `
  --output data/travel-crawl-drafts.json
```

The output JSON contains:

- `drafts`: generated use cases with source details, factual summaries,
  and a review reminder. Multiple drafts can share the same source URL when
  one page supports multiple distinct cases.
- `skipped`: pages or search requests the crawler could not use, with a reason.
- `query` and `createdAt`: information about the run.

The crawler does not consult `robots.txt`. It checks that target pages and
redirects use public HTTP(S) hosts, applies the configured minimum delay
between requests to the same host, limits page size and extracted text, and
does not execute page scripts. Search and API redirects remain restricted to
their original host to prevent API credentials from being sent to a different
host. If a corporate proxy redirects an API request to a block page, the
crawler stops and saves its partial bundle; the network policy must allow the
API endpoint before drafting can continue. The draft bundle is checkpointed
as sources are processed, so a later search error does not discard earlier
drafts. Search results can still be irrelevant, blocked, or unsuitable;
inspect the source URL for every draft. Treat page content as untrusted
reference material and verify generated claims against the source.

### Review and selectively import drafts

Open the output JSON and review each draft's `useCase`, `sourceSummary`,
and `source`. Keep
only cases that add something useful, have a credible source, and fit
the library's scope and taxonomy. To import selected cases, copy the
`useCase.id` values you want to import. First run a dry run, replacing the
sample ids and file path with values from your draft bundle:

```powershell
python scripts/import_crawl_drafts.py data/use-case-crawl-drafts.json `
  --ids personalized-loyalty-reward reminder-after-purchase `
  --dry-run
```

If validation succeeds, repeat without `--dry-run` to append the selected
entries to `data/use-cases.json`:

```powershell
python scripts/import_crawl_drafts.py data/use-case-crawl-drafts.json `
  --ids personalized-loyalty-reward reminder-after-purchase
python scripts/validate.py
```

To validate and import every draft in a bundle without listing ids, use
`--all`. Review the whole bundle first, then run:

```powershell
python scripts/import_crawl_drafts.py data/use-case-crawl-drafts.json --all --dry-run
python scripts/import_crawl_drafts.py data/use-case-crawl-drafts.json --all
python scripts/validate.py
```

`--all` and `--ids` are mutually exclusive. The importer validates every
draft before writing; if any selected draft has a duplicate id or title,
invalid source URL, or schema error, the bundle is not imported.

The importer rejects duplicate ids or titles, missing/invalid source
URLs, and entries that fail the use-case schema. It adds source title,
URL, and retrieval time to each imported use case. Review the resulting
diff, verify claims and taxonomy choices, and submit the changes through
the normal pull-request review process.

To keep multiple research runs separate, pass a distinct `--output` path
for each run. You can run the crawler again with a revised search query
without losing earlier draft bundles.

## 8. Cost summary

| Component | Cost |
|---|---|
| GitHub repo (public) | Free, unlimited |
| GitHub Actions (validation) | Free tier covers this easily (2,000 min/month on free plan) |
| Netlify hosting + functions | Free tier: 100GB bandwidth/month, 125k function requests/month — far beyond what a use-case library needs |
| Custom domain | Free to configure (you only pay if you buy a new domain) |
| Keyword search + filters | Free (runs entirely in the visitor's browser) |
| **AI problem matching and webpage analysis** | **Usage-based**, subject to your Generative Engine account's limits and pricing. Each request sends a catalog and either the problem text or extracted page snapshot, then receives structured matches and (for page scans) suggested changes. Costs vary by model, page length, and query volume. |
| **Research crawler** | **Usage-based**, subject to your Brave Search and selected generation provider's account plan. Each usable result up to `--limit` may trigger a draft-generation request. Costs depend on provider pricing and how many results you process. |

**Total recurring cost: €0 for the core library. AI matching and the crawler are optional, usage-based features billed by their respective providers.**
