export type Listing = {
  id: string;
  title: string;
  lotNumber?: string;
  producer?: string;
  currentPrice?: number;
  estimateLow?: number;
  estimateHigh?: number;
  quantity?: number;
  bottleSize?: string;
  timeRemaining?: string;
  ratings?: string[];
  currency?: string;
  url?: string;
  imageUrl?: string;
  imageAlt?: string;
  detailTitle?: string;
  detailDescription?: string;
  auctionName?: string;
  auctionClosingAt?: string;
  bidCount?: number;
  watcherCount?: number;
  totalPrice?: number;
  buyerPremiumPercent?: number;
  conditionNotes?: string;
  aboutWine?: string;
  expertReview?: string;
  aboutWinery?: string;
  detailText?: string;
  rawText?: string;
  pageNumber?: number;
  observedAt: string;
};

export type PollResult = {
  ok: boolean;
  startedAt: string;
  completedAt: string;
  listingCount: number;
  pagesScraped?: number;
  message: string;
  error?: string;
};

export type ListingQuery = {
  q?: string;
  producer?: string;
  auctionName?: string;
  bottleSize?: string;
  lotNumber?: string;
  minPrice?: number;
  maxPrice?: number;
  minEstimate?: number;
  maxEstimate?: number;
  minBids?: number;
  minWatchers?: number;
  hasImage?: boolean;
  hasReview?: boolean;
  searchScope?: "core" | "all";
  sort?: string;
  dir?: "asc" | "desc";
  limit?: number;
  offset?: number;
};

const listings = new Map<string, Listing>();
let lastPoll: PollResult | null = null;

export function getListings() {
  return Array.from(listings.values()).sort((a, b) => b.observedAt.localeCompare(a.observedAt));
}

function normalizeQueryText(value: string) {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function textForSearch(listing: Listing, scope: "core" | "all") {
  const coreValues = [
    listing.title,
    listing.lotNumber,
    listing.producer,
    listing.bottleSize,
    listing.auctionName,
    listing.auctionClosingAt,
    listing.conditionNotes,
    listing.detailDescription,
    ...(listing.ratings ?? [])
  ];

  const detailValues = [listing.aboutWine, listing.expertReview, listing.aboutWinery, listing.detailText, listing.rawText];

  return normalizeQueryText(
    [...coreValues, ...(scope === "all" ? detailValues : [])]
      .filter(Boolean)
      .join(" ")
  );
}

function numberValue(listing: Listing, field: string) {
  switch (field) {
    case "currentPrice":
      return listing.currentPrice;
    case "estimateLow":
      return listing.estimateLow;
    case "estimateHigh":
      return listing.estimateHigh;
    case "quantity":
      return listing.quantity;
    case "bidCount":
      return listing.bidCount;
    case "watcherCount":
      return listing.watcherCount;
    case "totalPrice":
      return listing.totalPrice;
    case "pageNumber":
      return listing.pageNumber;
    default:
      return undefined;
  }
}

function stringValue(listing: Listing, field: string) {
  switch (field) {
    case "title":
      return listing.title;
    case "producer":
      return listing.producer;
    case "lotNumber":
      return listing.lotNumber;
    case "bottleSize":
      return listing.bottleSize;
    case "auctionName":
      return listing.auctionName;
    case "observedAt":
      return listing.observedAt;
    default:
      return undefined;
  }
}

function matchesText(value: string | undefined, expected: string) {
  if (!expected) return true;
  return normalizeQueryText(value ?? "").includes(normalizeQueryText(expected));
}

export function queryListings(query: ListingQuery) {
  const allListings = getListings();
  const q = normalizeQueryText(query.q ?? "");
  const searchScope = query.searchScope ?? "core";

  let filtered = allListings.filter((listing) => {
    if (q && !textForSearch(listing, searchScope).includes(q)) return false;
    if (!matchesText(listing.producer, query.producer ?? "")) return false;
    if (!matchesText(listing.auctionName, query.auctionName ?? "")) return false;
    if (!matchesText(listing.bottleSize, query.bottleSize ?? "")) return false;
    if (!matchesText(listing.lotNumber, query.lotNumber ?? "")) return false;
    if (query.minPrice !== undefined && (listing.currentPrice ?? Number.NEGATIVE_INFINITY) < query.minPrice) return false;
    if (query.maxPrice !== undefined && (listing.currentPrice ?? Number.POSITIVE_INFINITY) > query.maxPrice) return false;
    if (query.minEstimate !== undefined && (listing.estimateLow ?? Number.NEGATIVE_INFINITY) < query.minEstimate) return false;
    if (query.maxEstimate !== undefined && (listing.estimateHigh ?? Number.POSITIVE_INFINITY) > query.maxEstimate) return false;
    if (query.minBids !== undefined && (listing.bidCount ?? 0) < query.minBids) return false;
    if (query.minWatchers !== undefined && (listing.watcherCount ?? 0) < query.minWatchers) return false;
    if (query.hasImage !== undefined && Boolean(listing.imageUrl) !== query.hasImage) return false;
    if (query.hasReview !== undefined && Boolean(listing.expertReview) !== query.hasReview) return false;
    return true;
  });

  const sort = query.sort ?? "observedAt";
  const dir = query.dir ?? "desc";

  filtered = filtered.sort((a, b) => {
    const aNumber = numberValue(a, sort);
    const bNumber = numberValue(b, sort);

    if (aNumber !== undefined || bNumber !== undefined) {
      const result = (aNumber ?? Number.NEGATIVE_INFINITY) - (bNumber ?? Number.NEGATIVE_INFINITY);
      return dir === "asc" ? result : -result;
    }

    const result = (stringValue(a, sort) ?? "").localeCompare(stringValue(b, sort) ?? "", undefined, {
      numeric: true,
      sensitivity: "base"
    });
    return dir === "asc" ? result : -result;
  });

  const offset = Math.max(0, query.offset ?? 0);
  const limit = Math.min(Math.max(1, query.limit ?? 200), 500);
  const paged = filtered.slice(offset, offset + limit);

  return {
    listings: paged,
    count: paged.length,
    total: filtered.length,
    unfilteredTotal: allListings.length,
    query: { ...query, offset, limit, sort, dir, searchScope }
  };
}

export function getListingFacets() {
  const allListings = getListings();

  const unique = (values: Array<string | undefined>) =>
    Array.from(new Set(values.filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b));

  return {
    producers: unique(allListings.map((listing) => listing.producer)),
    auctionNames: unique(allListings.map((listing) => listing.auctionName)),
    bottleSizes: unique(allListings.map((listing) => listing.bottleSize)),
    ratings: unique(allListings.flatMap((listing) => listing.ratings ?? []))
  };
}

export function getLastPoll() {
  return lastPoll;
}

export function replaceListings(nextListings: Listing[]) {
  listings.clear();

  for (const listing of nextListings) {
    listings.set(listing.id, listing);
  }
}

export function setLastPoll(result: PollResult) {
  lastPoll = result;
}
