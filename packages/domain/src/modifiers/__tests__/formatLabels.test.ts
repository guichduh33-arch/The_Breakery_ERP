import { describe, expect, it } from 'vitest';
import { countModifierOption, formatModifierLabels, groupModifierOptions } from '../formatLabels.js';
import type { SelectedModifiers } from '../types.js';

function sel(group: string, label: string, price = 5000): SelectedModifiers[number] {
  return { group_name: group, option_label: label, price_adjustment: price };
}

describe('formatModifierLabels', () => {
  it('renvoie une liste vide pour une sélection vide', () => {
    expect(formatModifierLabels([])).toEqual([]);
  });

  it('garde les options distinctes dans leur ordre', () => {
    expect(formatModifierLabels([sel('Extra', 'Fromage'), sel('Extra', 'Bacon')])).toEqual([
      'Fromage',
      'Bacon',
    ]);
  });

  it('regroupe une option répétée en « N× Libellé »', () => {
    const mods = [sel('Extra', 'Fromage'), sel('Extra', 'Bacon'), sel('Extra', 'Fromage')];
    expect(formatModifierLabels(mods)).toEqual(['2× Fromage', 'Bacon']);
  });

  it('ne fusionne pas deux groupes qui partagent un libellé', () => {
    const mods = [sel('Extra', 'Fromage'), sel('Sauce', 'Fromage')];
    expect(formatModifierLabels(mods)).toEqual(['Fromage', 'Fromage']);
  });
});

describe('countModifierOption', () => {
  it('compte les occurrences d’une option dans son groupe', () => {
    const mods = [sel('Extra', 'Fromage'), sel('Extra', 'Fromage'), sel('Sauce', 'Fromage')];
    expect(countModifierOption(mods, 'Extra', 'Fromage')).toBe(2);
    expect(countModifierOption(mods, 'Sauce', 'Fromage')).toBe(1);
    expect(countModifierOption(mods, 'Extra', 'Bacon')).toBe(0);
  });
});

describe('groupModifierOptions', () => {
  it('garde le groupe et compte les répétitions', () => {
    const mods = [sel('Extra', 'Fromage'), sel('Extra', 'Fromage'), sel('Sauce', 'Mayo')];
    expect(groupModifierOptions(mods)).toEqual([
      { group_name: 'Extra', option_label: 'Fromage', count: 2 },
      { group_name: 'Sauce', option_label: 'Mayo', count: 1 },
    ]);
  });
});
