/**
 * Frontend Application Logic for YouTube Comment Username Extractor
 */

// State
let eventSource = null;
let extractedUsers = [];
let resultMetadata = null;
let matchingRows = 0;
let startTime = null;
let timerInterval = null;
let currentLimit = 100;
let isExtracting = false;
let streamToken = 0;
let recordedThisRun = false;
let currentRunUrl = "";

const HISTORY_KEY = "yt-extractor-history-v1";
const HISTORY_LIMIT = 8;
const SNAPSHOT_DB_NAME = "yt-extractor-snapshots";
const SNAPSHOT_STORE = "snapshots";
let snapshotDbPromise = null;
let snapshotWriteQueue = Promise.resolve();

// DOM Elements
const urlInput = document.getElementById("video-url");
const pasteBtn = document.getElementById("paste-btn");
const clearBtn = document.getElementById("clear-btn");
const extractBtn = document.getElementById("extract-btn");
const stopBtn = document.getElementById("stop-btn");

// Samples
const sampleZooBtn = document.getElementById("sample-zoo-btn");
const sampleMusicBtn = document.getElementById("sample-music-btn");

// Preview
const videoPreview = document.getElementById("video-preview");
const prevThumb = document.getElementById("prev-thumb");
const prevTitle = document.getElementById("prev-title");
const prevChannel = document.getElementById("prev-channel");
const prevLink = document.getElementById("prev-link");

// Options
const optLimit = document.getElementById("opt-limit");
const optUnique = document.getElementById("opt-unique");
const optSort = document.getElementById("opt-sort");
const optReplies = document.getElementById("opt-replies");
const optApiKey = document.getElementById("opt-api-key");

// Stats
const statsSection = document.getElementById("stats-section");
const progressBar = document.getElementById("progress-bar");
const statCount = document.getElementById("stat-count");
const statTime = document.getElementById("stat-time");
const statSpeed = document.getElementById("stat-speed");
const statStatus = document.getElementById("stat-status");
const runError = document.getElementById("run-error");

// Results
const resultsToolbar = document.getElementById("results-toolbar");
const resultsVideo = document.getElementById("results-video");
const emptyState = document.getElementById("empty-state");
const tableBody = document.getElementById("table-body");
const tableSearch = document.getElementById("table-search");
const filteredCount = document.getElementById("filtered-count");
const raffleDesc = document.getElementById("raffle-desc");

// Raffle Modal
const raffleBtn = document.getElementById("raffle-btn");
const raffleModal = document.getElementById("raffle-modal");
const closeModalBtn = document.getElementById("close-modal-btn");
const winnerCountInput = document.getElementById("winner-count");
const excludeCreatorCheck = document.getElementById("exclude-creator");
const raffleForm = document.getElementById("raffle-form");
const drawMessage = document.getElementById("draw-message");
const winnersContainer = document.getElementById("raffle-winners-container");
const winnersList = document.getElementById("winners-list");

// History
const historySection = document.getElementById("history-section");
const historyList = document.getElementById("history-list");
const historyClearBtn = document.getElementById("history-clear-btn");

// Toast
const toast = document.getElementById("toast");
let toastTimeout;

// Initialize Event Listeners
document.addEventListener("DOMContentLoaded", () => {
  setupInputListeners();
  setupActionListeners();
  setupRaffleListeners();
  renderHistory();
});

// Toast notification helper
function showToast(message, duration = 3000) {
  clearTimeout(toastTimeout);
  toast.textContent = message;
  toast.classList.add("show");
  toastTimeout = setTimeout(() => {
    toast.classList.remove("show");
  }, duration);
}

