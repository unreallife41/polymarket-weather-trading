import { useState, useEffect, useCallback } from 'react';

interface TradeRecord {
  tradeId: string;
  city: string;
  targetDate: string;
  targetTemp: number | null;
  bucketLabel: string | null;
  unit: string;
  side: string;
  strategy: string;
  price: number;
  size: number;
  shares: number;
  fee: number;
  status: string;
  pnl: number | null;
  settlementTemp: number | null;
  settlementSource: string | null;
  createdAt: string;
}

interface TradesResponse {
  success: boolean;
  count: number;
  total?: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  scope: string;
  data: TradeRecord[];
}

type ScopeFilter = 'today' | 'all';
type StatusFilter = '' | 'open' | 'settled' | 'settled_win' | 'settled_loss';

export default function TradesTable() {
  const [scope, setScope] = useState<ScopeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('');
  const [page, setPage] = useState(1);
  const [response, setResponse] = useState<TradesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTrades = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (scope === 'all') {
        params.set('scope', 'all');
        params.set('page', page.toString());
        params.set('pageSize', '50');
        if (statusFilter) params.set('status', statusFilter);
      }

      const res = await fetch(`/api/trades?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();

      if (json.success) {
        setResponse(json);
        setError(null);
      } else {
        setError(json.error || 'Request failed');
      }
    } catch (err) {
      if (!response) {
        setError(err instanceof Error ? err.message : 'Failed to fetch');
      }
    } finally {
      setLoading(false);
    }
  }, [scope, page, statusFilter]);

  useEffect(() => {
    setLoading(!response);
    fetchTrades();
    const interval = setInterval(fetchTrades, 15000);
    return () => clearInterval(interval);
  }, [fetchTrades]);

  // Reset page when filters change
  useEffect(() => { setPage(1); }, [scope, statusFilter]);

  if (loading && !response) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  if (error && !response) {
    return (
      <div className="bg-red-900/20 border border-red-500/50 rounded-lg p-4 text-red-400">
        Error loading trades: {error}
      </div>
    );
  }

  const trades = response?.data || [];
  const total = response?.total || trades.length;
  const totalPages = response?.totalPages || 1;

  const getSideBadge = (side: string): string => {
    if (side === 'BUY_NO') return 'bg-blue-500/20 text-blue-400';
    if (side === 'BUY_YES') return 'bg-green-500/20 text-green-400';
    return 'bg-gray-500/20 text-gray-400';
  };

  const getStatusBadge = (status: string): string => {
    if (status === 'open') return 'bg-yellow-500/20 text-yellow-400';
    if (status === 'settled_win') return 'bg-green-500/20 text-green-400';
    if (status === 'settled_loss') return 'bg-red-500/20 text-red-400';
    return 'bg-gray-500/20 text-gray-400';
  };

  const getStrategyBadge = (strategy: string): string => {
    if (strategy.includes('W1')) return 'bg-blue-500/20 text-blue-400';
    if (strategy.includes('W2')) return 'bg-purple-500/20 text-purple-400';
    if (strategy.includes('W3')) return 'bg-cyan-500/20 text-cyan-400';
    return 'bg-gray-500/20 text-gray-400';
  };

  const formatTime = (timestamp: string): string => {
    const date = new Date(timestamp);
    return date.toLocaleString('en-US', {
      month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false,
    });
  };

  const formatPnL = (pnl: number | null): string => {
    if (pnl === null || pnl === undefined) return '-';
    const sign = pnl >= 0 ? '+' : '';
    return `${sign}$${pnl.toFixed(2)}`;
  };

  const getPnLColor = (pnl: number | null): string => {
    if (pnl === null || pnl === undefined) return 'text-[#94a3b8]';
    return pnl >= 0 ? 'text-green-400' : 'text-red-400';
  };

  const btnClass = (active: boolean) =>
    `px-3 py-1.5 text-xs font-medium rounded transition-colors ${
      active
        ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
        : 'text-[#94a3b8] hover:text-[#f1f5f9] border border-[#334155] hover:border-[#475569]'
    }`;

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[#94a3b8] mr-1">Scope:</span>
          <button className={btnClass(scope === 'today')} onClick={() => setScope('today')}>Today</button>
          <button className={btnClass(scope === 'all')} onClick={() => setScope('all')}>All</button>
        </div>
        {scope === 'all' && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#94a3b8] mr-1">Status:</span>
            <button className={btnClass(statusFilter === '')} onClick={() => setStatusFilter('')}>All</button>
            <button className={btnClass(statusFilter === 'open')} onClick={() => setStatusFilter('open')}>Open</button>
            <button className={btnClass(statusFilter === 'settled_win')} onClick={() => setStatusFilter('settled_win')}>Won</button>
            <button className={btnClass(statusFilter === 'settled_loss')} onClick={() => setStatusFilter('settled_loss')}>Lost</button>
          </div>
        )}
        <div className="text-xs text-[#94a3b8]">
          {total} trades{scope === 'all' && totalPages > 1 ? ` (page ${page}/${totalPages})` : ''}
        </div>
      </div>

      {trades.length === 0 ? (
        <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-12 text-center text-[#94a3b8]">
          No trades found
        </div>
      ) : (
        <div className="bg-[#1e293b] border border-[#334155] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-[#0f172a] border-b border-[#334155]">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">Time</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">City</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">Date</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">Temp</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">Side</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">Strategy</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">Price</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">Size</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">Shares</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">Status</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">PnL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#334155]">
                {trades.map((trade) => (
                  <tr key={trade.tradeId} className="hover:bg-[#0f172a]/50 transition-colors">
                    <td className="px-4 py-3 text-sm text-[#94a3b8] whitespace-nowrap">{formatTime(trade.createdAt)}</td>
                    <td className="px-4 py-3 text-sm text-[#f1f5f9] font-medium whitespace-nowrap">{trade.city}</td>
                    <td className="px-4 py-3 text-sm text-[#94a3b8] whitespace-nowrap">
                      {new Date(trade.targetDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </td>
                    <td className="px-4 py-3 text-sm text-[#f1f5f9] whitespace-nowrap">
                      {trade.bucketLabel || (trade.targetTemp != null ? `${trade.targetTemp}°${trade.unit}` : '-')}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`px-2 py-1 rounded-full text-xs font-semibold ${getSideBadge(trade.side)}`}>
                        {trade.side}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`px-2 py-1 rounded-full text-xs font-semibold ${getStrategyBadge(trade.strategy)}`}>
                        {trade.strategy}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right whitespace-nowrap">${trade.price.toFixed(2)}</td>
                    <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right whitespace-nowrap">${trade.size.toFixed(2)}</td>
                    <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right whitespace-nowrap">{trade.shares.toFixed(2)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`px-2 py-1 rounded text-xs font-semibold ${getStatusBadge(trade.status)}`}>
                        {trade.status.replace('_', ' ').toUpperCase()}
                      </span>
                    </td>
                    <td className={`px-4 py-3 text-sm text-right font-semibold whitespace-nowrap ${getPnLColor(trade.pnl)}`}>
                      {formatPnL(trade.pnl)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pagination */}
      {scope === 'all' && totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button
            onClick={() => setPage(p => Math.max(1, p - 1))}
            disabled={page <= 1}
            className="px-3 py-1.5 text-xs font-medium rounded border border-[#334155] text-[#94a3b8] hover:text-[#f1f5f9] disabled:opacity-30 disabled:cursor-not-allowed"
          >
            Previous
          </button>
          <span className="text-xs text-[#94a3b8]">
            Page {page} of {totalPages}
          </span>
          <button
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            className="px-3 py-1.5 text-xs font-medium rounded border border-[#334155] text-[#94a3b8] hover:text-[#f1f5f9] disabled:opacity-30 disabled:cursor-not-allowed"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
