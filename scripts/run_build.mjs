import { spawnSync } from "node:child_process";

const candidates = process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"];

for (const cmd of candidates) {
  const args = cmd === "py" ? ["-3", "scripts/build_content.py"] : ["scripts/build_content.py"];
  const res = spawnSync(cmd, args, { stdio: "inherit" });
  if (!res.error && res.status === 0) process.exit(0);
  if (!res.error && res.status !== 0 && !String(res.stderr || "").includes("cannot execute")) {
    process.exit(res.status ?? 1);
  }
}

console.error("Could not find a working Python 3 executable.");
process.exit(1);
