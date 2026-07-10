import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

function evolutionControlPlugin() {
  const controlPath = resolve("public/evolution/control.json");
  const lockPath = resolve(".tmp/evolution.pid");
  let evaluatorProcess = null;
  const fitnessOptions = {
    fitnessBandsWeight: { arg: "fitness-bands", default: 2.2, min: 0, max: 3 },
    fitnessLobesWeight: { arg: "fitness-lobes", default: 1.5, min: 0, max: 3 },
    fitnessOrderWeight: { arg: "fitness-order", default: 2, min: 0, max: 3 },
    fitnessDevelopmentWeight: { arg: "fitness-development", default: 1.4, min: 0, max: 3 },
    fitnessColorGradientWeight: { arg: "fitness-color-gradient", default: 0.8, min: 0, max: 3 },
    bandCountTarget: { arg: "band-count", default: 10, min: 3, max: 24 },
    bandSizeDirection: { arg: "band-size-direction", default: 0.25, min: -1, max: 1 },
    bandSizeChangeRate: { arg: "band-size-change-rate", default: 0.18, min: 0, max: 0.8 },
    lobeCountTarget: { arg: "lobe-count", default: 5, min: 1, max: 12 },
    colorGradientTarget: { arg: "color-gradient-target", default: 0.35, min: 0, max: 1 },
  };

  const writeJson = (path, data) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
  };

  const readControl = () => {
    if (!existsSync(controlPath)) return { command: "run" };
    try {
      return JSON.parse(readFileSync(controlPath, "utf8"));
    } catch {
      return { command: "run" };
    }
  };

  const readPid = () => {
    if (!existsSync(lockPath)) return null;
    const pid = Number(readFileSync(lockPath, "utf8"));
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  };

  const isPidAlive = (pid) => {
    if (!pid) return false;
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  const clearDeadLock = () => {
    const pid = readPid();
    if (!pid || isPidAlive(pid)) return pid;
    try {
      unlinkSync(lockPath);
    } catch {
      // Another control request may have already removed it.
    }
    return null;
  };

  const sendJson = (res, status, data) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(data));
  };

  const readBody = (req) => new Promise((resolveBody, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 4096) reject(new Error("Body too large"));
    });
    req.on("end", () => {
      try {
        resolveBody(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });

  const sanitizeFitness = (source = {}) => Object.fromEntries(
    Object.entries(fitnessOptions).map(([key, spec]) => {
      const raw = Number.isFinite(Number(source[key])) ? Number(source[key]) : spec.default;
      const value = Math.max(spec.min, Math.min(spec.max, raw));
      return [key, value];
    }),
  );

  const fitnessArgs = (fitness = {}) => Object.entries(sanitizeFitness(fitness))
    .flatMap(([key, value]) => [`--${fitnessOptions[key].arg}=${value}`]);

  return {
    name: "flowercraft-evolution-control",
    configureServer(server) {
      server.middlewares.use("/evolution/control", async (req, res) => {
        if (req.method === "GET") {
          const pid = clearDeadLock();
          return sendJson(res, 200, {
            available: true,
            running: Boolean(pid),
            pid,
            control: readControl(),
          });
        }

        if (req.method !== "POST") {
          return sendJson(res, 405, { available: true, error: "Method not allowed" });
        }

        try {
          const body = await readBody(req);
          const action = String(body.action || "").toLowerCase();
          if (!["run", "pause", "stop"].includes(action)) {
            return sendJson(res, 400, { available: true, error: "Invalid evolution action" });
          }

          if (action === "run") {
            const fitness = sanitizeFitness(body.fitness);
            writeJson(controlPath, { command: "run", fitness, updatedAt: new Date().toISOString() });
            const existingPid = clearDeadLock();
            if (!existingPid) {
              mkdirSync(dirname(lockPath), { recursive: true });
              evaluatorProcess = spawn(process.execPath, ["scripts/evaluate-topology.mjs", ...fitnessArgs(fitness)], {
                cwd: process.cwd(),
                stdio: "inherit",
              });
              writeFileSync(lockPath, `${evaluatorProcess.pid}\n`);
              evaluatorProcess.once("exit", () => {
                if (readPid() === evaluatorProcess?.pid) {
                  try {
                    unlinkSync(lockPath);
                  } catch {
                    // The lock may have been removed by another process.
                  }
                }
                evaluatorProcess = null;
              });
            }
          } else {
            writeJson(controlPath, { command: action, updatedAt: new Date().toISOString() });
          }

          const pid = clearDeadLock();
          return sendJson(res, 200, {
            available: true,
            action,
            running: Boolean(pid),
            pid,
            control: readControl(),
          });
        } catch (error) {
          return sendJson(res, 500, {
            available: true,
            error: error instanceof Error ? error.message : "Evolution control failed",
          });
        }
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    evolutionControlPlugin(),
    vue(),
    nodePolyfills({
      // To enable Buffer support (node:buffer)
      protocolImports: true,
    }),
  ],
  server: {
    host: "0.0.0.0",
    port: 5173,
    allowedHosts: ["chronoscopic-nonnomadically-laney.ngrok-free.dev"],
  },
  worker: {
    format: "es",
  },
});
