import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const vendor = join(root, "vendor", "arkwei-core");
const uiVendor = join(root, "src", "ui", "vendor", "arkwei-core");
const manifestPath = join(vendor, "manifest.sha256.json");
const coreFiles = ["data", "maps", "engine", "optimizer", "presets", "rewards"].map((name) => name + ".mjs").sort();
const assetFiles = ["fonts/DSEG7Classic-Bold.woff2", "warfarin-icon.webp", "warfarin-icon.png", "seaborn.png"];
const assetFolders = ["covenants", "battlefields", "equipment", "strategies"];
const hash = async (path) => createHash("sha256").update(await readFile(path)).digest("hex");

async function uiAssetPaths(source) {
  const paths = [...assetFiles];
  for (const folder of assetFolders) {
    const entries = await readdir(join(source, "assets", folder), { withFileTypes: true });
    const webps = entries.filter((entry) => entry.isFile() && entry.name.endsWith(".webp"));
    if (!webps.length) throw new Error(`No WebP assets found in ${folder}`);
    paths.push(...webps.map((entry) => `${folder}/${entry.name}`));
  }
  return paths.sort();
}

async function copy(source, destination) {
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(source, destination);
}

async function main() {
  const { values: args } = parseArgs({ options: { check: { type: "boolean" }, source: { type: "string" } } });
  const source = args.source === undefined ? resolve(root, "../ArkWei") : resolve(args.source);
  const web = resolve(source, "../ArkWei-Public");
  const uiAssets = join(root, "src", "ui", "assets");
  if (args.check) {
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const expected = [...coreFiles, "manifest.sha256.json"].sort();
    const files = await readdir(vendor, { withFileTypes: true });
    if (files.some((file) => !file.isFile()) || JSON.stringify(files.map((file) => file.name).sort()) !== JSON.stringify(expected)) {
      throw new Error("The vendor directory does not match the expected core file list");
    }
    if (manifest.version !== 1 || JSON.stringify(Object.keys(manifest.files ?? {}).sort()) !== JSON.stringify(coreFiles)) {
      throw new Error("Invalid core manifest");
    }
    for (const name of coreFiles) {
      const actual = await hash(join(vendor, name));
      if (actual !== manifest.files[name]) throw new Error(`Vendor checksum mismatch: ${name}`);
      const uiActual = await hash(join(uiVendor, name));
      if (uiActual !== manifest.files[name]) throw new Error(`UI vendor checksum mismatch: ${name}`);
      if (args.source !== undefined && actual !== await hash(join(source, "src", name))) {
        throw new Error(`Source drift: src/${name}`);
      }
    }
    if (args.source !== undefined) {
      for (const name of await uiAssetPaths(source)) {
        if (await hash(join(uiAssets, name)) !== await hash(join(source, "assets", name))) {
          throw new Error(`Source drift: assets/${name}`);
        }
      }
    }
    console.log(`Verified ${coreFiles.length} vendored ArkWei modules`);
    return;
  }

  const paths = await uiAssetPaths(source);
  const jobs = [
    ...coreFiles.map((name) => [join(source, "src", name), join(vendor, name)]),
    ...coreFiles.map((name) => [join(source, "src", name), join(uiVendor, name)]),
    ...paths.map((name) => [join(source, "assets", name), join(uiAssets, name)]),
  ];
  // Read every input before replacing any outputs to catch missing or unreadable source files.
  await Promise.all(jobs.map(([input]) => hash(input)));
  await Promise.all(jobs.map(([input, output]) => copy(input, output)));
  const files = Object.fromEntries(await Promise.all(coreFiles.map(async (name) => [name, await hash(join(vendor, name))])));
  await writeFile(manifestPath, JSON.stringify({ version: 1, files }, null, 2) + "\n");
  console.log(`Synced ${coreFiles.length} ArkWei modules and ${paths.length} UI assets`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
