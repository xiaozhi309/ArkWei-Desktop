import test from "node:test";
import assert from "node:assert/strict";
import { renderBondBans, renderMatchInfo, renderOperatorSheet } from "../../src/ui/match-info.mjs";

test("unread bans do not claim zero confirmed bans", () => {
  const html = renderMatchInfo({});
  assert.match(html, /尚未识别本局禁用/);
  assert.doesNotMatch(html, /已确认 0 人/);
});

test("duplicate portraits count once and suggestions remain pending", () => {
  const html = renderMatchInfo({ match: {
    status: "partial",
    slots: [{ opId: "a" }, { opId: "a" }, { opId: "b", suggested: true }, {}]
  } });
  assert.match(html, /已确认 1 人 · 2 格待确认/);
  assert.match(html, /已禁用 · a<\/p>/);
  assert.match(html, /待确认 · b（推测）、？/);
});

test("bond bans render StrongholdAssistant OpTile cards sorted by tier with op-detail click action", () => {
  const html = renderBondBans({
    match: {
      status: "partial",
      slots: [
        { group: "skillfulShip", slot: 0, opId: "char_485_pallas" },
        { group: "skillfulShip", slot: 1, opId: null },
      ],
    },
  }, "skillfulShip");
  assert.match(html, /class="ban-section-head is-banned">已禁用<b>1<\/b>/);
  assert.match(html, /class="op-tile is-banned" data-tier="6" data-action="op-detail" data-value="char_485_pallas"/);
  assert.match(html, /class="op-tile-ban"/);
  assert.match(html, /class="op-tile-tier" aria-label="6阶">Ⅵ<\/span>/);
  assert.match(html, /class="op-tile is-pending"[^>]*data-action="edit-slot" data-value="1"/);
  const tiers = [...html.matchAll(/class="op-tile" data-tier="(\d+)"/g)].map(m => Number(m[1]));
  assert.ok(tiers.length > 0);
  assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b));
});

test("operator bottom detail sheet shows dossier, traits, stats, and match ban state", () => {
  const html = renderOperatorSheet("char_485_pallas", {
    match: { status: "partial", slots: [{ group: "skillfulShip", slot: 0, opId: "char_485_pallas" }] },
  });
  assert.match(html, /帕拉斯/);
  assert.match(html, /本局禁用/);
  assert.match(html, /卫戍特质/);
  assert.match(html, /数值面板/);
  assert.match(html, /data-action="edit-ban" data-value="char_485_pallas"/);
});

test("live ban inference uses database core priority and respects a complete roster", async () => {
  const { liveBanIds } = await import("../../src/ui/match-info.mjs");
  const { excludedByBonds } = await import("../../src/ui/sandbox/bond-filter.mjs");
  const match = { incompleteBonds: ["skillfulShip"], slots: [] };
  assert.equal(excludedByBonds(["skillfulShip","ursusShip"],new Set(match.incompleteBonds)),false);
  assert.equal(excludedByBonds(["skillfulShip","docShip"],new Set(match.incompleteBonds)),false);
  assert.deepEqual(liveBanIds(match),["char_193_frostl"]);
  assert.match(renderBondBans({match},"skillfulShip"),/按盟约筛除/);
  assert.deepEqual(liveBanIds({...match,status:"complete"}),[]);
});
