import { useApi } from '../hooks/useApi';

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
  createdAt: string;
}

export default function TradesTable() {
  const { data: trades, loading, error } = useApi<TradeRecord[]>('/api/trades', 10000);

  if (loading && !trades) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  if (error && !trades) {
    return (
      <div className="bg-red-900/20 border border-red-500/50 rounded-lg p-4 text-red-400">
        Error loading trades: {error}
      </div>
    );
  }

  if (!trades || trades.length === 0) {
    return (
      <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-12 text-center text-[#94a3b8]">
        No trades executed yet
      </div>
    );
  }

  const getSideBadge = (side: string): string => {
    if (side === 'BUY_NO') return 'bg-blue-500/20 text-blue-400';
    if (side === 'BUY_YES') return 'bg-green-500/20 text-green-400';
    return 'bg-gray-500/20 text-gray-400';
  };

  const getStatusBadge = (status: string): string => {
    if (status === 'open') return 'bg-yellow-500/20 text-yellow-400';
    if (status === 'settled_win') return 'bg-green-500/20 text-green-400';
    if (status === 'settled_loss') return 'bg-red-500/20 text-red-400';
    if (status === 'cancelled') return 'bg-gray-500/20 text-gray-400';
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
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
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

  return (
    <div className="bg-[#1e293b] border border-[#334155] rounded-lg overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-[#0f172a] border-b border-[#334155]">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Time
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                City
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Date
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
                Price
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Size
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Shares
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Fee
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Status
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                PnL
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#334155]">
            {trades.map((trade) => (
              <tr
                key={trade.tradeId}
                className="hover:bg-[#0f172a]/50 transition-colors"
              >
                <td className="px-4 py-3 text-sm text-[#94a3b8] whitespace-nowrap">
                  {formatTime(trade.createdAt)}
                </td>
                <td className="px-4 py-3 text-sm text-[#f1f5f9] font-medium whitespace-nowrap">
                  {trade.city}
                </td>
                <td className="px-4 py-3 text-sm text-[#94a3b8] whitespace-nowrap">
                  {new Date(trade.targetDate).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                  })}
                </td>
                <td className="px-4 py-3 text-sm text-[#f1f5f9] whitespace-nowrap">
                  {trade.bucketLabel || (trade.targetTemp != null ? `${trade.targetTemp}°${trade.unit}` : '-')}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <span
                    className={`px-2 py-1 rounded-full text-xs font-semibold ${getSideBadge(
                      trade.side
                    )}`}
                  >
                    {trade.side}
                  </span>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <span
                    className={`px-2 py-1 rounded-full text-xs font-semibold ${getStrategyBadge(
                      trade.strategy
                    )}`}
                  >
                    {trade.strategy}
                  </span>
                </td>
                <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right whitespace-nowrap">
                  ${trade.price.toFixed(2)}
                </td>
                <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right whitespace-nowrap">
                  ${trade.size.toFixed(2)}
                </td>
                <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right whitespace-nowrap">
                  {trade.shares.toFixed(2)}
                </td>
                <td className="px-4 py-3 text-sm text-[#94a3b8] text-right whitespace-nowrap">
                  ${trade.fee.toFixed(2)}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <span
                    className={`px-2 py-1 rounded text-xs font-semibold ${getStatusBadge(
                      trade.status
                    )}`}
                  >
                    {trade.status.replace('_', ' ').toUpperCase()}
                  </span>
                </td>
                <td
                  className={`px-4 py-3 text-sm text-right font-semibold whitespace-nowrap ${getPnLColor(
                    trade.pnl
                  )}`}
                >
                  {formatPnL(trade.pnl)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
