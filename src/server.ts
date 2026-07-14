import cors from "@fastify/cors";
import staticFiles from "@fastify/static";
import Fastify from "fastify";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { getLastPoll, getListingFacets, queryListings, type ListingQuery } from "./store.js";
import { pollListings, startWatcher } from "./watcher.js";

const app = Fastify({ logger: { level: config.LOG_LEVEL } });
const __dirname = dirname(fileURLToPath(import.meta.url));

await app.register(cors, {
  origin: true
});

await app.register(staticFiles, {
  root: join(__dirname, "../public"),
  prefix: "/"
});

app.get("/health", async () => ({ ok: true }));

app.get("/api/status", async () => ({
  ok: true,
  service: "langtons-watcher",
  startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
  uptimeSeconds: Math.round(process.uptime()),
  lastPoll: getLastPoll()
}));

app.get("/api/config", async () => ({
  watchUrl: config.WATCH_URL,
  pollIntervalSeconds: config.POLL_INTERVAL_SECONDS,
  fetchDetailPages: config.FETCH_DETAIL_PAGES,
  detailPageConcurrency: config.DETAIL_PAGE_CONCURRENCY,
  detailPageLimit: config.DETAIL_PAGE_LIMIT,
  resultPageSize: config.RESULT_PAGE_SIZE,
  maxResultPages: config.MAX_RESULT_PAGES
}));

function firstQueryValue(value: unknown) {
  return Array.isArray(value) ? value[0] : value;
}

function stringQuery(value: unknown) {
  const first = firstQueryValue(value);
  return typeof first === "string" && first.trim() ? first.trim() : undefined;
}

function numberQuery(value: unknown) {
  const first = firstQueryValue(value);
  if (first === undefined || first === null || first === "") return undefined;
  const parsed = Number(first);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function booleanQuery(value: unknown) {
  const first = firstQueryValue(value);
  if (first === undefined || first === null || first === "") return undefined;
  if (first === true || first === "true" || first === "1") return true;
  if (first === false || first === "false" || first === "0") return false;
  return undefined;
}

function parseListingQuery(query: Record<string, unknown>): ListingQuery {
  const dir = stringQuery(query.dir);
  const searchScope = stringQuery(query.searchScope);

  return {
    q: stringQuery(query.q),
    producer: stringQuery(query.producer),
    auctionName: stringQuery(query.auctionName),
    bottleSize: stringQuery(query.bottleSize),
    lotNumber: stringQuery(query.lotNumber),
    minPrice: numberQuery(query.minPrice),
    maxPrice: numberQuery(query.maxPrice),
    minEstimate: numberQuery(query.minEstimate),
    maxEstimate: numberQuery(query.maxEstimate),
    minBids: numberQuery(query.minBids),
    minWatchers: numberQuery(query.minWatchers),
    hasImage: booleanQuery(query.hasImage),
    hasReview: booleanQuery(query.hasReview),
    searchScope: searchScope === "all" || searchScope === "core" ? searchScope : undefined,
    sort: stringQuery(query.sort),
    dir: dir === "asc" || dir === "desc" ? dir : undefined,
    limit: numberQuery(query.limit),
    offset: numberQuery(query.offset)
  };
}

app.get("/api/listings", async (request) => queryListings(parseListingQuery(request.query as Record<string, unknown>)));

app.get("/api/listings/facets", async () => getListingFacets());

app.post("/api/poll", async () => ({
  poll: await pollListings()
}));

startWatcher();

await app.listen({ host: config.HOST, port: config.PORT });

async function shutdown(signal: string) {
  app.log.info({ signal }, "Shutting down");

  try {
    await app.close();
    process.exit(0);
  } catch (error) {
    app.log.error({ error }, "Shutdown failed");
    process.exit(1);
  }
}

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
