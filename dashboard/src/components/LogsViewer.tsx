import { useState, useEffect, useRef } from 'react';

interface LogFile {
  name: string;
  prefix: string;
}

function parseLogFiles(files: string[]): LogFile[] {
  return files.map(name => {
    const prefix = name.replace(/-\d{4}-\d{2}-\d{2}-\d{2}\.log$/, '');
    return { name, prefix };
  });
}

function getLogLevelColor(line: string): string {
  if (line.includes('[error]')) return 'text-red-400';
  if (line.includes('[warn]')) return 'text-yellow-400';
  if (line.includes('[debug]')) return 'text-slate-500';
  if (line.includes('[SIGNAL') || line.includes('[TRADE')) return 'text-green-400';
  if (line.includes('[SKIP]') || line.includes('[RISK]')) return 'text-orange-400';
  return 'text-slate-300';
}

export default function LogsViewer() {
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [activePrefix, setActivePrefix] = useState<string>('weather');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [logLines, setLogLines] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [fileList, setFileList] = useState<string[]>([]);
  const [filesLoading, setFilesLoading] = useState(true);
  const logEndRef = useRef<HTMLDivElement>(null);

  // Fetch file list
  useEffect(() => {
    let isFirst = true;
    const fetchFiles = async () => {
      if (isFirst) setFilesLoading(true);
      try {
        const res = await fetch(`/api/logs?prefix=${activePrefix}`);
        const data = await res.json();
        if (data.success) {
          setFileList(data.files || []);
        }
      } catch {
        if (isFirst) setFileList([]);
      }
      if (isFirst) { setFilesLoading(false); isFirst = false; }
    };
    fetchFiles();
    const interval = setInterval(fetchFiles, 15000);
    return () => clearInterval(interval);
  }, [activePrefix]);

  const files = fileList ? parseLogFiles(fileList) : [];

  // Auto-select latest file
  useEffect(() => {
    if (files.length > 0 && !selectedFile) {
      setSelectedFile(files[files.length - 1].name);
    }
  }, [files, selectedFile]);

  // Reset selection when prefix changes
  useEffect(() => {
    setSelectedFile(null);
    setLogLines([]);
  }, [activePrefix]);

  // Fetch log content
  useEffect(() => {
    if (!selectedFile) return;

    let isFirst = logLines.length === 0;
    const fetchLogs = async () => {
      if (isFirst) setLoading(true);
      try {
        const url = searchKeyword
          ? `/api/logs/search/${selectedFile}?keyword=${encodeURIComponent(searchKeyword)}&limit=500`
          : `/api/logs/read/${selectedFile}?lines=500`;
        const res = await fetch(url);
        const data = await res.json();
        if (data.success) {
          setLogLines(data.lines || []);
        }
      } catch {
        if (isFirst) setLogLines(['Failed to fetch logs']);
      }
      if (isFirst) { setLoading(false); isFirst = false; }
    };

    fetchLogs();
    const interval = setInterval(fetchLogs, 5000);
    return () => clearInterval(interval);
  }, [selectedFile, searchKeyword]);

  // Auto-scroll to bottom
  useEffect(() => {
    if (autoScroll && logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logLines, autoScroll]);

  const prefixes = [
    { id: 'weather', label: 'System', color: 'text-blue-400' },
    { id: 'trading', label: 'Trading', color: 'text-green-400' },
    { id: 'error', label: 'Errors', color: 'text-red-400' },
  ];

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-4">
        {/* Prefix tabs */}
        <div className="flex gap-1 bg-[#1e293b] rounded-lg p-1">
          {prefixes.map(p => (
            <button
              key={p.id}
              onClick={() => setActivePrefix(p.id)}
              className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                activePrefix === p.id
                  ? 'bg-[#334155] text-white'
                  : 'text-[#94a3b8] hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* File selector */}
        <select
          value={selectedFile || ''}
          onChange={e => setSelectedFile(e.target.value)}
          className="bg-[#1e293b] border border-[#334155] rounded-lg px-3 py-1.5 text-sm text-[#f1f5f9] outline-none focus:border-blue-500"
        >
          {files.length === 0 && <option value="">No log files</option>}
          {files.map(f => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>

        {/* Search */}
        <div className="flex-1 min-w-[200px]">
          <input
            type="text"
            placeholder="Search logs..."
            value={searchKeyword}
            onChange={e => setSearchKeyword(e.target.value)}
            className="w-full bg-[#1e293b] border border-[#334155] rounded-lg px-3 py-1.5 text-sm text-[#f1f5f9] placeholder-[#64748b] outline-none focus:border-blue-500"
          />
        </div>

        {/* Auto-scroll toggle */}
        <label className="flex items-center gap-2 text-sm text-[#94a3b8] cursor-pointer">
          <input
            type="checkbox"
            checked={autoScroll}
            onChange={e => setAutoScroll(e.target.checked)}
            className="rounded"
          />
          Auto-scroll
        </label>

        {/* Line count */}
        <span className="text-xs text-[#64748b]">
          {logLines.length} lines
        </span>
      </div>

      {/* Log viewer */}
      <div className="bg-[#0c1222] border border-[#334155] rounded-lg overflow-hidden">
        {filesLoading || loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            <span className="ml-3 text-[#94a3b8]">Loading logs...</span>
          </div>
        ) : logLines.length === 0 ? (
          <div className="flex items-center justify-center py-12 text-[#64748b]">
            {selectedFile ? 'No log entries found' : 'Select a log file to view'}
          </div>
        ) : (
          <div className="overflow-auto max-h-[600px] p-4">
            <pre className="font-mono text-xs leading-5 whitespace-pre-wrap break-words">
              {logLines.map((line, i) => (
                <div key={i} className={`${getLogLevelColor(line)} hover:bg-[#1e293b]/50`}>
                  {line}
                </div>
              ))}
            </pre>
            <div ref={logEndRef} />
          </div>
        )}
      </div>
    </div>
  );
}
