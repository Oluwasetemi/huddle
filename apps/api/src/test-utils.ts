import { execSync } from "node:child_process";

export function pushSchemaTolerant() {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      execSync("pnpm drizzle-kit push", { stdio: "ignore" });
      return;
    }
    catch (err) {
      lastError = err;
      execSync("sleep 1", { stdio: "ignore" });
    }
  }
  throw lastError ?? new Error("Failed to push Drizzle schema after 5 attempts");
}
