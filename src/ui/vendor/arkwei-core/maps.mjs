export const BATTLEFIELD_TERRAIN = {
  "-": { kind: "void" },
  r: { kind: "ground", label: "地面", deployable: true },
  b: { kind: "fence", label: "围栏", deployable: true },
  h: { kind: "high", label: "高台", deployable: true, elevated: true },
  P: { kind: "high", label: "高台", deployable: true, elevated: true },
  D: { kind: "obstacle", label: "阻隔工事" },
  f: { kind: "passage", label: "通道" },
  E: { kind: "goal", label: "蓝门" },
  S: { kind: "spawn", label: "红门" },
  v: { kind: "special", label: "排气格栅", mark: "▦", deployable: true },
  w: { kind: "special", label: "深水区", mark: "≈", deployable: true },
  x: { kind: "special", label: "活性源石", mark: "◇", deployable: true },
  a: { kind: "special", label: "气流路径", mark: "↓", deployable: true },
  m: { kind: "special", label: "沼泽地段", mark: "≋", deployable: true },
  g: { kind: "special", label: "隐匿模块", mark: "◌", deployable: true },
  c: { kind: "special", label: "炮击落点", mark: "⊕", deployable: true },
  u: { kind: "special", label: "优化模块", mark: "»", deployable: true },
  W: { kind: "device", label: "源石流发生装置", mark: "↻" },
  C: { kind: "device", label: "盐坨子炮", mark: "⊕" },
};

// 常规战场按 B 站阵容编辑器的显示顺序和俯视方向排列。格子自左向右、自上而下。
// https://www.bilibili.com/toy/weishu-lineup/index.html
export const BATTLEFIELD_MAPS = [
  ["01", "07", ["-DrrvrrfS", "-DrbbbbD-", "-brbvrrf-", "Errrr--rS"]],
  ["02", "08", ["-brrwrrfS", "-brrwbbD-", "-brbwbbD-", "ErrbrrrrS"]],
  ["03", "01", ["-brrrrrfS", "-brDbbrf-", "-brDDbrf-", "Err---rrS"]],
  ["04", "02", ["-rrrrrrfS", "-rbbrrrf-", "-rbbr--f-", "Errrr--rS"]],
  ["05", "03", ["---brrrfS", "---DrPPD-", "-PPrrbbD-", "ErrrrrrrS"]],
  ["06", "04", ["-DD---DfS", "-brrxrrf-", "-brrxrrf-", "Err---rrS"]],
  ["07", "05", ["--harr-fS", "--habr-f-", "--ha-r-f-", "Errr-rrrS"], "---W---W-"],
  ["07-boss", "05", ["--harrbfS", "--habrbf-", "--ha-rbf-", "Errr-rrrS"], "---W---W-"],
  ["08", "06", ["----hmrfS", "---hbmbD-", "--hbbmbD-", "ErrrrrrrS"]],
  ["09", "09", ["-rrrrrrfS", "-rbrgg-D-", "-r-rhg-D-", "Errr-grrS"]],
  ["10", "10", ["-hrrrrrfS", "-hrbrrr--", "-hrbrbrf-", "Errrcb-rS"], "----C----"],
  ["11", "11", ["-bbbrrrfS", "-rrrrbb--", "-rh-rrrf-", "Errrrb-fS"]],
  ["12", "12", ["-bbrru-fS", "-rrr-urf-", "-rrr-b---", "ErbrrurrS"]],
].map(([id, preview, tiles, devices = ""]) => makeBattlefield(id, preview, tiles, devices));

function makeBattlefield(id, preview, tiles, devices, mirrored = false) {
  const disabledCells = [];
  const highCells = [];
  tiles.forEach((row, y) => {
    [...row].forEach((tile, x) => {
      const terrain = BATTLEFIELD_TERRAIN[tile];
      if (!terrain.deployable) disabledCells.push(`${x},${y}`);
      if (terrain.elevated) highCells.push(`${x},${y}`);
    });
  });
  const name = "战场 " + id.replace("-boss", " Boss");
  return { id: mirrored ? id + "-mirror" : id, baseId: id, mirrored, name, preview, tiles, devices, cols: tiles[0].length, rows: tiles.length, disabledCells, highCells };
}

const reverseRow = row => [...row].reverse().join("");
const mirroredMaps = BATTLEFIELD_MAPS.map(map => makeBattlefield(
  map.id, map.preview, map.tiles.map(reverseRow), reverseRow(map.devices), true
));

export function getBattlefieldMap(id) {
  return BATTLEFIELD_MAPS.find((map) => map.id === id) || mirroredMaps.find(map => map.id === id);
}

export function mirrorBattlefield(state) {
  const map = getBattlefieldMap(state.mapId);
  if (!map) return;
  const next = getBattlefieldMap(map.mirrored ? map.baseId : map.id + "-mirror");
  state.mapId = next.id;
  state.disabledCells = [...next.disabledCells];
  if (state.highCells) state.highCells = [...next.highCells];
  for (const unit of state.units) {
    if (unit.zone !== "board" || !Number.isInteger(unit.x)) continue;
    unit.x = map.cols - 1 - unit.x;
    if (unit.facing === "left") unit.facing = "right";
    else if (unit.facing === "right") unit.facing = "left";
  }
  if (Number.isInteger(state.seaborn?.x)) state.seaborn.x = map.cols - 1 - state.seaborn.x;
}
