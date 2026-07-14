const statusValue = document.querySelector("#status-value");
const uptimeValue = document.querySelector("#uptime-value");
const listingCount = document.querySelector("#listing-count");
const pollInterval = document.querySelector("#poll-interval");
const watchUrl = document.querySelector("#watch-url");
const lastPoll = document.querySelector("#last-poll");
const listingsBody = document.querySelector("#listings-body");
const refreshButton = document.querySelector("#refresh-button");
const pollButton = document.querySelector("#poll-button");
const queryForm = document.querySelector("#query-form");
const resultSummary = document.querySelector("#result-summary");
const producerFilter = document.querySelector("#producer-filter");
const auctionFilter = document.querySelector("#auction-filter");
const bottleFilter = document.querySelector("#bottle-filter");
const resetQueryButton = document.querySelector("#reset-query");

function formatUptime(seconds) {
  if (!Number.isFinite(seconds)) return "-";
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes === 0) return `${remainingSeconds}s`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours === 0) return `${minutes}m ${remainingSeconds}s`;
  return `${hours}h ${remainingMinutes}m`;
}

function formatPrice(listing) {
  if (typeof listing.currentPrice !== "number") return "-";
  return new Intl.NumberFormat("en-AU", {
    style: "currency",
    currency: listing.currency || "AUD"
  }).format(listing.currentPrice);
}

function formatMoney(value, currency = "AUD") {
  if (typeof value !== "number") return "-";
  return new Intl.NumberFormat("en-AU", {
    style: "currency",
    currency
  }).format(value);
}

function formatDate(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("en-AU", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function setError(error) {
  statusValue.textContent = "Error";
  statusValue.classList.add("error");
  lastPoll.textContent = error instanceof Error ? error.message : "API request failed.";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"]/g, (char) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;"
    };

    return entities[char];
  });
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/'/g, "&#39;");
}

function renderChips(values) {
  if (!Array.isArray(values) || values.length === 0) return "";
  return `<div class="chips">${values.map((value) => `<span>${escapeHtml(value)}</span>`).join("")}</div>`;
}