// Input setup
function setupInputListeners() {
  let debounceTimeout = null;
  urlInput.addEventListener("input", () => {
    clearTimeout(debounceTimeout);
    videoPreview.style.display = "none";
    const url = urlInput.value.trim();
    if (url.length >= 11) debounceTimeout = setTimeout(() => fetchVideoPreview(url), 400);
  });

  pasteBtn.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      urlInput.value = text.trim();
      urlInput.dispatchEvent(new Event("input"));
    } catch (err) {
      showToast("Clipboard access was denied. Paste the link manually.");
    }
  });

  clearBtn.addEventListener("click", () => {
    urlInput.value = "";
    urlInput.dispatchEvent(new Event("input"));
    urlInput.focus();
  });

  sampleZooBtn.addEventListener("click", () => {
    urlInput.value = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
    urlInput.dispatchEvent(new Event("input"));
  });

  sampleMusicBtn.addEventListener("click", () => {
    urlInput.value = "https://www.youtube.com/watch?v=kJQP7kiw5Fk"; // Despacito
    urlInput.dispatchEvent(new Event("input"));
  });

  // Mobile keyboards show a "Go" key; treat Enter as "start extraction".
  urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      startExtraction();
    }
  });

  extractBtn.addEventListener("click", startExtraction);
  stopBtn.addEventListener("click", stopExtraction);

  historyClearBtn.addEventListener("click", () => {
    saveHistory([]);
    renderHistory();
    // Queue the clear behind any in-flight snapshot writes.
    snapshotWriteQueue = snapshotWriteQueue
      .then(() => clearSnapshots())
      .catch((err) => console.warn("Could not clear saved extraction snapshots:", err));
  });

  historyList.addEventListener("click", (e) => {
    const rerunBtn = e.target.closest(".history-rerun");
    const item = e.target.closest(".history-item");
    if (!rerunBtn && !item) return;

    if (rerunBtn) {
      if (isExtracting) {
        showToast("An extraction is already running. Stop it before starting another.");
        return;
      }
      loadUrlIntoInput(rerunBtn.dataset.url, false);
      startExtraction();
      return;
    }

    if (isExtracting) {
      showToast("Stop the current extraction before reopening a saved video.");
      return;
    }
    reopenSnapshot(item.dataset.key, item.dataset.url);
  });
}

function loadUrlIntoInput(url, refreshPreview = true) {
  if (!url) return;
  urlInput.value = url;
  if (refreshPreview) {
    urlInput.dispatchEvent(new Event("input"));
  } else {
    videoPreview.style.display = "none";
  }
  urlInput.focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// IndexedDB storage for saved extraction results
function openSnapshotDb() {
  if (!("indexedDB" in window)) {
    return Promise.reject(new Error("IndexedDB is unavailable in this browser."));
  }
  if (!snapshotDbPromise) {
    snapshotDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(SNAPSHOT_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
          db.createObjectStore(SNAPSHOT_STORE, { keyPath: "key" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          snapshotDbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        snapshotDbPromise = null;
        reject(request.error || new Error("Could not open snapshot storage."));
      };
      request.onblocked = () => {
        snapshotDbPromise = null;
        reject(new Error("Snapshot storage is blocked by another tab."));
      };
    });
  }
  return snapshotDbPromise;
}

async function saveSnapshot(snapshot) {
  const db = await openSnapshotDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(SNAPSHOT_STORE, "readwrite");
    tx.objectStore(SNAPSHOT_STORE).put(snapshot);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Could not save snapshot."));
    tx.onabort = () => reject(tx.error || new Error("Snapshot save was aborted."));
  });
}

async function getSnapshot(key) {
  const db = await openSnapshotDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SNAPSHOT_STORE, "readonly");
    const request = tx.objectStore(SNAPSHOT_STORE).get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Could not read snapshot."));
  });
}

async function deleteSnapshots(keys) {
  if (!keys.length) return;
  const db = await openSnapshotDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(SNAPSHOT_STORE, "readwrite");
    const store = tx.objectStore(SNAPSHOT_STORE);
    keys.forEach((key) => store.delete(key));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Could not delete snapshot."));
    tx.onabort = () => reject(tx.error || new Error("Snapshot deletion was aborted."));
  });
}

async function clearSnapshots() {
  const db = await openSnapshotDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(SNAPSHOT_STORE, "readwrite");
    tx.objectStore(SNAPSHOT_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Could not clear snapshots."));
    tx.onabort = () => reject(tx.error || new Error("Snapshot clear was aborted."));
  });
}

async function reopenSnapshot(key, fallbackUrl) {
  if (isExtracting) {
    showToast("Stop the current extraction before reopening a saved video.");
    return;
  }
  await snapshotWriteQueue;
  let snapshot = null;
  try {
    snapshot = await getSnapshot(key);
  } catch (err) {
    console.warn("Could not read saved extraction snapshot:", err);
  }
  if (isExtracting) return;

  if (!snapshot) {
    loadUrlIntoInput(fallbackUrl, true);
    showToast("Saved results are no longer available. The video link was loaded instead.", 4200);
    return;
  }
  restoreSnapshot(snapshot, fallbackUrl);
}

