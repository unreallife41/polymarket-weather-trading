import { useApi } from '../hooks/useApi';

interface TradingSignal {
  signalId: string;
  city: string;
  targetDate: string;
  strategy: string;
  forecastMax: number;
  forecastSigma: number;
  forecastProbability: number;
  marketNoPrice: number;
  edgeCents: number;
  kellyFraction: number;
  recommendedSize: number;
  confidence: number;
  dataSource: string;
  timestamp?: string;
}

export default function SignalsTable() {
  const { data: signals, loading, error } = useApi<TradingSignal[]>(
    '/api/signals?limit=50',
    10000
  );

  if (loading && !signals) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  if (error && !signals) {
    return (
      <div className="bg-red-900/20 border border-red-500/50 rounded-lg p-4 text-red-400">
        Error loading signals: {error}
      </div>
    );
  }

  if (!signals || signals.length === 0) {
    return (
      <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-12 text-center text-[#94a3b8]">
        No trading signals available yet
      </div>
    );
  }

  const getEdgeColor = (edge: number): string => {
    if (edge >= 10) return 'text-green-300';
    if (edge >= 5) return 'text-green-400';
    if (edge >= 0) return 'text-[#94a3b8]';
    return 'text-red-400';
  };

  const getStrategyBadge = (strategy: string): string => {
    if (strategy.includes('W1')) return 'bg-blue-500/20 text-blue-400';
    if (strategy.includes('W2')) return 'bg-purple-500/20 text-purple-400';
    if (strategy.includes('W3')) return 'bg-cyan-500/20 text-cyan-400';
    return 'bg-gray-500/20 text-gray-400';
  };

  const formatTime = (timestamp?: string): string => {
    if (!timestamp) return 'N/A';
    const date = new Date(timestamp);
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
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
                Strategy
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Forecast
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Market NO
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Edge
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Kelly
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Size
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#94a3b8] uppercase tracking-wider">
                Confidence
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#334155]">
            {signals.map((signal) => (
              <tr
                key={signal.signalId}
                className="hover:bg-[#0f172a]/50 transition-colors"
              >
                <td className="px-4 py-3 text-sm text-[#94a3b8] whitespace-nowrap">
                  {formatTime(signal.timestamp)}
                </td>
                <td className="px-4 py-3 text-sm text-[#f1f5f9] font-medium whitespace-nowrap">
                  {signal.city}
                </td>
                <td className="px-4 py-3 text-sm text-[#94a3b8] whitespace-nowrap">
                  {new Date(signal.targetDate).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                  })}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <span
                    className={`px-2 py-1 rounded-full text-xs font-semibold ${getStrategyBadge(
                      signal.strategy
                    )}`}
                  >
                    {signal.strategy}
                  </span>
                </td>
                <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right whitespace-nowrap">
                  {signal.forecastMax.toFixed(1)}° ± {signal.forecastSigma.toFixed(1)}
                </td>
                <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right whitespace-nowrap">
                  ${signal.marketNoPrice.toFixed(2)}
                </td>
                <td
                  className={`px-4 py-3 text-sm text-right font-semibold whitespace-nowrap ${getEdgeColor(
                    signal.edgeCents
                  )}`}
                >
                  {signal.edgeCents >= 0 ? '+' : ''}
                  {signal.edgeCents.toFixed(1)}¢
                </td>
                <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right whitespace-nowrap">
                  {(signal.kellyFraction * 100).toFixed(1)}%
                </td>
                <td className="px-4 py-3 text-sm text-[#f1f5f9] text-right font-medium whitespace-nowrap">
                  ${signal.recommendedSize.toFixed(2)}
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <span
                    className={`px-2 py-1 rounded text-xs font-semibold ${
                      signal.confidence >= 0.8
                        ? 'bg-green-500/20 text-green-400'
                        : signal.confidence >= 0.6
                        ? 'bg-yellow-500/20 text-yellow-400'
                        : 'bg-gray-500/20 text-gray-400'
                    }`}
                  >
                    {(signal.confidence * 100).toFixed(0)}%
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
