import cv2
import numpy as np
import asyncio
import websockets
import json
import base64
import argparse

parser = argparse.ArgumentParser(description="Webcam Optical Flow WebSocket Server")
parser.add_argument("--port", type=int, default=8765, help="WebSocket port")
parser.add_argument("--step", type=int, default=16, help="Grid step for flow vectors")
args = parser.parse_args()

cap = cv2.VideoCapture(0)
if not cap.isOpened():
    raise RuntimeError("Cannot open webcam")

ret, prev = cap.read()
if not ret:
    raise RuntimeError("Cannot read from webcam")

prev_gray = cv2.cvtColor(prev, cv2.COLOR_BGR2GRAY)

async def flow_server(websocket, path):
    global prev_gray

    while True:
        ret, frame = cap.read()
        if not ret:
            continue

        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)

        flow = cv2.calcOpticalFlowFarneback(prev_gray, gray,
                                            None, 0.5, 3, 15, 3, 5, 1.2, 0)

        h, w = gray.shape
        step = args.step
        vectors = []
        mag_total = 0
        count = 0

        for y in range(0, h, step):
            for x in range(0, w, step):
                dx, dy = flow[y, x]
                mag = np.hypot(dx, dy)
                vectors.append({"x": x, "y": y, "dx": float(dx), "dy": float(dy)})
                mag_total += mag
                count += 1

        avg_speed = mag_total / count if count > 0 else 0

        frame_resized = cv2.resize(frame, (340, 255))  
        _, jpeg = cv2.imencode(".jpg", frame_resized)
        b64 = base64.b64encode(jpeg).decode("utf-8")

        msg = {
            "type": "flow",
            "vectors": vectors,
            "average_speed": avg_speed,
            "preview": b64
        }
        try:
            await websocket.send(json.dumps(msg))
        except Exception as e:
            print("WebSocket send error:", e)
            break

        prev_gray = gray
        await asyncio.sleep(0.05)  

async def main():
    async with websockets.serve(flow_server, "0.0.0.0", args.port):
        print(f"WebSocket server running at ws://localhost:{args.port}")
        await asyncio.Future()  

if __name__ == "__main__":
    try:
        asyncio.run(main())
    finally:
        cap.release()
