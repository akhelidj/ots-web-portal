import { groupTemplates } from './group-templates';

const v = (templateKey: string, templateVersion: number) => ({
  templateKey,
  templateVersion,
});

describe('groupTemplates', () => {
  it('returns the highest version as latest and the rest newest first', () => {
    const groups = groupTemplates([v('A', 1), v('A', 3), v('A', 2)]);
    expect(groups).toHaveLength(1);
    expect(groups[0].latest).toEqual(v('A', 3));
    expect(groups[0].older).toEqual([v('A', 2), v('A', 1)]);
  });

  it('keeps one group per key, in order of first appearance', () => {
    const groups = groupTemplates([v('B', 1), v('A', 2), v('B', 2), v('A', 1)]);
    expect(
      groups.map((g) => [g.templateKey, g.latest.templateVersion]),
    ).toEqual([
      ['B', 2],
      ['A', 2],
    ]);
  });

  it('has no older versions for a key with one version, and no groups for none', () => {
    expect(groupTemplates([v('A', 1)])[0].older).toEqual([]);
    expect(groupTemplates([])).toEqual([]);
  });
});
