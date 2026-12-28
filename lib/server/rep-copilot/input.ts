import { z } from 'zod';
const attackSchema = z.object({
  area: z.string().max(200),
  limit: z.number().int().min(1).max(100).default(10),
  offset: z.number().int().min(0).max(10000).default(0),
  filters: z
    .object({
      sampled_within_days: z.number().int().min(0).max(3650).optional(),
      sampled_sort: z.enum(['earliest_first', 'latest_first']).optional(),
      sampled_not_closed: z.boolean().optional(),
      not_carrying_pcc: z.boolean().optional(),
      include_difficult: z.boolean().optional(),
    })
    .strict()
    .default({}),
});
export function parseAttackInput(input: unknown) {
  const p = attackSchema.parse(input);
  const f = p.filters;
  return {
    ...p,
    filters: {
      sampledWithinDays: f.sampled_within_days,
      sampledSort: f.sampled_sort,
      sampledNotClosed: f.sampled_not_closed,
      notCarryingPcc: f.not_carrying_pcc,
      includeDifficult: f.include_difficult,
    },
  };
}
