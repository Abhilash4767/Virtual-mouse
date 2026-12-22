# GestureFlow — AI Dual-Hand Virtual Mouse Studio

Control your cursor, click targets, sketch neon strokes in mid-air, scroll pages, capture snapshots, and trigger keyboard shortcuts using **real-time MediaPipe hand tracking** — directly in your browser (100% on-device, zero video upload) or across your entire OS with the upgraded Python desktop controller.

**Live Web App (GitHub Pages):** `https://abhilash4767.github.io/Virtual-mouse/` *(enable once in repo Settings → Pages → Source: Deploy from a branch → `main` / `(root)`)*

---

## What's Included

- **Live Browser Studio (Zero Install)** — Runs `@mediapipe/tasks-vision@0.10.21` (`HandLandmarker`) directly on your device via WebAssembly/WebGL with GPU→CPU automatic fallback.
- **No-Webcam Demo Mode** — Simulates live dual-hand skeletons so anyone can explore the cursor, ripples, telemetry pills, and Playground even without a camera.
- **Interactive Air Playground**
  - **Target Click Aim Trainer** (30s rounds, combo multiplier, persistent high score)
  - **Air Sketch Canvas** (draw in mid-air with neon brushes, export PNG)
  - **Scroll Gesture Feed & Clipboard Sandbox** (test scroll, Select All, Copy, and Paste live)
  - **Snapshot Gallery** (instant captures from the Screenshot pinch gesture with PNG downloads)
- **Visual Gesture Guide** — Uses all 11 authentic reference photos in `static/images/`, filterable by hand & searchable, with live green highlighting as you hold each pose.
- **Upgraded Python Desktop Controller (`virtual_mouse.py`)**
  - Scale- and tilt-invariant thumb & pinch detection (no hardcoded 30px pinch bug!)
  - Fixed `Select All` / `Copy` frame-spamming with proper cooldowns + 3-frame stability debouncing
  - Graceful `autopy` → `pyautogui` fallback
  - Translucent OpenCV HUD with active tracking zone, FPS counter, finger pills, pinch gauge, screenshot flash, and stop-hold progress bar
  - CLI flags: `--camera`, `--smoothing`, `--margin`, `--sensitivity`, `--pinch-ratio`, `--no-preview`
- **Local Flask Bridge (`main.py`)** — Serves the exact same single-source-of-truth web app and exposes safe localhost-only `/api/status`, `/api/start`, and `/api/stop` endpoints with automatic `venv` detection and subprocess tracking.

---

## Dual-Hand Gesture Reference

Matches both `virtual_mouse.py` and the reference photos in `static/images/`.

### Right Hand — Mouse Control
| Gesture | Finger Pattern (`T I M R P`) | Action |
| :--- | :---: | :--- |
| Index + Middle up (Thumb tucked) | `0 1 1 * *` | Move Cursor |
| Index + Middle + Thumb out | `1 1 1 * *` | Pause Cursor |
| Thumb + Middle up (Index curled) | `1 0 1 * *` | Left Click |
| Thumb + Index up (L-shape) | `1 1 0 * *` | Right Click |
| Only Thumb out | `1 0 0 * *` | Double Click |
| Only Index up | `0 1 0 0 0` | Scroll Up |
| Index + Pinky up | `0 1 0 0 1` | Scroll Down |
| All 5 fingers open | `1 1 1 1 1` | Neutral |

### Left Hand — Shortcuts & Session Control
| Gesture | Pattern | Action |
| :--- | :---: | :--- |
| Thumb + Middle pinch | `PINCH 4–12` | Take Screenshot (PNG) |
| Thumb + Index + Middle up | `1 1 1 0 0` | Select All (`Ctrl+A`) |
| Thumb + Index + Middle + Ring up | `1 1 1 1 0` | Copy (`Ctrl+C`) |
| Thumb + Index up (L-shape) | `1 1 0 0 0` | Paste (`Ctrl+V`) |
| Closed fist held for 2s | `0 0 0 0 0` | Stop Application |

---

## Run Locally (Desktop OS Control)

Requires **Python 3.10 or 3.11** on a machine with a webcam and display.

```bash
git clone https://github.com/Abhilash4767/Virtual-mouse.git
cd Virtual-mouse

python -m venv venv
# Windows:
venv\Scripts\activate
# macOS / Linux:
source venv/bin/activate

pip install -r requirements.txt
```

### Option A — Web UI + Desktop Agent Launcher
```bash
python main.py
```
Open `http://127.0.0.1:5000`, switch to **Desktop Mode**, tune camera/smoothing/margin/sensitivity, and click **Start Desktop Mouse**.

### Option B — Run the Controller Directly
```bash
python virtual_mouse.py --camera 0 --smoothing 5 --margin 100 --sensitivity 1.0
```
Press **`Q`**, **`ESC`**, or hold a **left-hand closed fist for 2 seconds** to quit. Screenshots save to `~/Pictures/GestureScreenshots`.

---

## Free Cloud Deployment

Cloud servers do not have access to a visitor's webcam or OS mouse, so this repository deploys as a **free zero-backend static site** that runs MediaPipe AI entirely in the visitor's browser.

### GitHub Pages (Zero-Build Branch Deploy)
1. Push to `main` (`index.html`, `.nojekyll`, and `static/` live right at the repository root).
2. In your GitHub repo open **Settings → Pages → Build and deployment**.
3. Select **Deploy from a branch**, choose **`main`** and **`/ (root)`**, and click **Save**.
4. Your live site deploys automatically for free at `https://<username>.github.io/Virtual-mouse/`.

### Netlify or Vercel (1-Click Alternative)
Both `netlify.toml` and `vercel.json` are included with `Permissions-Policy: camera=(self)` headers — simply import the GitHub repo with no build command and publish directory `.`.

---

## Project Structure

```text
Virtual-mouse/
├── .nojekyll                           # Disables Jekyll on GitHub Pages
├── index.html                          # Unified SPA (Studio, Playground, Guide, Desktop)
├── main.py                             # Flask server & safe localhost launcher API
├── virtual_mouse.py                    # Upgraded OpenCV + MediaPipe desktop controller
├── requirements.txt                    # Cleaned Python dependencies
├── netlify.toml / vercel.json          # Free static hosting configs
└── static/
    ├── css/style.css                   # Dark/light glassmorphism theme
    ├── js/
    │   ├── gestures.js                 # Gesture catalog & scale-invariant classifier
    │   ├── lab.js                      # MediaPipe HandLandmarker + Demo Mode engine
    │   ├── playground.js               # Aim trainer, Air canvas, Clipboard & Snapshots
    │   └── app.js                      # Navigation, settings, guide, desktop bridge
    └── images/                         # Authentic gesture reference photos
```

---

## Keyboard Shortcuts (Web App)
- `D` — Launch Demo Mode
- `G` — Open Gesture Guide
- `Esc` — Stop camera / Demo / close modal
