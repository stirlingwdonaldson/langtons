# Langtons Watcher

Containerized API foundation for watching Langton's auction listings.

## Run Locally

```bash
npm install
npm run dev
```

## Run With Docker

```bash
docker compose up --build
```

For Proxmox LXC deployment notes, see [DEPLOYMENT.md](./DEPLOYMENT.md).

API base URL:

```text
http://localhost:3000
```

Useful endpoints:

```text
GET /                  Web dashboard
GET /health
GET /api/status
GET /api/config
GET /api/listings
GET /api/listings/facets
POST /api/poll
```

`GET /api/listings` supports query parameters for dashboard-style querying:

```text
q, searchScope=core|all, producer, auctionName, bottleSize, lotNumber,
minPrice, maxPrice, minEstimate, maxEstimate, minBids, minWatchers,
hasImage=true|false, hasReview=true|false,
sort, dir=asc|desc, limit, offset
```

## Configuration

Environment variables:

```text
WATCH_URL                  Langtons filtered auction URL
POLL_INTERVAL_SECONDS      Scheduled poll interval, default 900
RESULT_PAGE_SIZE           Result page size requested from Langtons, default 60
MAX_RESULT_PAGES           Number of result pages to scrape, default 30
FETCH_DETAIL_PAGES         Visit each listing detail page, default true
DETAIL_PAGE_CONCURRENCY    Parallel detail page visits, default 3
DETAIL_PAGE_LIMIT          Max listings to enrich with detail pages, default 48. Use 0 for all.
SCRAPE_TIMEOUT_SECONDS     Main page scrape timeout, default 45
HEADLESS                   Run Chromium headless, default true
```
