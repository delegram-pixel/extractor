/**
 * Frontend Application Logic for YouTube Comment Username Extractor
 */

// State
let eventSource = null;
let extractedUsers = [];
let videoMetadata = null;
let startTime = null;
let timerInterval = null;
let currentLimit = 100;
let isExtracting = false;
let streamToken = 0;

// DOM Elements
const urlInput = document.getElementById("video-url");
const pasteBtn = document.getElementById("paste-btn");
const clearBtn = document.getElementById("clear-btn");
const extractBtn = document.getElementById("extract-btn");
const stopBtn = document.getElementById("stop-btn");
const btnSpinner = document.getElementById("btn-spinner");
const btnText = document.getElementById("btn-text");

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

// Results
const resultsCard = document.getElementById("results-card");
const emptyState = document.getElementById("empty-state");
const tableBody = document.getElementById("table-body");
const tableSearch = document.getElementById("table-search");
const filteredCount = document.getElementById("filtered-count");

// Raffle Modal
const raffleBtn = document.getElementById("raffle-btn");
const raffleModal = document.getElementById("raffle-modal");
const closeModalBtn = document.getElementById("close-modal-btn");
const winnerCountInput = document.getElementById("winner-count");
const excludeCreatorCheck = document.getElementById("exclude-creator");
const spinWinnerBtn = document.getElementById("spin-winner-btn");
const winnersContainer = document.getElementById("raffle-winners-container");
const winnersList = document.getElementById("winners-list");

// Toast
const toast = document.getElementById("toast");

// Initialize Event Listeners
document.addEventListener("DOMContentLoaded", () => {
  setupInputListeners();
  setupOptionListeners();
  setupActionListeners();
  setupRaffleListeners();
});

// Toast notification helper
function showToast(message, duration = 3000) {
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => {
    toast.classList.remove("show");
  }, duration);
}

