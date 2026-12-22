#############################################
# GestureFlow — Dual-Hand Virtual Mouse
# Desktop OS Controller (OpenCV + MediaPipe)
#############################################

import argparse
import math
import os
import sys
import time
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
import pyautogui

try:
    import autopy
except Exception:
    autopy = None

# -------------------- Default Configuration --------------------
WEBCAM_WIDTH, WEBCAM_HEIGHT = 640, 480
DEFAULT_SMOOTHENING = 5.0
DEFAULT_MARGIN = 100
DEFAULT_SENSITIVITY = 1.0
DEFAULT_PINCH_RATIO = 0.34
STOP_HOLD_TIME = 2.0
CLICK_COOLDOWN = 0.5
SHORTCUT_COOLDOWN = 0.9
PASTE_COOLDOWN = 2.0
SCROLL_COOLDOWN = 0.22
STABILITY_FRAMES = 3

pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0


# -------------------- Geometry & Gesture Helpers --------------------
def dist_2d(p1, p2):
    return math.hypot(p2[0] - p1[0], p2[1] - p1[1])


def palm_size(lm):
    """Distance from wrist (0) to middle MCP (9), used to normalize thresholds."""
    return max(dist_2d(lm[0], lm[9]), 1.0)


def fingers_up(lm):
    """Scale- and tilt-robust binary finger state: [thumb, index, middle, ring, pinky]."""
    palm = palm_size(lm)

    # Thumb: tip farther from pinky MCP than IP joint AND separated from index MCP
    thumb_tip_to_pinky = dist_2d(lm[4], lm[17])
    thumb_ip_to_pinky = dist_2d(lm[3], lm[17])
    thumb_tip_to_index_mcp = dist_2d(lm[4], lm[5])
    thumb = 1 if (
        thumb_tip_to_pinky > thumb_ip_to_pinky * 1.08
        and thumb_tip_to_index_mcp > palm * 0.42
    ) else 0

    fingers = [thumb]
    for tip, pip in ((8, 6), (12, 10), (16, 14), (20, 18)):
        tip_dist = dist_2d(lm[tip], lm[0])
        pip_dist = dist_2d(lm[pip], lm[0])
        extended = lm[tip][1] < lm[pip][1] and tip_dist > pip_dist * 1.08
        fingers.append(1 if extended else 0)
    return fingers


def pinch_ratio(lm, p1=4, p2=12):
    return dist_2d(lm[p1], lm[p2]) / palm_size(lm)


def move_cursor(x, y, screen_w, screen_h):
    x = max(0, min(screen_w - 1, x))
    y = max(0, min(screen_h - 1, y))
    if autopy is not None:
        try:
            autopy.mouse.move(float(x), float(y))
            return
        except Exception:
            pass
    pyautogui.moveTo(int(x), int(y), duration=0)


def get_screen_size():
    if autopy is not None:
        try:
            w, h = autopy.screen.size()
            return int(w), int(h)
        except Exception:
            pass
    size = pyautogui.size()
    return int(size.width), int(size.height)


def stable_gesture(history, candidate, required=STABILITY_FRAMES):
    history.append(candidate)
    if len(history) > required:
        history.pop(0)
    if len(history) == required and all(item == candidate for item in history):
        return candidate
    return None


# -------------------- HUD Drawing --------------------
def draw_rounded_box(img, pt1, pt2, color, alpha=0.55, border_color=None):
    overlay = img.copy()
    cv2.rectangle(overlay, pt1, pt2, color, -1)
    cv2.addWeighted(overlay, alpha, img, 1 - alpha, 0, img)
    if border_color:
        cv2.rectangle(img, pt1, pt2, border_color, 1, cv2.LINE_AA)


def draw_finger_pills(img, fingers, x, y, accent):
    labels = ("T", "I", "M", "R", "P")
    for idx, (label, active) in enumerate(zip(labels, fingers)):
        px = x + idx * 24
        color = accent if active else (55, 65, 81)
        cv2.circle(img, (px + 9, y + 9), 9, color, -1, cv2.LINE_AA)
        cv2.putText(
            img,
            label,
            (px + 5, y + 13),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.38,
            (15, 23, 42) if active else (203, 213, 225),
            1,
            cv2.LINE_AA,
        )