function restoreSnapshot(snapshot, fallbackUrl) {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  streamToken++;
  clearInterval(timerInterval);
  isExtracting = false;
  recordedThisRun = true;
  startTime = null;

  const key = snapshot.key || snapshot.video_id || snapshot.url || fallbackUrl;
  const meta = { ...(snapshot.metadata || {}) };
  const savedMeta = loadHistory().find((entry) => historyEntryKey(entry) === key);
  if (!meta.video_id && snapshot.video_id) meta.video_id = snapshot.video_id;
  if (!meta.title) meta.title = snapshot.title || savedMeta?.title || fallbackUrl || "Saved video";
  if (!meta.uploader && savedMeta) meta.uploader = savedMeta.uploader;

  const url = snapshot.url || fallbackUrl || meta.watch_url || "";
  const users = Array.isArray(snapshot.users) ? snapshot.users.slice() : [];

  currentRunUrl = url;
  resultMetadata = meta;
  extractedUsers = users;
  matchingRows = 0;
  tableBody.innerHTML = "";
  tableSearch.value = "";

  if (url) urlInput.value = url;
  showVideoPreview(meta);

  resultsToolbar.hidden = false;
  resultsVideo.hidden = false;
  resultsVideo.textContent = meta.title;
  resultsVideo.href = meta.watch_url
    || (meta.video_id
      ? `https://www.youtube.com/watch?v=${encodeURIComponent(meta.video_id)}`
      : (url || "#"));
  runError.textContent = "";
  runError.hidden = true;

  extractBtn.disabled = false;
  extractBtn.style.display = "inline-flex";
  stopBtn.style.display = "none";

  statsSection.style.display = "flex";
  progressBar.parentElement.hidden = true;
  progressBar.style.width = "100%";
  statCount.textContent = users.length.toLocaleString();
  const elapsed = Number(snapshot.elapsed_seconds);
  statTime.textContent = Number.isFinite(elapsed) && elapsed >= 0 ? `${elapsed.toFixed(1)}s` : "—";
  const rate = Number(snapshot.rate);
  statSpeed.textContent = Number.isFinite(rate) && rate >= 0 ? String(rate) : "—";
  statStatus.textContent = "Saved";
  statStatus.dataset.state = "done";

  users.forEach((user, index) => appendTableRow(user, index + 1));
  updateResultState();
  showToast(`Reopened ${users.length.toLocaleString()} saved usernames.`);
}

// Recent extraction history (stored in the browser)
function loadHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((entry) => entry && entry.url) : [];
  } catch {
    return [];
  }
}

function saveHistory(entries) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(entries));
  } catch {
    // Storage may be unavailable (private mode or quota); history is best-effort.
  }
}

function historyEntryKey(entry) {
  return entry.key || entry.video_id || entry.url;
}

function recordHistory(meta, fallbackUrl) {
  if (recordedThisRun) return;
  const url = meta?.watch_url || fallbackUrl;
  const title = meta?.title || fallbackUrl;
  if (!url) return;
  const key = meta?.video_id || url;
  const extractedAt = Date.now();
  const entry = {
    key,
    video_id: meta?.video_id || "",
    url,
    title,
    uploader: meta?.uploader || "",
    thumbnail: meta?.thumbnail || "",
    count: extractedUsers.length,
    extracted_at: extractedAt,
  };
  const rest = loadHistory().filter((item) => historyEntryKey(item) !== key);
  const next = [entry, ...rest];
  saveHistory(next.slice(0, HISTORY_LIMIT));
  const dropped = next.slice(HISTORY_LIMIT);

  const elapsedSeconds = startTime ? (Date.now() - startTime) / 1000 : null;
  const streamedRate = parseFloat(statSpeed.textContent);
  const rate = Number.isFinite(streamedRate) && streamedRate >= 0
    ? streamedRate
    : (elapsedSeconds && elapsedSeconds > 0 ? extractedUsers.length / elapsedSeconds : 0);
  const snapshot = {
    key,
    title,
    url,
    video_id: entry.video_id,
    metadata: { ...(meta || {}) },
    users: extractedUsers.slice(),
    count: extractedUsers.length,
    elapsed_seconds: elapsedSeconds,
    rate: Number(rate.toFixed(1)),
    saved_at: extractedAt,
  };
  snapshotWriteQueue = snapshotWriteQueue
    .then(async () => {
      if (dropped.length) await deleteSnapshots(dropped.map(historyEntryKey));
      await saveSnapshot(snapshot);
    })
    .catch((err) => console.warn("Could not save extraction snapshot:", err));

  recordedThisRun = true;
  renderHistory();
}

function historyTime(ts) {
  const diff = Date.now() - Number(ts || 0);
  if (!Number.isFinite(diff) || diff < 0) return "";
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(Number(ts)).toLocaleDateString();
}

