import { DB_BONDS_EXTRA } from "./dbData.mjs";

export function excludedByBonds(affiliations, banned) {
  if (!banned.size) return false;
  const core = affiliations.filter(id => DB_BONDS_EXTRA[id]?.category === "core");
  const required = core.length ? core : affiliations;
  return required.length > 0 && required.every(id => banned.has(id));
}
