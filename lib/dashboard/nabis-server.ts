import 'server-only';

import { prisma } from '@/lib/db/prisma';
import {
  buildCacheCoverage,
  markNabisCacheUnverified,
  formatNabisSalesRep,
  summarizeNabisDashboardAnalytics,
  type AnalyticsOrder,
  type AnalyticsTerritoryStore,
} from '@/lib/dashboard/nabis-analytics';
import { getNabisSyncFreshness } from '@/lib/server/nabis-sync';
import { readNotionCacheSnapshot } from '@/lib/server/notion-cache-store';
import { excludedInternalTransferRetailers } from '@/lib/nabis/internal-transfers';
import type { NabisDashboardMetadata, NabisDashboardResponse, SerializedNabisOrder } from '@/lib/dashboard/nabis-types';
import type { TerritoryStorePin } from '@/lib/territory/types';
import { TERRITORY_SNAPSHOT_KEY } from '@/lib/territory/cache-keys';
import { readDistruDashboardOrderReport } from '@/lib/order-samples/distru';
import { classifyDashboardOrder, normalizeDistruDashboardOrders, summarizeSalesProvider, newYorkOrderDate, newYorkDayStartUtc } from '@/lib/dashboard/sales-source';

const CANCELED_STATUSES = new Set(['CANCELED', 'CANCELLED', 'VOID', 'VOIDED', 'REJECTED', 'REFUNDED']);

export function isIsoDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function ensureDateRange(query: { start?: string | null; end?: string | null }) {
  const start = String(query.start || '');
  const end = String(query.end || '');

  if (!isIsoDate(start) || !isIsoDate(end) || start > end) {
    const error = new Error('Use valid start/end dates in YYYY-MM-DD format.');
    (error as Error & { statusCode?: number }).statusCode = 400;
    throw error;
  }

  return { start, end };
}

function startOfDayUtc(value: string) {
  return newYorkDayStartUtc(value);
}

