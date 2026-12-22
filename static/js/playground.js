/**
 * GestureFlow — Interactive Air Playground
 * Target Aim Trainer, Air Sketch Canvas, Scroll & Clipboard Sandbox, Snapshot Gallery
 */

const BEST_SCORE_KEY = "gestureflow_aim_best_v1";

export class Playground {
  constructor({ notify, playSound }) {
    this.notify = notify;
    this.playSound = playSound;

    // Aim Trainer state
    this.arena = document.getElementById("aimArena");
    this.startAimBtn = document.getElementById("startAimBtn");
    this.scoreEl = document.getElementById("aimScore");
    this.comboEl = document.getElementById("aimCombo");
    this.timeEl = document.getElementById("aimTime");
    this.bestEl = document.getElementById("aimBest");
    this.aimActive = false;
    this.aimScore = 0;
    this.aimCombo = 0;
    this.aimTime = 30;
    this.aimBest = Number(localStorage.getItem(BEST_SCORE_KEY) || 0);
    this.aimTimerId = null;

    // Air Sketch Canvas state
    this.canvas = document.getElementById("airCanvas");
    this.ctx = this.canvas ? this.canvas.getContext("2d") : null;
    this.brushColor = "#22d3ee";
    this.brushSize = 5;
    this.airDrawArmed = false;
    this.isPointerDrawing = false;
    this.lastAirPt = null;
    this.lastPointerPt = null;

    // Scroll & Clipboard sandbox
    this.scrollBox = document.getElementById("scrollSandbox");
    this.textarea = document.getElementById("sandboxTextarea");
    this.clipStatus = document.getElementById("clipboardStatusText");
    this.clipBuffer = "";

    // Snapshots
    this.gallery = document.getElementById("snapshotGallery");
    this.clearSnapBtn = document.getElementById("clearSnapshotsBtn");
    this.snapshots = [];

    this._initAim();
    this._initCanvas();
    this._initSnapshots();
    this._renderClipboardStatus();
  }

  _initAim() {
    if (this.bestEl) this.bestEl.textContent = String(this.aimBest);
    this.startAimBtn?.addEventListener("click", () => this.startAimGame());
  }

  startAimGame() {
    if (!this.arena) return;
    if (this.aimTimerId) clearInterval(this.aimTimerId);

    this.aimActive = true;
    this.aimScore = 0;
    this.aimCombo = 0;
    this.aimTime = 30;
    this._updateAimHud();
    this.startAimBtn.textContent = "Restart Round";
    this._spawnTarget();

    this.aimTimerId = setInterval(() => {
      this.aimTime -= 1;
      this._updateAimHud();
      if (this.aimTime <= 0) this._endAimGame();
    }, 1000);
  }

  _endAimGame() {
    clearInterval(this.aimTimerId);
    this.aimTimerId = null;
    this.aimActive = false;

    if (this.aimScore > this.aimBest) {
      this.aimBest = this.aimScore;
      localStorage.setItem(BEST_SCORE_KEY, String(this.aimBest));
      this.notify(`New Aim Trainer best: ${this.aimBest}!`, "success");
    } else {
      this.notify(`Round complete — Score: ${this.aimScore}`, "info");
    }
    this._updateAimHud();
    this.arena.innerHTML = `
      <div class="aim-empty">
        <div>
          <strong style="font-size:1.15rem;color:var(--accent)">Score: ${this.aimScore}</strong>
          <p style="margin:6px 0 0">Best: ${this.aimBest} · Press Restart to play again with your hand or mouse.</p>
        </div>
      </div>`;
  }

  _spawnTarget() {
    if (!this.arena || !this.aimActive) return;
    const xPct = 14 + Math.random() * 72;
    const yPct = 18 + Math.random() * 64;
    this.arena.innerHTML = "";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "aim-target";
    btn.style.left = `${xPct}%`;
    btn.style.top = `${yPct}%`;
    btn.textContent = `+${10 + Math.min(20, this.aimCombo * 2)}`;
    btn.setAttribute("aria-label", "Pop target");
    btn.addEventListener("click", () => {
      if (!this.aimActive) return;
      this.aimCombo += 1;
      this.aimScore += 10 + Math.min(20, (this.aimCombo - 1) * 2);
      this.playSound("pop");
      this._updateAimHud();
      this._spawnTarget();
    });
    this.arena.appendChild(btn);
  }

