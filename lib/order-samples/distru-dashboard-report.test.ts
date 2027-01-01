import { afterEach, expect, it, vi } from 'vitest';
import { readDistruDashboardOrderReport } from './distru';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const account = 'EMCANN (NY) · Example';
function mockedProvider(fail: 'workspace' | 'cursor' | 'incomplete' | null = null) {
  vi.stubEnv('DISTRU_MCP_API_KEY', 'test-credential');
  vi.stubEnv('DISTRU_MCP_ACCOUNT', account);
  const calls: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, request: RequestInit) => {
    expect(url).toBe('https://mcp.distru.com/mcp');
    const rpc = JSON.parse(String(request.body));
    if (rpc.method === 'notifications/initialized') return new Response(null, { status: 202 });
    let result: unknown;
    if (rpc.method === 'initialize') {
      result = { protocolVersion: '2025-03-26' };
    } else if (rpc.method === 'tools/list') {
      result = { tools: [
        { name: 'distru-get-me', inputSchema: { properties: { account: { enum: [account] } }, required: ['account'] } },
        { name: 'distru-report-sales-orders' },
      ] };
    } else if (rpc.method === 'tools/call' && rpc.params.name === 'distru-get-me') {
      result = { structuredContent: { myCompany: { name: fail === 'workspace' ? 'Wrong account' : 'EMCANN' }, usState: 'NY', user: { isAdmin: false } } };
    } else if (rpc.method === 'tools/call' && rpc.params.name === 'distru-report-sales-orders') {
      calls.push(rpc.params.arguments);
      const second = Boolean(rpc.params.arguments.cursor);
      const rows = [{
        salesOrderId: second ? 'so_2' : 'so_1', orderNumber: second ? 'SO-2' : 'SO-1',
        orderDate: '2026-12-01 12:00:00', deliveryDate: null, status: 'DELIVERED',
        recordOnly: false, customer: 'Test Store', customerId: 'com_1', total: '150.00', owner: null,
      }];
      const truncated = !second && fail !== 'incomplete';
      result = { structuredContent: { rows, meta: { totalRowCount: 2, truncated }, ...(truncated && fail !== 'cursor' ? { nextCursor: 'page2' } : {}) } };
    } else {
      throw new Error('Unexpected RPC operation ' + rpc.method);
    }
    return Response.json({ jsonrpc: '2.0', id: rpc.id, result });
  }));
  return calls;
}

it('uses verified EMCANN account, header-grain report, and identical range for each cursor', async () => {
  const calls = mockedProvider();
  const rows = await readDistruDashboardOrderReport('2026-01-01', '2026-12-31');
  expect(rows.map(row => row.salesOrderId)).toEqual(['so_1', 'so_2']);
  expect(calls).toEqual([
    { account, rowsPer: 'ORDER', orderDatetime: { start: '2026-01-01', end: '2026-12-31' }, maxRowsLimit: 2500 },
    { account, rowsPer: 'ORDER', orderDatetime: { start: '2026-01-01', end: '2026-12-31' }, maxRowsLimit: 2500, cursor: 'page2' },
  ]);
});

it.each(['workspace', 'cursor', 'incomplete'] as const)('rejects invalid %s rather than returning partial data', async failure => {
  mockedProvider(failure);
  await expect(readDistruDashboardOrderReport('2026-01-01', '2026-12-31')).rejects.toThrow();
});
