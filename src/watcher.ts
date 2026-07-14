import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { config } from "./config.js";
import { getListings, replaceListings, setLastPoll, type Listing, type PollResult } from "./store.js";

const producerNames = extractProducerNames(config.WATCH_URL);
let activePoll: Promise<PollResult> | null = null;

function extractProducerNames(watchUrl: string) {
  const url = new URL(watchUrl);
  const value = url.searchParams.get("prefv1") ?? "";

  return value
    .split("|")
    .map((producer) => producer.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
}

function normalizeSpace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeSearchText(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function absoluteUrl(value: string | null) {
  if (!value) return undefined;
  return new URL(value, config.WATCH_URL).toString();
}

function resultPageUrl(start: number, size: number) {
  const url = new URL(config.WATCH_URL);
  url.searchParams.set("start", String(start));
  url.searchParams.set("sz", String(size));
  return url.toString();
}

function resultPageSize() {
  return config.RESULT_PAGE_SIZE;
}

function inferProducer(text: string) {
  const searchableText = normalizeSearchText(text);
  return producerNames.find((producer) => searchableText.includes(normalizeSearchText(producer)));
}

function extractCurrentBid(text: string) {
  const currentBidMatch = text.match(/(?:\d+\s*x\s+[^$]{1,30})\$\s*([0-9][0-9,]*(?:\.\d{2})?)\s+Current bid/i);
  if (currentBidMatch?.[1]) return Number(currentBidMatch[1].replace(/,/g, ""));

  const beforeCurrentBid = text.match(/\$\s*([0-9][0-9,]*(?:\.\d{2})?)\s+Current bid/i);
  if (beforeCurrentBid?.[1]) return Number(beforeCurrentBid[1].replace(/,/g, ""));

  const matches = Array.from(text.matchAll(/\$\s*([0-9][0-9,]*(?:\.\d{2})?)/g));
  if (matches.length === 0) return undefined;

  const numbers = matches
    .map((match) => Number(match[1]?.replace(/,/g, "")))
    .filter((value) => Number.isFinite(value));

  return numbers.at(-1);
}

function extractEstimate(text: string) {
  const match = text.match(/Est\/item\s+\$\s*([0-9][0-9,]*(?:\.\d{2})?)\s*-\s*\$\s*([0-9][0-9,]*(?:\.\d{2})?)/i);

  return {
    estimateLow: match?.[1] ? Number(match[1].replace(/,/g, "")) : undefined,
    estimateHigh: match?.[2] ? Number(match[2].replace(/,/g, "")) : undefined
  };
}

function extractQuantity(text: string) {
  const match = text.match(/Est\/item\s+\$\s*[0-9][0-9,]*(?:\.\d{2})?\s*-\s*\$\s*[0-9][0-9,]*(?:\.\d{2})?\s+(\d+)\s*x\s+(.+?)\s+\$\s*[0-9][0-9,]*(?:\.\d{2})?\s+Current bid/i);

  return {
    quantity: match?.[1] ? Number(match[1]) : undefined,
    bottleSize: match?.[2] ? normalizeSpace(match[2]) : undefined
  };
}

function extractTimeRemaining(text: string) {
  return text.match(/^(\d+\s*h\s*:\s*\d+\s*m\s*:\s*\d+\s*s)/i)?.[1]?.replace(/\s+/g, " ");
}

function extractRatings(text: string) {
  const beforeLot = text.split(/Lot\s*#/i)[0] ?? "";
  const matches = beforeLot.match(/\b(?:\d{2,3}\s+[A-Z]{2,4})\b/g) ?? [];
  return Array.from(new Set(matches.map(normalizeSpace)));
}

function moneyToNumber(value: string | undefined) {
  if (!value) return undefined;
  const parsed = Number(value.replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function extractBetween(text: string, start: string, endPattern: RegExp) {
  const startIndex = text.indexOf(start);
  if (startIndex === -1) return undefined;

  const afterStart = text.slice(startIndex + start.length);
  const endMatch = afterStart.match(endPattern);
  const value = normalizeSpace(endMatch?.index === undefined ? afterStart : afterStart.slice(0, endMatch.index));
  return value || undefined;
}

function extractDetailFields(text: string) {
  const auctionMatch = text.match(/([A-Za-z &]+ Auction) Closing On (.+?) Home/i);
  const bidMatch = text.match(/Current Bid per .+? \|\s*(\d+)\s+bids?,\s*(\d+)\s+watching/i);
  const totalMatch = text.match(/Total:\s*\$\s*([0-9][0-9,]*(?:\.\d{2})?)\s*\+\s*([0-9.]+)\s*%\s*BPA/i);
  const conditionMatch = text.match(/Estimate\s+\$\s*[0-9][0-9,]*(?:\.\d{2})?\s*-\s*\$\s*[0-9][0-9,]*(?:\.\d{2})?\s+per\s+[^.]+\.\s*(.+?)\s+ABOUT THIS WINE/i);

  return {
    auctionName: auctionMatch?.[1] ? normalizeSpace(auctionMatch[1]) : undefined,
    auctionClosingAt: auctionMatch?.[2] ? normalizeSpace(auctionMatch[2]) : undefined,
    bidCount: bidMatch?.[1] ? Number(bidMatch[1]) : undefined,
    watcherCount: bidMatch?.[2] ? Number(bidMatch[2]) : undefined,
    totalPrice: moneyToNumber(totalMatch?.[1]),
    buyerPremiumPercent: totalMatch?.[2] ? Number(totalMatch[2]) : undefined,
    conditionNotes: conditionMatch?.[1] ? normalizeSpace(conditionMatch[1]) : undefined,
    aboutWine: extractBetween(text, "ABOUT THIS WINE", /\s+Wine Details\s+/i),
    expertReview: extractBetween(text, "EXPERT REVIEW", /\s+ABOUT THE WINERY\s+/i),
    aboutWinery: extractBetween(text, "ABOUT THE WINERY", /\s+Shop\s+/i)
  };
}

function extractLotNumber(text: string) {
  return text.match(/Lot\s*#\s*(\d+)/i)?.[1];
}

function extractTitle(text: string, fallback: string) {
  const match = text.match(/Lot\s*#\s*\d+\s+(.+?)\s+(?:Bottle|Magnum|Half Bottle|Double Magnum|Jeroboam|Each)\s+Est\/item/i);
  if (match?.[1]) return normalizeSpace(match[1]);

  const afterLot = text.match(/Lot\s*#\s*\d+\s+(.+?)(?:\s+Est\/item|\s+Current bid|$)/i);
  if (afterLot?.[1]) return normalizeSpace(afterLot[1]);

  return normalizeSpace(fallback);
}

function makeListingId(title: string, url?: string) {
  if (url) return url;
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function dismissCommonOverlays(page: Page) {
  const labels = ["Accept", "Accept All", "I Accept", "Got it", "Close", "No thanks"];

  for (const label of labels) {
    const button = page.getByRole("button", { name: new RegExp(label, "i") }).first();

    try {
      if (await button.isVisible({ timeout: 1000 })) {
        await button.click({ timeout: 1000 });
      }
    } catch {
      // Ignore absent overlays; this keeps polling resilient.
    }
  }
}

async function getOptionalAttribute(locator: ReturnType<Page["locator"]>, name: string) {
  return await locator.getAttribute(name, { timeout: 800 }).catch(() => null);
}

async function extractListingsFromPage(page: Page, pageNumber: number): Promise<Listing[]> {
  const observedAt = new Date().toISOString();
  const candidates: Array<{
    id: string;
    title: string;
    href: string | null;
    text: string;
    imageUrl?: string;
    imageAlt?: string;
  }> = [];
  const anchors = await page.locator("a[href*='/p/']").all();

  for (const anchor of anchors) {
    const href = await anchor.getAttribute("href");
    if (!href || !/\/p\/.+auc-var-/i.test(href)) continue;

    try {
      const card = anchor.locator("xpath=ancestor::*[contains(., 'Current bid') and contains(., 'Lot #')][1]");
      const text = normalizeSpace(await card.innerText({ timeout: 1500 }));
      if (!/Lot\s*#\s*\d+/i.test(text) || !/Current bid/i.test(text) || text.length > 1000) continue;

      const title = normalizeSpace((await anchor.textContent({ timeout: 500 })) ?? "") || text;
      const image = card.locator("img").first();
      const imageUrl =
        absoluteUrl(
          (await getOptionalAttribute(image, "src")) ||
            (await getOptionalAttribute(image, "data-src")) ||
            (await getOptionalAttribute(image, "data-original"))
        ) ?? undefined;
      const imageAlt = normalizeSpace((await getOptionalAttribute(image, "alt")) ?? "") || undefined;

      candidates.push({ id: href, title, href, text, imageUrl, imageAlt });
    } catch {
      continue;
    }
  }

  const deduped = new Map<string, Listing>();

  for (const candidate of candidates) {
    const rawText = normalizeSpace(candidate.text);
    const title = extractTitle(rawText, candidate.title);
    const lotNumber = extractLotNumber(rawText);
    const url = absoluteUrl(candidate.href ?? null);
    const id = makeListingId(title, url ?? candidate.id);
    const { estimateLow, estimateHigh } = extractEstimate(rawText);
    const { quantity, bottleSize } = extractQuantity(rawText);

    if (!title || /^quick view$/i.test(title) || deduped.has(id)) continue;

    deduped.set(id, {
      id,
      title,
      lotNumber,
      producer: inferProducer(`${title} ${rawText}`),
      currentPrice: extractCurrentBid(rawText),
      estimateLow,
      estimateHigh,
      quantity,
      bottleSize,
      timeRemaining: extractTimeRemaining(rawText),
      ratings: extractRatings(rawText),
      currency: rawText.includes("$") ? "AUD" : undefined,
      url,
      imageUrl: candidate.imageUrl,
      imageAlt: candidate.imageAlt,
      rawText,
      pageNumber,
      observedAt
    });
  }

  return Array.from(deduped.values());
}

async function scrapeListingDetail(context: BrowserContext, listing: Listing): Promise<Listing> {
  if (!listing.url) return listing;

  const page = await context.newPage();

  try {
    page.setDefaultTimeout(12000);
    await page.goto(listing.url, { waitUntil: "domcontentloaded", timeout: 20000 });

    try {
      await page.waitForLoadState("networkidle", { timeout: 8000 });
    } catch {
      // Detail pages can keep analytics/network requests open.
    }

    const detailTitle = normalizeSpace(
      (await page.locator("h1, .product-name, .product-title").first().textContent({ timeout: 3000 }).catch(() => "")) ?? ""
    );
    const detailDescription = normalizeSpace(
      (await page.locator("meta[name='description']").first().getAttribute("content", { timeout: 1000 }).catch(() => "")) ?? ""
    );
    const ogImage = absoluteUrl(
      (await page.locator("meta[property='og:image']").first().getAttribute("content", { timeout: 1000 }).catch(() => null)) ?? null
    );
    const bodyText = normalizeSpace(await page.locator("body").innerText({ timeout: 5000 }).catch(() => ""));
    const detailFields = extractDetailFields(bodyText);

    return {
      ...listing,
      detailTitle: detailTitle || undefined,
      detailDescription: detailDescription || undefined,
      imageUrl: ogImage || listing.imageUrl,
      ...detailFields,
      detailText: bodyText ? bodyText.slice(0, 2000) : undefined
    };
  } finally {
    await page.close();
  }
}

async function enrichListingDetails(context: BrowserContext, listings: Listing[]) {
  if (!config.FETCH_DETAIL_PAGES || listings.length === 0) return listings;

  const results = [...listings];
  const detailLimit = config.DETAIL_PAGE_LIMIT === 0 ? listings.length : Math.min(config.DETAIL_PAGE_LIMIT, listings.length);
  let nextIndex = 0;
  const workerCount = Math.min(config.DETAIL_PAGE_CONCURRENCY, detailLimit);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < detailLimit) {
        const index = nextIndex;
        nextIndex += 1;

        try {
          results[index] = await scrapeListingDetail(context, listings[index]!);
        } catch (error) {
          console.warn(`Detail scrape failed for ${listings[index]?.url ?? listings[index]?.id}`, error);
        }
      }
    })
  );

  return results;
}

async function loadResultPage(page: Page, url: string) {
  await page.goto(url, {
    waitUntil: "domcontentloaded",
    timeout: config.SCRAPE_TIMEOUT_SECONDS * 1000
  });
  await dismissCommonOverlays(page);

  try {
    await page.locator("text=/Current bid/i").first().waitFor({ timeout: 10000 });
  } catch {
    // Continue with whatever rendered; empty pages stop pagination.
  }

  await page.waitForTimeout(750);
}

async function scrapePaginatedListings(page: Page) {
  const pageSize = resultPageSize();
  const listingsById = new Map<string, Listing>();
  let pagesScraped = 0;

  for (let pageIndex = 0; pageIndex < config.MAX_RESULT_PAGES; pageIndex += 1) {
    const pageNumber = pageIndex + 1;
    const url = resultPageUrl(pageIndex * pageSize, pageSize);
    await loadResultPage(page, url);

    const pageListings = await extractListingsFromPage(page, pageNumber);
    if (pageListings.length === 0) break;

    let newListings = 0;
    for (const listing of pageListings) {
      if (!listingsById.has(listing.id)) {
        listingsById.set(listing.id, listing);
        newListings += 1;
      }
    }

    pagesScraped = pageNumber;
    if (newListings === 0) break;
  }

  return { listings: Array.from(listingsById.values()), pagesScraped };
}

async function scrapeListings() {
  let browser: Browser | undefined;

  try {
    browser = await chromium.launch({
      headless: config.HEADLESS,
      args: [
        "--disable-blink-features=AutomationControlled",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--no-sandbox"
      ]
    });

    const context = await browser.newContext({
      locale: "en-AU",
      timezoneId: "Australia/Melbourne",
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    });

    const page = await context.newPage();
    page.setDefaultTimeout(config.SCRAPE_TIMEOUT_SECONDS * 1000);

    const { listings, pagesScraped } = await scrapePaginatedListings(page);
    return { listings: await enrichListingDetails(context, listings), pagesScraped };
  } finally {
    await browser?.close();
  }
}

async function runPoll(): Promise<PollResult> {
  const startedAt = new Date().toISOString();

  try {
    const { listings: scrapedListings, pagesScraped } = await scrapeListings();
    replaceListings(scrapedListings);

    const result: PollResult = {
      ok: true,
      startedAt,
      completedAt: new Date().toISOString(),
      listingCount: scrapedListings.length,
      pagesScraped,
      message: `Scraped ${scrapedListings.length} listing${scrapedListings.length === 1 ? "" : "s"} from ${pagesScraped} Langtons page${pagesScraped === 1 ? "" : "s"}.`
    };

    setLastPoll(result);
    return result;
  } catch (error) {
    const result: PollResult = {
      ok: false,
      startedAt,
      completedAt: new Date().toISOString(),
      listingCount: getListings().length,
      pagesScraped: 0,
      message: "Poll failed. Existing listings were left unchanged.",
      error: error instanceof Error ? error.message : String(error)
    };

    setLastPoll(result);
    return result;
  }
}

export async function pollListings(): Promise<PollResult> {
  if (activePoll) return activePoll;

  activePoll = runPoll().finally(() => {
    activePoll = null;
  });

  return activePoll;
}

export function startWatcher() {
  const intervalMs = config.POLL_INTERVAL_SECONDS * 1000;

  if (config.RUN_INITIAL_POLL) {
    setTimeout(() => {
      void pollListings().catch((error) => {
        console.error("Initial poll failed", error);
      });
    }, 1000);
  }

  setInterval(() => {
    void pollListings().catch((error) => {
      console.error("Scheduled poll failed", error);
    });
  }, intervalMs);
}
