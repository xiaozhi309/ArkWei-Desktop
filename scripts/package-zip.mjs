#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Cross-platform packager producing the clean StrongholdAssistant-style win-x64 portable ZIP:
//   ArkWeiDesktop.exe   (lightweight native launcher)
//   app/                (self-contained .NET 8 WPF host & win-x64 runtime)
//   data/               (OCR/sprite ONNX models & season recognition assets)
//   ui/                 (frontend bundle & local art assets)
//   ASSETS.md, LICENSE, LICENSE.upstream, NOTICE
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../", import.meta.url)));
const runtime = "win-x64";

function readVersion() {
  const props = readFileSync(join(root, "Directory.Build.props"), "utf8");
  const match = props.match(/<Version>([^<]+)<\/Version>/);
  return match?.[1]?.trim() || "0.1.0";
}

function run(cmd, args, cwd = root) {
  execFileSync(cmd, args, { cwd, stdio: "inherit" });
}

function pruneDirectory(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      pruneDirectory(full);
    } else if (
      entry.name === "createdump.exe" ||
      entry.name === ".DS_Store" ||
      entry.name.endsWith(".pdb") ||
      entry.name.endsWith(".xml")
    ) {
      rmSync(full, { force: true });
    }
  }
}

function removeDsStore(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) removeDsStore(full);
    else if (entry.name === ".DS_Store") rmSync(full, { force: true });
  }
}

function collectFiles(dir, base = dir) {
  const result = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...collectFiles(full, base));
    else result.push(relative(base, full).replaceAll("\\", "/"));
  }
  return result.sort();
}

const version = process.argv[2] || readVersion();
const releaseDir = process.env.ARKWEI_PACKAGE_DIR ? resolve(process.env.ARKWEI_PACKAGE_DIR) : join(root, "release");
const stageDir = join(releaseDir, `.stage-${Date.now()}`);
const publishDir = join(stageDir, "publish");
const appDir = join(publishDir, "app");
const launcherOut = join(stageDir, "launcher");
const zipName = `ArkWeiDesktop-v${version}-${runtime}.zip`;
const stagedZip = join(stageDir, zipName);
const finalZip = join(releaseDir, zipName);

mkdirSync(appDir, { recursive: true });
mkdirSync(launcherOut, { recursive: true });

try {
  console.log(`==> Publishing ArkWei.Host v${version} (${runtime}) into app/ ...`);
  run("dotnet", [
    "publish",
    join(root, "src/ArkWei.Host/ArkWei.Host.csproj"),
    "-c", "Release",
    "-r", runtime,
    "--self-contained", "true",
    `-p:Version=${version}`,
    "-p:DebugType=None",
    "-p:DebugSymbols=false",
    "-o", appDir,
  ]);

  console.log("==> Building lightweight root launcher ArkWeiDesktop.exe ...");
  run("dotnet", [
    "build",
    join(root, "src/ArkWei.Launcher/ArkWei.Launcher.csproj"),
    "-c", "Release",
    `-p:Version=${version}`,
    "-o", launcherOut,
  ]);
  cpSync(join(launcherOut, "ArkWeiDesktop.exe"), join(publishDir, "ArkWeiDesktop.exe"));

  console.log("==> Pruning debug symbols, XML docs, and non-win-x64 runtimes ...");
  pruneDirectory(appDir);
  const runtimesDir = join(appDir, "runtimes");
  if (existsSync(runtimesDir)) {
    for (const entry of readdirSync(runtimesDir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name !== runtime) {
        rmSync(join(runtimesDir, entry.name), { recursive: true, force: true });
      }
    }
  }

  console.log("==> Staging ui/, data/, and license docs ...");
  cpSync(join(root, "src/ui"), join(publishDir, "ui"), { recursive: true });
  removeDsStore(join(publishDir, "ui"));

  const assetsDir = join(root, "assets/runtime");
  if (existsSync(assetsDir)) {
    cpSync(assetsDir, join(publishDir, "data"), { recursive: true });
    removeDsStore(join(publishDir, "data"));
  }

  for (const doc of ["ASSETS.md", "LICENSE", "LICENSE.upstream", "NOTICE"]) {
    cpSync(join(root, doc), join(publishDir, doc));
  }

  console.log(`==> Compressing ${zipName} (entry points written last) ...`);
  const allFiles = collectFiles(publishDir);
  const entryPoints = new Set(["app/ArkWeiDesktop.exe", "ArkWeiDesktop.exe"]);
  const ordered = [
    ...allFiles.filter((f) => !entryPoints.has(f)),
    "app/ArkWeiDesktop.exe",
    "ArkWeiDesktop.exe",
  ];
  const fileListPath = join(stageDir, "files.txt");
  writeFileSync(fileListPath, ordered.join("\n") + "\n", "utf8");
  run("python3", [
    "-c",
    `
import os, sys, zipfile
publish_dir, list_path, out_zip = sys.argv[1], sys.argv[2], sys.argv[3]
with open(list_path, "r", encoding="utf-8") as f:
    files = [line.strip() for line in f if line.strip()]
with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for rel in files:
        zf.write(os.path.join(publish_dir, rel), rel)
`,
    publishDir,
    fileListPath,
    stagedZip,
  ]);

  const sha256 = createHash("sha256").update(readFileSync(stagedZip)).digest("hex");
  const sizeBytes = statSync(stagedZip).size;
  rmSync(finalZip, { force: true });
  renameSync(stagedZip, finalZip);
  writeFileSync(join(releaseDir, "SHA256SUMS.txt"), `${sha256}  ${zipName}\n`, "utf8");

  const rootEntries = readdirSync(publishDir).sort();
  console.log(`==> Packaged release/${zipName} (${(sizeBytes / 1024 / 1024).toFixed(1)} MB)`);
  console.log(`==> SHA-256: ${sha256}`);
  console.log(`==> Root directory entries (${rootEntries.length}): ${rootEntries.join(", ")}`);
} finally {
  rmSync(stageDir, { recursive: true, force: true });
}