function renderHistory() {
  const entries = loadHistory();
  historySection.hidden = entries.length === 0;
  historyList.replaceChildren();

  entries.forEach((entry) => {
    const key = historyEntryKey(entry);
    const li = document.createElement("li");
    li.className = "history-item-row";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "history-item";
    button.dataset.url = entry.url;
    button.dataset.key = key;
    button.title = `Reopen saved results for "${entry.title}"`;
    button.setAttribute("aria-label", `Reopen saved results for ${entry.title}`);

    const rerunBtn = document.createElement("button");
    rerunBtn.type = "button";
    rerunBtn.className = "btn btn-ghost btn-xs history-rerun";
    rerunBtn.dataset.url = entry.url;
    rerunBtn.textContent = "Re-run";
    rerunBtn.title = `Extract again from "${entry.title}"`;
    rerunBtn.setAttribute("aria-label", `Extract again from ${entry.title}`);

    const thumb = entry.thumbnail
      ? `<img class="history-thumb" src="${escapeHtml(entry.thumbnail)}" alt="" loading="lazy" onerror="this.remove()">`
      : `<span class="history-thumb history-thumb-fallback" aria-hidden="true"></span>`;
    const count = Number(entry.count);
    const metaParts = [
      entry.uploader,
      Number.isFinite(count) ? `${count.toLocaleString()} rows` : "",
      historyTime(entry.extracted_at),
    ].filter(Boolean);

    button.innerHTML = `
      ${thumb}
      <span class="history-info">
        <span class="history-title">${escapeHtml(entry.title)}</span>
        <span class="history-meta">${escapeHtml(metaParts.join(" · "))}</span>
      </span>
    `;
    li.append(button, rerunBtn);
    historyList.appendChild(li);
  });
}

// Fetch preview without starting extraction
async function fetchVideoPreview(url) {
  try {
    const res = await fetch(`/api/info?url=${encodeURIComponent(url)}`);
    if (res.ok) {
      const data = await res.json();
      if (urlInput.value.trim() === url) showVideoPreview(data);
    }
  } catch (e) {
    // Silent fail for preview
  }
}

function showVideoPreview(meta) {
  prevThumb.hidden = !meta.thumbnail;
  if (meta.thumbnail) prevThumb.src = meta.thumbnail;
  prevTitle.textContent = meta.title || "Video";
  prevChannel.textContent = meta.uploader || "";
  prevLink.href = meta.watch_url
    || (meta.video_id ? `https://www.youtube.com/watch?v=${encodeURIComponent(meta.video_id)}` : "#");
  videoPreview.style.display = "flex";
}

// Extraction logic
function startExtraction() {
  if (isExtracting) {
    showToast("An extraction is already running. Stop it before starting another.");
    return;
  }

  const url = urlInput.value.trim();
  if (!url) {
    showToast("Enter a YouTube video link or ID first.");
    urlInput.focus();
    return;
  }
  isExtracting = true;
  recordedThisRun = false;
  currentRunUrl = url;

  // Clear previous results
  extractedUsers = [];
  resultMetadata = null;
  matchingRows = 0;
  tableBody.innerHTML = "";
  tableSearch.value = "";

  currentLimit = parseInt(optLimit.value, 10);
  const isUnique = optUnique.value === "true";
  const sort = optSort.value;
  const includeReplies = optReplies.value === "true";
  const apiKey = optApiKey.value.trim();

  // UI state for extracting
  extractBtn.disabled = true;
  extractBtn.style.display = "none";
  stopBtn.style.display = "inline-flex";
  statsSection.style.display = "flex";
  resultsToolbar.hidden = false;
  resultsVideo.hidden = true;
  runError.textContent = "";
  runError.hidden = true;

  progressBar.style.width = "0%";
  progressBar.parentElement.hidden = currentLimit === 0;
  statCount.textContent = "0";
  statTime.textContent = "0.0s";
  statSpeed.textContent = "0";
  statStatus.textContent = "Running";
  statStatus.dataset.state = "running";
  updateResultState();

  startTime = Date.now();
  clearInterval(timerInterval);
  timerInterval = setInterval(updateTimer, 200);

  // Construct SSE query
  let sseUrl = `/api/stream?url=${encodeURIComponent(url)}` +
    `&limit=${currentLimit}` +
    `&sort=${sort}` +
    `&unique=${isUnique}` +
    `&replies=${includeReplies}`;

  if (apiKey) {
    sseUrl += `&api_key=${encodeURIComponent(apiKey)}`;
  }

  if (eventSource) {
    eventSource.close();
  }

  const token = ++streamToken;
  eventSource = new EventSource(sseUrl);

  eventSource.addEventListener("metadata", (e) => {
    if (token !== streamToken) return;
    try {
      const meta = JSON.parse(e.data);
      resultMetadata = meta;
      resultsVideo.textContent = meta.title;
      resultsVideo.href = meta.watch_url || `https://www.youtube.com/watch?v=${encodeURIComponent(meta.video_id)}`;
      resultsVideo.hidden = false;
      if (urlInput.value.trim() === url) showVideoPreview(meta);
    } catch (err) {}
  });

  eventSource.addEventListener("user", (e) => {
    if (token !== streamToken) return;
    try {
      const user = JSON.parse(e.data);
      extractedUsers.push(user);
      appendTableRow(user, extractedUsers.length);
      statCount.textContent = extractedUsers.length.toLocaleString();

      if (currentLimit > 0) {
        const pct = Math.min(100, Math.round((extractedUsers.length / currentLimit) * 100));
        progressBar.style.width = `${pct}%`;
      }
    } catch (err) {}
  });

  eventSource.addEventListener("progress", (e) => {
    if (token !== streamToken) return;
    try {
      const prog = JSON.parse(e.data);
      statSpeed.textContent = prog.speed;
    } catch (err) {}
  });

  eventSource.addEventListener("done", (e) => {
    if (token !== streamToken) return;
    try {
      const summary = JSON.parse(e.data);
      if (Number.isFinite(summary.rate)) statSpeed.textContent = summary.rate;
    } catch { /* Keep the latest streamed rate. */ }
    statStatus.textContent = "Complete";
    statStatus.dataset.state = "done";
    progressBar.style.width = "100%";
    recordHistory(resultMetadata, url);
    // Close explicitly so EventSource cannot auto-reconnect and re-run the
    // extraction (which would append duplicate users).
    finishExtraction();
  });

  eventSource.addEventListener("error", (e) => {
    if (token !== streamToken) return;
    statStatus.textContent = "Failed";
    statStatus.dataset.state = "failed";
    let reason = "The stream was interrupted. Check the video link and try again.";
    if (e.data) {
      try { reason = JSON.parse(e.data).error || reason; } catch { /* Use the connection message. */ }
    }
    runError.textContent = reason;
    runError.hidden = false;
    finishExtraction();
  });
}