// Input setup
function setupInputListeners() {
  let debounceTimeout = null;
  urlInput.addEventListener("input", () => {
    clearTimeout(debounceTimeout);
    debounceTimeout = setTimeout(() => {
      const val = urlInput.value.trim();
      if (val.length >= 11) {
        fetchVideoPreview(val);
      }
    }, 400);
  });

  pasteBtn.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      urlInput.value = text.trim();
      fetchVideoPreview(text.trim());
    } catch (err) {
      showToast("Clipboard access denied. Please paste manually (Ctrl+V).");
    }
  });

  clearBtn.addEventListener("click", () => {
    urlInput.value = "";
    videoPreview.style.display = "none";
    videoMetadata = null;
    urlInput.focus();
  });

  sampleZooBtn.addEventListener("click", () => {
    urlInput.value = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
    fetchVideoPreview(urlInput.value);
  });

  sampleMusicBtn.addEventListener("click", () => {
    urlInput.value = "https://www.youtube.com/watch?v=kJQP7kiw5Fk"; // Despacito
    fetchVideoPreview(urlInput.value);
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
}

// Fetch preview without starting extraction
async function fetchVideoPreview(url) {
  try {
    const res = await fetch(`/api/info?url=${encodeURIComponent(url)}`);
    if (res.ok) {
      const data = await res.json();
      videoMetadata = data;
      prevThumb.src = data.thumbnail;
      prevTitle.textContent = data.title;
      prevChannel.textContent = `by ${data.uploader}`;
      prevLink.href = data.watch_url;
      videoPreview.style.display = "flex";
    }
  } catch (e) {
    // Silent fail for preview
  }
}

// Extraction logic
function startExtraction() {
  if (isExtracting) {
    showToast("An extraction is already running. Stop it before starting a new one.");
    return;
  }

  const url = urlInput.value.trim();
  if (!url) {
    showToast("Please enter a YouTube video URL first.");
    urlInput.focus();
    return;
  }
  isExtracting = true;

  // Clear previous results
  extractedUsers = [];
  tableBody.innerHTML = "";
  tableSearch.value = "";
  filteredCount.textContent = "";

  currentLimit = parseInt(optLimit.value, 10);
  const isUnique = optUnique.value === "true";
  const sort = optSort.value;
  const includeReplies = optReplies.value === "true";
  const apiKey = optApiKey.value.trim();

  // UI state for extracting
  extractBtn.disabled = true;
  extractBtn.style.display = "none";
  stopBtn.style.display = "inline-flex";
  btnSpinner.style.display = "inline-block";

  statsSection.style.display = "flex";
  resultsCard.style.display = "block";
  emptyState.style.display = "none";

  progressBar.style.width = "0%";
  statCount.textContent = "0";
  statTime.textContent = "0.0s";
  statSpeed.textContent = "0 users/s";
  statStatus.textContent = "Scanning comments...";
  statStatus.style.color = "#38bdf8";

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
      videoMetadata = meta;
      prevThumb.src = meta.thumbnail;
      prevTitle.textContent = meta.title;
      prevChannel.textContent = `by ${meta.uploader}`;
      prevLink.href = meta.watch_url;
      videoPreview.style.display = "flex";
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
      } else {
        // Indeterminate/pulse progress for unlimited
        progressBar.style.width = "100%";
      }
    } catch (err) {}
  });

  eventSource.addEventListener("progress", (e) => {
    if (token !== streamToken) return;
    try {
      const prog = JSON.parse(e.data);
      statSpeed.textContent = `${prog.speed} users/s`;
    } catch (err) {}
  });

  eventSource.addEventListener("done", (e) => {
    if (token !== streamToken) return;
    try {
      const doneInfo = JSON.parse(e.data);
      statStatus.textContent = "Completed";
      statStatus.style.color = "#34d399";
      progressBar.style.width = "100%";
      showToast(`Extraction complete! Found ${extractedUsers.length} usernames.`);
    } catch (err) {}
    // Close explicitly so EventSource cannot auto-reconnect and re-run the
    // extraction (which would append duplicate users).
    finishExtraction();
  });

  eventSource.addEventListener("error", (e) => {
    if (token !== streamToken) return;
    if (e.data) {
      try {
        const err = JSON.parse(e.data);
        showToast(`Extraction note: ${err.error}`);
      } catch (ex) {}
    } else {
      showToast("Connection to the extraction stream was lost.");
    }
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
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  statStatus.textContent = "Stopped by user";
  statStatus.style.color = "#f59e0b";
  showToast(`Stopped. Retained ${extractedUsers.length} extracted usernames.`);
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
  extractBtn.disabled = false;
  extractBtn.style.display = "inline-flex";
  stopBtn.style.display = "none";
  btnSpinner.style.display = "none";
}

function updateTimer() {
  if (!startTime) return;
  const elapsed = (Date.now() - startTime) / 1000;
  statTime.textContent = `${elapsed.toFixed(1)}s`;
}

// Append a single row to the data table
function appendTableRow(user, index) {
  const tr = document.createElement("tr");

  // Fallback avatar generator
  const avatarSrc = escapeHtml(
    user.photo || "https://www.gstatic.com/youtube/img/creator/avatar/default_avatar.svg"
  );
  const profileUrl = user.profile_url ? escapeHtml(user.profile_url) : "#";
  const channelUrl = user.channel_url ? escapeHtml(user.channel_url) : "#";
  const author = escapeHtml(user.author);
  const channelId = escapeHtml(user.channel_id || "");
  const text = escapeHtml(user.text);
  const likes = escapeHtml(user.likes || "0");

  tr.innerHTML = `
    <td>${index}</td>
    <td>
      <img src="${avatarSrc}" alt="" class="user-avatar" loading="lazy" onerror="this.src='data:image/svg+xml;utf8,<svg xmlns=\\'http://www.w3.org/2000/svg\\' width=\\'32\\' height=\\'32\\' fill=\\'%23555\\'><circle cx=\\'16\\' cy=\\'16\\' r=\\'16\\'/></svg>'" />
    </td>
    <td>
      <a href="${profileUrl}" target="_blank" rel="noopener noreferrer" class="user-link">
        ${author}
      </a>
    </td>
    <td class="channel-id-cell">
      ${channelId ? `<a href="${channelUrl}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:none;">${channelId}</a>` : '—'}
    </td>
    <td>
      <div class="comment-preview" title="${text}">
        ${text}
      </div>
    </td>
    <td>👍 ${likes}</td>
    <td>
      <span class="${user.is_reply ? 'reply-badge' : 'top-badge'}">
        ${user.is_reply ? 'Reply' : 'Top'}
      </span>
    </td>
    <td>
      <button class="btn btn-ghost btn-xs copy-row-btn" data-author="${author}" title="Copy Handle">
        Copy
      </button>
    </td>
  `;

  // Row copy button
  tr.querySelector(".copy-row-btn").addEventListener("click", function() {
    const author = this.getAttribute("data-author");
    navigator.clipboard.writeText(author);
    showToast(`Copied ${author}`);
  });

  tableBody.appendChild(tr);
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

// Table Search / Filter
function setupActionListeners() {
  tableSearch.addEventListener("input", () => {
    const query = tableSearch.value.trim().toLowerCase();
    const rows = tableBody.querySelectorAll("tr");
    let visible = 0;

    rows.forEach((row) => {
      const text = row.textContent.toLowerCase();
      if (!query || text.includes(query)) {
        row.style.display = "";
        visible++;
      } else {
        row.style.display = "none";
      }
    });

    if (query) {
      filteredCount.textContent = `Showing ${visible} of ${rows.length}`;
    } else {
      filteredCount.textContent = "";
    }
  });

  // Copy Dropdown Options
  document.getElementById("copy-handles-btn").addEventListener("click", () => {
    if (!extractedUsers.length) return showToast("No usernames to copy.");
    const handles = extractedUsers.map(u => u.author).join("\n");
    navigator.clipboard.writeText(handles);
    showToast(`Copied ${extractedUsers.length} handles to clipboard!`);
  });

  document.getElementById("copy-clean-btn").addEventListener("click", () => {
    if (!extractedUsers.length) return showToast("No usernames to copy.");
    const clean = extractedUsers.map(u => u.username).join("\n");
    navigator.clipboard.writeText(clean);
    showToast(`Copied ${extractedUsers.length} usernames (clean) to clipboard!`);
  });

  document.getElementById("copy-urls-btn").addEventListener("click", () => {
    if (!extractedUsers.length) return showToast("No URLs to copy.");
    const urls = extractedUsers.map(u => u.profile_url).join("\n");
    navigator.clipboard.writeText(urls);
    showToast(`Copied ${extractedUsers.length} profile URLs to clipboard!`);
  });

  document.getElementById("copy-channels-btn").addEventListener("click", () => {
    if (!extractedUsers.length) return showToast("No Channel IDs to copy.");
    const channels = extractedUsers.map(u => u.channel_id).filter(Boolean).join("\n");
    navigator.clipboard.writeText(channels);
    showToast(`Copied ${extractedUsers.length} Channel IDs to clipboard!`);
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

  // Toggle Dropdowns on Click
  document.querySelectorAll(".dropdown-btn").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const parent = btn.closest(".dropdown");
      const wasOpen = parent.classList.contains("open");
      document.querySelectorAll(".dropdown").forEach(d => d.classList.remove("open"));
      if (!wasOpen) {
        parent.classList.add("open");
      }
    });
  });

  // Close open dropdowns when clicking anywhere else
  document.addEventListener("click", () => {
    document.querySelectorAll(".dropdown").forEach(d => d.classList.remove("open"));
  });
}

