import { describe, expect, it } from 'vitest';
import { parseAttackInput } from './input';

describe('public MCP inputs', () => {
  it('maps every public filter to the rules contract', () => {
    expect(
      parseAttackInput({
        area: 'Manhattan',
        filters: {
          sampled_within_days: 30,
          sampled_sort: 'latest_first',
          sampled_not_closed: true,
          not_carrying_pcc: true,
          include_difficult: true,
        },
      }).filters,
    ).toEqual({
      sampledWithinDays: 30,
      sampledSort: 'latest_first',
      sampledNotClosed: true,
      notCarryingPcc: true,
      includeDifficult: true,
    });
  });
  it('rejects negative, unbounded and malformed windows', () => {
    for (const input of [{ limit: -1 }, { limit: 1000 }, { offset: -2 }, { filters: { include_difficult: 'yes' } }])
      expect(() => parseAttackInput({ area: 'NY', ...input })).toThrow();
  });
});
