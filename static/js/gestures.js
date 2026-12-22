/**
 * GestureFlow — Single Source of Truth for Gestures & Landmark Classification
 * Matches the Python controller in virtual_mouse.py and authentic photos in static/images/.
 */

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [5, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [9, 13], [13, 14], [14, 15], [15, 16],// Ring
  [13, 17], [17, 18], [18, 19], [19, 20], // Pinky
  [0, 17],
];

export const FINGER_LABELS = ["T", "I", "M", "R", "P"];

export const SKELETON_THEMES = {
  cyan:    { line: "#f1f5f9", joint: "#22d3ee", left: "#818cf8", box: "#22d3ee" },
  emerald: { line: "#ecfdf5", joint: "#34d399", left: "#2dd4bf", box: "#34d399" },
  rose:    { line: "#fff1f2", joint: "#fb7185", left: "#fbbf24", box: "#fb7185" },
};

export const GESTURE_CATALOG = [
  {
    id: "move",
    name: "Move Cursor",
    hand: "Right",
    pattern: "0 1 1 * *",
    summary: "Raise Index + Middle fingers with Thumb tucked inside to glide the cursor smoothly.",
    image: "static/images/Move.jpg",
    cooldown: "Continuous",
  },
  {
    id: "pause",
    name: "Pause Cursor",
    hand: "Right",
    pattern: "1 1 1 * *",
    summary: "Hold Index + Middle fingers up with Thumb extended out to freeze cursor movement.",
    image: "static/images/pause.jpg",
    cooldown: "Hold",
  },
  {
    id: "left_click",
    name: "Left Click",
    hand: "Right",
    pattern: "1 0 1 * *",
    summary: "Extend Thumb + Middle finger while curling Index to dispatch a primary click.",
    image: "static/images/left_click.jpg",
    cooldown: "0.5s",
  },
  {
    id: "right_click",
    name: "Right Click",
    hand: "Right",
    pattern: "1 1 0 * *",
    summary: "Extend Thumb + Index (L-shape) with Middle curled to open the context menu.",
    image: "static/images/right_click.jpg",
    cooldown: "0.5s",
  },
  {
    id: "double_click",
    name: "Double Click",
    hand: "Right",
    pattern: "1 0 0 * *",
    summary: "Only Thumb extended (Index + Middle down) to trigger a crisp double-click.",
    image: null,
    glyph: "2×",
    cooldown: "0.5s",
  },
  {
    id: "scroll_up",
    name: "Scroll Up",
    hand: "Right",
    pattern: "0 1 0 0 0",
    summary: "Point only your Index finger straight up to scroll upward smoothly.",
    image: "static/images/scroll_up.jpg",
    cooldown: "0.22s",
  },
  {
    id: "scroll_down",
    name: "Scroll Down",
    hand: "Right",
    pattern: "0 1 0 0 1",
    summary: "Raise Index + Pinky fingers together to scroll downward smoothly.",
    image: "static/images/scroll_down.jpg",
    cooldown: "0.22s",
  },
  {
    id: "screenshot",
    name: "Screenshot",
    hand: "Left",
    pattern: "PINCH 4–12",
    summary: "Pinch Thumb tip and Middle fingertip together to capture a PNG snapshot.",
    image: "static/images/screenshot.jpg",
    cooldown: "0.5s",
  },
  {
    id: "select_all",
    name: "Select All",
    hand: "Left",
    pattern: "1 1 1 0 0",
    summary: "Raise Thumb + Index + Middle (Ring + Pinky curled) to select all text (Ctrl+A).",
    image: "static/images/select_all.jpg",
    cooldown: "0.9s",
  },
  {
    id: "copy",
    name: "Copy",
    hand: "Left",
    pattern: "1 1 1 1 0",
    summary: "Raise Thumb + Index + Middle + Ring (Pinky curled) to copy (Ctrl+C).",
    image: "static/images/copy.jpg",
    cooldown: "0.9s",
  },
  {
    id: "paste",
    name: "Paste",
    hand: "Left",
    pattern: "1 1 0 0 0",
    summary: "Form an L-shape with Thumb + Index up to paste from clipboard (Ctrl+V).",
    image: "static/images/paste.jpg",
    cooldown: "2.0s",
  },
  {
    id: "stop",
    name: "Stop Session",
    hand: "Left",
    pattern: "0 0 0 0 0",
    summary: "Make a closed fist and hold for 2 seconds to safely stop tracking.",
    image: "static/images/stop.jpg",
    cooldown: "2.0s hold",
  },
];