function endOfDayUtc(value: string) {
  const next = new Date(`${value}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return new Date(newYorkDayStartUtc(next.toISOString().slice(0, 10)).getTime() - 1);
}

function toDateKey(value: Date) {
  return value.toISOString().slice(0, 10);
}

function secondsSince(timestamp: string | null) {
  if (!timestamp) return null;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
}

function staleWarning(syncLagSeconds: number | null) {
  if (syncLagSeconds == null) {
    return 'No completed Nabis cache job is recorded.';
  }
  if (syncLagSeconds > 60 * 60) {
    return 'The last Nabis cache job completed more than 1 hour ago; provider freshness is unverified.';
  }
  if (syncLagSeconds > 15 * 60) {
    return 'The last Nabis cache job is behind the target 5-minute cadence; provider freshness is unverified.';
  }
  return null;
}

function isCanceledStatus(status: string | null | undefined) {
  return CANCELED_STATUSES.has(String(status || '').toUpperCase());
}

function serializeOrder(row: {
  id: string;
  externalOrderId: string;
  orderNumber: string | null;
  licensedLocationId: string | null;
  licensedLocationName: string | null;
  orderCreatedDate: Date | null;
  deliveryDate: Date | null;
  status: string | null;
  isInternalTransfer: boolean;
  orderTotal: unknown;
  salesRep: string | null;
  account: { id: string; name: string } | null;
}): SerializedNabisOrder {
  const total = row.orderTotal ? Number(row.orderTotal) : 0;
  const disposition = classifyDashboardOrder({ status: row.status, total, owner: row.salesRep, isInternalTransfer: row.isInternalTransfer });
  return {
    id: row.id,
    source: 'Nabis',
    disposition,
    deliveredDate: disposition === 'delivered' && row.deliveryDate ? toDateKey(row.deliveryDate) : null,
    orderNumber: row.orderNumber ?? row.externalOrderId,
    createdDate: newYorkOrderDate(row.orderCreatedDate ?? new Date()),
    status: row.status ?? 'UNKNOWN',
    customerName: row.licensedLocationName ?? 'Unknown Retailer',
    total,
    salesRep: formatNabisSalesRep(row.salesRep),
    monthKey: newYorkOrderDate(row.orderCreatedDate ?? new Date()).slice(0, 7),
    isCanceled: isCanceledStatus(row.status),
    licensedLocationId: row.licensedLocationId ?? null,
    matchedAccountId: row.account?.id ?? null,
    matchedAccountName: row.account?.name ?? null,
  };
}

function toAnalyticsOrder(order: SerializedNabisOrder, input?: { isInternalTransfer?: boolean }): AnalyticsOrder {
  return {
    id: order.id,
    source: order.source,
    providerCustomerId: order.providerCustomerId,
    orderNumber: order.orderNumber,
    createdDate: order.createdDate,
    status: order.status,
    customerName: order.customerName,
    total: order.total,
    salesRep: order.salesRep,
    licensedLocationId: order.licensedLocationId,
    matchedAccountId: order.matchedAccountId,
    matchedAccountName: order.matchedAccountName,
    isInternalTransfer: input?.isInternalTransfer ?? false,
  };
}

function normalizeCachedTerritoryStores(payload: unknown): TerritoryStorePin[] {
  if (!Array.isArray(payload)) {
    return [];
  }

  return payload.filter((row): row is TerritoryStorePin => {
    return Boolean(row && typeof row === 'object' && typeof (row as { id?: unknown }).id === 'string' && typeof (row as { name?: unknown }).name === 'string');
  });
}

function toAnalyticsTerritoryStore(store: TerritoryStorePin): AnalyticsTerritoryStore {
  return {
    id: store.id,
    name: store.name,
    statusKey: store.statusKey,
    repNames: Array.isArray(store.repNames) ? store.repNames : [],
    licenseNumber: store.licenseNumber ?? null,
    licensedLocationId: store.licensedLocationId ?? null,
    nabisRetailerId: store.nabisRetailerId ?? null,
    distruCompanyId: store.distruCompanyId ?? null,
    isPreferredPartner: store.isPreferredPartner ?? false,
    lastSampleOrderDate: store.lastSampleOrderDate ?? null,
    lastSampleDeliveryDate: store.lastSampleDeliveryDate ?? null,
  };
}

async function loadCachedTerritoryStores() {
  const snapshot = await readNotionCacheSnapshot<TerritoryStorePin[]>(TERRITORY_SNAPSHOT_KEY);
  const stores = normalizeCachedTerritoryStores(snapshot?.payload);

  return {
    stores: stores.map(toAnalyticsTerritoryStore),
    syncedAt: snapshot?.syncedAt ?? null,
    recordsRead: snapshot?.recordsRead ?? stores.length,
    available: stores.length > 0,
  };
}

async function loadDistruReport(
  input: { start: string; end: string; includeDistru?: boolean },
  readReport: typeof readDistruDashboardOrderReport,
) {
  if (!input.includeDistru) {
    return { rows: null, readAt: null, warning: 'EMCANN Distru is unavailable for this session.' };
  }
  try {
    const rows = await readReport(
      input.start < '2020-01-01' ? input.start : '2020-01-01', input.end,
    );
    return { rows: normalizeDistruDashboardOrders(rows, formatNabisSalesRep), readAt: new Date().toISOString(), warning: null };
  } catch {
    return {
      rows: null,
      readAt: null,
      warning: 'EMCANN Distru did not return a complete verified report. Totals below only include unverified cached Nabis; do not treat them as combined sales.',
    };
  }
}

export async function getDashboardPayload(input: {
  orgId: string;
  start: string;
  end: string;
  forceRefresh?: boolean;
  includeDistru?: boolean;
  actor?: { clerkUserId?: string | null; email?: string | null };
}, dependencies = { readDistruReport: readDistruDashboardOrderReport }) {
  const orderWhere = {
    orgId: input.orgId,
    orderCreatedDate: {
      lte: endOfDayUtc(input.end),
    },
    NOT: excludedInternalTransferRetailers.map((value) => ({
      licensedLocationName: {
        equals: value,
        mode: 'insensitive' as const,
      },
    })),
  };

  const distruReport = loadDistruReport(input, dependencies.readDistruReport);

  const rows = await prisma.nabisOrder.findMany({
    where: {
      ...orderWhere,
    },
    select: {
      id: true,
      externalOrderId: true,
      orderNumber: true,
      licensedLocationId: true,
      licensedLocationName: true,
      orderCreatedDate: true,
      deliveryDate: true,
      status: true,
      isInternalTransfer: true,
      orderTotal: true,
      salesRep: true,
      account: {
        select: {
          id: true,
          name: true,
        },
      },
    },
    orderBy: [{ orderCreatedDate: 'desc' }, { externalOrderId: 'desc' }],
  });

  const rangeRows = rows.filter((row) => {
    const dateKey = row.orderCreatedDate ? newYorkOrderDate(row.orderCreatedDate) : null;
    return Boolean(dateKey && dateKey >= input.start && dateKey <= input.end);
  });
  const canceledOrders = rangeRows.filter((row) => isCanceledStatus(row.status)).length;
  const internalTransferOrders = rangeRows.filter((row) => row.isInternalTransfer).length;

  const nabisOrders = rows.filter(row => row.orderCreatedDate != null).map(serializeOrder).filter(order => order.disposition !== 'excluded');
  const distru = await distruReport;
  const allSerializedOrders = [...nabisOrders, ...(distru.rows ?? [])];
  const orders = allSerializedOrders.filter(order => order.createdDate >= input.start && order.createdDate <= input.end);
  const deliveredOrders = orders.filter(order => order.disposition === 'delivered');
  const nabisStats = summarizeSalesProvider(nabisOrders, input.start, input.end);
  const distruStats = distru.rows ? summarizeSalesProvider(distru.rows, input.start, input.end) : null;

  const [freshness, territorySnapshot, coverageAggregate, cachedOrderCount, cachedLineItemCount, rangeLineItems] = await Promise.all([
    getNabisSyncFreshness(input.orgId),
    loadCachedTerritoryStores(),
    prisma.nabisOrder.aggregate({
      where: {
        orgId: input.orgId,
      },
      _min: {
        orderCreatedDate: true,
      },
      _max: {
        orderCreatedDate: true,
      },
    }),
    prisma.nabisOrder.count({
      where: {
        orgId: input.orgId,
      },
    }),
    prisma.nabisOrderLine.count({
      where: {
        orgId: input.orgId,
      },
    }),
    prisma.nabisOrderLine.count({
      where: {
        orgId: input.orgId,
        nabisOrder: {
          orderCreatedDate: {
            gte: startOfDayUtc(input.start),
            lte: endOfDayUtc(input.end),
          },
        },
      },
    }),
  ]);

  const syncLag = secondsSince(freshness.lastOrderSyncAt);
  const activeSync = freshness.activeSync;
  const cacheCoverage = markNabisCacheUnverified(buildCacheCoverage({
    requestedRange: { start: input.start, end: input.end },
    earliestOrderCreatedAt: coverageAggregate._min.orderCreatedDate ? newYorkOrderDate(coverageAggregate._min.orderCreatedDate) : null,
    latestOrderCreatedAt: coverageAggregate._max.orderCreatedDate ? newYorkOrderDate(coverageAggregate._max.orderCreatedDate) : null,
    cachedOrderCount,
    cachedLineItemCount,
  }));

  const analytics = summarizeNabisDashboardAnalytics({
    orders: allSerializedOrders.filter(order => order.disposition === 'delivered').map((order) => toAnalyticsOrder(order)),
    territoryStores: territorySnapshot.stores,
    range: { start: input.start, end: input.end },
  });

  return {
    orders,
    analytics,
    metadata: {
      fetchedAt: new Date().toISOString(),
      dataSource: distruStats ? 'local-postgres+distru' : 'local-postgres',
      providers: { nabis: nabisStats, distru: distruStats, distruReadAt: distru.readAt, distruWarning: distru.warning, basis: 'order-date' },
      range: {
        startCreatedAt: input.start,
        endCreatedAt: input.end,
      },
      uniqueOrders: deliveredOrders.length,
      canceledOrders,
      internalTransferOrders,
      lineItems: rangeLineItems,
      totalCount: orders.length,
      totalPages: 1,
      pagesScanned: 0,
      partialScan: !cacheCoverage.fullyCovered || !distruStats,
      cacheHit: false,
      lastOrderSyncAt: freshness.lastOrderSyncAt,
      lastRetailerSyncAt: freshness.lastRetailerSyncAt,
      lastReconciliationAt: freshness.lastReconciliationAt,
      syncLagSeconds: syncLag,
      staleWarning: activeSync ? null : staleWarning(syncLag),
      activeSync,
      cacheCoverage,
      territorySnapshot: {
        syncedAt: territorySnapshot.syncedAt,
        recordsRead: territorySnapshot.recordsRead,
        available: territorySnapshot.available,
      },
    } satisfies NabisDashboardMetadata,
  } satisfies NabisDashboardResponse;
}
