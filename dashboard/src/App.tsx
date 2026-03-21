import { useState } from 'react';
import { useApi } from './hooks/useApi';
import { useWebSocket } from './hooks/useWebSocket';
import Overview from './components/Overview';
import SignalsTable from './components/SignalsTable';
import TradesTable from './components/TradesTable';
import PositionsTable from './components/PositionsTable';
import CitiesGrid from './components/CitiesGrid';
import LogsViewer from './components/LogsViewer';

type Tab = 'overview' | 'signals' | 'trades' | 'positions' | 'cities' | 'logs';

interface SystemStatus {
  status: string;
  tradingMode: string;
  timestamp: string;
  uptime: string;
  uptimeMs: number;
}

function App() {
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const status = useApi<SystemStatus>('/api/status', 10000);
  const ws = useWebSocket();

  const isConnected = status.data?.status === 'ok' && ws.connected;
  const tradingMode = status.data?.tradingMode || 'unknown';

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'signals', label: 'Signals' },
    { id: 'trades', label: 'Trades' },
    { id: 'positions', label: 'Positions' },
    { id: 'cities', label: 'Cities' },
    { id: 'logs', label: 'Logs' },
  ];

  const getModeColor = (mode: string): string => {
    switch (mode.toLowerCase()) {
      case 'live':
        return 'bg-red-500/20 text-red-400 border-red-500/30';
      case 'shadow':
        return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
      case 'simulation':
        return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      default:
        return 'bg-slate-500/20 text-slate-400 border-slate-500/30';
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/50 backdrop-blur-sm sticky top-0 z-50">
        <div className="container mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <h1 className="text-2xl font-bold text-slate-100">
                Weather Trading System
              </h1>
              <div className="flex items-center gap-2">
                <div
                  className={`w-2 h-2 rounded-full ${
                    isConnected ? 'bg-green-500 animate-pulse' : 'bg-slate-600'
                  }`}
                  title={isConnected ? 'Connected' : 'Disconnected'}
                />
                <span className="text-sm text-slate-400">
                  {isConnected ? 'Connected' : 'Disconnected'}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium uppercase tracking-wider ${getModeColor(
                  tradingMode
                )}`}
              >
                {tradingMode}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Tab Navigation */}
      <nav className="border-b border-slate-800 bg-slate-900/30">
        <div className="container mx-auto px-6">
          <div className="flex gap-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-6 py-3 text-sm font-medium transition-colors relative ${
                  activeTab === tab.id
                    ? 'text-blue-400'
                    : 'text-slate-400 hover:text-slate-300'
                }`}
              >
                {tab.label}
                {activeTab === tab.id && (
                  <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-500" />
                )}
              </button>
            ))}
          </div>
        </div>
      </nav>

      {/* Tab Content */}
      <main className="container mx-auto px-6 py-6">
        {status.loading && !status.data ? (
          <div className="flex items-center justify-center py-12">
            <div className="text-slate-400">Loading system status...</div>
          </div>
        ) : status.error ? (
          <div className="flex items-center justify-center py-12">
            <div className="text-red-400">Error: {status.error}</div>
          </div>
        ) : (
          <>
            {activeTab === 'overview' && <Overview />}
            {activeTab === 'signals' && <SignalsTable />}
            {activeTab === 'trades' && <TradesTable />}
            {activeTab === 'positions' && <PositionsTable />}
            {activeTab === 'cities' && <CitiesGrid />}
            {activeTab === 'logs' && <LogsViewer />}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
