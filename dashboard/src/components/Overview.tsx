import { useApi } from '../hooks/useApi';

interface PortfolioData {
  totalCapital: number;
  deployedCapital: number;
  availableCapital: number;
  openPositions: number;
  totalPnl: number;
  winRate: number;
  winCount: number;
  lossCount: number;
  totalTrades: number;
}

interface SettlementDay {
  date: string;
  wins: number;
  losses: number;
  pnl: number;
}

interface RiskData {
  totalExposure: number;
  maxTotalExposure: number;
  exposureUtilization: number;
  dailyPnl: number;
  maxDailyLoss: number;
  openPositions: number;
  maxConcurrentPositions: number;
  positionUtilization: number;
  checks: {
    totalExposure: boolean;
    dailyLoss: boolean;
    positionCount: boolean;
    cityLimits: boolean;
  };
  status: string;
}

function pnlColor(v: number) {
  return v >= 0 ? 'text-green-400' : 'text-red-400';
}

function pnlText(v: number) {
  return `${v >= 0 ? '+' : ''}$${Math.abs(v).toFixed(2)}`;
}

export default function Overview() {
  const { data: portfolioData, loading: portfolioLoading, error: portfolioError } = useApi<PortfolioData>(
    '/api/portfolio',
    10000
  );

  const { data: riskData, loading: riskLoading, error: riskError } = useApi<RiskData>(
    '/api/risk',
    10000
  );

  const { data: settlements } = useApi<SettlementDay[]>('/api/settlements', 30000);

  if ((portfolioLoading && !portfolioData) || (riskLoading && !riskData)) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  if ((portfolioError && !portfolioData) || (riskError && !riskData)) {
    return (
      <div className="bg-red-900/20 border border-red-500/50 rounded-lg p-4 text-red-400">
        Error loading data: {portfolioError || riskError}
      </div>
    );
  }

  if (!portfolioData || !riskData) {
    return (
      <div className="text-[#94a3b8] text-center py-12">
        No data available
      </div>
    );
  }

  const accountBalance = portfolioData.totalCapital + portfolioData.totalPnl;
  const roi = portfolioData.totalCapital > 0
    ? (portfolioData.totalPnl / portfolioData.totalCapital) * 100
    : 0;
  const dailyPnl = riskData.dailyPnl;

  return (
    <div className="space-y-6">
      {/* Row 1: Account overview - 3 cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Account Balance = Initial Capital + Total PnL */}
        <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-6">
          <div className="text-[#94a3b8] text-sm font-medium mb-2">Account Balance</div>
          <div className="text-[#f1f5f9] text-3xl font-bold">
            ${accountBalance.toFixed(2)}
          </div>
          <div className="text-[#94a3b8] text-xs mt-2 flex justify-between">
            <span>Initial: ${portfolioData.totalCapital.toFixed(0)}</span>
            <span>Available: ${portfolioData.availableCapital.toFixed(2)}</span>
          </div>
        </div>

        {/* Total PnL with ROI */}
        <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-6">
          <div className="text-[#94a3b8] text-sm font-medium mb-2">Total PnL</div>
          <div className={`text-3xl font-bold ${pnlColor(portfolioData.totalPnl)}`}>
            {pnlText(portfolioData.totalPnl)}
          </div>
          <div className="text-xs mt-2 flex justify-between">
            <span className={pnlColor(roi)}>
              ROI: {roi >= 0 ? '+' : ''}{roi.toFixed(1)}%
            </span>
            <span className="text-[#94a3b8]">{portfolioData.totalTrades} trades</span>
          </div>
        </div>

        {/* Today's PnL - using actual daily PnL from risk API */}
        <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-6">
          <div className="text-[#94a3b8] text-sm font-medium mb-2">Today's PnL</div>
          <div className={`text-3xl font-bold ${pnlColor(dailyPnl)}`}>
            {pnlText(dailyPnl)}
          </div>
          <div className="text-[#94a3b8] text-xs mt-2">
            Daily Limit: ${Math.abs(riskData.maxDailyLoss).toFixed(2)}
          </div>
        </div>
      </div>

      {/* Row 2: Trading stats - 3 cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Open Positions */}
        <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-6">
          <div className="text-[#94a3b8] text-sm font-medium mb-2">Open Positions</div>
          <div className="text-[#f1f5f9] text-3xl font-bold">
            {portfolioData.openPositions}
          </div>
          <div className="text-[#94a3b8] text-xs mt-2 flex justify-between">
            <span>Deployed: ${portfolioData.deployedCapital.toFixed(2)}</span>
            <span>Max: {riskData.maxConcurrentPositions}</span>
          </div>
        </div>

        {/* Win Rate */}
        <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-6">
          <div className="text-[#94a3b8] text-sm font-medium mb-2">Win Rate</div>
          <div className="text-[#f1f5f9] text-3xl font-bold">
            {portfolioData.winRate.toFixed(1)}%
          </div>
          <div className="text-[#94a3b8] text-xs mt-2">
            {portfolioData.winCount}W / {portfolioData.lossCount}L
          </div>
        </div>

        {/* Avg PnL per Trade */}
        <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-6">
          <div className="text-[#94a3b8] text-sm font-medium mb-2">Avg PnL / Trade</div>
          {(() => {
            const settled = portfolioData.winCount + portfolioData.lossCount;
            const avgPnl = settled > 0 ? portfolioData.totalPnl / settled : 0;
            return (
              <>
                <div className={`text-3xl font-bold ${pnlColor(avgPnl)}`}>
                  {pnlText(avgPnl)}
                </div>
                <div className="text-[#94a3b8] text-xs mt-2">
                  {settled} settled trades
                </div>
              </>
            );
          })()}
        </div>
      </div>

      <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-6">
        <h3 className="text-[#f1f5f9] text-lg font-semibold mb-4">Risk Status</h3>

        <div className="space-y-4">
          <div>
            <div className="flex justify-between text-sm mb-2">
              <span className="text-[#94a3b8]">Exposure Utilization</span>
              <span className="text-[#f1f5f9] font-medium">
                {(riskData.exposureUtilization * 100).toFixed(1)}%
              </span>
            </div>
            <div className="w-full bg-[#0f172a] rounded-full h-3 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  riskData.exposureUtilization > 0.8
                    ? 'bg-red-500'
                    : riskData.exposureUtilization > 0.6
                    ? 'bg-yellow-500'
                    : 'bg-green-500'
                }`}
                style={{ width: `${Math.min(100, riskData.exposureUtilization * 100)}%` }}
              ></div>
            </div>
            <div className="text-xs text-[#94a3b8] mt-1">
              ${riskData.totalExposure.toFixed(2)} / ${riskData.maxTotalExposure.toFixed(2)}
            </div>
          </div>

          <div>
            <div className="flex justify-between text-sm mb-2">
              <span className="text-[#94a3b8]">Daily Loss Usage</span>
              <span className="text-[#f1f5f9] font-medium">
                {((Math.abs(riskData.dailyPnl) / Math.abs(riskData.maxDailyLoss)) * 100).toFixed(1)}%
              </span>
            </div>
            <div className="w-full bg-[#0f172a] rounded-full h-3 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  riskData.dailyPnl < 0
                    ? Math.abs(riskData.dailyPnl) / Math.abs(riskData.maxDailyLoss) > 0.8
                      ? 'bg-red-500'
                      : 'bg-yellow-500'
                    : 'bg-green-500'
                }`}
                style={{
                  width: `${Math.min(
                    100,
                    (Math.abs(riskData.dailyPnl) / Math.abs(riskData.maxDailyLoss)) * 100
                  )}%`,
                }}
              ></div>
            </div>
            <div className="text-xs text-[#94a3b8] mt-1">
              ${riskData.dailyPnl.toFixed(2)} / ${riskData.maxDailyLoss.toFixed(2)} limit
            </div>
          </div>

          <div>
            <div className="flex justify-between text-sm mb-2">
              <span className="text-[#94a3b8]">Position Count</span>
              <span className="text-[#f1f5f9] font-medium">
                {riskData.openPositions} / {riskData.maxConcurrentPositions}
              </span>
            </div>
            <div className="w-full bg-[#0f172a] rounded-full h-3 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  riskData.openPositions / riskData.maxConcurrentPositions > 0.8
                    ? 'bg-red-500'
                    : riskData.openPositions / riskData.maxConcurrentPositions > 0.6
                    ? 'bg-yellow-500'
                    : 'bg-blue-500'
                }`}
                style={{
                  width: `${(riskData.openPositions / riskData.maxConcurrentPositions) * 100}%`,
                }}
              ></div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-[#334155]">
            <span className="text-[#94a3b8] text-sm">Overall Status</span>
            <span
              className={`px-3 py-1 rounded-full text-xs font-semibold ${
                riskData.status === 'ok'
                  ? 'bg-green-500/20 text-green-400'
                  : riskData.status === 'warning'
                  ? 'bg-yellow-500/20 text-yellow-400'
                  : 'bg-red-500/20 text-red-400'
              }`}
            >
              {riskData.status.toUpperCase()}
            </span>
          </div>
        </div>
      </div>

      {/* Settlement History */}
      {settlements && settlements.length > 0 && (
        <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-6">
          <h3 className="text-[#f1f5f9] text-lg font-semibold mb-4">Settlement History</h3>
          <div className="space-y-3">
            {settlements.map((day) => {
              const total = day.wins + day.losses;
              const winRate = total > 0 ? (day.wins / total) * 100 : 0;
              const isPnlPositive = day.pnl >= 0;
              return (
                <div key={day.date} className="flex items-center gap-4 py-2 border-b border-[#334155] last:border-0">
                  <div className="w-24 text-sm text-[#94a3b8] font-mono">{day.date}</div>
                  <div className="flex items-center gap-2 w-32">
                    <span className="text-emerald-400 text-sm font-medium">{day.wins}W</span>
                    <span className="text-[#475569]">/</span>
                    <span className="text-red-400 text-sm font-medium">{day.losses}L</span>
                    <span className="text-[#475569] text-xs">({winRate.toFixed(0)}%)</span>
                  </div>
                  <div className="flex-1">
                    <div className="w-full bg-[#0f172a] rounded-full h-2 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{ width: `${winRate}%` }}
                      />
                    </div>
                  </div>
                  <div className={`w-24 text-right text-sm font-semibold ${isPnlPositive ? 'text-green-400' : 'text-red-400'}`}>
                    {isPnlPositive ? '+' : ''}${day.pnl.toFixed(2)}
                  </div>
                </div>
              );
            })}
            <div className="flex items-center justify-between pt-3 border-t border-[#334155]">
              <span className="text-[#94a3b8] text-sm">Total</span>
              <span className={`text-sm font-semibold ${
                settlements.reduce((s, d) => s + d.pnl, 0) >= 0 ? 'text-green-400' : 'text-red-400'
              }`}>
                {settlements.reduce((s, d) => s + d.pnl, 0) >= 0 ? '+' : ''}
                ${settlements.reduce((s, d) => s + d.pnl, 0).toFixed(2)}
                {' '}({settlements.reduce((s, d) => s + d.wins, 0)}W / {settlements.reduce((s, d) => s + d.losses, 0)}L)
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