export function dist2D(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function palmSize(lm) {
  return Math.max(dist2D(lm[0], lm[9]), 0.05);
}

/**
 * Scale- and tilt-robust finger detector matching virtual_mouse.py.
 * Expects normalized landmarks [{x, y, z}, ...] of length 21.
 */
export function getFingersUp(lm) {
  const palm = palmSize(lm);
  const thumbTipToPinky = dist2D(lm[4], lm[17]);
  const thumbIpToPinky = dist2D(lm[3], lm[17]);
  const thumbTipToIndexMcp = dist2D(lm[4], lm[5]);

  const thumb = (
    thumbTipToPinky > thumbIpToPinky * 1.08 &&
    thumbTipToIndexMcp > palm * 0.42
  ) ? 1 : 0;

  const fingers = [thumb];
  const pairs = [[8, 6], [12, 10], [16, 14], [20, 18]];
  for (const [tip, pip] of pairs) {
    const tipDist = dist2D(lm[tip], lm[0]);
    const pipDist = dist2D(lm[pip], lm[0]);
    const extended = lm[tip].y < lm[pip].y && tipDist > pipDist * 1.08;
    fingers.push(extended ? 1 : 0);
  }
  return fingers;
}

export function getPinchRatio(lm, a = 4, b = 12) {
  return dist2D(lm[a], lm[b]) / palmSize(lm);
}

export function classifyRightHand(fingers) {
  const [t, i, m, r, p] = fingers;
  if (t && i && m && r && p) return { id: "neutral", label: "Neutral" };
  if (i && m && !t) return { id: "move", label: "Move Cursor" };
  if (i && m && t) return { id: "pause", label: "Paused" };
  if (t && !i && m) return { id: "left_click", label: "Left Click" };
  if (t && i && !m) return { id: "right_click", label: "Right Click" };
  if (t && !i && !m) return { id: "double_click", label: "Double Click" };
  if (!t && i && !m && !r && !p) return { id: "scroll_up", label: "Scroll Up" };
  if (!t && i && !m && !r && p) return { id: "scroll_down", label: "Scroll Down" };
  return { id: "idle", label: "Idle" };
}

export function classifyLeftHand(fingers, pinchRatioVal, pinchThreshold = 0.34) {
  const [t, i, m, r, p] = fingers;
  const isFist = !t && !i && !m && !r && !p;
  if (isFist) return { id: "stop", label: "Stop Hold" };
  if (pinchRatioVal < pinchThreshold && (i || r || p)) return { id: "screenshot", label: "Screenshot" };
  if (t && i && m && r && p) return { id: "neutral", label: "Neutral" };
  if (t && i && m && !r && !p) return { id: "select_all", label: "Select All" };
  if (t && i && m && r && !p) return { id: "copy", label: "Copy" };
  if (t && i && !m && !r && !p) return { id: "paste", label: "Paste" };
  return { id: "idle", label: "Idle" };
}

/**
 * Generates a realistic synthetic 21-point hand skeleton for No-Webcam Demo Mode.
 */
export function buildDemoHand(centerX, centerY, fingers, isLeft = false, pinch = false) {
  const s = 0.14;
  const dir = isLeft ? 1 : -1;
  const lm = new Array(21);

  lm[0] = { x: centerX, y: centerY + s * 1.15, z: 0 };

  // Thumb
  const thumbOut = fingers[0] === 1;
  lm[1] = { x: centerX + dir * s * 0.34, y: centerY + s * 0.85, z: 0 };
  lm[2] = { x: centerX + dir * s * 0.54, y: centerY + s * 0.52, z: 0 };
  lm[3] = { x: centerX + dir * s * (thumbOut ? 0.78 : 0.34), y: centerY + s * (thumbOut ? 0.25 : 0.32), z: 0 };
  lm[4] = { x: centerX + dir * s * (pinch ? 0.14 : (thumbOut ? 0.98 : 0.10)), y: centerY + s * (pinch ? -0.18 : (thumbOut ? 0.02 : 0.20)), z: 0 };

  const specs = [
    { base: 5, xOff: dir * 0.32, len: 1.05, up: fingers[1] === 1 },
    { base: 9, xOff: dir * 0.05, len: 1.18, up: fingers[2] === 1 },
    { base: 13, xOff: -dir * 0.20, len: 1.04, up: fingers[3] === 1 },
    { base: 17, xOff: -dir * 0.44, len: 0.82, up: fingers[4] === 1 },
  ];

  for (const sp of specs) {
    const mcpX = centerX + s * sp.xOff;
    const mcpY = centerY + s * 0.16;
    lm[sp.base] = { x: mcpX, y: mcpY, z: 0 };
    if (pinch && sp.base === 9) {
      lm[sp.base + 1] = { x: mcpX + dir * s * 0.02, y: mcpY - s * 0.28, z: 0 };
      lm[sp.base + 2] = { x: mcpX + dir * s * 0.06, y: mcpY - s * 0.36, z: 0 };
      lm[sp.base + 3] = { x: lm[4].x, y: lm[4].y - 0.008, z: 0 };
    } else if (sp.up) {
      lm[sp.base + 1] = { x: mcpX, y: mcpY - s * sp.len * 0.42, z: 0 };
      lm[sp.base + 2] = { x: mcpX, y: mcpY - s * sp.len * 0.74, z: 0 };
      lm[sp.base + 3] = { x: mcpX, y: mcpY - s * sp.len, z: 0 };
    } else {
      lm[sp.base + 1] = { x: mcpX, y: mcpY - s * 0.18, z: 0 };
      lm[sp.base + 2] = { x: mcpX, y: mcpY + s * 0.06, z: 0 };
      lm[sp.base + 3] = { x: mcpX, y: mcpY + s * 0.22, z: 0 };
    }
  }
  return lm;
}
