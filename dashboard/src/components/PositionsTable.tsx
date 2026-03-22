import { useState, useMemo } from 'react';
import { useApi } from '../hooks/useApi';

interface Position {
  positionId: string;
  city: string;
  targetDate: string;
  targetTemp: number | null;
  bucketLabel: string | null;
  unit: string;
  side: string;
  strategy: string;
  shares: number;
  avgEntryPrice: number;
  totalCost: number;
  status: string;
  realizedPnl: number | null;
  currentPrice: number | null;
  unrealizedPnl: number | null;
  priceUpdatedAt: string | null;
  openedAt: string;
  settledAt: string | null;
  expiresAt: string;
}

type StatusFilter = 'all' | 'open' | 'settled';
const PAGE_SIZE = 20;

export default function PositionsTable() {
  const { data: positions, loading, error } = useApi<Position[]>('/api/positions?status=all', 10000);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [currentPage, setCurrentPage] = useState(1);

  // Hooks must be called before any early returns (React Rules of Hooks)
  const counts = useMemo(() => {
    if (!positions) return { all: 0, open: 0, settled: 0 };
    return {
      all: positions.length,
      open: positions.filter(p => p.status === 'open').length,
      settled: positions.filter(p => p.status.startsWith('settled')).length,
    };
  }, [positions]);

  const filtered = useMemo(() => {
    if (!positions) return [];
    if (statusFilter === 'open') return positions.filter(p => p.status === 'open');
    if (statusFilter === 'settled') return positions.filter(p => p.status.startsWith('settled'));
    return positions;
  }, [positions, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageData = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleFilterChange = (f: StatusFilter) => {
    setStatusFilter(f);
    setCurrentPage(1);
  };

  if (loading && !positions) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  if (error && !positions) {
    return (
      <div className="bg-red-900/20 border border-red-500/50 rounded-lg p-4 text-red-400">
        Error loading positions: {error}
      </div>
    );
  }

  if (!positions || positions.length === 0) {
    return (
      <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-12 text-center text-[#94a3b8]">
        No positions
      </div>
    );
  }

  const getSideBadge = (side: string): string => {
    if (side === 'BUY_NO' || side === 'NO') return 'bg-blue-500/20 text-blue-400';
    if (side === 'BUY_YES' || side === 'YES') return 'bg-green-500/20 text-green-400';
    return 'bg-gray-500/20 text-gray-400';
  };

  const getStrategyBadge = (strategy: string): string => {
    if (strategy.includes('W1')) return 'bg-blue-500/20 text-blue-400';
    if (strategy.includes('W2')) return 'bg-purple-500/20 text-purple-400';
    if (strategy.includes('W3')) return 'bg-cyan-500/20 text-cyan-400';
    return 'bg-gray-500/20 text-gray-400';
  };

  const getStatusBadge = (status: string): string => {
    if (status === 'open') return 'bg-green-500/20 text-green-400';
    if (status === 'settled_win') return 'bg-emerald-500/20 text-emerald-400';
    if (status === 'settled_loss') return 'bg-red-500/20 text-red-400';
    if (status === 'pending') return 'bg-yellow-500/20 text-yellow-400';
    return 'bg-gray-500/20 text-gray-400';
  };

  const isExpiringSoon = (expiresAt: string): boolean => {
    const expires = new Date(expiresAt);
    const now = new Date();
    const hoursUntilExpiry = (expires.getTime() - now.getTime()) / (1000 * 60 * 60);
    return hoursUntilExpiry <= 24 && hoursUntilExpiry > 0;
  };

  const formatDate = (timestamp: string): string => {
    const date = new Date(timestamp);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  const formatDateTime = (timestamp: string): string => {
    const date = new Date(timestamp);
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  };

  const filterTabs: { key: StatusFilter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: counts.all },
    { key: 'open', label: 'Open', count: counts.open },
    { key: 'settled', label: 'Settled', count: counts.settled },
  ];

  return (
    <div className="bg-[#1e293b] border border-[#334155] rounded-lg overflow-hidden">
      {/* Filter Tabs */}
      <div className="flex items-center gap-1 px-4 pt-3 pb-2 border-b border-[#334155]">
        {filterTabs.map(tab => (
          <button
            key={tab.key}
            onClick={() => handleFilterChange(tab.key)}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors ${
              statusFilter === tab.key
                ? 'bg-blue-500/20 text-blue-400'
                : 'text-[#94a3b8] hover:text-[#f1f5f9] hover:bg-[#0f172a]/50'
            }`}
          >
            {tab.label}
            <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-[#0f172a] text-[10px]">
              {tab.count}
            </span>
          </button>
        ))}
        <span className="ml-auto text-xs text-[#475569]">
          {filtered.length > 0
            ? `${(safePage - 1) * PAGE_SIZE + 1}-${Math.min(safePage * PAGE_SIZE, filtered.length)} of ${filtered.length}`
            : '0 positions'}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-[#0f172a] border-b border-[#334155]">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                City
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Target Date
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Temp
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Side
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Strategy
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Shares
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Entry Price
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Total Cost
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Current
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                PnL
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Status
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Opened
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Expires
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#334155]">
            {pageData.map((position) => {
              const expiringSoon = isExpiringSoon(position.expiresAt);
              return (
                <tr
                  key={position.positionId}
                  className={`hover:bg-[#0f172a]/50 transition-colors ${
                    expiringSoon ? 'bg-yellow-500/5' : ''
                  }`}
                >
                  <td className="px-4 py-3 text-sm text-[#f1f5f9] font-medium whitespace-nowrap">
                    {position.city}
                  </td>
                  <td className="px-4 py-3 text-sm text-[#94a3b8] whitespace-nowrap">
                    {formatDate(position.targetDate)}
                  </td>
                  <td className="px-4 py-3 text-sm text-[#f1f5f9] whitespace-nowrap">
                    {position.bucketLabel || (position.targetTemp != null ? `${position.targetTemp}°` : '-')}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span
                      className={`px-2 py-1 rounded-full text-xs font-semibold ${getSideBadge(
                        position.side
                      )}`}
                    >
                      {position.side}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span
                      className={`px-2 py-1 rounded-full text-xs font-semibold ${getStrategyBadge(
                        position.strategy
                      )}`}
                    >
                      {position.strategy}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right whitespace-nowrap">
                    {position.shares.toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right whitespace-nowrap">
                    ${position.avgEntryPrice.toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right font-medium whitespace-nowrap">
                    ${position.totalCost.toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-sm text-right whitespace-nowrap">
                    {position.currentPrice != null ? (
                      <span className={
                        position.currentPrice >= position.avgEntryPrice
                          ? 'text-green-400'
                          : 'text-red-400'
                      }>
                        ${position.currentPrice.toFixed(3)}
                      </span>
                    ) : (
                      <span className="text-[#475569]">-</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-right font-medium whitespace-nowrap">
                    {(() => {
                      const pnl = position.status === 'open'
                        ? position.unrealizedPnl
                        : position.realizedPnl;
                      if (pnl == null) return <span className="text-[#475569]">-</span>;
                      const isPositive = pnl >= 0;
                      return (
                        <span className={isPositive ? 'text-green-400' : 'text-red-400'}>
                          {isPositive ? '+' : ''}{pnl.toFixed(2)}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span
                      className={`px-2 py-1 rounded text-xs font-semibold ${getStatusBadge(
                        position.status
                      )}`}
                    >
                      {position.status === 'settled_win' ? 'WIN' :
                       position.status === 'settled_loss' ? 'LOSS' :
                       position.status.toUpperCase()}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm text-[#94a3b8] whitespace-nowrap">
                    {formatDateTime(position.openedAt)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span
                      className={`text-sm ${
                        expiringSoon ? 'text-yellow-400 font-semibold' : 'text-[#94a3b8]'
                      }`}
                    >
                      {formatDateTime(position.expiresAt)}
                    </span>
                    {expiringSoon && (
                      <span className="ml-2 px-2 py-0.5 bg-yellow-500/20 text-yellow-400 rounded text-xs font-semibold">
                        SOON
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 border-t border-[#334155]">
          <button
            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
            disabled={safePage <= 1}
            className="px-3 py-1.5 rounded text-xs font-semibold bg-[#0f172a] text-[#94a3b8] hover:text-[#f1f5f9] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            Prev
          </button>
          <div className="flex items-center gap-1">
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter(p => p === 1 || p === totalPages || Math.abs(p - safePage) <= 2)
              .reduce<(number | '...')[]>((acc, p, idx, arr) => {
                if (idx > 0 && p - (arr[idx - 1] as number) > 1) acc.push('...');
                acc.push(p);
                return acc;
              }, [])
              .map((item, idx) =>
                item === '...' ? (
                  <span key={`ellipsis-${idx}`} className="px-2 text-xs text-[#475569]">...</span>
                ) : (
                  <button
                    key={item}
                    onClick={() => setCurrentPage(item as number)}
                    className={`w-8 h-8 rounded text-xs font-semibold transition-colors ${
                      safePage === item
                        ? 'bg-blue-500/20 text-blue-400'
                        : 'text-[#94a3b8] hover:text-[#f1f5f9] hover:bg-[#0f172a]/50'
                    }`}
                  >
                    {item}
                  </button>
                )
              )}
          </div>
          <button
            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
            disabled={safePage >= totalPages}
            className="px-3 py-1.5 rounded text-xs font-semibold bg-[#0f172a] text-[#94a3b8] hover:text-[#f1f5f9] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
