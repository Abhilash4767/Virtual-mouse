/**
 * GestureFlow — Live Browser AI Hand-Tracking Lab & Demo Mode Engine
 * Powered by @mediapipe/tasks-vision@0.10.21 (loaded lazily on Start Camera).
 */

import {
  HAND_CONNECTIONS,
  FINGER_LABELS,
  SKELETON_THEMES,
  buildDemoHand,
  classifyLeftHand,
  classifyRightHand,
  getFingersUp,
  getPinchRatio,
} from "./gestures.js";

const MEDIAPIPE_VERSION = "0.10.21";
const VISION_BUNDLE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`;
const VISION_WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const HAND_MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task";

const CLICK_COOLDOWN_MS = 500;
const SHORTCUT_COOLDOWN_MS = 900;
const PASTE_COOLDOWN_MS = 2000;
const SCROLL_COOLDOWN_MS = 220;
const STOP_HOLD_MS = 2000;
const STABILITY_FRAMES = 3;

export class GestureLab {
  constructor({ settings, playground, notify, playSound, onLiveGesture, onLogAction, onStatusChange }) {
    this.settings = settings;
    this.playground = playground;
    this.notify = notify;
    this.playSound = playSound;
    this.onLiveGesture = onLiveGesture;
    this.onLogAction = onLogAction;
    this.onStatusChange = onStatusChange;

    // DOM elements
    this.video = document.getElementById("webcamVideo");
    this.canvas = document.getElementById("overlayCanvas");
    this.ctx = this.canvas ? this.canvas.getContext("2d") : null;
    this.viewportWrap = document.getElementById("viewportWrap");
    this.placeholder = document.getElementById("viewportPlaceholder");
    this.flashEl = document.getElementById("viewportFlash");
    this.fpsChip = document.getElementById("fpsChip");
    this.modeChip = document.getElementById("modeChip");
    this.stopOverlay = document.getElementById("stopProgressOverlay");
    this.stopFill = document.getElementById("stopProgressFill");
    this.stopText = document.getElementById("stopProgressText");
    this.demoBar = document.getElementById("demoGestureBar");

    this.cursorEl = document.getElementById("virtualCursor");
    this.cursorTag = document.getElementById("virtualCursorTag");
    this.contextMenu = document.getElementById("gestureContextMenu");

    this.rightCard = document.getElementById("rightHandCard");
    this.leftCard = document.getElementById("leftHandCard");
    this.rightGestureEl = document.getElementById("rightGestureName");
    this.leftGestureEl = document.getElementById("leftGestureName");
    this.rightFingersEl = document.getElementById("rightFingerPills");
    this.leftFingersEl = document.getElementById("leftFingerPills");
    this.pinchFillEl = document.getElementById("pinchMeterFill");
    this.pinchValEl = document.getElementById("pinchMeterValue");

    // Runtime state
    this.handLandmarker = null;
    this.stream = null;
    this.mode = "idle"; // "idle" | "loading" | "camera" | "demo"
    this.rafId = null;
    this.lastVideoTime = -1;
    this.prevFramePerf = performance.now();
    this.fps = 0;

    // Cursor state
    this.curX = window.innerWidth * 0.5;
    this.curY = window.innerHeight * 0.5;
    this.cursorVisible = false;

    // Action debounce & cooldown
    this.lastActionAt = 0;
    this.lastShortcutAt = 0;
    this.lastPasteAt = 0;
    this.lastScrollAt = 0;
    this.stopHoldStart = null;
    this.rightHistory = [];
    this.leftHistory = [];

    // Demo mode state
    this.demoGesture = "move";
    this.demoPhase = 0;

    this._initDemoButtons();
    this._initFingerPills();
    this._initContextMenu();
  }

  _initFingerPills() {
    const html = FINGER_LABELS.map((l) => `<span class="finger-pill">${l}</span>`).join("");
    if (this.rightFingersEl) this.rightFingersEl.innerHTML = html;
    if (this.leftFingersEl) this.leftFingersEl.innerHTML = html;
  }

  _initDemoButtons() {
    this.demoBar?.querySelectorAll("[data-demo-gesture]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.demoGesture = btn.dataset.demoGesture;
        this.demoBar.querySelectorAll("[data-demo-gesture]").forEach((b) => {
          b.classList.toggle("btn-primary", b === btn);
        });
      });
    });
  }

  _initContextMenu() {
    document.addEventListener("click", () => this.contextMenu?.classList.remove("open"));
    this.contextMenu?.querySelectorAll("[data-ctx-action]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const act = btn.dataset.ctxAction;
        this.contextMenu.classList.remove("open");
        if (act === "snapshot") this.captureSnapshot();
        if (act === "scroll-top") window.scrollTo({ top: 0, behavior: "smooth" });
        if (act === "clear-canvas") document.getElementById("clearCanvasBtn")?.click();
        if (act === "toggle-theme") document.getElementById("themeToggleBtn")?.click();
      });
    });
  }

  updateMirrorVisual() {
    this.viewportWrap?.classList.toggle("unmirrored", !this.settings.mirror);
  }

  async ensureModel() {
    if (this.handLandmarker) return this.handLandmarker;
    this._setModeChip("Loading AI Model…");
    const visionMod = await import(VISION_BUNDLE_URL);
    const { FilesetResolver, HandLandmarker } = visionMod;
    const vision = await FilesetResolver.forVisionTasks(VISION_WASM_URL);

    try {
      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.65,
        minHandPresenceConfidence: 0.65,
        minTrackingConfidence: 0.65,
      });
    } catch {
      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: "CPU" },
        runningMode: "VIDEO",
        numHands: 2,
      });
    }
    return this.handLandmarker;
  }

  async startCamera() {
    if (this.mode === "camera" || this.mode === "loading") return;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.notify("Webcam API unavailable in this browser. Try Demo Mode!", "warn");
      return;
    }

    this.stop();
    this.mode = "loading";
    this.onStatusChange("loading");
    this.placeholder?.classList.add("hidden");
    this._setModeChip("Requesting Camera…");

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        audio: false,
      });
      this.video.srcObject = this.stream;
      await this.video.play();

      this.updateMirrorVisual();
      this._syncCanvasSize();
      await this.ensureModel();

      this.mode = "camera";
      this.onStatusChange("live");
      this._setModeChip("LIVE · MediaPipe AI");
      this.notify("Camera active! Show your right hand to move the cursor.", "success");
      this.onLogAction("Camera tracking started");
      this._loop();
    } catch (err) {
      this.stop();
      const msg = err?.name === "NotAllowedError"
        ? "Camera permission denied. You can still explore with Demo Mode!"
        : `Could not start camera: ${err?.message || "Unknown error"}`;
      this.notify(msg, "error");
    }
  }

  startDemo() {
    this.stop();
    this.mode = "demo";
    this.demoPhase = 0;
    this.placeholder?.classList.add("hidden");
    this.demoBar?.classList.add("visible");
    this._setModeChip("DEMO · Simulated Hands");
    this.onStatusChange("demo");
    this._syncCanvasSize();
    this.notify("Demo Mode active! Switch gestures below the viewport.", "info");
    this.onLogAction("Demo simulator started");
    this._loop();
  }

  stop(reason = null) {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.video) this.video.srcObject = null;
    this.mode = "idle";
    this.stopHoldStart = null;
    this.rightHistory = [];
    this.leftHistory = [];
    this.cursorVisible = false;
    this.cursorEl?.classList.remove("visible");
    this.demoBar?.classList.remove("visible");
    this.stopOverlay?.classList.remove("visible");
    this.placeholder?.classList.remove("hidden");
    this._setModeChip("STANDBY");
    this._clearOverlay();
    this._resetHandCards();
    this.onLiveGesture(null);
    this.onStatusChange("idle");
    if (reason) {
      this.notify(reason, "info");
      this.onLogAction(reason);
    }
  }

  _setModeChip(text) {
    if (this.modeChip) this.modeChip.textContent = text;
  }

  _syncCanvasSize() {
    if (!this.canvas || !this.viewportWrap) return;
    const w = this.video?.videoWidth || 640;
    const h = this.video?.videoHeight || 480;
    this.canvas.width = w;
    this.canvas.height = h;
  }

  _clearOverlay() {
    if (!this.ctx || !this.canvas) return;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  _loop() {
    if (this.mode === "idle") return;
    const nowPerf = performance.now();
    const dt = Math.max(nowPerf - this.prevFramePerf, 1);
    this.prevFramePerf = nowPerf;
    this.fps = this.fps * 0.88 + (1000 / dt) * 0.12;
    if (this.fpsChip) this.fpsChip.textContent = `${Math.round(this.fps)} FPS`;

    if (this.mode === "camera") {
      this._processCameraFrame(nowPerf);
    } else if (this.mode === "demo") {
      this._processDemoFrame(nowPerf);
    }

    this.rafId = requestAnimationFrame(() => this._loop());
  }

  _processCameraFrame(nowPerf) {
    if (!this.handLandmarker || !this.video || this.video.readyState < 2) return;
    if (this.video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.video.currentTime;

    if (this.canvas.width !== this.video.videoWidth) this._syncCanvasSize();
    const res = this.handLandmarker.detectForVideo(this.video, nowPerf);
    this._clearOverlay();
    this._drawActiveZone();

    const detected = [];
    if (res?.landmarks?.length) {
      for (let i = 0; i < res.landmarks.length; i++) {
        const rawLm = res.landmarks[i];
        const rawHand = res.handednesses?.[i]?.[0]?.categoryName || "Right";
        // Flip x and handedness when mirroring webcam so physical Right hand stays Right.
        const lm = this.settings.mirror
          ? rawLm.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z }))
          : rawLm;
        const hand = this.settings.mirror
          ? (rawHand === "Right" ? "Left" : "Right")
          : rawHand;
        detected.push({ hand, lm });
      }
    }
    this._handleHands(detected, Date.now());
  }

  _processDemoFrame(nowPerf) {
    this.demoPhase += 0.025;
    this._clearOverlay();

    // Subtle synthetic studio grid background on canvas
    const w = this.canvas.width || 640;
    const h = this.canvas.height || 480;
    this.ctx.fillStyle = "rgba(8, 14, 28, 0.88)";
    this.ctx.fillRect(0, 0, w, h);
    this._drawActiveZone();

    const cx = 0.5 + Math.sin(this.demoPhase) * 0.18;
    const cy = 0.52 + Math.cos(this.demoPhase * 1.4) * 0.14;
    const detected = [];

    const rightMap = {
      move: [0, 1, 1, 0, 0],
      pause: [1, 1, 1, 0, 0],
      left_click: [1, 0, 1, 0, 0],
      right_click: [1, 1, 0, 0, 0],
      double_click: [1, 0, 0, 0, 0],
      scroll_up: [0, 1, 0, 0, 0],
      scroll_down: [0, 1, 0, 0, 1],
    };
    const leftMap = {
      screenshot: { fingers: [1, 1, 1, 1, 0], pinch: true },
      select_all: { fingers: [1, 1, 1, 0, 0], pinch: false },
      copy: { fingers: [1, 1, 1, 1, 0], pinch: false },
      paste: { fingers: [1, 1, 0, 0, 0], pinch: false },
      stop: { fingers: [0, 0, 0, 0, 0], pinch: false },
    };

    if (rightMap[this.demoGesture]) {
      detected.push({ hand: "Right", lm: buildDemoHand(cx, cy, rightMap[this.demoGesture], false, false) });
    } else if (leftMap[this.demoGesture]) {
      const spec = leftMap[this.demoGesture];
      detected.push({ hand: "Left", lm: buildDemoHand(0.45, 0.54, spec.fingers, true, spec.pinch) });
    }
    this._handleHands(detected, Date.now());
  }

  _drawActiveZone() {
    if (!this.ctx || !this.canvas) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const margin = this.settings.margin;
    const mx = (margin / 640) * w;
    const my = (margin / 480) * h;
    const theme = SKELETON_THEMES[this.settings.skeletonTheme] || SKELETON_THEMES.cyan;

    this.ctx.save();
    this.ctx.strokeStyle = theme.box;
    this.ctx.globalAlpha = 0.5;
    this.ctx.lineWidth = 1.5;
    this.ctx.setLineDash([8, 6]);
    this.ctx.strokeRect(mx, my, w - mx * 2, h - my * 2);
    this.ctx.restore();
  }

  _drawHandSkeleton(lm, hand, pinchRatioVal) {
    if (!this.ctx || !this.canvas) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const theme = SKELETON_THEMES[this.settings.skeletonTheme] || SKELETON_THEMES.cyan;
    const jointColor = hand === "Left" ? theme.left : theme.joint;

    this.ctx.save();
    this.ctx.strokeStyle = theme.line;
    this.ctx.lineWidth = 2.2;
    this.ctx.lineCap = "round";
    for (const [a, b] of HAND_CONNECTIONS) {
      this.ctx.beginPath();
      this.ctx.moveTo(lm[a].x * w, lm[a].y * h);
      this.ctx.lineTo(lm[b].x * w, lm[b].y * h);
      this.ctx.stroke();
    }

    for (let i = 0; i < lm.length; i++) {
      this.ctx.fillStyle = i === 8 && hand === "Right" ? "#ffffff" : jointColor;
      this.ctx.beginPath();
      this.ctx.arc(lm[i].x * w, lm[i].y * h, i === 8 && hand === "Right" ? 6 : 4, 0, Math.PI * 2);
      this.ctx.fill();
    }

    if (hand === "Left" && pinchRatioVal < this.settings.pinchRatio * 1.65 && (fingers[1] || fingers[3] || fingers[4])) {
      this.ctx.strokeStyle = pinchRatioVal < this.settings.pinchRatio ? "#34d399" : "#fbbf24";
      this.ctx.lineWidth = 3;
      this.ctx.beginPath();
      this.ctx.moveTo(lm[4].x * w, lm[4].y * h);
      this.ctx.lineTo(lm[12].x * w, lm[12].y * h);
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  _isStable(history, candidate) {
    history.push(candidate);
    if (history.length > STABILITY_FRAMES) history.shift();
    return history.length === STABILITY_FRAMES && history.every((x) => x === candidate);
  }

  _handleHands(detected, nowMs) {
    let seenRight = false;
    let seenLeft = false;
    let activeHighlight = null;

    for (const { hand, lm } of detected) {
      const fingers = getFingersUp(lm);
      const pinchRatioVal = getPinchRatio(lm, 4, 12);
      this._drawHandSkeleton(lm, hand, pinchRatioVal);

      if (hand === "Right") {
        seenRight = true;
        const g = classifyRightHand(fingers);
        this._updateHandCard("right", g.label, fingers);
        activeHighlight = g.id;
        this._executeRightGesture(g, lm, nowMs);
      } else {
        seenLeft = true;
        const g = classifyLeftHand(fingers, pinchRatioVal, this.settings.pinchRatio);
        this._updateHandCard("left", g.label, fingers, pinchRatioVal);
        if (!activeHighlight || activeHighlight === "idle" || activeHighlight === "neutral") {
          activeHighlight = g.id;
        }
        this._executeLeftGesture(g, nowMs);
      }
    }

    if (!seenRight) {
      this._resetHandCard("right");
      this.rightHistory = [];
      this.cursorEl?.classList.remove("visible");
      this.cursorVisible = false;
    }
    if (!seenLeft) {
      this._resetHandCard("left");
      this.leftHistory = [];
      this.stopHoldStart = null;
      this.stopOverlay?.classList.remove("visible");
    }

    this.onLiveGesture(activeHighlight);
  }

  _executeRightGesture(g, lm, nowMs) {
    const canAct = nowMs - this.lastActionAt > CLICK_COOLDOWN_MS;
    const marginNormX = this.settings.margin / 640;
    const marginNormY = this.settings.margin / 480;

    if (g.id === "move") {
      this.rightHistory = [];
      const tip = lm[8];
      let nx = (tip.x - marginNormX) / Math.max(0.1, 1 - marginNormX * 2);
      let ny = (tip.y - marginNormY) / Math.max(0.1, 1 - marginNormY * 2);
      nx = Math.max(0, Math.min(1, (nx - 0.5) * this.settings.sensitivity + 0.5));
      ny = Math.max(0, Math.min(1, (ny - 0.5) * this.settings.sensitivity + 0.5));

      const targetX = nx * window.innerWidth;
      const targetY = ny * window.innerHeight;
      const alpha = 1 / Math.max(1, this.settings.smoothing);
      this.curX += (targetX - this.curX) * alpha;
      this.curY += (targetY - this.curY) * alpha;
      this._showCursor(this.curX, this.curY, "Move", false);
      this.playground.handleVirtualMove(this.curX, this.curY, true);
      return;
    }

    this.playground.handleVirtualMove(this.curX, this.curY, false);

    if (g.id === "pause") {
      this.rightHistory = [];
      this._showCursor(this.curX, this.curY, "Paused", true);
    } else if (g.id === "left_click") {
      this._showCursor(this.curX, this.curY, "Left Click", false);
      if (this._isStable(this.rightHistory, "left_click") && canAct) {
        this.lastActionAt = nowMs;
        this._triggerClick("left");
      }
    } else if (g.id === "right_click") {
      this._showCursor(this.curX, this.curY, "Right Click", false);
      if (this._isStable(this.rightHistory, "right_click") && canAct) {
        this.lastActionAt = nowMs;
        this._triggerClick("right");
      }
    } else if (g.id === "double_click") {
      this._showCursor(this.curX, this.curY, "Double Click", false);
      if (this._isStable(this.rightHistory, "double_click") && canAct) {
        this.lastActionAt = nowMs;
        this._triggerClick("double");
      }
    } else if (g.id === "scroll_up") {
      this.rightHistory = [];
      this._showCursor(this.curX, this.curY, "Scroll ↑", false);
      if (nowMs - this.lastScrollAt > SCROLL_COOLDOWN_MS) {
        this.lastScrollAt = nowMs;
        this.playground.scrollBy(-140, this.curX, this.curY);
      }
    } else if (g.id === "scroll_down") {
      this.rightHistory = [];
      this._showCursor(this.curX, this.curY, "Scroll ↓", false);
      if (nowMs - this.lastScrollAt > SCROLL_COOLDOWN_MS) {
        this.lastScrollAt = nowMs;
        this.playground.scrollBy(140, this.curX, this.curY);
      }
    } else {
      this.rightHistory = [];
      if (this.cursorVisible) this._showCursor(this.curX, this.curY, g.label, false);
    }
  }

  _executeLeftGesture(g, nowMs) {
    if (g.id === "stop") {
      this.leftHistory = [];
      if (!this.stopHoldStart) this.stopHoldStart = nowMs;
      const elapsed = nowMs - this.stopHoldStart;
      const pct = Math.min(100, (elapsed / STOP_HOLD_MS) * 100);
      this.stopOverlay?.classList.add("visible");
      if (this.stopFill) this.stopFill.style.width = `${pct}%`;
      if (this.stopText) this.stopText.textContent = `${Math.max(0, (STOP_HOLD_MS - elapsed) / 1000).toFixed(1)}s`;
      if (elapsed >= STOP_HOLD_MS) {
        this.playSound("stop");
        this.stop("Session stopped via fist hold gesture.");
      }
      return;
    }

    this.stopHoldStart = null;
    this.stopOverlay?.classList.remove("visible");

    if (g.id === "screenshot") {
      if (this._isStable(this.leftHistory, "screenshot") && nowMs - this.lastActionAt > CLICK_COOLDOWN_MS) {
        this.lastActionAt = nowMs;
        this.captureSnapshot();
      }
    } else if (g.id === "select_all") {
      if (this._isStable(this.leftHistory, "select_all") && nowMs - this.lastShortcutAt > SHORTCUT_COOLDOWN_MS) {
        this.lastShortcutAt = nowMs;
        this.playground.selectAll();
        this.playSound("click");
        this.onLogAction("Select All (Ctrl+A)");
      }
    } else if (g.id === "copy") {
      if (this._isStable(this.leftHistory, "copy") && nowMs - this.lastShortcutAt > SHORTCUT_COOLDOWN_MS) {
        this.lastShortcutAt = nowMs;
        this.playground.copyText();
        this.playSound("click");
        this.onLogAction("Copy (Ctrl+C)");
      }
    } else if (g.id === "paste") {
      if (this._isStable(this.leftHistory, "paste") && nowMs - this.lastPasteAt > PASTE_COOLDOWN_MS) {
        this.lastPasteAt = nowMs;
        this.playground.pasteText();
        this.playSound("click");
        this.onLogAction("Paste (Ctrl+V)");
      }
    } else {
      this.leftHistory = [];
    }
  }

  _showCursor(x, y, label, paused) {
    if (!this.cursorEl) return;
    this.cursorVisible = true;
    this.cursorEl.style.left = `${x}px`;
    this.cursorEl.style.top = `${y}px`;
    this.cursorEl.classList.add("visible");
    this.cursorEl.classList.toggle("paused", paused);
    if (this.cursorTag) this.cursorTag.textContent = label;
  }

  _spawnRipple(x, y, type) {
    const r = document.createElement("div");
    r.className = `cursor-ripple ${type}`;
    r.style.left = `${x}px`;
    r.style.top = `${y}px`;
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 500);
  }

  _triggerClick(kind) {
    this.cursorEl?.classList.add("clicking");
    setTimeout(() => this.cursorEl?.classList.remove("clicking"), 140);
    this._spawnRipple(this.curX, this.curY, kind);
    this.playSound("click");

    if (kind === "right") {
      if (this.contextMenu) {
        const left = Math.min(window.innerWidth - 210, Math.max(12, this.curX));
        const top = Math.min(window.innerHeight - 190, Math.max(12, this.curY));
        this.contextMenu.style.left = `${left}px`;
        this.contextMenu.style.top = `${top}px`;
        this.contextMenu.classList.add("open");
      }
      this.onLogAction("Right Click");
      return;
    }

    const stamped = this.playground.stampAtViewport(this.curX, this.curY);
    if (!stamped) {
      const target = document.elementFromPoint(this.curX, this.curY);
      const clickable = target?.closest?.("button, a, .aim-target, .swatch, .filter-pill, .nav-tab");
      if (clickable && clickable.id !== "stopCamBtn" && !clickable.closest(".demo-gesture-bar")) {
        clickable.click();
        if (kind === "double") clickable.click();
      }
    }
    this.onLogAction(kind === "double" ? "Double Click" : "Left Click");
  }

  captureSnapshot() {
    if (!this.canvas) return;
    const out = document.createElement("canvas");
    out.width = this.canvas.width || 640;
    out.height = this.canvas.height || 480;
    const octx = out.getContext("2d");

    if (this.mode === "camera" && this.video?.readyState >= 2) {
      octx.save();
      if (this.settings.mirror) {
        octx.translate(out.width, 0);
        octx.scale(-1, 1);
      }
      octx.drawImage(this.video, 0, 0, out.width, out.height);
      octx.restore();
    }
    octx.drawImage(this.canvas, 0, 0, out.width, out.height);

    // Subtle shutter flash
    if (this.flashEl) {
      this.flashEl.classList.add("flash");
      setTimeout(() => this.flashEl.classList.remove("flash"), 160);
    }

    this.playground.addSnapshot(out.toDataURL("image/png"), this.mode === "demo" ? "Demo Frame" : "Hand Snap");
    this.playSound("shutter");
    this.notify("Snapshot captured! Check the Playground tab gallery.", "success");
    this.onLogAction("Screenshot captured");
  }

  _updateHandCard(side, label, fingers, pinchRatioVal = null) {
    const card = side === "right" ? this.rightCard : this.leftCard;
    const textEl = side === "right" ? this.rightGestureEl : this.leftGestureEl;
    const pillsEl = side === "right" ? this.rightFingersEl : this.leftFingersEl;
    if (card) card.classList.add("detected");
    if (textEl) textEl.textContent = label;
    if (pillsEl) {
      const pills = pillsEl.querySelectorAll(".finger-pill");
      fingers.forEach((up, idx) => pills[idx]?.classList.toggle("up", up === 1));
    }
    if (side === "left" && pinchRatioVal !== null && this.pinchFillEl && this.pinchValEl) {
      const pct = Math.max(0, Math.min(100, (1 - pinchRatioVal / 1.1) * 100));
      this.pinchFillEl.style.width = `${pct}%`;
      this.pinchValEl.textContent = pinchRatioVal.toFixed(2);
    }
  }

  _resetHandCard(side) {
    const card = side === "right" ? this.rightCard : this.leftCard;
    const textEl = side === "right" ? this.rightGestureEl : this.leftGestureEl;
    const pillsEl = side === "right" ? this.rightFingersEl : this.leftFingersEl;
    if (card) card.classList.remove("detected");
    if (textEl) textEl.textContent = "Not detected";
    pillsEl?.querySelectorAll(".finger-pill").forEach((p) => p.classList.remove("up"));
    if (side === "left" && this.pinchFillEl && this.pinchValEl) {
      this.pinchFillEl.style.width = "0%";
      this.pinchValEl.textContent = "—";
    }
  }

  _resetHandCards() {
    this._resetHandCard("right");
    this._resetHandCard("left");
  }
}
