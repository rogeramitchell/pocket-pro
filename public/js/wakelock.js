let sentinel = null;
let videoStarted = false;
let mode = "off";

export function wakeStatus() {
  return mode;
}

async function requestLock() {
  if (!("wakeLock" in navigator)) return false;
  try {
    sentinel = await Promise.race([
      navigator.wakeLock.request("screen"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("wake lock timeout")), 800)),
    ]);
    sentinel.addEventListener("release", () => {
      if (mode === "lock") mode = "off";
    });
    mode = "lock";
    return true;
  } catch {
    return false;
  }
}

async function startVideo() {
  const video = document.getElementById("nosleep");
  if (!video) return false;
  try {
    video.muted = true;
    video.playsInline = true;
    await video.play();
    videoStarted = true;
    mode = "video";
    return true;
  } catch {
    return false;
  }
}

export async function startWakeLock() {
  const locked = await requestLock();
  if (locked) return mode;
  await startVideo();
  return mode;
}

export async function reacquireWakeLock() {
  if (document.visibilityState !== "visible") return mode;
  if (mode === "video" && videoStarted) {
    const video = document.getElementById("nosleep");
    if (video && video.paused) {
      try { await video.play(); } catch { /* gesture may be required again */ }
    }
    return mode;
  }
  if ("wakeLock" in navigator) await requestLock();
  return mode;
}