// CSV Export
function exportCSV() {
  if (extractedUsers.length > 0) {
    const headers = ["Index", "Author", "Clean Username", "Channel ID", "Profile URL", "Likes", "Type", "Date", "Comment"];
    const cell = (value) => `"${csvSafeValue(value).replace(/"/g, '""')}"`;
    const rows = extractedUsers.map((u, i) => [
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
    const videoId = videoMetadata?.video_id || "list";
    const filename = `youtube_usernames_${videoId}.csv`;
    downloadBlob(csvContent, "text/csv;charset=utf-8;", filename, "/api/download/csv", { users: extractedUsers, video_id: videoId });
    showToast("✓ CSV download started!");
  } else {
    // If table is empty, check if user has entered a video URL
    const url = urlInput.value.trim();
    if (url) {
      showToast("Downloading CSV directly from YouTube video link...");
      const limit = optLimit.value;
      const sort = optSort.value;
      const unique = optUnique.value;
      const replies = optReplies.value;
      const directUrl = `/api/download?url=${encodeURIComponent(url)}&format=csv&limit=${limit}&sort=${sort}&unique=${unique}&replies=${replies}`;
      window.location.href = directUrl;
    } else {
      showToast("Please enter a YouTube video URL first or click Extract Usernames.");
      urlInput.focus();
    }
  }
}

// JSON Export
function exportJSON() {
  if (extractedUsers.length > 0) {
    const dataStr = JSON.stringify(extractedUsers, null, 2);
    const videoId = videoMetadata?.video_id || "list";
    const filename = `youtube_usernames_${videoId}.json`;
    downloadBlob(dataStr, "application/json;charset=utf-8;", filename, "/api/download/json", { users: extractedUsers, video_id: videoId });
    showToast("✓ JSON download started!");
  } else {
    const url = urlInput.value.trim();
    if (url) {
      showToast("Downloading JSON directly from YouTube video link...");
      const directUrl = `/api/download?url=${encodeURIComponent(url)}&format=json&limit=${optLimit.value}&sort=${optSort.value}&unique=${optUnique.value}&replies=${optReplies.value}`;
      window.location.href = directUrl;
    } else {
      showToast("Please enter a YouTube video URL first.");
      urlInput.focus();
    }
  }
}

// TXT Export
function exportTXT() {
  if (extractedUsers.length > 0) {
    const content = extractedUsers.map(u => u.author).join("\n");
    const videoId = videoMetadata?.video_id || "list";
    const filename = `youtube_usernames_${videoId}.txt`;
    downloadBlob(content, "text/plain;charset=utf-8;", filename, "/api/download/txt", { users: extractedUsers, video_id: videoId });
    showToast("✓ TXT download started!");
  } else {
    const url = urlInput.value.trim();
    if (url) {
      showToast("Downloading TXT directly from YouTube video link...");
      const directUrl = `/api/download?url=${encodeURIComponent(url)}&format=txt&limit=${optLimit.value}&sort=${optSort.value}&unique=${optUnique.value}&replies=${optReplies.value}`;
      window.location.href = directUrl;
    } else {
      showToast("Please enter a YouTube video URL first.");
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
function setupRaffleListeners() {
  raffleBtn.addEventListener("click", () => {
    if (!extractedUsers.length) {
      showToast("Please extract usernames first before picking a winner.");
      return;
    }
    raffleModal.style.display = "flex";
    winnersContainer.style.display = "none";
    winnersList.innerHTML = "";
  });

  closeModalBtn.addEventListener("click", () => {
    raffleModal.style.display = "none";
  });

  raffleModal.addEventListener("click", (e) => {
    if (e.target === raffleModal) {
      raffleModal.style.display = "none";
    }
  });

  spinWinnerBtn.addEventListener("click", () => {
    const numWinners = Math.max(1, parseInt(winnerCountInput.value, 10) || 1);
    const excludeCreator = excludeCreatorCheck.checked;
    const uploader = (videoMetadata?.uploader || "").toLowerCase();

    // Pool of eligible users
    let eligible = [...extractedUsers];
    if (excludeCreator && uploader) {
      eligible = eligible.filter(u => {
        const auth = u.author.toLowerCase().replace("@", "");
        return !auth.includes(uploader) && !uploader.includes(auth);
      });
    }

    if (!eligible.length) {
      showToast("No eligible users found for raffle.");
      return;
    }

    // Shuffle pool
    const shuffled = [...eligible].sort(() => 0.5 - Math.random());
    const selected = shuffled.slice(0, Math.min(numWinners, shuffled.length));

    // Display winners
    winnersList.innerHTML = "";
    selected.forEach((winner, idx) => {
      const card = document.createElement("div");
      card.className = "winner-card";
      const avatarSrc = escapeHtml(
        winner.photo || "https://www.gstatic.com/youtube/img/creator/avatar/default_avatar.svg"
      );
      const winnerText = escapeHtml((winner.text || "").slice(0, 50));
      const winnerChannel = escapeHtml(winner.channel_id || "");
      card.innerHTML = `
        <span style="font-weight:700;color:#c4b5fd;">#${idx + 1}</span>
        <img src="${avatarSrc}" alt="" />
        <div class="winner-info">
          <span class="winner-name">${escapeHtml(winner.author)}</span>
          <span class="winner-channel">${winnerChannel} • "${winnerText}"</span>
        </div>
      `;
      winnersList.appendChild(card);
    });

    winnersContainer.style.display = "block";

    // Trigger celebration confetti
    try {
      if (typeof confetti === "function") {
        confetti({
          particleCount: 100,
          spread: 70,
          origin: { y: 0.6 }
        });
      }
    } catch (e) {}

    showToast(`🎉 Picked ${selected.length} winner(s)!`);
  });
}

function setupOptionListeners() {
  // Any change in options can provide instant feedback if desired
}