// Never leave a stream open when the page is being unloaded.
window.addEventListener("beforeunload", () => {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
});

function stopExtraction() {
  statStatus.textContent = "Stopped";
  statStatus.dataset.state = "stopped";
  if (extractedUsers.length > 0) recordHistory(resultMetadata, currentRunUrl);
  finishExtraction();
}

function finishExtraction() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  // Invalidate any in-flight handlers from the finished stream.
  streamToken++;
  isExtracting = false;
  clearInterval(timerInterval);
  updateTimer();
  extractBtn.disabled = false;
  extractBtn.style.display = "inline-flex";
  stopBtn.style.display = "none";
  updateResultState();
}

function updateTimer() {
  if (!startTime) return;
  const elapsed = (Date.now() - startTime) / 1000;
  statTime.textContent = `${elapsed.toFixed(1)}s`;
}

// Append a single row to the data table
function appendTableRow(user, index) {
  const tr = document.createElement("tr");

  const profileUrl = user.profile_url ? escapeHtml(user.profile_url) : "#";
  const channelUrl = user.channel_url ? escapeHtml(user.channel_url) : "#";
  const author = escapeHtml(user.author);
  const channelId = escapeHtml(user.channel_id || "");
  const text = escapeHtml(user.text);
  const likes = escapeHtml(user.likes || "0");

  tr.innerHTML = `
    <td>${index}</td>
    <td>
      <div class="user-cell">
        ${avatarMarkup(user)}
        <a href="${profileUrl}" target="_blank" rel="noopener noreferrer" class="user-link">${author}</a>
      </div>
    </td>
    <td>
      <div class="comment-preview" title="${text}">${text}</div>
    </td>
    <td class="likes-cell">${likes}</td>
    <td>
      <span class="${user.is_reply ? "reply-badge" : "top-badge"}">
        ${user.is_reply ? "Reply" : "Top"}
      </span>
    </td>
    <td class="channel-id-cell">
      ${channelId ? `<a href="${channelUrl}" target="_blank" rel="noopener noreferrer">${channelId}</a>` : "—"}
    </td>
    <td class="action-cell">
      <button type="button" class="btn btn-ghost btn-xs copy-row-btn" data-author="${author}" aria-label="Copy ${author}">Copy</button>
    </td>
  `;

  filterRow(tr, user, tableSearch.value.trim().toLowerCase());
  tableBody.appendChild(tr);
  updateResultState();
}

