'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Calendar,
  ChevronDown,
  DollarSign,
  Download,
  Loader2,
  Printer,
  RefreshCcw,
  ShoppingBag,
  TrendingUp,
  Users,
  Wifi,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import type { NabisDashboardAnalytics } from '@/lib/dashboard/nabis-analytics';
import type { DashboardDateRange, NabisDashboardMetadata, NabisDashboardResponse, ProcessedNabisOrder } from '@/lib/dashboard/nabis-types';
import { deserializeOrders, formatCurrency, formatTimestamp, getDefaultDateRange, getPresetDateRange, isDateRangeValid, type DashboardRangePreset } from '@/lib/dashboard/nabis-client';
import { SalesTrendChart } from '@/components/dashboard/sales-trend-chart';

const REP_COLORS = ['#1d4ed8', '#2563eb', '#0f766e', '#0284c7', '#7c3aed', '#db2777', '#f97316', '#eab308', '#16a34a', '#475569'];
export function NabisSalesDashboard() {
  const [dateRange, setDateRange] = useState<DashboardDateRange>(() => getDefaultDateRange());
  const [rangePreset, setRangePreset] = useState<DashboardRangePreset>('current-month');
  const [orders, setOrders] = useState<ProcessedNabisOrder[]>([]);
  const [metadata, setMetadata] = useState<NabisDashboardMetadata | null>(null);
  const [analytics, setAnalytics] = useState<NabisDashboardAnalytics | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [showOpenOrders, setShowOpenOrders] = useState(false);
  const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);

  const loadDashboard = async (nextRange: DashboardDateRange, options?: { initial?: boolean; forceRefresh?: boolean }) => {
    const initial = options?.initial ?? false;
    if (initial) setIsLoading(true);
    else setIsRefreshing(true);

    try {
      const params = new URLSearchParams({
        start: nextRange.start,
        end: nextRange.end,
      });
      if (options?.forceRefresh) {
        params.set('refresh', '1');
      }

      const response = await fetch(`/api/dashboard?${params.toString()}`, { cache: 'no-store' });
      const payload = (await response.json()) as NabisDashboardResponse | { error?: string };

      if (!response.ok || !('orders' in payload)) {
        const message = 'error' in payload ? payload.error : undefined;
        throw new Error(message || 'Failed to load dashboard data.');
      }

      setOrders(deserializeOrders(payload.orders));
      setMetadata(payload.metadata);
      setAnalytics(payload.analytics);
      setError(null);
    } catch (caughtError) {
      const message = caughtError instanceof Error ? caughtError.message : 'Failed to load dashboard data.';
      setError(message);
    } finally {
      if (initial) {
        setIsLoading(false);
      } else {
        setIsRefreshing(false);
      }
    }
  };

  useEffect(() => {
    void loadDashboard(getDefaultDateRange(), { initial: true });
  }, []);

  const monthlyTrend = useMemo(() => analytics?.monthlyTrend ?? [], [analytics]);
  const availableMonths = useMemo(() => monthlyTrend.map((month) => month.monthKey), [monthlyTrend]);

  useEffect(() => {
    const latestMonth = availableMonths[availableMonths.length - 1] || '';
    if (!latestMonth) {
      setSelectedMonth('');
      return;
    }

    if (!selectedMonth || !availableMonths.includes(selectedMonth)) {
      setSelectedMonth(latestMonth);
    }
  }, [availableMonths, selectedMonth]);

  const monthlyData = useMemo(() => orders.filter((order) => order.monthKey === selectedMonth && (!order.disposition || order.disposition === 'delivered')), [orders, selectedMonth]);

  const tableData = useMemo(() => {
    const base = orders.filter(order => !order.isCanceled && (showOpenOrders || !order.disposition || order.disposition === 'delivered'));
    return [...base].sort((left, right) => {
      if (left.createdDate.getTime() === right.createdDate.getTime()) {
        return right.orderNumber.localeCompare(left.orderNumber);
      }
      return right.createdDate.getTime() - left.createdDate.getTime();
    });
  }, [orders, showOpenOrders]);

  const stats = analytics ?? {
    totalRevenue: 0,
    totalOrders: 0,
    activeSalesReps: 0,
    monthlyTrend: [],
    repStats: [],
    repMonthlyMetrics: [],
    dataNotes: [],
  };

  const reportRange = metadata ? { start: metadata.range.startCreatedAt, end: metadata.range.endCreatedAt } : dateRange;
  const selectedRangeLabel = `${reportRange.start} to ${reportRange.end}`;
  const rangeIsValid = isDateRangeValid(dateRange);
  const actionLocked = isRefreshing || isGeneratingPDF;

  const handlePresetChange = (preset: DashboardRangePreset) => {
    setRangePreset(preset);
    if (preset === 'custom') {
      return;
    }
    const nextRange = getPresetDateRange(preset);
    setDateRange(nextRange);
    void loadDashboard(nextRange);
  };

  const handleExportCSV = () => {
    if (tableData.length === 0) {
      return;
    }

    const headers = ['Report Coverage', 'Source', 'Source Verification', 'Amount Basis', 'Order ID', 'Order Number', 'Order Date (NY)', 'Delivery Date', 'Customer', 'Licensed Location ID', 'Matched Account', 'Sales Rep', 'Status', 'Disposition', 'Order Total'];
    const rows = tableData.map((order) => [
      'Partial / Nabis source unverified',
      order.source ?? 'Nabis',
      order.source === 'EMCANN Distru' ? 'Complete report read' : 'Cached / provider unverified',
      order.source === 'EMCANN Distru' ? 'Report net of recorded returns' : 'Cached order total less available credits and discounts',
      order.id,
      order.orderNumber,
      order.createdDate.toLocaleDateString(),
      order.deliveredDate ?? '',
      `"${order.customerName.replace(/"/g, '""')}"`,
      order.licensedLocationId ?? '',
      `"${(order.matchedAccountName ?? '').replace(/"/g, '""')}"`,
      `"${order.salesRep.replace(/"/g, '""')}"`,
      order.status,
      order.disposition ?? 'legacy',
      order.total.toFixed(2),
    ]);

    const blob = new Blob([[headers.join(','), ...rows.map((row) => row.join(','))].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${metadata?.providers?.distru ? 'distru_plus_cached_nabis_partial' : 'cached_nabis_only_partial'}_orders_${reportRange.start}_to_${reportRange.end}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadPDF = async () => {
    if (!selectedMonth || isGeneratingPDF) {
      return;
    }

    setIsGeneratingPDF(true);
    try {
      const { downloadDashboardPdf } = await import('./nabis-dashboard-pdf');
      await downloadDashboardPdf({ tableData, dateRange: reportRange, selectedRangeLabel, sourceLabel: metadata?.providers?.distru ? 'Partial: cached/unverified Nabis + EMCANN Distru report' : 'Partial: cached/unverified Nabis only (Distru unavailable)' });
    } catch (caughtError) {
      console.error('PDF generation failed', caughtError);
      toast.error('Failed to generate the PDF report.');
    } finally {
      setIsGeneratingPDF(false);
    }
  };

  const handleTrendClick = (data: { activePayload?: Array<{ payload?: { monthKey?: string } }> }) => {
    const clickedMonthKey = data?.activePayload?.[0]?.payload?.monthKey;
    if (clickedMonthKey) {
      setSelectedMonth(clickedMonthKey);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="inline-flex items-center gap-3 rounded-full border border-[#d9dce2] bg-white px-5 py-3 text-sm font-medium text-[#39414d] shadow-sm">
          <Loader2 className="h-4 w-4 animate-spin text-[#1d5eea]" />
          Loading sales from Nabis and EMCANN Distru...
        </div>
      </div>
    );
  }

  if (!metadata && error) {
    return (
      <div className="mx-auto max-w-2xl rounded-[28px] border border-red-100 bg-white p-8 shadow-sm">
        <div className="mb-4 inline-flex rounded-full bg-red-50 p-3">
          <AlertCircle className="h-6 w-6 text-red-600" />
        </div>
        <h1 className="text-2xl font-semibold text-[#18212d]">Unable to reach the live dashboard</h1>
        <p className="mt-3 text-sm leading-6 text-[#5f6773]">{error}</p>
        <button
          type="button"
          onClick={() => void loadDashboard(dateRange, { initial: true, forceRefresh: true })}
          className="mt-6 inline-flex items-center rounded-xl bg-[#1d5eea] px-4 py-2.5 text-sm font-semibold text-white shadow-sm"
        >
          <RefreshCcw className="mr-2 h-4 w-4" />
          Retry Sync
        </button>
      </div>
    );
  }

  return (
    <div className={`space-y-6 pb-8 ${isGeneratingPDF ? 'pointer-events-none' : ''}`}>
      <section className="overflow-hidden rounded-[28px] border border-[#d9dce2] bg-white shadow-sm">
        <div className="border-b border-[#e3e7ee] bg-[linear-gradient(135deg,#edf4ff_0%,#ffffff_55%,#f5f8ff_100%)] px-4 py-5 sm:px-6">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <div className="rounded-2xl bg-[#1d5eea] p-3 shadow-sm">
                  <TrendingUp className="h-5 w-5 text-white" />
                </div>
                <div>
                  <h1 className="text-xl font-semibold text-[#18212d]">Sales Dashboard</h1>
                  <details className="group mt-1 text-sm text-[#5f6773]">
                    <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-2 rounded-lg px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#276fd3] [&::-webkit-details-marker]:hidden">
                      <Wifi className="h-3.5 w-3.5 text-amber-700" />
                      <span>{metadata?.lastOrderSyncAt ? `Nabis cache job: ${formatTimestamp(metadata.lastOrderSyncAt)}` : 'Nabis cache job: Not recorded'}</span>
                      <ChevronDown className="h-3.5 w-3.5 transition-transform duration-200 group-open:rotate-180" />
                    </summary>
                    <div className="mt-1 flex flex-wrap gap-2 pl-1 text-xs">
                      <span className="rounded-full bg-amber-50 px-2.5 py-1 font-medium text-amber-700">Nabis cache · provider unverified</span>
                      {metadata?.providers?.distruReadAt ? <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">Distru report {formatTimestamp(metadata.providers.distruReadAt)}</span> : null}
                      {metadata?.lastRetailerSyncAt ? <span className="px-1 py-1">Retailers {formatTimestamp(metadata.lastRetailerSyncAt)}</span> : null}
                    </div>
                  </details>
                </div>
              </div>
            </div>

            <div className={`flex flex-col gap-3 xl:items-end ${isGeneratingPDF ? 'opacity-0' : ''}`}>
              <div className="grid w-full grid-cols-2 gap-2 rounded-2xl border border-[#d3d9e2] bg-white p-1 shadow-sm sm:grid-cols-4 xl:w-auto">
                {[
                  ['current-month', 'Current Month'],
                  ['ytd', 'YTD'],
                  ['trailing-12', 'Trailing 12'],
                  ['custom', 'Custom'],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => handlePresetChange(value as DashboardRangePreset)}
                    disabled={actionLocked}
                    className={`h-9 rounded-xl px-3 text-sm font-semibold transition ${
                      rangePreset === value ? 'bg-[#18212d] text-white shadow-sm' : 'text-[#536070] hover:bg-[#f2f5f9]'
                    } disabled:cursor-not-allowed disabled:opacity-60`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[180px_minmax(190px,1fr)_minmax(190px,1fr)_auto_auto]">
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                    <Calendar className="h-4 w-4 text-[#8a919c]" />
                  </div>
                  <select
                    value={selectedMonth}
                    onChange={(event) => setSelectedMonth(event.target.value)}
                    className="block h-11 w-full rounded-xl border border-[#d3d9e2] bg-white py-2 pl-10 pr-3 text-sm text-[#243040] shadow-sm outline-none focus:border-[#1d5eea]"
                  >
                    {availableMonths.map((month) => (
                      <option key={month} value={month}>
                        {new Date(`${month}-15T12:00:00`).toLocaleDateString('en-US', { year: 'numeric', month: 'long' })}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center gap-2 rounded-xl border border-[#d3d9e2] bg-white px-3 py-2 shadow-sm">
                  <span className="text-xs font-medium uppercase tracking-wide text-[#8a919c]">Start</span>
                  <input
                    type="date"
                    value={dateRange.start}
                    onChange={(event) => {
                      setRangePreset('custom');
                      setDateRange((current) => ({ ...current, start: event.target.value }));
                    }}
                    className="min-w-[7.75rem] flex-1 border-0 bg-transparent p-0 text-sm text-[#243040] outline-none"
                  />
                </label>

                <label className="flex items-center gap-2 rounded-xl border border-[#d3d9e2] bg-white px-3 py-2 shadow-sm">
                  <span className="text-xs font-medium uppercase tracking-wide text-[#8a919c]">End</span>
                  <input
                    type="date"
                    value={dateRange.end}
                    onChange={(event) => {
                      setRangePreset('custom');
                      setDateRange((current) => ({ ...current, end: event.target.value }));
                    }}
                    className="min-w-[7.75rem] flex-1 border-0 bg-transparent p-0 text-sm text-[#243040] outline-none"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => void loadDashboard(dateRange)}
                  disabled={!rangeIsValid || actionLocked}
                  className="inline-flex items-center justify-center rounded-xl bg-[#18212d] px-4 py-2.5 text-sm font-semibold text-white shadow-sm disabled:cursor-not-allowed disabled:bg-[#c7ccd4]"
                >
                  {isRefreshing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Load Range
                </button>

                <button
                  type="button"
                  onClick={() => void loadDashboard(dateRange, { forceRefresh: true })}
                  disabled={actionLocked}
                  className="inline-flex items-center justify-center rounded-xl border border-[#d3d9e2] bg-white px-4 py-2.5 text-sm font-semibold text-[#243040] shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RefreshCcw className={`mr-2 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                  Start Sync
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleExportCSV}
                  disabled={tableData.length === 0 || actionLocked}
                  className="inline-flex items-center rounded-xl border border-[#d3d9e2] bg-white px-3 py-2 text-sm font-medium text-[#243040] shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Download className="mr-2 h-4 w-4" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPDF}
                  disabled={!selectedMonth || actionLocked}
                  className="inline-flex items-center rounded-xl border border-[#d3d9e2] bg-white px-3 py-2 text-sm font-medium text-[#243040] shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isGeneratingPDF ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
                  {isGeneratingPDF ? 'Generating...' : 'Download PDF'}
                </button>
              </div>
            </div>
          </div>

          {metadata ? (
            <div className="mt-4 grid grid-cols-1 gap-3 text-sm md:grid-cols-3">
              <InfoCard label="Selected Range" value={`${metadata.range.startCreatedAt} to ${metadata.range.endCreatedAt}`} />
              <InfoCard
                label="Delivered Orders Loaded"
                value={metadata.uniqueOrders.toLocaleString()}
                note={[
                  metadata.canceledOrders > 0 ? `${metadata.canceledOrders.toLocaleString()} canceled Nabis order${metadata.canceledOrders === 1 ? '' : 's'} excluded` : null,
                  metadata.internalTransferOrders > 0
                    ? `${metadata.internalTransferOrders.toLocaleString()} internal transfer${metadata.internalTransferOrders === 1 ? '' : 's'} excluded`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
              {metadata.cacheCoverage ? (
                <InfoCard
                  label="Nabis Cache Coverage"
                  value="Cached · source unverified"
                  note={`${metadata.cacheCoverage.cachedOrderCount.toLocaleString()} cached orders · ${metadata.cacheCoverage.cachedLineItemCount.toLocaleString()} cached lines`}
                />
              ) : (
                <InfoCard label="Cache Coverage" value="Refreshing metadata" note="Reload the dashboard to update local cache details." />
              )}
            </div>
          ) : null}

          <DashboardStatusStrip error={error} metadata={metadata} hasOrders={orders.length > 0} />
        </div>

        <div className="space-y-6 px-4 py-5 sm:px-6">
          {availableMonths.length === 0 ? (
            <div className="rounded-[24px] border border-[#e2e8f0] bg-white p-10 text-center">
              <h2 className="text-xl font-semibold text-[#18212d]">No recorded orders matched this range</h2>
              <p className="mt-3 text-sm text-[#5f6773]">This does not establish that there were no sales. Adjust the dates or review source availability.</p>
            </div>
          ) : (
            <>
              <div id="kpi-section" className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <KpiCard icon={<DollarSign className="h-7 w-7 text-emerald-600" />} iconBg="bg-emerald-50" label="Observed Delivered Sales (Partial)" value={formatCurrency(stats.totalRevenue)} helper={metadata?.providers?.distru ? "EMCANN report + unverified Nabis cache" : "Unverified Nabis cache only · Distru unavailable"} />
                <KpiCard icon={<ShoppingBag className="h-7 w-7 text-blue-600" />} iconBg="bg-blue-50" label="Observed Delivered Orders" value={String(stats.totalOrders)} helper="Canceled, transfers and ≤$1 samples excluded" />
                <KpiCard icon={<Users className="h-7 w-7 text-indigo-600" />} iconBg="bg-indigo-50" label="Active Sales Reps" value={String(stats.activeSalesReps)} helper="With delivered orders in range" />
              </div>

              {metadata?.providers ? (
                <div id="provider-sales-section" className="rounded-[24px] border border-[#dfe3ea] bg-white p-5 shadow-sm">
                  <h2 className="text-lg font-semibold text-[#18212d]">Sales by Distributor</h2>
                  <p className="mt-1 text-sm text-[#5f6773]">Order-created dates in New York. Nabis uses unverified cached totals less available credit memos and order discounts; Distru uses report totals net of recorded returns. These are provider order totals, not normalized accounting revenue or cash receipts. Pending, held and open orders are separate.</p>
                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    {([['Nabis', metadata.providers.nabis], ['EMCANN Distru', metadata.providers.distru]] as const).map(([name, totals]) => (
                      <div key={name} className="rounded-xl border border-[#dfe3ea] p-4">
                        <h3 className="font-semibold text-[#18212d]">{name}</h3>
                        {name === 'Nabis' ? <p className="mt-1 text-xs text-amber-700">Cached only; live totals unknown, even if the recorded amount is $0.</p> : null}
                        {totals ? <dl className="mt-2 space-y-1 text-sm">
                          <div className="flex justify-between"><dt>Delivered ({totals.delivered.orders})</dt><dd className="font-semibold">{formatCurrency(totals.delivered.total)}</dd></div>
                          <div className="flex justify-between"><dt>Open ({totals.open.orders})</dt><dd>{formatCurrency(totals.open.total)}</dd></div>
                          <div className="flex justify-between"><dt>Held / pending ({totals.held.orders})</dt><dd>{formatCurrency(totals.held.total)}</dd></div>
                        </dl> : <p className="mt-2 text-sm text-amber-700">Unavailable (not zero)</p>}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div id="trend-chart-section" className="rounded-[24px] border border-[#dfe3ea] bg-white p-5 shadow-sm">
                <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="h-5 w-5 text-[#1d5eea]" />
                    <h2 className="text-lg font-semibold text-[#18212d]">Observed Delivered Sales by Order Month</h2>
                  </div>
                  <span className={`text-sm text-[#8a919c] ${isGeneratingPDF ? 'opacity-0' : ''}`}>Click a bar to filter dashboard</span>
                </div>
                <div className="h-[300px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={monthlyTrend} margin={{ top: 10, right: 20, left: 0, bottom: 5 }} onClick={handleTrendClick}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="name" stroke="#64748b" fontSize={12} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
                      <YAxis tickFormatter={(value) => `$${value / 1000}k`} stroke="#64748b" fontSize={12} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
                      <Tooltip
                        cursor={{ fill: '#f1f5f9' }}
                        contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 10px 24px rgba(15, 23, 42, 0.12)' }}
                        formatter={(value: number) => [formatCurrency(value), 'Revenue']}
                      />
                      <Bar dataKey="revenue" radius={[6, 6, 0, 0]} maxBarSize={60} isAnimationActive={!isGeneratingPDF}>
                        {monthlyTrend.map((entry, index) => (
                          <Cell key={`${entry.monthKey}-${index}`} fill={entry.monthKey === selectedMonth ? '#1d5eea' : '#cbd5e1'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <SalesTrendChart orders={monthlyData} selectedMonth={selectedMonth} />

              <div className="grid gap-6 lg:grid-cols-3">
                <div id="rep-revenue-chart" className="rounded-[24px] border border-[#dfe3ea] bg-white p-5 shadow-sm lg:col-span-2">
                  <h2 className="mb-5 text-lg font-semibold text-[#18212d]">Observed Delivered Sales by Recorded Rep ({selectedRangeLabel})</h2>
                  <div className="h-[420px] w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stats.repStats} layout="vertical" margin={{ top: 5, right: 20, left: 20, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" horizontal vertical={false} stroke="#e2e8f0" />
                        <XAxis type="number" tickFormatter={(value) => `$${value / 1000}k`} stroke="#64748b" fontSize={12} />
                        <YAxis type="category" dataKey="name" width={160} stroke="#64748b" fontSize={12} tick={{ fontSize: 12 }} />
                        <Tooltip
                          cursor={{ fill: '#f1f5f9' }}
                          contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 10px 24px rgba(15, 23, 42, 0.12)' }}
                          formatter={(value: number) => [formatCurrency(value), 'Revenue']}
                        />
                        <Bar dataKey="revenue" radius={[0, 6, 6, 0]} barSize={24} isAnimationActive={!isGeneratingPDF}>
                          {stats.repStats.map((rep, index) => (
                            <Cell key={`${rep.name}-${index}`} fill={REP_COLORS[index % REP_COLORS.length]} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div id="market-share-card" className="flex min-w-0 flex-col rounded-[24px] border border-[#dfe3ea] bg-white p-5 shadow-sm">
                  <h2 className="mb-4 text-lg font-semibold text-[#18212d]">Rep Share ({selectedRangeLabel})</h2>
                  <div className="mb-6 h-[250px] w-full min-w-0 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={stats.repStats} cx="50%" cy="50%" innerRadius={60} outerRadius={80} paddingAngle={2} dataKey="revenue" isAnimationActive={!isGeneratingPDF}>
                          {stats.repStats.map((rep, index) => (
                            <Cell key={`${rep.name}-pie-${index}`} fill={REP_COLORS[index % REP_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(value: number) => formatCurrency(value)} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>

                  <div className={`min-h-0 space-y-3 pr-1 ${isGeneratingPDF ? 'h-auto overflow-visible' : 'flex-1 overflow-y-auto'}`}>
                    {stats.repStats.map((rep, index) => {
                      const percentage = stats.totalRevenue === 0 ? 0 : (rep.revenue / stats.totalRevenue) * 100;
                      return (
                        <div key={rep.name} className="flex items-center justify-between rounded-xl border border-[#e6eaf0] bg-[#f7f9fc] p-3">
                          <div className="flex items-center gap-3">
                            <div className="h-3 w-3 rounded-full" style={{ backgroundColor: REP_COLORS[index % REP_COLORS.length] }} />
                            <div>
                              <p className="text-sm font-semibold text-[#18212d]">{rep.name}</p>
                              <p className="text-xs text-[#6c7480]">{rep.orderCount} Orders</p>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-semibold text-[#18212d]">{formatCurrency(rep.revenue)}</p>
                            <p className="text-xs text-[#6c7480]">{percentage.toFixed(1)}%</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div id="rep-month-metrics-card" className="overflow-hidden rounded-[24px] border border-[#dfe3ea] bg-white shadow-sm">
                <div className="border-b border-[#e3e7ee] px-5 py-4">
                  <h2 className="text-lg font-semibold text-[#18212d]">Rep Metrics by Month</h2>
                  <p className="mt-1 text-sm text-[#5f6773]">VMI is Preferred Partner. Store counts use the cached territory status snapshot; sales and reorders use delivered Nabis and EMCANN Distru orders; unmapped Distru locations do not create new CRM stores.</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-[1180px] divide-y divide-[#e5e7eb]">
                    <thead className="bg-[#f7f9fc]">
                      <tr>
                        {[
                          'Month',
                          'Rep',
                          'Sales',
                          'Stores',
                          'New Stores',
                          'VMI',
                          'New VMI',
                          'Non-VMI',
                          'Non-VMI Reorders',
                          'Reorder %',
                          'Sampled Leads',
                        ].map((label) => (
                          <th key={label} className={`px-4 py-3 text-left text-xs font-semibold uppercase tracking-[0.08em] text-[#6c7480] ${['Sales', 'Stores', 'New Stores', 'VMI', 'New VMI', 'Non-VMI', 'Non-VMI Reorders', 'Reorder %', 'Sampled Leads'].includes(label) ? 'text-right' : ''}`}>
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eef1f5] bg-white">
                      {stats.repMonthlyMetrics.map((row) => (
                        <tr key={`${row.monthKey}-${row.repName}`}>
                          <td className="whitespace-nowrap px-4 py-3 text-sm font-medium text-[#243040]">{row.monthLabel}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-sm font-semibold text-[#18212d]">{row.repName}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right text-sm font-semibold text-[#18212d]">{formatCurrency(row.salesInTerritory)}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right text-sm text-[#5f6773]">{row.customerStoreCount.toLocaleString()}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right text-sm text-[#5f6773]">{row.newStoreCount.toLocaleString()}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right text-sm text-[#5f6773]">{row.vmiStoreCount.toLocaleString()}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right text-sm text-[#5f6773]">{row.newVmiStoreCount.toLocaleString()}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right text-sm text-[#5f6773]">{row.nonVmiStoreCount.toLocaleString()}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right text-sm text-[#5f6773]">{row.nonVmiReorderCount.toLocaleString()}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right text-sm font-semibold text-[#18212d]">{row.reorderPercent == null ? 'N/A' : `${row.reorderPercent.toFixed(2)}%`}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right text-sm text-[#5f6773]">{row.nonClosedSampledStoreCount.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {stats.dataNotes.length > 0 ? (
                  <div className="border-t border-[#e3e7ee] bg-[#f9fafc] px-5 py-3 text-xs leading-5 text-[#66707d]">
                    {stats.dataNotes.join(' ')}
                  </div>
                ) : null}
              </div>

              <div className="overflow-hidden rounded-[24px] border border-[#dfe3ea] bg-white shadow-sm">
                <div className="flex flex-col gap-4 border-b border-[#e3e7ee] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-lg font-semibold text-[#18212d]">Order Details ({selectedRangeLabel})</h2>
                    <p className="mt-1 text-sm text-[#5f6773]">Cached Postgres order-level view deduplicated from the NY line-item feed.</p>
                  </div>
                  <div className={`flex items-center gap-2 ${isGeneratingPDF ? 'hidden' : ''}`}>
                    <input
                      type="checkbox"
                      id="showOpenOrders"
                      checked={showOpenOrders}
                      onChange={(event) => setShowOpenOrders(event.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#1d5eea] focus:ring-[#1d5eea]"
                    />
                    <label htmlFor="showOpenOrders" className="cursor-pointer text-sm text-[#4f5661]">
                      Include open and held orders
                    </label>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-[#e5e7eb]">
                    <thead className="bg-[#f7f9fc]">
                      <tr>
                        {['Order Date', 'Delivery Date', 'Distributor', 'Order #', 'Customer', 'Rep', 'Status', 'Total'].map((label) => (
                          <th key={label} className={`px-5 py-3 text-left text-xs font-semibold uppercase tracking-[0.08em] text-[#6c7480] ${label === 'Total' ? 'text-right' : ''}`}>
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eef1f5] bg-white">
                      {tableData.map((order) => (
                        <tr key={order.id} className={order.isCanceled ? 'opacity-60' : ''}>
                          <td className="whitespace-nowrap px-5 py-4 text-sm text-[#5f6773]">{order.createdDate.toLocaleDateString()}</td>
                          <td className="whitespace-nowrap px-5 py-4 text-sm text-[#5f6773]">{order.deliveredDate ?? "—"}</td>
                          <td className="whitespace-nowrap px-5 py-4 text-sm text-[#5f6773]">{order.source ?? "Nabis"}</td>
                          <td className="whitespace-nowrap px-5 py-4 text-sm font-semibold text-[#1d5eea]">#{order.orderNumber}</td>
                          <td className="px-5 py-4 text-sm text-[#243040]">
                            {order.matchedAccountId ? (
                              <Link href={`/accounts?storeId=${encodeURIComponent(order.matchedAccountId)}`} className="font-semibold text-[#1d5eea] hover:underline">
                                {order.customerName}
                              </Link>
                            ) : (
                              <span>{order.customerName}</span>
                            )}
                            <div className="mt-1 text-xs text-[#8a919c]">
                              {order.licensedLocationId ? `Licensed Location ID: ${order.licensedLocationId}` : order.providerCustomerId ? `Distru customer ID: ${order.providerCustomerId}` : 'No Licensed Location ID'}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-5 py-4 text-sm text-[#5f6773]">{order.salesRep}</td>
                          <td className="whitespace-nowrap px-5 py-4">
                            <span className={order.disposition && order.disposition !== 'delivered' ? 'inline-flex rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-700' : 'inline-flex rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700'}>
                              {order.status}{order.disposition === "held" ? " · Held" : ""}
                            </span>
                          </td>
                          <td className={`whitespace-nowrap px-5 py-4 text-right text-sm font-semibold ${order.isCanceled ? 'text-[#8a919c] line-through' : 'text-[#18212d]'}`}>
                            {formatCurrency(order.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function KpiCard({
  icon,
  iconBg,
  label,
  value,
  helper,
}: {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  value: string;
  helper: string;
}) {
  return (
    <div className="flex items-center justify-between rounded-[24px] border border-[#dfe3ea] bg-white p-5 shadow-sm">
      <div>
        <p className="text-sm font-medium text-[#6c7480]">{label}</p>
        <p className="mt-1 text-3xl font-semibold text-[#18212d]">{value}</p>
        <p className="mt-1 text-sm font-medium text-[#1d5eea]">{helper}</p>
      </div>
      <div className={`rounded-full p-3 ${iconBg}`}>{icon}</div>
    </div>
  );
}

function InfoCard({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl border border-[#dfe3ea] bg-white/80 px-4 py-3 text-[#4f5661]">
      <span className="block text-xs uppercase tracking-[0.08em] text-[#8a919c]">{label}</span>
      <span className="mt-1 block font-semibold text-[#18212d]">{value}</span>
      {note ? <span className="mt-1 block text-xs text-[#6c7480]">{note}</span> : null}
    </div>
  );
}

function DashboardStatusStrip({ error, metadata, hasOrders }: { error: string | null; metadata: NabisDashboardMetadata | null; hasOrders: boolean }) {
  const items: Array<{ label: string; value: string; tone: 'warning' | 'info' | 'ok' }> = [];
  const warnings: string[] = [];
  const notes: string[] = [];

  if (error) {
    items.push({ label: 'Dashboard', value: metadata ? 'Showing saved data' : 'Load issue', tone: 'warning' });
    warnings.push(error);
  }

  if (metadata?.cacheCoverage) {
    const coverage = metadata.cacheCoverage;
    items.push({
      label: 'Nabis cache',
      value: 'Unverified',
      tone: 'warning',
    });

    warnings.push(coverage.message);
  }

  if (metadata?.providers) {
    items.push({ label: 'EMCANN Distru', value: metadata.providers.distru ? 'Report loaded' : 'Unavailable', tone: metadata.providers.distru ? 'ok' : 'warning' });
    if (metadata.providers.distruWarning) warnings.push(metadata.providers.distruWarning);
  }

  if (metadata?.activeSync) {
    items.push({ label: 'Sync', value: 'Running', tone: 'info' });
    notes.push('Nabis cache job is running. Saved data stays visible; job completion does not verify the provider.');
  } else if (metadata?.staleWarning) {
    items.push({ label: 'Sync', value: 'Needs attention', tone: 'info' });
    warnings.push(metadata.staleWarning);
  }

  if (metadata?.manualRefresh?.status === 'background-started') {
    items.push({ label: 'Manual sync', value: `Started ${formatTimestamp(metadata.manualRefresh.startedAt)}`, tone: 'info' });
    notes.push('Nabis orders, local retailer records, and missing CRM retailer pages are syncing in the background. Saved dashboard data stays visible while it finishes; this does not verify Nabis source freshness.');
  }

  if (metadata?.territorySnapshot.available === false) {
    items.push({ label: 'Store status', value: 'Unavailable', tone: 'warning' });
    warnings.push('Customer, VMI, and sampled-lead metrics are hidden until the territory cache is restored.');
  } else if (metadata?.territorySnapshot.available && metadata.territorySnapshot.syncedAt) {
    items.push({ label: 'Store status', value: formatTimestamp(metadata.territorySnapshot.syncedAt), tone: 'info' });
    notes.push('VMI uses the current territory snapshot. Historical VMI status changes are not cached.');
  }

  if (metadata?.cacheCoverage?.cachedOrderCount === 0 && !hasOrders) {
    notes.push('This dashboard reads saved Postgres data first; manual refresh starts a background sync for Nabis orders, local retailer records, and missing CRM retailer pages.');
  }

  if (items.length === 0) {
    return null;
  }

  return (
    <div className="mt-4 rounded-xl border border-[#d8dee8] bg-white/75 px-3 py-2 text-xs text-[#4f5661]">
      <div className="flex flex-wrap items-center gap-2">
        {items.map((item) => (
          <StatusPill key={`${item.label}:${item.value}`} item={item} />
        ))}
      </div>
      {warnings.length > 0 ? (
        <div className="mt-2 space-y-1 leading-5 text-[#8a4a12]">
          {Array.from(new Set(warnings)).map((detail) => (
            <p key={detail}>{detail}</p>
          ))}
        </div>
      ) : null}
      {notes.length > 0 ? (
        <div className="mt-2 space-y-1 leading-5 text-[#68717e]">
          {Array.from(new Set(notes)).map((detail) => (
            <p key={detail}>{detail}</p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function StatusPill({ item }: { item: { label: string; value: string; tone: 'warning' | 'info' | 'ok' } }) {
  const className =
    item.tone === 'warning'
      ? 'border-amber-200 bg-amber-50 text-amber-800'
      : item.tone === 'ok'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
        : 'border-sky-200 bg-sky-50 text-sky-800';

  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${className}`}>
      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
      <span className="shrink-0 text-[#596170]">{item.label}</span>
      <span className="truncate">{item.value}</span>
    </span>
  );
}
