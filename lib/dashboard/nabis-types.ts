import type { CacheCoverage, NabisDashboardAnalytics } from '@/lib/dashboard/nabis-analytics';
import type { OrderDisposition, SalesProvider, summarizeSalesProvider } from '@/lib/dashboard/sales-source';

export interface NabisDashboardMetadata {
  fetchedAt: string;
  dataSource: 'local-postgres' | 'local-postgres+distru';
  providers?: {
    nabis: ReturnType<typeof summarizeSalesProvider>;
    distru: ReturnType<typeof summarizeSalesProvider> | null;
    distruReadAt: string | null;
    distruWarning: string | null;
    /** Source order totals, selected by order creation date; not cash receipts. */
    basis: 'order-date';
  };
  activeSync?: {
    module: string | null;
    refreshedAt: string | null;
    expiresAt: string | null;
  } | null;
  manualRefresh?: {
    status: 'background-started';
    startedAt: string;
  } | null;
  range: {
    startCreatedAt: string;
    endCreatedAt: string;
  };
  uniqueOrders: number;
  canceledOrders: number;
  internalTransferOrders: number;
  lineItems: number;
  totalCount: number;
  totalPages: number;
  pagesScanned: number;
  partialScan: boolean;
  cacheHit: boolean;
  lastOrderSyncAt: string | null;
  lastRetailerSyncAt: string | null;
  lastReconciliationAt: string | null;
  syncLagSeconds: number | null;
  staleWarning: string | null;
  cacheCoverage: CacheCoverage;
  territorySnapshot: {
    syncedAt: string | null;
    recordsRead: number;
    available: boolean;
  };
}

export interface SerializedNabisOrder {
  id: string;
  source?: SalesProvider;
  disposition?: OrderDisposition;
  deliveredDate?: string | null;
  providerCustomerId?: string | null;
  orderNumber: string;
  createdDate: string;
  status: string;
  customerName: string;
  total: number;
  salesRep: string;
  monthKey: string;
  isCanceled: boolean;
  licensedLocationId: string | null;
  matchedAccountId: string | null;
  matchedAccountName: string | null;
}

export interface ProcessedNabisOrder extends Omit<SerializedNabisOrder, 'createdDate'> {
  createdDate: Date;
}

export interface NabisDashboardResponse {
  orders: SerializedNabisOrder[];
  metadata: NabisDashboardMetadata;
  analytics: NabisDashboardAnalytics;
}

export interface DashboardDateRange {
  start: string;
  end: string;
}

export interface RepStat {
  name: string;
  revenue: number;
  orderCount: number;
}
