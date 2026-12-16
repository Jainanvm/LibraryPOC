# Setup and maintenance

The library is a static HTML/CSS/JavaScript site with editable JSON data.
Keyword search and filters run in the browser. Optional AI matching, page
scanning, and research crawling use external providers and may incur costs.

## Hosting

### Netlify (AI features)

Netlify serves the site and its serverless functions, keeping the Generative
Engine key out of the browser.

1. Push the project to a GitHub repository.
2. In [Netlify](https://app.netlify.com), import the repository.
3. Leave the build command empty and set the publish directory to `.`.
   `netlify.toml` contains these defaults.
4. Deploy. Pushes to `main` redeploy the site and functions; pull requests
   get deploy previews.

### GitHub Pages (no AI features)

In the repository, open **Settings → Pages**, choose **Deploy from a
branch**, then select **main** and **/ (root)**. Keyword search and filters
work, but the AI and page-scan functions need a serverless host.

Vercel and Cloudflare Pages can also host the static site, but this
repository's functions use Netlify's request/response format and need
adapting for those platforms. Netlify and GitHub Pages support custom domains.

## AI matching and page scanning

Problem matching ranks cases for a written challenge. Page scanning fetches
a public webpage, extracts its title, description, headings, calls to action,
and text, then returns relevant web cases and possible personalization
changes. Page content is sent to Capgemini Generative Engine and is not saved
by this app.
Avoid scanning confidential pages; recommendations are proposals, not claims
about the page owner's data or capabilities.

### Configure Netlify

1. Create a Capgemini Generative Engine API key and choose an enabled model or deployment.
2. In Netlify, open **Site configuration → Environment variables** and add:
   - `GENERATIVE_ENGINE_API_KEY`
   - `GENERATIVE_ENGINE_MODEL`
3. Redeploy the site, then test **Match my situation** and a public page scan.

Both features require these variables and the functions in
`netlify/functions/`. Without AI credentials, matching and recommendations
are unavailable; if the scan function is deployed, page observations may
still appear. Without serverless functions (for example, on GitHub Pages),
static browsing, keyword search, and filters remain available.

### Test locally

Install Node.js, then run Netlify Dev from the repository root. Set the
variables in the same terminal first:

```powershell
$env:GENERATIVE_ENGINE_API_KEY = "your-generative-engine-api-key"
$env:GENERATIVE_ENGINE_MODEL = "your-enabled-model-or-deployment-id"
npx --yes netlify-cli dev
```

Open the local URL printed by Netlify Dev (usually
`http://localhost:8888`). `npx` uses the npm cache without a global install.
The variables last only for that terminal session. A static server such as
`python -m http.server` can serve browsing, but not the functions.

For WSL, set the variables in Bash before starting Netlify Dev in that same
terminal:

```bash
read -rsp "Generative Engine API key: " GENERATIVE_ENGINE_API_KEY
printf '\n'
export GENERATIVE_ENGINE_API_KEY
read -rp "Generative Engine model or deployment ID: " GENERATIVE_ENGINE_MODEL
export GENERATIVE_ENGINE_MODEL
npx --yes netlify-cli dev
```

### Page-scanner safeguards

The scanner accepts HTTPS on the standard port, resolves and pins a public
IPv4 address, checks redirects (up to three), fetches HTML only (up to 1 MB),
and times out after eight seconds. It does not execute JavaScript, use
cookies, or sign into sites. The function fetches URLs on visitors' behalf;
deploy it on a trusted host and consider platform-level rate limiting.

## Maintain the use-case library

Use cases are in `data/use-cases.json`; `data/schema.json` defines their
required fields, types, and allowed values. The validator checks that file:

```bash
python -m pip install jsonschema   # once
python scripts/validate.py
```

Each case needs a unique URL-safe `id`, customer-facing copy, channels,
funnel stage, personalization tactic, CDP data, business-problem and
industry ids, maturity, complexity, quick-win flag, customer trigger,
journey and before/after examples, KPIs, tools, and search tags.
`customerTrigger` must be 5–120 characters. Optional `dataCategories` ids
drive the data-readiness filter; cases without them are not hidden by it.

Taxonomy ids must exist in `data/business-problems.json`,
`data/industries.json`, or `data/data-categories.json`, as applicable. To
add a business problem or industry, add it to its taxonomy and to the
corresponding enum in `data/schema.json` before referencing it in cases.
Reuse existing taxonomy entries and tags where possible.

Keep tags lowercase and concise (2–4 words), reusing terms for channels,
data types, tactics, effort, and funnel stages. Tags help keyword search;
synonyms and search behavior live in `assets/js/app.js`.

### Add cases

For a single case, copy an existing object in `data/use-cases.json`, edit it,
and run the validator.

For spreadsheet imports, use `scripts/import_template.csv`. Separate
multiple values in list columns with `|`, export as CSV, then preview and
apply:

```bash
python scripts/import_csv.py your_file.csv --dry-run
python scripts/import_csv.py your_file.csv
python scripts/validate.py
```

Existing ids are updated; new ids are appended. Submit changes through a
pull request. The GitHub Actions workflow validates each PR; review the data
diff before merging. Netlify republishes merged changes automatically.

## Research crawler

`scripts/crawl_use_cases.py` searches public pages and creates reviewable,
source-linked drafts in `data/use-case-crawl-drafts.json` by default. It
does not modify the live catalog. Generated claims can be inaccurate:
inspect every source and field, and import only cases that fit the library.

### Configure

Requirements: Python 3, `jsonschema`, a Brave Search API key, and credentials
for one draft-generation provider. Install the dependency if needed:

```powershell
python -m pip install jsonschema
```

Set variables in the terminal where you will run the crawler. For the
default Anthropic provider:

```powershell
$env:BRAVE_SEARCH_API_KEY = "your-brave-search-api-key"
$env:ANTHROPIC_API_KEY = "your-anthropic-api-key"
$env:ANTHROPIC_MODEL = "your-enabled-model-id"
```

For Capgemini Generative Engine, use its API key and model instead:

```powershell
$env:BRAVE_SEARCH_API_KEY = "your-brave-search-api-key"
$env:GENERATIVE_ENGINE_API_KEY = "your-generative-engine-api-key"
$env:GENERATIVE_ENGINE_MODEL = "your-enabled-model-or-deployment-id"
```

Run the crawler with `--provider generative-engine` for Capgemini; Anthropic
is the default. In Bash or zsh, export the same variables instead. Keep keys
out of source files, command-line arguments, draft output, and the repository.
Check provider access and pricing; environment variables last only for the
current terminal session.

### Search and review drafts

The default search creates up to 20 drafts:

```powershell
python scripts/crawl_use_cases.py "retail loyalty personalization case study"
```

Useful options include `--limit` (up to 200 cases), `--timeout`, `--delay`
(minimum delay between requests to one site), and `--output`:

```powershell
python scripts/crawl_use_cases.py "travel lifecycle personalization" `
  --limit 8 --timeout 30 --delay 2 `
  --output data/travel-crawl-drafts.json
```

Search covers at most 200 results. The output contains drafts with source
details, skipped items and reasons, plus the query and creation time.
Multiple drafts may refer to one source. The crawler does not consult
`robots.txt`; it restricts page and redirect hosts to public addresses,
limits response size and extracted text, and does not execute page scripts.
API redirects stay on the original host. A blocked API request may stop the
run, but completed drafts are checkpointed. Search results can be irrelevant
or inaccessible; verify every source and generated claim.

Review `useCase`, `sourceSummary`, and `source` in the output. Import selected
ids only after a dry run:

```powershell
python scripts/import_crawl_drafts.py data/use-case-crawl-drafts.json `
  --ids your-draft-id --dry-run
python scripts/import_crawl_drafts.py data/use-case-crawl-drafts.json `
  --ids your-draft-id
python scripts/validate.py
```

Use the actual draft ids from your file. To import the whole reviewed bundle,
replace `--ids ...` with `--all` (and keep `--dry-run` for the preview).
The importer validates selected drafts before writing and rejects duplicate
ids or titles, invalid source URLs, and schema errors. Review the resulting
diff and submit it through the usual pull-request process. Use a distinct
`--output` path to keep separate runs.

## Costs

The static library, GitHub repository, and browser-based search and filters
can run at no cost. Hosting and GitHub Actions depend on provider plan
limits. AI matching and page scanning use Capgemini Generative Engine;
crawling uses Brave Search and the selected generation provider. These
optional features are usage-based, so check current provider pricing and
account limits.