function avatarMarkup(user) {
  const name = (user.username || user.author || "").replace(/^@/, "");
  const initial = Array.from(name)[0] || "?";
  const photo = user.photo
    ? `<img src="${escapeHtml(user.photo)}" alt="" loading="lazy" onerror="this.remove()">`
    : "";
  return `<span class="user-avatar" aria-hidden="true">${escapeHtml(initial.toUpperCase())}${photo}</span>`;
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Neutralize spreadsheet formula injection while keeping normal @handles intact.
function csvSafeValue(value) {
  const text = value === null || value === undefined ? "" : String(value);
  if (!text) return text;
  if (/^[=+\-\t\r]/.test(text)) return "'" + text;
  if (text[0] === "@" && /[()|!"']/.test(text)) return "'" + text;
  return text;
}

function currentSearchQuery() {
  return tableSearch.value.trim().toLowerCase();
}

function userMatchesQuery(user, query) {
  if (!query) return true;
  return [user.author, user.text, user.channel_id, user.likes, user.is_reply ? "Reply" : "Top"]
    .some(value => String(value || "").toLowerCase().includes(query));
}

// Users currently shown in the table. Copy, export and raffle actions use this
// list so an active filter always scopes what the user acts on.
function visibleUsers() {
  const query = currentSearchQuery();
  if (!query) return extractedUsers.slice();
  return extractedUsers.filter((user) => userMatchesQuery(user, query));
}

function filterLabel() {
  return currentSearchQuery() ? " matching" : "";
}

function filterRow(row, user, query) {
  row.hidden = !userMatchesQuery(user, query);
  if (!row.hidden) matchingRows++;
}

function updateResultState() {
  const total = extractedUsers.length;
  const filtering = Boolean(tableSearch.value.trim());
  filteredCount.textContent = filtering ? `Showing ${matchingRows.toLocaleString()} of ${total.toLocaleString()}` : "";
  emptyState.hidden = matchingRows > 0;
  if (!emptyState.hidden) {
    if (total) emptyState.textContent = "No matches. Try another username or comment.";
    else if (isExtracting) emptyState.textContent = "Waiting for comments…";
    else emptyState.textContent = "No usernames collected.";
  }
}

async function copyText(text, confirmation) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(confirmation);
  } catch {
    showToast("Clipboard access is unavailable. Select the text to copy it or use Export.");
  }
}

function setupActionListeners() {
  tableSearch.addEventListener("input", () => {
    const query = tableSearch.value.trim().toLowerCase();
    matchingRows = 0;
    extractedUsers.forEach((user, index) => filterRow(tableBody.rows[index], user, query));
    updateResultState();
  });

  tableBody.addEventListener("click", (e) => {
    const button = e.target.closest(".copy-row-btn");
    if (button) copyText(button.dataset.author, `Copied ${button.dataset.author}`);
  });

  // Copy Dropdown Options (respect the active table filter)
  document.getElementById("copy-handles-btn").addEventListener("click", () => {
    if (!extractedUsers.length) return showToast("No usernames to copy.");
    const users = visibleUsers();
    if (!users.length) return showToast("No usernames match the current filter.");
    const handles = users.map((u) => u.author).join("\n");
    copyText(handles, `Copied ${users.length.toLocaleString()}${filterLabel()} handles.`);
  });

  document.getElementById("copy-clean-btn").addEventListener("click", () => {
    if (!extractedUsers.length) return showToast("No usernames to copy.");
    const users = visibleUsers();
    if (!users.length) return showToast("No usernames match the current filter.");
    const clean = users.map((u) => u.username).join("\n");
    copyText(clean, `Copied ${users.length.toLocaleString()}${filterLabel()} usernames.`);
  });

  document.getElementById("copy-urls-btn").addEventListener("click", () => {
    if (!extractedUsers.length) return showToast("No profile URLs to copy.");
    const users = visibleUsers();
    const urls = users.map((u) => u.profile_url).filter(Boolean);
    if (!urls.length) {
      return showToast(users.length ? "No profile URLs match the current filter." : "No profile URLs to copy.");
    }
    copyText(urls.join("\n"), `Copied ${urls.length.toLocaleString()}${filterLabel()} profile URLs.`);
  });

  document.getElementById("copy-channels-btn").addEventListener("click", () => {
    if (!extractedUsers.length) return showToast("No channel IDs to copy.");
    const channels = visibleUsers().map((u) => u.channel_id).filter(Boolean);
    if (!channels.length) {
      return showToast(currentSearchQuery() ? "No channel IDs match the current filter." : "No channel IDs to copy.");
    }
    copyText(channels.join("\n"), `Copied ${channels.length.toLocaleString()}${filterLabel()} channel IDs.`);
  });

  // Direct CSV Download Button
  const quickCsvBtn = document.getElementById("quick-csv-btn");
  if (quickCsvBtn) {
    quickCsvBtn.addEventListener("click", exportCSV);
  }

  // Export Actions
  const expCsv = document.getElementById("export-csv-btn");
  if (expCsv) expCsv.addEventListener("click", exportCSV);

  const expJson = document.getElementById("export-json-btn");
  if (expJson) expJson.addEventListener("click", exportJSON);

  const expTxt = document.getElementById("export-txt-btn");
  if (expTxt) expTxt.addEventListener("click", exportTXT);

  document.addEventListener("click", (e) => {
    const button = e.target.closest(".dropdown-btn");
    const wasOpen = button?.getAttribute("aria-expanded") === "true";
    closeDropdown(Boolean(e.target.closest(".dropdown-item")));
    if (button && !wasOpen) {
      button.closest(".dropdown").classList.add("open");
      button.setAttribute("aria-expanded", "true");
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDropdown(true);
  });
  document.addEventListener("focusin", (e) => {
    if (!e.target.closest(".dropdown.open")) closeDropdown();
  });
}

function closeDropdown(restoreFocus = false) {
  const open = document.querySelector(".dropdown.open");
  if (!open) return;
  const button = open.querySelector(".dropdown-btn");
  open.classList.remove("open");
  button.setAttribute("aria-expanded", "false");
  if (restoreFocus) button.focus();
}

// CSV Export
function exportCSV() {
  if (extractedUsers.length > 0) {
    const users = visibleUsers();
    if (!users.length) return showToast("No rows match the current filter to export.");
    const headers = ["Index", "Author", "Clean Username", "Channel ID", "Profile URL", "Likes", "Type", "Date", "Comment"];
    const cell = (value) => `"${csvSafeValue(value).replace(/"/g, '""')}"`;
    const rows = users.map((u, i) => [
      i + 1,
      cell(u.author),
      cell(u.username),
      cell(u.channel_id),
      cell(u.profile_url),
      cell(u.likes || '0'),
      u.is_reply ? "Reply" : "Top Comment",
      cell(u.time),
      cell(u.text),
    ]);

    const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(r => r.join(","))].join("\r\n");
    const videoId = resultMetadata?.video_id || "list";
    const filename = `youtube_usernames_${videoId}.csv`;
    downloadBlob(csvContent, "text/csv;charset=utf-8;", filename, "/api/download/csv", { users, video_id: videoId });
    showToast(`CSV download started (${users.length.toLocaleString()}${filterLabel()} rows).`);
  } else {
    // If table is empty, check if user has entered a video URL
    const url = urlInput.value.trim();
    if (url) {
      showToast("Generating CSV from the video link.");
      const limit = optLimit.value;
      const sort = optSort.value;
      const unique = optUnique.value;
      const replies = optReplies.value;
      const directUrl = `/api/download?url=${encodeURIComponent(url)}&format=csv&limit=${limit}&sort=${sort}&unique=${unique}&replies=${replies}`;
      window.location.href = directUrl;
    } else {
      showToast("Enter a video link or run an extraction first.");
      urlInput.focus();
    }
  }
}

// JSON Export
function exportJSON() {
  if (extractedUsers.length > 0) {
    const users = visibleUsers();
    if (!users.length) return showToast("No rows match the current filter to export.");
    const dataStr = JSON.stringify(users, null, 2);
    const videoId = resultMetadata?.video_id || "list";
    const filename = `youtube_usernames_${videoId}.json`;
    downloadBlob(dataStr, "application/json;charset=utf-8;", filename, "/api/download/json", { users, video_id: videoId });
    showToast(`JSON download started (${users.length.toLocaleString()}${filterLabel()} rows).`);
  } else {
    const url = urlInput.value.trim();
    if (url) {
      showToast("Generating JSON from the video link.");
      const directUrl = `/api/download?url=${encodeURIComponent(url)}&format=json&limit=${optLimit.value}&sort=${optSort.value}&unique=${optUnique.value}&replies=${optReplies.value}`;
      window.location.href = directUrl;
    } else {
      showToast("Enter a video link or run an extraction first.");
      urlInput.focus();
    }
  }
}

// TXT Export
function exportTXT() {
  if (extractedUsers.length > 0) {
    const users = visibleUsers();
    if (!users.length) return showToast("No rows match the current filter to export.");
    const content = users.map(u => u.author).join("\n");
    const videoId = resultMetadata?.video_id || "list";
    const filename = `youtube_usernames_${videoId}.txt`;
    downloadBlob(content, "text/plain;charset=utf-8;", filename, "/api/download/txt", { users, video_id: videoId });
    showToast(`Text download started (${users.length.toLocaleString()}${filterLabel()} rows).`);
  } else {
    const url = urlInput.value.trim();
    if (url) {
      showToast("Generating text file from the video link.");
      const directUrl = `/api/download?url=${encodeURIComponent(url)}&format=txt&limit=${optLimit.value}&sort=${optSort.value}&unique=${optUnique.value}&replies=${optReplies.value}`;
      window.location.href = directUrl;
    } else {
      showToast("Enter a video link or run an extraction first.");
      urlInput.focus();
    }
  }
}

function downloadBlob(content, type, filename, fallbackEndpoint = null, fallbackPayload = null) {
  try {
    const blob = new Blob([content], { type });
    if (window.navigator && window.navigator.msSaveOrOpenBlob) {
      window.navigator.msSaveOrOpenBlob(blob, filename);
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.style.display = "none";
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();

    // Keep blob URL active for 60 seconds so browser download manager finishes saving
    setTimeout(() => {
      if (document.body.contains(a)) {
        document.body.removeChild(a);
      }
      URL.revokeObjectURL(url);
    }, 60000);
  } catch (err) {
    console.warn("Client blob download error, attempting server fallback:", err);
    if (fallbackEndpoint && fallbackPayload) {
      fetch(fallbackEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fallbackPayload),
      })
        .then(res => res.blob())
        .then(resBlob => {
          const resUrl = URL.createObjectURL(resBlob);
          const link = document.createElement("a");
          link.href = resUrl;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          setTimeout(() => URL.revokeObjectURL(resUrl), 60000);
        })
        .catch(postErr => {
          showToast(`Download error: ${postErr.message}`);
        });
    }
  }
}

