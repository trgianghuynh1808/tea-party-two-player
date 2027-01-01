// Loaded into the game server by scripts/room-load.mts (`--import`): how long the room's timers run and what the process
// costs. Colyseus runs the simulation (60 a second) and the patches (30 a second) with setInterval, so timing its callbacks
// needs nothing in the game's own code.
import { monitorEventLoopDelay } from "node:perf_hooks";

const spent = new Map();
const plainSetInterval = globalThis.setInterval;
globalThis.setInterval = (run, ms, ...args) => {
  const kind = Math.round(ms) === 17 ? "tick" : Math.round(ms) === 33 ? "patch" : undefined;
  if (!kind) return plainSetInterval(run, ms, ...args);
  return plainSetInterval((...a) => {
    const from = performance.now();
    run(...a);
    if (!spent.has(kind)) spent.set(kind, []);
    spent.get(kind).push(performance.now() - from);
  }, ms, ...args);
};

const late = monitorEventLoopDelay({ resolution: 10 });
let cpu;
let at = 0;
const summary = (times = []) => {
  const sorted = [...times].sort((a, b) => a - b);
  const part = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
  return { count: sorted.length, mean: sorted.reduce((a, b) => a + b, 0) / (sorted.length || 1), p99: part(0.99), max: part(1) };
};
process.on("message", (what) => {
  if (what === "start") {
    spent.clear();
    late.reset();
    late.enable();
    cpu = process.cpuUsage();
    at = performance.now();
  } else if (what === "stop") {
    late.disable();
    const { user, system } = process.cpuUsage(cpu);
    const wall = performance.now() - at;
    process.send({
      cpuPercent: (user + system) / 10 / wall,
      tick: summary(spent.get("tick")),
      patch: summary(spent.get("patch")),
      lateP99: Math.max(0, late.percentile(99) / 1e6 - 10),
      rssMb: process.memoryUsage().rss / 2 ** 20,
    });
  }
});
