import fs from "node:fs";
import path from "node:path";

const SRC_ROOT = path.resolve(process.cwd(), "src");

function walkTsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      results.push(full);
    }
  }
  return results;
}

const RULES = [
  {
    id: "no-debugger",
    pattern: /\bdebugger\b/,
    message: "Forbidden debugger statement in src/",
  },
  {
    id: "no-ts-nocheck",
    pattern: /@ts-(?:nocheck|ignore)/,
    message: "Forbidden @ts-ignore / @ts-nocheck directive in src/",
  },
  {
    id: "no-tls-env-bypass",
    pattern: /NODE_TLS_REJECT_UNAUTHORIZED/,
    message: "Forbidden NODE_TLS_REJECT_UNAUTHORIZED TLS bypass in src/",
  },
  {
    id: "no-console-in-src",
    pattern: /\bconsole\.(?:log|warn|error|debug|info)\s*\(/,
    message: "Use structured Pino logger instead of console.* in src/",
  },
  {
    id: "no-untrusted-x-request-id-header",
    pattern: /req\.header\(\s*["']x-request-id["']\s*\)/,
    message: "Use getTrustedRequestId(res) instead of untrusted req.header('x-request-id') (WCR-M08)",
    includePath: /(?:controller|routes)\.ts$/,
  },
];

const files = walkTsFiles(SRC_ROOT);
const violations = [];

for (const filePath of files) {
  const rel = path.relative(process.cwd(), filePath).replace(/\\/g, "/");
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith("//") || line.trim().startsWith("*")) continue;
    for (const rule of RULES) {
      if (rule.includePath && !rule.includePath.test(rel)) continue;
      if (rule.pattern.test(line)) {
        violations.push(`${rel}:${i + 1} [${rule.id}] ${rule.message}`);
      }
    }
  }
}

if (violations.length > 0) {
  process.stderr.write(`Lint failed with ${violations.length} violation(s):\n${violations.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(`Lint passed (${files.length} TypeScript files checked, 0 violations).\n`);