function renderDetails(listing) {
  const rows = [
    ["Qty", listing.quantity ? `${listing.quantity} x ${listing.bottleSize || "item"}` : "-"],
    ["Time", listing.timeRemaining || "-"],
    ["Estimate", listing.estimateLow || listing.estimateHigh ? `${formatMoney(listing.estimateLow, listing.currency)} - ${formatMoney(listing.estimateHigh, listing.currency)}` : "-"],
    ["Total", typeof listing.totalPrice === "number" ? `${formatMoney(listing.totalPrice, listing.currency)} incl. ${listing.buyerPremiumPercent || "?"}% BPA` : "-"],
    ["Bids", typeof listing.bidCount === "number" ? `${listing.bidCount} bids, ${listing.watcherCount ?? "?"} watching` : "-"],
    ["Auction", listing.auctionName || "-"],
    ["Closes", listing.auctionClosingAt || "-"],
    ["Page", listing.pageNumber ? `Result page ${listing.pageNumber}` : "-"],
    ["Condition", listing.conditionNotes || "-"],
    ["Description", listing.detailDescription || "-"]
  ];

  const detailsText = listing.detailText || listing.rawText || "";
  const sections = [
    ["About wine", listing.aboutWine],
    ["Expert review", listing.expertReview],
    ["About winery", listing.aboutWinery],
    ["Page text", detailsText]
  ];

  return `<div class="detail-stack">
    ${rows
      .map(([label, value]) => `<div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
      .join("")}
    ${renderChips(listing.ratings)}
    ${sections
      .filter(([, value]) => value)
      .map(([label, value]) => `<details><summary>${escapeHtml(label)}</summary><p>${escapeHtml(value)}</p></details>`)
      .join("")}
  </div>`;
}

function renderListings(listings) {
  if (listings.length === 0) {
    listingsBody.innerHTML = '<tr><td colspan="7" class="empty">No listings captured yet. Run Poll to exercise the watcher.</td></tr>';
    return;
  }

  listingsBody.innerHTML = listings
    .map((listing) => {
      const title = listing.url
        ? `<a href="${escapeAttribute(listing.url)}" target="_blank" rel="noreferrer">${escapeHtml(listing.title)}</a>`
        : escapeHtml(listing.title);
      const image = listing.imageUrl
        ? `<img class="listing-image" src="${escapeAttribute(listing.imageUrl)}" alt="${escapeAttribute(listing.imageAlt || listing.title)}" loading="lazy" />`
        : '<div class="listing-image placeholder">No image</div>';

      return `<tr>
        <td>${image}</td>
        <td><div class="listing-title">${title}</div>${listing.detailDescription ? `<div class="muted small">${escapeHtml(listing.detailDescription)}</div>` : ""}</td>
        <td>${escapeHtml(listing.lotNumber || "-")}</td>
        <td>${escapeHtml(listing.producer || "-")}</td>
        <td><strong>${formatPrice(listing)}</strong><div class="muted small">Est. ${formatMoney(listing.estimateLow, listing.currency)} - ${formatMoney(listing.estimateHigh, listing.currency)}</div></td>
        <td>${renderDetails(listing)}</td>
        <td>${formatDate(listing.observedAt)}</td>
      </tr>`;
    })
    .join("");
}

function appendOptions(select, values, label) {
  const currentValue = select.value;
  select.innerHTML = `<option value="">${label}</option>`;

  for (const value of values || []) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    select.append(option);
  }

  select.value = currentValue;
}

function currentQueryParams() {
  const params = new URLSearchParams();
  const formData = new FormData(queryForm);

  for (const [key, value] of formData.entries()) {
    const stringValue = String(value).trim();
    if (stringValue) params.set(key, stringValue);
  }

  return params;
}

function updateUrlFromQuery() {
  const params = currentQueryParams();
  const nextUrl = `${window.location.pathname}${params.toString() ? `?${params}` : ""}`;
  window.history.replaceState(null, "", nextUrl);
}

function restoreQueryFromUrl() {
  const params = new URLSearchParams(window.location.search);

  for (const element of queryForm.elements) {
    if (!element.name) continue;
    const value = params.get(element.name);
    if (value !== null) element.value = value;
  }
}

async function loadFacets() {
  const facets = await getJson("/api/listings/facets");
  appendOptions(producerFilter, facets.producers, "All producers");
  appendOptions(auctionFilter, facets.auctionNames, "All auctions");
  appendOptions(bottleFilter, facets.bottleSizes, "All sizes");
}

async function getJson(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}

async function loadDashboard() {
  statusValue.classList.remove("error");
  updateUrlFromQuery();
  const listingUrl = `/api/listings?${currentQueryParams()}`;
  const [status, config, listingResponse] = await Promise.all([
    getJson("/api/status"),
    getJson("/api/config"),
    getJson(listingUrl)
  ]);

  statusValue.textContent = status.ok ? "Online" : "Degraded";
  uptimeValue.textContent = formatUptime(status.uptimeSeconds);
  pollInterval.textContent = `${config.pollIntervalSeconds}s`;
  watchUrl.textContent = config.watchUrl;
  watchUrl.href = config.watchUrl;

  if (status.lastPoll) {
    const errorText = status.lastPoll.error ? ` Error: ${status.lastPoll.error}` : "";
    lastPoll.textContent = `Last poll: ${formatDate(status.lastPoll.completedAt)}. ${status.lastPoll.message}${errorText}`;
  } else {
    lastPoll.textContent = "No poll has completed yet.";
  }

  const listings = listingResponse.listings || [];
  listingCount.textContent = String(listingResponse.total ?? listings.length);
  resultSummary.textContent = `Showing ${listingResponse.count ?? listings.length} of ${listingResponse.total ?? listings.length} matching listings (${listingResponse.unfilteredTotal ?? listings.length} total captured).`;
  renderListings(listings);
}

async function runPoll() {
  pollButton.disabled = true;
  pollButton.textContent = "Polling...";

  try {
    await getJson("/api/poll", { method: "POST" });
    await loadFacets();
    await loadDashboard();
  } catch (error) {
    setError(error);
  } finally {
    pollButton.disabled = false;
    pollButton.textContent = "Run Poll";
  }
}

refreshButton.addEventListener("click", () => {
  void Promise.all([loadFacets(), loadDashboard()]).catch(setError);
});

pollButton.addEventListener("click", () => {
  void runPoll();
});

queryForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void loadDashboard().catch(setError);
});

queryForm.addEventListener("input", () => {
  window.clearTimeout(queryForm.dataset.timer);
  queryForm.dataset.timer = window.setTimeout(() => {
    void loadDashboard().catch(setError);
  }, 250);
});

queryForm.addEventListener("change", () => {
  void loadDashboard().catch(setError);
});

resetQueryButton.addEventListener("click", () => {
  queryForm.reset();
  void loadDashboard().catch(setError);
});

restoreQueryFromUrl();
void Promise.all([loadFacets(), loadDashboard()]).catch(setError);
