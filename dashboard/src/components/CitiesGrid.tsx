import { useApi } from '../hooks/useApi';

interface CityConfig {
  name: string;
  icao: string;
  lat: number;
  lon: number;
  tz: string;
  unit: string;
  region: string;
  primarySource: string;
  backupSource?: string;
}

export default function CitiesGrid() {
  const { data: cities, loading, error } = useApi<CityConfig[]>('/api/cities', 10000);

  if (loading && !cities) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  if (error && !cities) {
    return (
      <div className="bg-red-900/20 border border-red-500/50 rounded-lg p-4 text-red-400">
        Error loading cities: {error}
      </div>
    );
  }

  if (!cities || cities.length === 0) {
    return (
      <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-12 text-center text-[#94a3b8]">
        No cities configured
      </div>
    );
  }

  const groupedCities = cities.reduce((acc, city) => {
    if (!acc[city.region]) {
      acc[city.region] = [];
    }
    acc[city.region].push(city);
    return acc;
  }, {} as Record<string, CityConfig[]>);

  const getUnitBadge = (unit: string): string => {
    return unit === 'F' ? 'bg-blue-500/20 text-blue-400' : 'bg-orange-500/20 text-orange-400';
  };

  const getRegionColor = (region: string): string => {
    const colors: Record<string, string> = {
      'North America': 'text-blue-400 border-blue-500/30',
      'US': 'text-blue-400 border-blue-500/30',
      'Europe': 'text-purple-400 border-purple-500/30',
      'Asia': 'text-green-400 border-green-500/30',
      'Oceania': 'text-cyan-400 border-cyan-500/30',
      'South America': 'text-yellow-400 border-yellow-500/30',
      'Africa': 'text-red-400 border-red-500/30',
    };
    return colors[region] || 'text-gray-400 border-gray-500/30';
  };

  return (
    <div className="space-y-8">
      {Object.entries(groupedCities)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([region, regionCities]) => (
          <div key={region}>
            <h3
              className={`text-lg font-semibold mb-4 pb-2 border-b ${getRegionColor(
                region
              )}`}
            >
              {region}
              <span className="ml-2 text-sm text-[#94a3b8] font-normal">
                ({regionCities.length} {regionCities.length === 1 ? 'city' : 'cities'})
              </span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {regionCities
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((city) => (
                  <div
                    key={city.icao}
                    className="bg-[#1e293b] border border-[#334155] rounded-lg p-4 hover:border-[#475569] transition-colors"
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex-1">
                        <h4 className="text-[#f1f5f9] font-semibold text-base mb-1">
                          {city.name}
                        </h4>
                        <div className="text-[#94a3b8] text-sm font-mono">
                          {city.icao}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-1 rounded text-xs font-bold ${getUnitBadge(
                          city.unit
                        )}`}
                      >
                        °{city.unit}
                      </span>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div className="flex items-center text-[#94a3b8]">
                        <svg
                          className="w-4 h-4 mr-2 flex-shrink-0"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
                          />
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
                          />
                        </svg>
                        <span>
                          {city.lat.toFixed(2)}°, {city.lon.toFixed(2)}°
                        </span>
                      </div>

                      <div className="flex items-center text-[#94a3b8]">
                        <svg
                          className="w-4 h-4 mr-2 flex-shrink-0"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                          />
                        </svg>
                        <span>{city.tz}</span>
                      </div>

                      <div className="pt-2 border-t border-[#334155] space-y-1">
                        <div className="flex items-center">
                          <span className="text-[#94a3b8] mr-2">Primary:</span>
                          <span className="text-[#f1f5f9] font-medium text-xs">
                            {city.primarySource}
                          </span>
                        </div>
                        {city.backupSource && (
                          <div className="flex items-center">
                            <span className="text-[#94a3b8] mr-2">Backup:</span>
                            <span className="text-[#f1f5f9] font-medium text-xs">
                              {city.backupSource}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        ))}
    </div>
  );
}
