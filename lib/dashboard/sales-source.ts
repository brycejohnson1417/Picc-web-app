import type { SerializedNabisOrder } from './nabis-types';

export type OrderDisposition = 'delivered' | 'open' | 'held' | 'excluded';
export type SalesProvider = 'Nabis' | 'EMCANN Distru';

const delivered = new Set(['DELIVERED', 'DELIVERED_WITH_EDITS', 'COMPLETED']);
const open = new Set(['PROCESSING', 'READY_TO_SHIP', 'DELIVERING', 'SCHEDULED', 'IN_TRANSIT']);
const held = new Set(['PENDING', 'UNSCHEDULED']);
const holdOwner = /\b(?:do\s+not\s+pack|mock\s+order|reservation|payment\s+required)\b/i;

export function normalizeSalesStatus(status: string | null | undefined) {
  return (status ?? '').trim().toUpperCase().replace(/[ -]+/g, '_');
}

export function classifyDashboardOrder(input: {
  status: string | null | undefined;
  total: number;
  owner?: string | null;
  recordOnly?: boolean;
  isInternalTransfer?: boolean;
  hasCustomer?: boolean;
}): OrderDisposition {
  const status = normalizeSalesStatus(input.status);
  // Both current master sheets define a commercial order as a total above $1.
  if (!Number.isFinite(input.total) || input.total <= 1 || input.recordOnly || input.isInternalTransfer || input.hasCustomer === false) {
    return 'excluded';
  }
  // Do not discard an actually delivered historic order because a hold owner was not cleared.
  if (delivered.has(status)) return 'delivered';
  if (held.has(status)) return 'held';
  if (open.has(status)) return holdOwner.test(input.owner ?? '') ? 'held' : 'open';
  return 'excluded';
}

export interface DistruReportOrder {
  salesOrderId: string;
  orderNumber: string;
  orderDate: string;
  deliveryDate: string | null;
  status: string;
  recordOnly: boolean;
  customer: string | null;
  customerId: string | null;
  total: string;
  owner: string | null;
}

function datePart(value: string | null) {
  const key = value?.slice(0, 10);
  return key && /^\d{4}-\d{2}-\d{2}$/.test(key) && Number.isFinite(Date.parse(key)) ? key : null;
}

// ORDER report total is already net of returns. Never subtract the returns
// field again or mix line-item records into the header-grain totals.
export function normalizeDistruDashboardOrders(rows: DistruReportOrder[], formatRep: (owner: string | null) => string): SerializedNabisOrder[] {
  const seen = new Set<string>();
  const normalized: SerializedNabisOrder[] = [];
  for (const row of rows) {
    if (!row.salesOrderId || seen.has(row.salesOrderId)) throw new Error('Distru report contains duplicate or missing order IDs');
    seen.add(row.salesOrderId);
    const createdDate = datePart(row.orderDate);
    const total = Number(row.total);
    if (!createdDate || !row.total.trim() || !Number.isFinite(total)) throw new Error('Distru report contains an invalid order date or total');
    const disposition = classifyDashboardOrder({ status: row.status, total, owner: row.owner, recordOnly: row.recordOnly, hasCustomer: Boolean(row.customerId) });
    if (disposition === 'excluded') continue;
    normalized.push({
      id: 'distru:' + row.salesOrderId,
      orderNumber: row.orderNumber,
      createdDate,
      deliveredDate: disposition === 'delivered' ? datePart(row.deliveryDate) : null,
      status: normalizeSalesStatus(row.status),
      customerName: row.customer ?? 'Unknown retailer',
      total,
      salesRep: disposition === 'held' && holdOwner.test(row.owner ?? '') ? 'Unassigned' : formatRep(row.owner),
      monthKey: createdDate.slice(0, 7),
      isCanceled: false,
      licensedLocationId: null,
      matchedAccountId: null,
      matchedAccountName: null,
      source: 'EMCANN Distru',
      disposition,
      providerCustomerId: row.customerId,
    });
  }
  return normalized;
}

export function summarizeSalesProvider(orders: SerializedNabisOrder[], start: string, end: string) {
  const inRange = orders.filter(order => order.createdDate >= start && order.createdDate <= end);
  const total = (key: OrderDisposition) => {
    const rows = inRange.filter(order => order.disposition === key);
    return { orders: rows.length, total: Number(rows.reduce((sum, order) => sum + order.total, 0).toFixed(2)) };
  };
  return { delivered: total('delivered'), open: total('open'), held: total('held') };
}

export function distruCompanyKey(value: string | null | undefined) {
  const id = (value ?? '').trim().toLowerCase();
  // The MCP API's com_ decimal ID and the CRM's zero-prefixed UUID
  // represent the same company ID (verified against both source ledgers).
  if (/^com_\d+$/.test(id)) return 'distru:' + BigInt(id.slice(4)).toString(16).padStart(12, '0');
  const match = /^00000000-0000-0000-0000-([0-9a-f]{12})$/.exec(id);
  return match ? 'distru:' + match[1] : '';
}

const newYorkDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
const newYorkOffsetFormatter = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'longOffset' });

export function newYorkOrderDate(value: Date) {
  const parts = newYorkDateFormatter.formatToParts(value);
  const part = (type: string) => parts.find(entry => entry.type === type)?.value ?? '';
  return [part('year'), part('month'), part('day')].join('-');
}

export function newYorkDayStartUtc(date: string) {
  // At 05:00 UTC the NYC date is still midnight or 01:00; the offset
  // at this instant matches local midnight even on DST transition days.
  const offset = newYorkOffsetFormatter.formatToParts(new Date(date + 'T05:00:00Z')).find(entry => entry.type === 'timeZoneName')?.value;
  const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(offset ?? '');
  if (!match) throw new Error('Unable to determine New York business-day offset');
  const minutes = (Number(match[2]) * 60 + Number(match[3])) * (match[1] === '-' ? -1 : 1);
  return new Date(Date.parse(date + 'T00:00:00Z') - minutes * 60 * 1000);
}