def draw_hud(img, fps, margin, status_map, stop_progress, flash_alpha, backend_name):
    h, w, _ = img.shape

    # Active tracking zone rectangle
    cv2.rectangle(img, (margin, margin), (w - margin, h - margin), (238, 211, 34), 1, cv2.LINE_AA)
    cv2.putText(
        img,
        "ACTIVE TRACKING ZONE",
        (margin + 8, max(20, margin - 8)),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.42,
        (238, 211, 34),
        1,
        cv2.LINE_AA,
    )

    # Top bar
    draw_rounded_box(img, (10, 10), (w - 10, 48), (15, 23, 42), alpha=0.68, border_color=(71, 85, 105))
    cv2.putText(img, "GestureFlow Virtual Mouse", (22, 34), cv2.FONT_HERSHEY_SIMPLEX, 0.58, (241, 245, 249), 1, cv2.LINE_AA)
    cv2.putText(
        img,
        f"{fps:4.0f} FPS | {backend_name}",
        (w - 178, 33),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.48,
        (238, 211, 34),
        1,
        cv2.LINE_AA,
    )

    # Hand status cards
    if "Right" in status_map:
        label, fingers = status_map["Right"]
        draw_rounded_box(img, (10, h - 68), (245, h - 10), (15, 23, 42), alpha=0.72, border_color=(238, 211, 34))
        cv2.putText(img, f"R: {label}", (20, h - 44), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (238, 211, 34), 1, cv2.LINE_AA)
        draw_finger_pills(img, fingers, 20, h - 34, (238, 211, 34))

    if "Left" in status_map:
        label, fingers = status_map["Left"]
        draw_rounded_box(img, (w - 245, h - 68), (w - 10, h - 10), (15, 23, 42), alpha=0.72, border_color=(248, 140, 129))
        cv2.putText(img, f"L: {label}", (w - 235, h - 44), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (248, 140, 129), 1, cv2.LINE_AA)
        draw_finger_pills(img, fingers, w - 235, h - 34, (248, 140, 129))

    # Stop hold progress bar
    if stop_progress > 0:
        bar_w = int((w - 120) * min(1.0, stop_progress))
        draw_rounded_box(img, (60, 62), (w - 60, 92), (15, 23, 42), alpha=0.8, border_color=(133, 113, 251))
        cv2.rectangle(img, (62, 64), (62 + max(0, bar_w - 4), 90), (133, 113, 251), -1)
        remaining = max(0.0, STOP_HOLD_TIME * (1.0 - stop_progress))
        cv2.putText(
            img,
            f"HOLD FIST TO STOP ({remaining:.1f}s)",
            (w // 2 - 115, 82),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.52,
            (255, 255, 255),
            1,
            cv2.LINE_AA,
        )

    # Quit hint
    cv2.putText(
        img,
        "Press Q or ESC to quit",
        (w // 2 - 74, h - 18),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.4,
        (203, 213, 225),
        1,
        cv2.LINE_AA,
    )

    # Screenshot flash
    if flash_alpha > 0.01:
        white = np.full_like(img, 255)
        cv2.addWeighted(white, flash_alpha, img, 1 - flash_alpha, 0, img)


# -------------------- Main Application --------------------
def parse_args():
    parser = argparse.ArgumentParser(description="GestureFlow dual-hand virtual mouse controller")
    parser.add_argument("--camera", type=int, default=0, help="Webcam device index (default: 0)")
    parser.add_argument("--smoothing", type=float, default=DEFAULT_SMOOTHENING, help="Cursor smoothing factor (>= 1)")
    parser.add_argument("--margin", type=int, default=DEFAULT_MARGIN, help="Active-zone pixel margin inside frame")
    parser.add_argument("--sensitivity", type=float, default=DEFAULT_SENSITIVITY, help="Cursor speed multiplier")
    parser.add_argument("--pinch-ratio", type=float, default=DEFAULT_PINCH_RATIO, help="Normalized thumb-middle pinch ratio for screenshot")
    parser.add_argument("--no-preview", action="store_true", help="Run headless without OpenCV preview window")
    return parser.parse_args()


def main():
    args = parse_args()
    smoothing = max(1.0, args.smoothing)
    margin = max(20, min(180, args.margin))
    sensitivity = max(0.5, min(2.5, args.sensitivity))
    screenshot_pinch_ratio = max(0.18, min(0.55, args.pinch_ratio))

    cap = cv2.VideoCapture(args.camera)
    if not cap.isOpened():
        print(f"[GestureFlow] ERROR: Could not open camera index {args.camera}.", file=sys.stderr)
        return 1

    cap.set(cv2.CAP_PROP_FRAME_WIDTH, WEBCAM_WIDTH)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, WEBCAM_HEIGHT)
    screen_width, screen_height = get_screen_size()
    backend_name = "AutoPy" if autopy is not None else "PyAutoGUI"

    screenshot_dir = Path.home() / "Pictures" / "GestureScreenshots"
    os.makedirs(screenshot_dir, exist_ok=True)

    p_loc_x, p_loc_y = screen_width / 2, screen_height / 2
    last_action_time = 0.0
    last_shortcut_time = 0.0
    last_paste_time = 0.0
    last_scroll_time = 0.0
    stop_gesture_start_time = None
    flash_alpha = 0.0
    right_history = []
    left_history = []
    prev_frame_time = time.perf_counter()
    fps = 0.0

    mp_hands = mp.solutions.hands
    mp_draw = mp.solutions.drawing_utils

    print(f"[GestureFlow] Started (camera={args.camera}, screen={screen_width}x{screen_height}, backend={backend_name})")
    print(f"[GestureFlow] Screenshots saved to: {screenshot_dir}")

    try:
        with mp_hands.Hands(
            max_num_hands=2,
            min_detection_confidence=0.7,
            min_tracking_confidence=0.7,
        ) as hands:
            failed_reads = 0
            while True:
                success, img = cap.read()
                if not success:
                    failed_reads += 1
                    if failed_reads > 30:
                        print("[GestureFlow] ERROR: Lost webcam feed.", file=sys.stderr)
                        return 1
                    continue
                failed_reads = 0

                now_perf = time.perf_counter()
                dt = max(now_perf - prev_frame_time, 1e-4)
                prev_frame_time = now_perf
                fps = fps * 0.88 + (1.0 / dt) * 0.12

                img = cv2.flip(img, 1)
                h, w, _ = img.shape
                img_rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
                results = hands.process(img_rgb)
                current_time = time.time()

                status_map = {}
                stop_progress = 0.0
                left_hand_seen = False

                if results.multi_hand_landmarks and results.multi_handedness:
                    for hand_no, hand_label_data in enumerate(results.multi_handedness):
                        hand_label = hand_label_data.classification[0].label
                        hand_landmarks = results.multi_hand_landmarks[hand_no]
                        lm = [(l.x * w, l.y * h) for l in hand_landmarks.landmark]

                        mp_draw.draw_landmarks(
                            img,
                            hand_landmarks,
                            mp_hands.HAND_CONNECTIONS,
                            mp_draw.DrawingSpec(color=(238, 211, 34), thickness=2, circle_radius=3),
                            mp_draw.DrawingSpec(color=(241, 245, 249), thickness=2),
                        )

                        fingers = fingers_up(lm)

                        # ================= RIGHT HAND — MOUSE CONTROL =================
                        if hand_label == "Right":
                            can_act = (current_time - last_action_time) > CLICK_COOLDOWN
                            label_text = "Idle"

                            if fingers == [1, 1, 1, 1, 1]:
                                label_text = "Neutral"
                                right_history.clear()
                            elif fingers[1] == 1 and fingers[2] == 1 and fingers[0] == 0:
                                x1, y1 = lm[8]
                                norm_x = np.interp(x1, (margin, w - margin), (0.0, 1.0))
                                norm_y = np.interp(y1, (margin, h - margin), (0.0, 1.0))
                                if sensitivity != 1.0:
                                    norm_x = np.clip((norm_x - 0.5) * sensitivity + 0.5, 0.0, 1.0)
                                    norm_y = np.clip((norm_y - 0.5) * sensitivity + 0.5, 0.0, 1.0)
                                target_x = norm_x * screen_width
                                target_y = norm_y * screen_height
                                c_loc_x = p_loc_x + (target_x - p_loc_x) / smoothing
                                c_loc_y = p_loc_y + (target_y - p_loc_y) / smoothing
                                move_cursor(c_loc_x, c_loc_y, screen_width, screen_height)
                                p_loc_x, p_loc_y = c_loc_x, c_loc_y
                                cv2.circle(img, (int(x1), int(y1)), 9, (238, 211, 34), 2, cv2.LINE_AA)
                                label_text = "Move"
                                right_history.clear()
                            elif fingers[1] == 1 and fingers[2] == 1 and fingers[0] == 1:
                                label_text = "Paused"
                                right_history.clear()
                            elif fingers[0:3] == [1, 0, 1]:
                                label_text = "Left Click"
                                if stable_gesture(right_history, "left_click") and can_act:
                                    pyautogui.click()
                                    last_action_time = current_time
                            elif fingers[0:3] == [1, 1, 0]:
                                label_text = "Right Click"
                                if stable_gesture(right_history, "right_click") and can_act:
                                    pyautogui.rightClick()
                                    last_action_time = current_time
                            elif fingers[0:3] == [1, 0, 0]:
                                label_text = "Double Click"
                                if stable_gesture(right_history, "double_click") and can_act:
                                    pyautogui.doubleClick()
                                    last_action_time = current_time
                            elif fingers == [0, 1, 0, 0, 0]:
                                label_text = "Scroll Up"
                                right_history.clear()
                                if (current_time - last_scroll_time) > SCROLL_COOLDOWN:
                                    pyautogui.scroll(150)
                                    last_scroll_time = current_time
                            elif fingers == [0, 1, 0, 0, 1]:
                                label_text = "Scroll Down"
                                right_history.clear()
                                if (current_time - last_scroll_time) > SCROLL_COOLDOWN:
                                    pyautogui.scroll(-150)
                                    last_scroll_time = current_time
                            else:
                                right_history.clear()

                            status_map["Right"] = (label_text, fingers)

                        # ================= LEFT HAND — SHORTCUTS & APP CONTROL =================
                        elif hand_label == "Left":
                            left_hand_seen = True
                            can_act = (current_time - last_action_time) > CLICK_COOLDOWN
                            can_shortcut = (current_time - last_shortcut_time) > SHORTCUT_COOLDOWN
                            p_ratio = pinch_ratio(lm, 4, 12)
                            label_text = "Idle"

                            # Visualize screenshot pinch pair when close (ignore closed fist)
                            is_fist = fingers == [0, 0, 0, 0, 0]
                            other_open = bool(fingers[1] or fingers[3] or fingers[4])
                            if not is_fist and other_open and p_ratio < screenshot_pinch_ratio * 1.6:
                                p4 = (int(lm[4][0]), int(lm[4][1]))
                                p12 = (int(lm[12][0]), int(lm[12][1]))
                                line_color = (52, 211, 153) if p_ratio < screenshot_pinch_ratio else (0, 215, 255)
                                cv2.line(img, p4, p12, line_color, 2, cv2.LINE_AA)

                            if is_fist:
                                label_text = "Stop Hold"
                                left_history.clear()
                                if stop_gesture_start_time is None:
                                    stop_gesture_start_time = current_time
                                elapsed = current_time - stop_gesture_start_time
                                stop_progress = elapsed / STOP_HOLD_TIME
                                if elapsed >= STOP_HOLD_TIME:
                                    print("[GestureFlow] Stop gesture held — exiting cleanly.")
                                    return 0
                            elif p_ratio < screenshot_pinch_ratio and other_open:
                                label_text = "Screenshot"
                                stop_gesture_start_time = None
                                if stable_gesture(left_history, "screenshot") and can_act:
                                    filename = f"screenshot_{time.strftime('%Y%m%d_%H%M%S')}_{int((current_time % 1) * 1000):03d}.png"
                                    filepath = screenshot_dir / filename
                                    pyautogui.screenshot(str(filepath))
                                    last_action_time = current_time
                                    flash_alpha = 0.72
                                    print(f"[GestureFlow] Saved screenshot: {filepath}")
                            elif fingers == [1, 1, 1, 1, 1]:
                                label_text = "Neutral"
                                stop_gesture_start_time = None
                                left_history.clear()
                            elif fingers == [1, 1, 1, 0, 0]:
                                label_text = "Select All"
                                stop_gesture_start_time = None
                                if stable_gesture(left_history, "select_all") and can_shortcut:
                                    pyautogui.hotkey("ctrl", "a")
                                    last_shortcut_time = current_time
                            elif fingers == [1, 1, 1, 1, 0]:
                                label_text = "Copy"
                                stop_gesture_start_time = None
                                if stable_gesture(left_history, "copy") and can_shortcut:
                                    pyautogui.hotkey("ctrl", "c")
                                    last_shortcut_time = current_time
                            elif fingers == [1, 1, 0, 0, 0]:
                                label_text = "Paste"
                                stop_gesture_start_time = None
                                if stable_gesture(left_history, "paste") and (current_time - last_paste_time) >= PASTE_COOLDOWN:
                                    pyautogui.hotkey("ctrl", "v")
                                    last_paste_time = current_time
                            else:
                                stop_gesture_start_time = None
                                left_history.clear()

                            status_map["Left"] = (label_text, fingers)

                if not left_hand_seen:
                    stop_gesture_start_time = None

                flash_alpha *= 0.82
                if not args.no_preview:
                    draw_hud(img, fps, margin, status_map, stop_progress, flash_alpha, backend_name)
                    cv2.imshow("GestureFlow — Virtual Mouse", img)
                    key = cv2.waitKey(1) & 0xFF
                    if key in (27, ord("q"), ord("Q")):
                        break

    except KeyboardInterrupt:
        print("\n[GestureFlow] Interrupted by user.")
    finally:
        cap.release()
        if not args.no_preview:
            cv2.destroyAllWindows()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