  _updateAimHud() {
    if (this.scoreEl) this.scoreEl.textContent = String(this.aimScore);
    if (this.comboEl) this.comboEl.textContent = `${this.aimCombo}x`;
    if (this.timeEl) this.timeEl.textContent = `${this.aimTime}s`;
    if (this.bestEl) this.bestEl.textContent = String(this.aimBest);
  }

  _initCanvas() {
    if (!this.canvas || !this.ctx) return;
    this.resizeCanvas();
    window.addEventListener("resize", () => this.resizeCanvas());

    const swatches = document.querySelectorAll(".swatch[data-color]");
    swatches.forEach((sw) => {
      sw.addEventListener("click", () => {
        swatches.forEach((s) => s.classList.remove("active"));
        sw.classList.add("active");
        this.brushColor = sw.dataset.color || "#22d3ee";
      });
    });

    document.getElementById("brushSizeInput")?.addEventListener("input", (e) => {
      this.brushSize = Number(e.target.value) || 5;
    });

    const armBtn = document.getElementById("airDrawToggleBtn");
    armBtn?.addEventListener("click", () => {
      this.airDrawArmed = !this.airDrawArmed;
      this.lastAirPt = null;
      armBtn.textContent = this.airDrawArmed ? "Air Brush: ON" : "Air Brush: OFF";
      armBtn.classList.toggle("btn-primary", this.airDrawArmed);
      this.notify(
        this.airDrawArmed ? "Move your hand over the canvas to draw!" : "Air Brush paused.",
        "info"
      );
    });

    document.getElementById("clearCanvasBtn")?.addEventListener("click", () => {
      this._clearCanvas();
    });

    document.getElementById("saveCanvasBtn")?.addEventListener("click", () => {
      const url = this.canvas.toDataURL("image/png");
      this.addSnapshot(url, "Air Sketch");
      this.notify("Air Sketch saved to Snapshots!", "success");
    });

    const getPt = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    this.canvas.addEventListener("pointerdown", (e) => {
      this.isPointerDrawing = true;
      this.lastPointerPt = getPt(e);
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.isPointerDrawing) return;
      const pt = getPt(e);
      this._stroke(this.lastPointerPt, pt);
      this.lastPointerPt = pt;
    });

