/**
 * GestureFlow — App Shell Controller
 * Handles navigation, theme, settings, audio FX, gesture guide, and local Flask desktop bridge.
 */

import { GESTURE_CATALOG } from "./gestures.js";
import { Playground } from "./playground.js";
import { GestureLab } from "./lab.js";

const SETTINGS_KEY = "gestureflow_settings_v1";
const THEME_KEY = "gestureflow_theme_v1";

const DEFAULT_SETTINGS = {
  smoothing: 5,
  margin: 100,
  sensitivity: 1.0,
  pinchRatio: 0.34,
  mirror: true,
  skeletonTheme: "cyan",
  sound: true,
};

function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

// -------------------- Toast Notifications --------------------
function notify(message, type = "info") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(8px)";
    toast.style.transition = "all 0.2s ease";
    setTimeout(() => toast.remove(), 220);
  }, 2900);
}

// -------------------- Subtle Web Audio Synthesizer --------------------
let audioCtx = null;
function makeSoundPlayer(settings) {
  return (kind) => {
    if (!settings.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const now = audioCtx.currentTime;

      if (kind === "click") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(220, now + 0.055);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.065);
      } else if (kind === "pop") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(420, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.09);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.12);
      } else if (kind === "shutter") {
        osc.type = "square";
        osc.frequency.setValueAtTime(1100, now);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.07);
        gain.gain.setValueAtTime(0.04, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.085);
      } else if (kind === "stop") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(360, now);
        osc.frequency.exponentialRampToValueAtTime(140, now + 0.22);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.25);
      }
    } catch {
      // Ignore audio errors on locked autoplay contexts
    }
  };
}

// -------------------- Action Log --------------------
const actionHistory = [];
function logAction(text) {
  const logEl = document.getElementById("actionLog");
  if (!logEl) return;
  const time = new Date().toLocaleTimeString([], { hour12: false });
  actionHistory.unshift({ text, time });
  if (actionHistory.length > 14) actionHistory.pop();
  logEl.innerHTML = actionHistory.map((item) => `
    <div class="log-entry">
      <span>${item.text}</span>
      <span class="log-time">${item.time}</span>
    </div>
  `).join("");
}

// -------------------- Gesture Guide --------------------
let guideFilter = "all";
let guideQuery = "";
let currentLiveGestureId = null;

function renderGestureGuide() {
  const grid = document.getElementById("gestureGrid");
  if (!grid) return;

  const q = guideQuery.trim().toLowerCase();
  const filtered = GESTURE_CATALOG.filter((g) => {
    const matchHand = guideFilter === "all" || g.hand.toLowerCase() === guideFilter;
    const matchQuery = !q ||
      g.name.toLowerCase().includes(q) ||
      g.summary.toLowerCase().includes(q) ||
      g.pattern.toLowerCase().includes(q);
    return matchHand && matchQuery;
  });

  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.style.gridColumn = "1 / -1";
    empty.textContent = `No gestures match "${guideQuery.trim()}".`;
    grid.innerHTML = "";
    grid.appendChild(empty);
    return;
  }

  grid.innerHTML = filtered.map((g) => {
    const handClass = g.hand.toLowerCase();
    const matchClass = currentLiveGestureId === g.id ? "live-match" : "";
    const thumb = g.image
      ? `<img src="${g.image}" alt="${g.name} gesture reference" loading="lazy" data-zoom-src="${g.image}" data-zoom-title="${g.name}" data-zoom-desc="${g.summary}">`
      : `<div class="gesture-svg-thumb" aria-hidden="true">${g.glyph || "✦"}</div>`;
    return `
      <article class="gesture-card ${matchClass}" data-gesture-id="${g.id}">
        <div class="gesture-thumb">
          ${thumb}
          <span class="badge-hand ${handClass}">${g.hand} Hand</span>
        </div>
        <div class="gesture-body">
          <h3>${g.name}</h3>
          <p>${g.summary}</p>
          <div class="gesture-meta-row">
            <span class="pattern-tag">${g.pattern}</span>
            <span>${g.cooldown}</span>
          </div>
        </div>
      </article>
    `;
  }).join("");

  grid.querySelectorAll("[data-zoom-src]").forEach((img) => {
    img.addEventListener("click", () => {
      openImageModal(img.dataset.zoomSrc, img.dataset.zoomTitle, img.dataset.zoomDesc);
    });
  });
}