// Raffle / Random Winner Picker
function creatorIdentity() {
  const url = resultMetadata?.uploader_url;
  if (!url) return null;
  try {
    const path = decodeURIComponent(new URL(url).pathname).replace(/\/$/, "");
    if (path.startsWith("/channel/")) return { channelId: path.slice("/channel/".length) };
    if (path.startsWith("/@")) return { handle: path.slice(1).toLowerCase() };
  } catch { /* A video can have preview data without a channel URL. */ }
  return null;
}

function setupRaffleListeners() {
  let creator;
  let raffleSourceUsers = [];
  let raffleWasFiltered = false;
  raffleBtn.addEventListener("click", () => {
    if (!extractedUsers.length) {
      showToast("Extract usernames before picking a winner.");
      return;
    }
    raffleSourceUsers = visibleUsers();
    if (!raffleSourceUsers.length) {
      showToast("No usernames match the current filter.");
      return;
    }
    raffleWasFiltered = Boolean(currentSearchQuery());
    raffleDesc.textContent = raffleWasFiltered
      ? `Each matching commenter gets one entry (${raffleSourceUsers.length.toLocaleString()} of ${extractedUsers.length.toLocaleString()} rows).`
      : "Each commenter gets one entry.";
    creator = creatorIdentity();
    excludeCreatorCheck.disabled = !creator;
    document.getElementById("creator-label").textContent = creator
      ? "Exclude the video creator" : "Creator exclusion unavailable for this video";
    winnersContainer.hidden = true;
    drawMessage.hidden = true;
    winnersList.replaceChildren();
    raffleModal.showModal();
  });

  closeModalBtn.addEventListener("click", () => raffleModal.close());
  raffleModal.addEventListener("click", (e) => {
    if (e.target === raffleModal) {
      const rect = raffleModal.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
        raffleModal.close();
      }
    }
  });

  raffleForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const uniqueUsers = new Map();
    for (const user of raffleSourceUsers) {
      const handle = user.author.toLowerCase();
      const isCreator = creator?.handle === handle || (user.channel_id && creator?.channelId === user.channel_id);
      if (excludeCreatorCheck.checked && isCreator) continue;
      const key = user.channel_id || handle;
      if (!uniqueUsers.has(key)) uniqueUsers.set(key, user);
    }
    const eligible = Array.from(uniqueUsers.values());
    winnersList.replaceChildren();
    winnersContainer.hidden = true;

    if (!eligible.length) {
      drawMessage.textContent = "No eligible commenters for this draw.";
      drawMessage.hidden = false;
      return;
    }

    // Sample without replacement so every eligible commenter has an equal chance.
    const count = Math.min(winnerCountInput.valueAsNumber, eligible.length);
    for (let i = 0; i < count; i++) {
      const pick = i + Math.floor(Math.random() * (eligible.length - i));
      [eligible[i], eligible[pick]] = [eligible[pick], eligible[i]];
    }
    const selected = eligible.slice(0, count);

    // Display winners
    selected.forEach((winner, idx) => {
      const card = document.createElement("div");
      card.className = "winner-card";
      const winnerText = escapeHtml((winner.text || "").slice(0, 50));
      const winnerChannel = escapeHtml(winner.channel_id || "");
      const meta = [winnerChannel, winnerText ? `"${winnerText}"` : ""].filter(Boolean).join(" · ");
      card.innerHTML = `
        <span class="winner-rank">#${idx + 1}</span>
        ${avatarMarkup(winner)}
        <div class="winner-info">
          <span class="winner-name">${escapeHtml(winner.author)}</span>
          <span class="winner-channel">${meta}</span>
        </div>
      `;
      winnersList.appendChild(card);
    });

    winnersContainer.hidden = false;
    drawMessage.textContent = `${count} winner${count === 1 ? "" : "s"} selected from ${eligible.length} eligible ${raffleWasFiltered ? "matching " : ""}commenters.`;
    drawMessage.hidden = false;
  });
}
