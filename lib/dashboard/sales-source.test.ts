import { describe, expect, it } from 'vitest';
import {
  classifyDashboardOrder, distruCompanyKey, newYorkDayStartUtc, newYorkOrderDate,
  normalizeDistruDashboardOrders, summarizeSalesProvider, type DistruReportOrder,
} from './sales-source';

function row(overrides: Partial<DistruReportOrder> = {}): DistruReportOrder {
  return {
    salesOrderId: 'so_1', orderNumber: 'SO-1', orderDate: '2026-12-27 12:00:00.000000',
    deliveryDate: null, status: 'PROCESSING', recordOnly: false, customer: 'Store',
    customerId: 'com_1055272', total: '200.00', owner: 'Bryce Johnson', ...overrides,
  };
}

describe('combined dashboard sales definitions', () => {
  it('separates completed commercial sales, active undelivered orders, and held/draft orders', () => {
    const result = normalizeDistruDashboardOrders([
      row({ salesOrderId: 'so_1', status: 'DELIVERED', total: '150.00', deliveryDate: '2026-12-29 12:00:00' }),
      row({ salesOrderId: 'so_2', total: '200.00' }),
      row({ salesOrderId: 'so_3', total: '300.00', owner: 'PICC DO NOT PACK - MARKETPLACE' }),
      row({ salesOrderId: 'so_4', status: 'PENDING', total: '400.00' }),
      row({ salesOrderId: 'so_5', status: 'DELIVERED', total: '0.27' }),
      row({ salesOrderId: 'so_6', status: 'MERGED', total: '700.00' }),
      row({ salesOrderId: 'so_7', status: 'CANCELED', total: '850.00' }),
      row({ salesOrderId: 'so_8', status: 'DELIVERED', recordOnly: true, total: '950.00' }),
    ], name => name ?? 'Unassigned');
    expect(summarizeSalesProvider(result, '2026-12-01', '2026-12-31')).toEqual({
      delivered: { orders: 1, total: 150 }, open: { orders: 1, total: 200 }, held: { orders: 2, total: 700 },
    });
    expect(result[0]).toMatchObject({ source: 'EMCANN Distru', deliveredDate: '2026-12-29', total: 150 });
    expect(result[1].deliveredDate).toBeNull();
  });

  it('never counts internal transfers or invalid totals; preserves delivered-vs-paid distinction', () => {
    expect(classifyDashboardOrder({ status: 'DELIVERED_WITH_EDITS', total: 200 })).toBe('delivered');
    expect(classifyDashboardOrder({ status: 'Delivered', total: 200, isInternalTransfer: true })).toBe('excluded');
    expect(classifyDashboardOrder({ status: 'Delivered', total: NaN })).toBe('excluded');
    expect(classifyDashboardOrder({ status: 'Ready to ship', total: 200, owner: 'Do Not Pack Payment Required' })).toBe('held');
    expect(classifyDashboardOrder({ status: 'UNKNOWN', total: 200 })).toBe('excluded');
    expect(classifyDashboardOrder({ status: 'Delivered', total: 200, owner: 'PICC DO NOT PACK - RESERVATION' })).toBe('delivered');
  });

  it('rejects duplicate IDs and malformed amounts instead of silently presenting partial totals', () => {
    expect(() => normalizeDistruDashboardOrders([row(), row()], name => name ?? 'Unassigned')).toThrow(/duplicate/);
    expect(() => normalizeDistruDashboardOrders([row({ total: 'invalid' })], name => name ?? 'Unassigned')).toThrow(/invalid/);
  });

  it('normalizes the exact provider identity and NYC business-day boundaries', () => {
    expect(distruCompanyKey('com_1055272')).toBe(distruCompanyKey('00000000-0000-0000-0000-000000101a28'));
    expect(newYorkOrderDate(new Date('2026-12-01T02:17:31Z'))).toBe('2026-11-30');
    expect(newYorkDayStartUtc('2026-03-08').toISOString()).toBe('2026-03-08T05:00:00.000Z');
    expect(newYorkDayStartUtc('2026-03-09').toISOString()).toBe('2026-03-09T04:00:00.000Z');
    expect(newYorkDayStartUtc('2026-11-01').toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(newYorkDayStartUtc('2026-11-02').toISOString()).toBe('2026-11-02T05:00:00.000Z');
  });
});