function highlightLiveGesture(gestureId) {
  if (gestureId === currentLiveGestureId) return;
  currentLiveGestureId = gestureId;
  document.querySelectorAll(".gesture-card").forEach((card) => {
    card.classList.toggle("live-match", card.dataset.gestureId === gestureId);
  });
}

function openImageModal(src, title, desc) {
  const modal = document.getElementById("imageModal");
  const img = document.getElementById("modalImg");
  const t = document.getElementById("modalTitle");
  const d = document.getElementById("modalDesc");
  if (!modal || !img) return;
  img.src = src;
  img.alt = title;
  if (t) t.textContent = title;
  if (d) d.textContent = desc;
  modal.classList.add("open");
}

function closeImageModal() {
  document.getElementById("imageModal")?.classList.remove("open");
}

// -------------------- Local Desktop Bridge --------------------
function isLoopbackHost() {
  return ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
}

let desktopPollTimer = null;

async function checkDesktopStatus({ silent = true } = {}) {
  const banner = document.getElementById("desktopBanner");
  const bannerTitle = document.getElementById("desktopBannerTitle");
  const bannerDesc = document.getElementById("desktopBannerDesc");
  const startBtn = document.getElementById("desktopStartBtn");
  const stopBtn = document.getElementById("desktopStopBtn");
  const stateChip = document.getElementById("desktopStateChip");
  const detailsEl = document.getElementById("desktopDetails");

  if (!banner) return;

  try {
    const res = await fetch("/api/status", { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error("Static host");
    const data = await res.json();
    if (!data.ok) throw new Error("Unexpected response");

    if (data.desktop_available) {
      banner.className = "mode-banner local";
      bannerTitle.textContent = data.running
        ? `Desktop Agent Running (PID ${data.pid})`
        : "Local Flask Bridge Connected";
      bannerDesc.textContent = data.running
        ? `Controlling your OS cursor for ${data.uptime_sec}s. Press Q/ESC or hold a left-hand fist to quit.`
        : "Ready to launch virtual_mouse.py directly on this computer.";
      if (stateChip) stateChip.textContent = data.running ? "RUNNING" : "READY";
      if (startBtn) startBtn.disabled = data.running;
      if (stopBtn) stopBtn.disabled = !data.running;
      if (detailsEl) {
        detailsEl.textContent = `Python: ${data.python_executable || "auto"} · Screenshots: ${data.screenshots_dir || "~/Pictures/GestureScreenshots"}`;
      }
      if (!silent) notify("Connected to local Desktop Agent!", "success");
    } else if (data.is_local && !data.deps_ready) {
      banner.className = "mode-banner cloud";
      bannerTitle.textContent = "Local Server Detected — CV Dependencies Missing";
      bannerDesc.textContent = "Install opencv-python, mediapipe, and pyautogui in your Python environment to enable OS cursor control.";
      if (stateChip) stateChip.textContent = "SETUP NEEDED";
      if (startBtn) startBtn.disabled = true;
      if (stopBtn) stopBtn.disabled = true;
    } else {
      throw new Error("Remote host");
    }
  } catch {
    banner.className = "mode-banner cloud";
    bannerTitle.textContent = "Cloud Static Mode Active";
    bannerDesc.textContent = "Hosted web apps cannot control your operating system cursor for browser security. Enjoy the full Live AI Lab online — or follow the 3 steps below for full OS control!";
    if (stateChip) stateChip.textContent = "CLOUD WEB";
    if (startBtn) startBtn.disabled = true;
    if (stopBtn) stopBtn.disabled = true;
    if (detailsEl) detailsEl.textContent = "Tip: Run `python main.py` locally to unlock Start/Stop OS control here.";
    if (!silent) notify("No local Flask server detected on this origin.", "info");
  }
}

async function startDesktopAgent() {
  const payload = {
    camera: Number(document.getElementById("dtCamera")?.value || 0),
    smoothing: Number(document.getElementById("dtSmoothing")?.value || 5),
    margin: Number(document.getElementById("dtMargin")?.value || 100),
    sensitivity: Number(document.getElementById("dtSensitivity")?.value || 1.0),
  };
  try {
    const res = await fetch("/api/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || "Failed to start");
    notify(data.message || "Virtual Mouse started!", "success");
    logAction("Desktop Virtual Mouse launched");
    await checkDesktopStatus();
  } catch (err) {
    notify(err.message, "error");
  }
}

async function stopDesktopAgent() {
  try {
    const res = await fetch("/api/stop", { method: "POST" });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || "Failed to stop");
    notify(data.message || "Virtual Mouse stopped.", "info");
    logAction("Desktop Virtual Mouse stopped");
    await checkDesktopStatus();
  } catch (err) {
    notify(err.message, "error");
  }
}

// -------------------- Bootstrap --------------------
document.addEventListener("DOMContentLoaded", () => {
  const settings = loadSettings();
  const playSound = makeSoundPlayer(settings);

  // Restore theme
  const savedTheme = localStorage.getItem(THEME_KEY) || "dark";
  document.documentElement.setAttribute("data-theme", savedTheme);
  const themeBtn = document.getElementById("themeToggleBtn");
  const updateThemeIcon = () => {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    if (themeBtn) themeBtn.setAttribute("aria-label", isLight ? "Switch to dark theme" : "Switch to light theme");
    if (themeBtn) themeBtn.innerHTML = isLight ? "🌙" : "☀️";
  };
  updateThemeIcon();

  themeBtn?.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(THEME_KEY, next);
    updateThemeIcon();
  });

  // Sound toggle
  const soundBtn = document.getElementById("soundToggleBtn");
  const updateSoundBtn = () => {
    if (!soundBtn) return;
    soundBtn.classList.toggle("muted", !settings.sound);
    soundBtn.innerHTML = settings.sound ? "🔊" : "🔇";
  };
  updateSoundBtn();
  soundBtn?.addEventListener("click", () => {
    settings.sound = !settings.sound;
    saveSettings(settings);
    updateSoundBtn();
    notify(settings.sound ? "Sound feedback ON" : "Sound feedback muted", "info");
  });

  // Modules
  const playground = new Playground({ notify, playSound });
  const lab = new GestureLab({
    settings,
    playground,
    notify,
    playSound,
    onLiveGesture: highlightLiveGesture,
    onLogAction: logAction,
    onStatusChange: (status) => {
      const pill = document.getElementById("globalStatusPill");
      const text = pill?.querySelector(".status-text");
      const startBtn = document.getElementById("startCamBtn");
      const stopBtn = document.getElementById("stopCamBtn");
      if (pill) pill.className = `status-pill ${status === "idle" ? "" : status}`;
      if (text) {
        const labels = { idle: "Ready", loading: "Loading AI…", live: "Live AI", demo: "Demo Mode" };
        text.textContent = labels[status] || "Ready";
      }
      if (startBtn) startBtn.disabled = status === "live" || status === "loading";
      if (stopBtn) stopBtn.disabled = status === "idle";
    },
  });

  // Tab switching
  const tabs = document.querySelectorAll(".nav-tab[data-tab]");
  const panels = document.querySelectorAll(".tab-panel[data-panel]");
  function switchTab(name) {
    tabs.forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
    panels.forEach((p) => p.classList.toggle("active", p.dataset.panel === name));
    if (name === "playground") {
      requestAnimationFrame(() => playground.resizeCanvas());
    }
    if (name === "desktop" && isLoopbackHost()) {
      checkDesktopStatus();
      if (!desktopPollTimer) desktopPollTimer = setInterval(() => checkDesktopStatus(), 4000);
    } else if (desktopPollTimer) {
      clearInterval(desktopPollTimer);
      desktopPollTimer = null;
    }
  }

  tabs.forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));
  document.querySelectorAll("[data-goto-tab]").forEach((el) => {
    el.addEventListener("click", () => switchTab(el.dataset.gotoTab));
  });

  // Studio controls
  document.getElementById("startCamBtn")?.addEventListener("click", () => lab.startCamera());
  document.getElementById("heroStartBtn")?.addEventListener("click", () => {
    switchTab("studio");
    lab.startCamera();
  });
  document.getElementById("demoModeBtn")?.addEventListener("click", () => lab.startDemo());
  document.getElementById("heroDemoBtn")?.addEventListener("click", () => {
    switchTab("studio");
    lab.startDemo();
  });
  document.getElementById("stopCamBtn")?.addEventListener("click", () => lab.stop("Tracking stopped."));
  document.getElementById("captureSnapBtn")?.addEventListener("click", () => lab.captureSnapshot());

  // Settings bindings
  const bindRange = (id, key, valId, fmt = (v) => v) => {
    const input = document.getElementById(id);
    const valEl = document.getElementById(valId);
    if (!input) return;
    input.value = String(settings[key]);
    if (valEl) valEl.textContent = fmt(settings[key]);
    input.addEventListener("input", () => {
      settings[key] = Number(input.value);
      if (valEl) valEl.textContent = fmt(settings[key]);
      saveSettings(settings);
    });
  };
  bindRange("smoothingRange", "smoothing", "smoothingVal", (v) => v.toFixed(0));
  bindRange("marginRange", "margin", "marginVal", (v) => `${v}px`);
  bindRange("sensitivityRange", "sensitivity", "sensitivityVal", (v) => `${v.toFixed(1)}×`);
  bindRange("pinchRange", "pinchRatio", "pinchVal", (v) => v.toFixed(2));

  const mirrorToggle = document.getElementById("mirrorToggle");
  if (mirrorToggle) {
    mirrorToggle.checked = Boolean(settings.mirror);
    mirrorToggle.addEventListener("change", () => {
      settings.mirror = mirrorToggle.checked;
      saveSettings(settings);
      lab.updateMirrorVisual();
    });
  }

  const themeSelect = document.getElementById("skeletonThemeSelect");
  if (themeSelect) {
    themeSelect.value = settings.skeletonTheme;
    themeSelect.addEventListener("change", () => {
      settings.skeletonTheme = themeSelect.value;
      saveSettings(settings);
    });
  }

  // Gesture guide rendering + filtering
  renderGestureGuide();
  document.querySelectorAll(".filter-pill[data-filter]").forEach((pill) => {
    pill.addEventListener("click", () => {
      guideFilter = pill.dataset.filter;
      document.querySelectorAll(".filter-pill").forEach((p) => p.classList.toggle("active", p === pill));
      renderGestureGuide();
    });
  });
  document.getElementById("gestureSearch")?.addEventListener("input", (e) => {
    guideQuery = e.target.value;
    renderGestureGuide();
  });

  // Modal close
  document.getElementById("closeModalBtn")?.addEventListener("click", closeImageModal);
  document.getElementById("imageModal")?.addEventListener("click", (e) => {
    if (e.target.id === "imageModal") closeImageModal();
  });

  // Desktop controls
  document.getElementById("desktopCheckBtn")?.addEventListener("click", () => checkDesktopStatus({ silent: false }));
  document.getElementById("desktopStartBtn")?.addEventListener("click", startDesktopAgent);
  document.getElementById("desktopStopBtn")?.addEventListener("click", stopDesktopAgent);

  // Only auto-probe /api/status on localhost to avoid noisy 404s on static hosts
  if (isLoopbackHost()) checkDesktopStatus();

  // Copy CLI snippet buttons
  document.querySelectorAll("[data-copy-target]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = document.getElementById(btn.dataset.copyTarget);
      if (!target) return;
      try {
        await navigator.clipboard.writeText(target.textContent.trim());
        btn.textContent = "Copied!";
        setTimeout(() => (btn.textContent = "Copy"), 1500);
      } catch {
        notify("Could not copy automatically — select & copy manually.", "warn");
      }
    });
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "Escape") {
      closeImageModal();
      lab.stop();
    } else if (e.key.toLowerCase() === "d") {
      switchTab("studio");
      lab.startDemo();
    } else if (e.key.toLowerCase() === "g") {
      switchTab("guide");
    }
  });
});