    const endDraw = () => {
      this.isPointerDrawing = false;
      this.lastPointerPt = null;
    };
    this.canvas.addEventListener("pointerup", endDraw);
    this.canvas.addEventListener("pointercancel", endDraw);
  }

  resizeCanvas() {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const prev = document.createElement("canvas");
    prev.width = this.canvas.width;
    prev.height = this.canvas.height;
    if (prev.width > 0 && prev.height > 0) {
      prev.getContext("2d").drawImage(this.canvas, 0, 0);
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";

    if (prev.width > 0 && prev.height > 0) {
      this.ctx.drawImage(prev, 0, 0, rect.width, rect.height);
    }
  }

  _clearCanvas() {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    this.ctx.clearRect(0, 0, rect.width, rect.height);
    this.lastAirPt = null;
  }

  _stroke(from, to) {
    if (!this.ctx || !from || !to) return;
    this.ctx.save();
    this.ctx.strokeStyle = this.brushColor;
    this.ctx.lineWidth = this.brushSize;
    this.ctx.shadowColor = this.brushColor;
    this.ctx.shadowBlur = 12;
    this.ctx.beginPath();
    this.ctx.moveTo(from.x, from.y);
    this.ctx.lineTo(to.x, to.y);
    this.ctx.stroke();
    this.ctx.restore();
  }

  stampAtViewport(clientX, clientY) {
    if (!this.canvas || !this.ctx) return false;
    const rect = this.canvas.getBoundingClientRect();
    if (
      clientX < rect.left || clientX > rect.right ||
      clientY < rect.top || clientY > rect.bottom
    ) return false;

    const x = clientX - rect.left;
    const y = clientY - rect.top;
    this.ctx.save();
    this.ctx.fillStyle = this.brushColor;
    this.ctx.shadowColor = this.brushColor;
    this.ctx.shadowBlur = 18;
    this.ctx.beginPath();
    this.ctx.arc(x, y, this.brushSize * 1.6, 0, Math.PI * 2);
    this.ctx.fill();
    this.ctx.restore();
    return true;
  }

  handleVirtualMove(clientX, clientY, isMovingGesture) {
    if (!this.airDrawArmed || !isMovingGesture || !this.canvas) {
      this.lastAirPt = null;
      return;
    }
    const rect = this.canvas.getBoundingClientRect();
    const inside = (
      clientX >= rect.left && clientX <= rect.right &&
      clientY >= rect.top && clientY <= rect.bottom
    );
    if (!inside) {
      this.lastAirPt = null;
      return;
    }
    const pt = { x: clientX - rect.left, y: clientY - rect.top };
    if (this.lastAirPt) this._stroke(this.lastAirPt, pt);
    this.lastAirPt = pt;
  }

  scrollBy(deltaY, cursorX, cursorY) {
    if (this.scrollBox) {
      const rect = this.scrollBox.getBoundingClientRect();
      if (
        rect.width > 0 &&
        cursorX >= rect.left && cursorX <= rect.right &&
        cursorY >= rect.top && cursorY <= rect.bottom
      ) {
        this.scrollBox.scrollBy({ top: deltaY, behavior: "smooth" });
        return;
      }
    }
    window.scrollBy({ top: deltaY, behavior: "smooth" });
  }

  selectAll() {
    if (!this.textarea) return;
    this.textarea.focus();
    this.textarea.select();
    this.notify("Select All (Ctrl+A) triggered!", "success");
  }

  async copyText() {
    if (!this.textarea) return;
    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;
    const text = start !== end
      ? this.textarea.value.slice(start, end)
      : this.textarea.value;
    this.clipBuffer = text;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
    } catch {
      // Fallback internal buffer still succeeds cleanly
    }
    this._renderClipboardStatus();
    this.notify(`Copied ${text.length} chars to buffer`, "success");
  }

  async pasteText() {
    if (!this.textarea) return;
    let text = this.clipBuffer;
    try {
      if (navigator.clipboard?.readText) {
        const sys = await navigator.clipboard.readText();
        if (sys) text = sys;
      }
    } catch {
      // Use internal buffer if permission denied
    }
    if (!text) {
      this.notify("Clipboard buffer is empty — try Copy first.", "warn");
      return;
    }
    const start = this.textarea.selectionStart ?? this.textarea.value.length;
    const end = this.textarea.selectionEnd ?? this.textarea.value.length;
    this.textarea.value =
      this.textarea.value.slice(0, start) +
      text +
      this.textarea.value.slice(end);
    this.textarea.focus();
    this.textarea.setSelectionRange(start + text.length, start + text.length);
    this.notify("Pasted from buffer!", "success");
  }

  _renderClipboardStatus() {
    if (!this.clipStatus) return;
    if (!this.clipBuffer) {
      this.clipStatus.textContent = "Buffer: empty";
    } else {
      const preview = this.clipBuffer.replace(/\s+/g, " ").slice(0, 32);
      this.clipStatus.textContent = `Buffer (${this.clipBuffer.length} chars): "${preview}${this.clipBuffer.length > 32 ? "…" : ""}"`;
    }
  }

  _initSnapshots() {
    this.clearSnapBtn?.addEventListener("click", () => {
      this.snapshots = [];
      this._renderSnapshots();
      this.notify("Snapshots cleared.", "info");
    });
    this._renderSnapshots();
  }

  addSnapshot(dataUrl, label = "Snapshot") {
    const time = new Date().toLocaleTimeString([], { hour12: false });
    this.snapshots.unshift({ dataUrl, label, time });
    if (this.snapshots.length > 12) this.snapshots.pop();
    this._renderSnapshots();
  }

  _renderSnapshots() {
    if (!this.gallery) return;
    if (!this.snapshots.length) {
      this.gallery.innerHTML = `<div class="empty-state" style="grid-column:1/-1">No snapshots yet. Perform the <strong>Screenshot pinch</strong> (left thumb + middle) or save an Air Sketch!</div>`;
      return;
    }
    this.gallery.innerHTML = this.snapshots.map((snap, idx) => `
      <div class="snapshot-item">
        <img src="${snap.dataUrl}" alt="${snap.label} ${idx + 1}">
        <div class="snapshot-meta">
          <span>${snap.label} · ${snap.time}</span>
          <a href="${snap.dataUrl}" download="gestureflow_${idx + 1}.png" style="color:var(--accent);text-decoration:none;font-weight:700">PNG ↓</a>
        </div>
      </div>
    `).join("");
  }
}
