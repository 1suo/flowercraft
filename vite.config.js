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
  const criteriaOptions = {
    targetVertices: { arg: "target-vertices", default: 800, min: 500, max: 1000 },
    screeningVertices: { arg: "screening-vertices", default: 500, min: 500, max: 1000 },
    workers: { arg: "workers", default: 2, min: 1, max: 4 },
    maxAge: { arg: "max-age", default: 300, min: 50, max: 600 },
    minimumPartFaces: { arg: "minimum-part-faces", default: 24, min: 24, max: 128 },
    minimumPartPercent: { arg: "minimum-part-percent", default: 2.5, min: 1, max: 8 },
    maximumPartPercent: { arg: "maximum-part-percent", default: 30, min: 15, max: 60 },
    minimumFacesPerBoundaryEdge: {
      arg: "minimum-faces-per-boundary-edge",
      default: 2.25,
      min: 1.5,
      max: 4,
    },
    maximumParts: { arg: "maximum-parts", default: 24, min: 6, max: 32 },
    minimumTipPersistencePercent: {
      arg: "minimum-tip-persistence-percent",
      default: 10,
      min: 5,
      max: 25,
    },
    minimumTopologyFitScore: {
      arg: "minimum-topology-fit-score",
      default: 0.58,
      min: 0.45,
      max: 0.8,
    },
    branchingHalfScore: {
      arg: "branching-half-score",
      default: 2,
      min: 0.5,
      max: 8,
    },
    minimumCutRingDiameter: {
      arg: "minimum-cut-ring-diameter",
      default: 0.06,
      min: 0.02,
      max: 0.15,
    },
    targetCutRingDiameter: {
      arg: "target-cut-ring-diameter",
      default: 0.18,
      min: 0.08,
      max: 0.35,
    },
    minimumPromotionAreaPercent: {
      arg: "minimum-promotion-area-percent",
      default: 10,
      min: 5,
      max: 40,
    },
    minimumArchiveAreaPercent: {
      arg: "minimum-archive-area-percent",
      default: 75,
      min: 15,
      max: 90,
    },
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

  const sanitizeCriteria = (source = {}) => {
    const sanitized = Object.fromEntries(Object.entries(criteriaOptions).map(([key, spec]) => {
      const raw = Number.isFinite(Number(source[key])) ? Number(source[key]) : spec.default;
      const value = Math.max(spec.min, Math.min(spec.max, raw));
      return [key, value];
    }));
    sanitized.targetCutRingDiameter = Math.max(
      sanitized.minimumCutRingDiameter + 0.01,
      sanitized.targetCutRingDiameter,
    );
    return sanitized;
  };

  const criteriaArgs = (criteria = {}) => Object.entries(sanitizeCriteria(criteria))
    .flatMap(([key, value]) => [`--${criteriaOptions[key].arg}=${value}`]);

  return {
    name: "edenica-evolution-control",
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
            const criteria = sanitizeCriteria(body.criteria || body.fitness);
            const freshStart = body.freshStart !== false;
            writeJson(controlPath, {
              command: "run",
              criteria,
              freshStart,
              updatedAt: new Date().toISOString(),
            });
            const existingPid = clearDeadLock();
            if (!existingPid) {
              mkdirSync(dirname(lockPath), { recursive: true });
              evaluatorProcess = spawn(process.execPath, [
                "scripts/evaluate-topology.mjs",
                `--fresh-start=${freshStart}`,
                ...criteriaArgs(criteria),
              ], {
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
