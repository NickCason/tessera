// "Scan with camera": the device's camera, read by the same ZXing reader, a few times a second.
// The page asks for the camera only when this is opened, and lets go of it when it closes.
import { find } from './check.js';

export const cameraAvailable = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.isSecureContext);

// onRead(text, corners): corners are the code's four corners in the video's own pixels, for the outline.
export function cameraScan(video, { onRead, onStatus, invert = false }) {
  let stream = null, timer = 0, busy = false, stopped = false;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  async function frame() {
    if (stopped || busy || video.readyState < 2) return;
    busy = true;
    try {
      const k = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * k);
      canvas.height = Math.round(video.videoHeight * k);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const r = await find(ctx.getImageData(0, 0, canvas.width, canvas.height), { invert });
      if (r && !stopped) {
        const p = r.position, s = 1 / k;
        onRead(r.text, [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].map((q) => ({ x: q.x * s, y: q.y * s })));
      }
    } finally { busy = false; }
  }
  (async () => {
    try {
      onStatus('starting');
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.srcObject = stream;
      await video.play();
      onStatus('looking');
      timer = setInterval(frame, 200);
    } catch (err) {
      onStatus('refused', err);
    }
  })();
  return () => {
    stopped = true;
    clearInterval(timer);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
}
