/**
 * Serves a story package to a phone on the same Wi-Fi, for a test by hand (ADR 0132): pnpm story:serve <package folder> [--port 8080]
 * Checks the package first (a broken package is not served), then answers only for the files its manifest lists. Prints the addresses to open on the phone, with the
 * measure panel on. Nothing is sent anywhere; stop it with Ctrl+C. Development use only: it is a plain HTTP server on the local network.
 */
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join, resolve } from "node:path";
import { checkPackage, respond, type PackageManifest } from "../packages/pipeline";

const args = process.argv.slice(2);
const dir = resolve(args.find((a) => !a.startsWith("--")) ?? "");
const portAt = args.indexOf("--port");
const port = portAt >= 0 ? Number(args[portAt + 1]) : 8080;
if (!existsSync(join(dir, "manifest.json")) || !Number.isInteger(port) || port < 0 || port > 65535) {
  console.error("usage: story-serve.ts <story package folder> [--port 8080]   (the folder holds manifest.json, as pnpm story:package or options.storyPackage writes it)");
  process.exit(2);
}
const manifestBytes = readFileSync(join(dir, "manifest.json"));
const manifest = JSON.parse(manifestBytes.toString("utf8")) as PackageManifest;
const files = new Map<string, Uint8Array>([["manifest.json", manifestBytes]]);
for (const f of manifest.files) if (existsSync(join(dir, f.path))) files.set(f.path, readFileSync(join(dir, f.path)));
const problems = checkPackage(manifest, files);
if (problems.length > 0) {
  for (const p of problems) console.error(`  ${p.code}: ${p.message}`);
  console.error("the package did not pass its check, so it is not served");
  process.exit(1);
}

const server = createServer((req, res) => {
  const r = respond(req.method ?? "GET", req.url ?? "/", typeof req.headers.range === "string" ? req.headers.range : undefined, files);
  res.writeHead(r.status, r.headers);
  res.end(Buffer.from(r.body));
});
server.listen(port, "0.0.0.0", () => {
  const at = (server.address() as { port: number }).port;
  const lan = Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === "IPv4" && !a.internal)
    .map((a) => a!.address);
  console.log(`serving ${manifest.files.length} files (${manifest.downloadBytes} bytes to download) from ${dir}`);
  for (const ip of lan) console.log(`  on the phone: http://${ip}:${at}/?measure=1`);
  console.log(`  on this machine: http://127.0.0.1:${at}/?measure=1`);
  console.log("the phone must be on the same Wi-Fi; add &motion=still for still pictures; Ctrl+C stops");
});
