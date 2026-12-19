// packages/domain/src/modifiers/extraGroups.ts
//
// ADR-074 / ADR-076 — groupes proposables après l'envoi en cuisine, à la
// tablette comme à la caisse : choix multiples seulement, sans obligation ni
// défaut. Un choix unique (taille, cuisson) ne se change pas après l'envoi,
// c'est le flux manager. Le serveur refuse de toute façon le reste.
import type { ModifierGroup } from './types.js';

export function extraGroupsOf(groups: readonly ModifierGroup[]): ModifierGroup[] {
  return groups
    .filter((group) => group.group_type === 'multi_select')
    .map((group) => ({
      ...group,
      group_required: false,
      options: group.options.map((option) => ({ ...option, is_default: false })),
    }));
}
