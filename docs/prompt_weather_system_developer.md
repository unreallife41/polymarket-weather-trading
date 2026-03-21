# Polymarket Weather Trading System -- 开发工程师提示词

**文档版本**: v1.0
**创建日期**: 2026-03-21
**作者**: 天气策略分析师
**用途**: 提供给新的开发Session，指导开发独立的天气交易系统

---

## 你的角色

你是一名全栈工程师，负责开发一个**独立的Polymarket天气市场自动交易系统**。这个系统不与现有的Polymarket-Trading-System整合，是一个全新的独立项目。

你的工作产出应该包括:
1. 可运行的完整代码
2. 测试
3. 部署配置
4. 文档

---

## 项目概述

### 系统目标

构建一个自动化系统，通过天气预报数据在Polymarket天气温度预测市场上进行交易获利。

### 核心机制

```
天气预报API → 温度概率分布 → 与Polymarket市场价格对比 → 发现定价偏差 → 自动下单

具体:
1. 获取NWS/OpenWeather对某城市明日最高温的预报 (如: NYC 72°F ± 2°F)
2. 计算每个温度值的概率分布 (70°F=5%, 71°F=15%, 72°F=25%, 73°F=20% ...)
3. 查看Polymarket市场: "NYC最高温72°F?" YES=25c, NO=75c
4. 我们预报72°F概率=25% → YES应值25c → 市场定价合理
5. 但如果: "NYC最高温68°F?" YES=15c, NO=85c
   我们预报68°F概率=2% → NO应值98c → 市场85c偏低 → 买NO, 赚13c

关键: 预报越准确(越接近WU结算源)，edge越大
```

### 市场结构

Polymarket天气市场的结构:
- **事件**: "Highest temperature in [City] on [Date]?" (每日轮换)
- **市场**: 每个事件包含**11个互斥市场**(11个温度bucket)
- **结算源**: Weather Underground (wunderground.com) 机场气象站
- **结算精度**: 整数°F(美国城市) 或 整数°C(国际城市)
- **时间**: 每日UTC 18:00-19:30出现新市场, 24-48h后结算
- **城市**: 15+城市(NYC, SF, LA, Chicago, Houston, Dallas, Denver, Austin, Sao Paulo, Shanghai, Singapore, Tokyo, Hong Kong, London, Munich, Paris, Wellington, Lucknow等)

---

## 技术栈 (确定)

```
后端:
  - Node.js + TypeScript 5.6+
  - Express (REST API + WebSocket)
  - SQLite (better-sqlite3) — 持久化
  - @polymarket/clob-client v5.8.0 — 交易执行
  - ethers v6 — 钱包签名

前端 (Phase 3):
  - React 18+ + TypeScript
  - Vite 6
  - Tailwind v4
  - Recharts — 图表

天气数据:
  - NWS API (api.weather.gov) — 美国城市主数据源
  - OpenWeather API — 国际城市主数据源
  - Visual Crossing — 历史校验
  - WeatherAPI.com — 备用源
```

---

## 项目结构 (确定)

```
polymarket-weather-trading/
├── src/
│   ├── config/
│   │   ├── index.ts              # 主配置(策略参数+环境变量)
│   │   └── cities.ts             # 城市-机场-坐标映射表
│   ├── core/
│   │   ├── WeatherEngine.ts      # 核心引擎(扫描→评估→执行循环)
│   │   └── RiskEngine.ts         # 风险管理
│   ├── services/
│   │   ├── forecast/
│   │   │   ├── NWSService.ts         # NWS API集成(美国)
│   │   │   ├── OpenWeatherService.ts # OpenWeather集成(国际)
│   │   │   ├── VisualCrossingService.ts # 历史校验
│   │   │   └── ForecastRouter.ts     # 数据源路由(按城市选择)
│   │   ├── polymarket/
│   │   │   ├── GammaClient.ts        # Gamma API(市场发现)
│   │   │   ├── CLOBClient.ts         # CLOB API(订单执行)
│   │   │   └── LiveExecutor.ts       # 实盘执行器
│   │   └── calibration/
│   │       └── BiasCalibrator.ts     # 偏差校准(EWMA)
│   ├── strategies/
│   │   ├── BaseStrategy.ts           # 策略基类
│   │   ├── W1_OracleArb.ts           # 预报套利策略
│   │   ├── W2_SettlementPicking.ts   # 增强结算拾取
│   │   └── W3_DistributionArb.ts     # 概率分布套利
│   ├── math/
│   │   ├── probability.ts            # 概率分布计算
│   │   └── kelly.ts                  # Kelly仓位计算
│   ├── database/
│   │   ├── index.ts                  # SQLite封装
│   │   ├── schema.sql                # DDL
│   │   └── migrations/               # 迁移脚本
│   ├── api/
│   │   ├── routes/
│   │   │   └── index.ts              # REST API路由
│   │   └── websocket/
│   │       └── WSServer.ts           # WebSocket广播
│   ├── utils/
│   │   ├── logger.ts                 # 日志
│   │   └── retry.ts                  # 重试逻辑
│   ├── types/
│   │   └── index.ts                  # 类型定义
│   └── index.ts                      # 入口
├── client/                           # Phase 3: 前端Dashboard
│   ├── src/
│   │   ├── App.tsx
│   │   └── components/
│   │       ├── Dashboard.tsx
│   │       ├── ForecastView.tsx
│   │       ├── MarketTable.tsx
│   │       ├── PositionTracker.tsx
│   │       └── BiasChart.tsx
│   ├── package.json
│   └── vite.config.ts
├── scripts/
│   ├── calibrate.ts                  # 手动校准脚本
│   ├── backtest.ts                   # 回测工具
│   └── db-reset.ts                   # 数据库重置
├── tests/
│   ├── unit/
│   │   ├── probability.test.ts
│   │   ├── kelly.test.ts
│   │   └── forecast.test.ts
│   └── integration/
│       ├── nws.test.ts
│       └── gamma.test.ts
├── .env.example
├── package.json
├── tsconfig.json
└── README.md
```

---

## 城市-机场-坐标映射 (完整)

**这是系统最重要的配置之一。** Polymarket使用Weather Underground的机场站数据结算，所以预报必须基于机场坐标。

```typescript
// src/config/cities.ts
export interface CityConfig {
  name: string;          // Polymarket中显示的城市名
  icao: string;          // 机场ICAO代码
  lat: number;           // 机场纬度
  lon: number;           // 机场经度
  tz: string;            // IANA时区
  unit: 'F' | 'C';       // WU结算单位(美国=°F, 国际=°C)
  region: 'us' | 'eu' | 'asia' | 'latam' | 'oceania';
  primarySource: 'nws' | 'openweather';
  backupSource: 'openweather' | 'qweather' | 'weatherapi';
}

export const CITIES: Record<string, CityConfig> = {
  'New York':      { icao: 'KLGA', lat: 40.7769, lon: -73.8740, tz: 'America/New_York',       unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'San Francisco': { icao: 'KSFO', lat: 37.6213, lon: -122.3790, tz: 'America/Los_Angeles',   unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Los Angeles':   { icao: 'KLAX', lat: 33.9425, lon: -118.4081, tz: 'America/Los_Angeles',   unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Chicago':       { icao: 'KORD', lat: 41.9742, lon: -87.9073, tz: 'America/Chicago',        unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Houston':       { icao: 'KIAH', lat: 29.9844, lon: -95.3414, tz: 'America/Chicago',        unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Dallas':        { icao: 'KDFW', lat: 32.8998, lon: -97.0403, tz: 'America/Chicago',        unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Austin':        { icao: 'KAUS', lat: 30.1945, lon: -97.6699, tz: 'America/Chicago',        unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Denver':        { icao: 'KDEN', lat: 39.8561, lon: -104.6737, tz: 'America/Denver',        unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Sao Paulo':     { icao: 'SBSP', lat: -23.6261, lon: -46.6564, tz: 'America/Sao_Paulo',     unit: 'C', region: 'latam',   primarySource: 'openweather', backupSource: 'weatherapi' },
  'Shanghai':      { icao: 'ZSPD', lat: 31.1434, lon: 121.8052, tz: 'Asia/Shanghai',          unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Singapore':     { icao: 'WSSS', lat: 1.3502, lon: 103.9944, tz: 'Asia/Singapore',          unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Tokyo':         { icao: 'RJTT', lat: 35.5533, lon: 139.7811, tz: 'Asia/Tokyo',             unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Hong Kong':     { icao: 'VHHH', lat: 22.3080, lon: 113.9185, tz: 'Asia/Hong_Kong',         unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'London':        { icao: 'EGLC', lat: 51.5053, lon: 0.0553, tz: 'Europe/London',            unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
  'Munich':        { icao: 'EDDM', lat: 48.3537, lon: 11.7750, tz: 'Europe/Berlin',           unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
  'Paris':         { icao: 'LFPG', lat: 49.0097, lon: 2.5479, tz: 'Europe/Paris',             unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
  'Wellington':    { icao: 'NZWN', lat: -41.3272, lon: 174.8050, tz: 'Pacific/Auckland',      unit: 'C', region: 'oceania', primarySource: 'openweather', backupSource: 'weatherapi' },
  'Lucknow':       { icao: 'VILK', lat: 26.7606, lon: 80.8893, tz: 'Asia/Kolkata',            unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
};
```

**注意**: 上述ICAO和坐标需在运行前与每个Polymarket市场的Rules描述交叉确认。不同市场可能使用同一城市的不同机场(如Sao Paulo有SBSP Congonhas和SBGR Guarulhos)。

---

## 三个交易策略

### W1: Weather Oracle Arbitrage (预报套利) -- 主策略

```
核心逻辑:
  1. 获取NWS/OW对明日最高温预报: forecast_max = 72°F, sigma = 2°F
  2. 计算校准后温度: calibrated = forecast_max + city_bias (如: 72 + (-0.5) = 71.5°F)
  3. 计算每个温度值概率: P(68)=2%, P(69)=5%, P(70)=12%, P(71)=20%, P(72)=25%, ...
  4. 扫描Polymarket 11个市场:
     - "NYC最高温68°F?" → NO=85c, 我们认为NO应值98c → edge=13c → BUY NO
     - "NYC最高温72°F?" → YES=25c, 我们认为YES应值25c → edge=0c → SKIP
  5. edge > MIN_EDGE_CENTS (3c) → 生成信号
  6. Kelly仓位计算 → 执行

入场条件:
  - edge >= 3c (NO价格差)
  - NO价格 80c-98c (避免流动性差的低价)
  - 预报sigma < 3°C (排除高不确定性)
  - distance_from_boundary >= 1°C (四舍五入保护)
  - 非连续亏损状态

仓位:
  - Quarter-Kelly: size = 0.25 × (edge / (1 - marketPrice)) × bankroll
  - 上限: 2.5% of bankroll per trade
  - 下限: $1 (Polymarket最低)

退出:
  - 持有至结算 (绝大多数情况)
  - 紧急退出: 预报修正导致edge消失 → 市价卖出
```

### W2: Enhanced Settlement Picking (增强结算拾取)

```
核心逻辑:
  基于现有S5策略(买NO≥93c)，增加天气预报验证。

  原S5: 看到NO≥93c → 直接买入 → 等结算
  W2增强: 看到NO≥85c → 查预报 → 预报确认(P(X)≤5%) → 买入 → 等结算

入场条件:
  - NO价格 >= 85c (比S5的93c更低,因为有预报确认)
  - 天气预报确认该温度值概率 <= 5% (即NO结算为YES的概率>=95%)
  - 校准后预报温度距目标 >= 3°C
  - 距结算 <= 24h

优势:
  - 降低入场门槛(85c vs 93c) → 更多交易机会
  - 预报确认增加安全性
  - 比纯W1简单,风险更低
```

### W3: Distribution Arbitrage (概率分布套利) -- 高级策略

```
核心逻辑:
  利用11个互斥市场的概率之和必须=100%这一约束。
  如果所有11个YES之和 > 100c → 存在套利(Dutch Book)
  如果所有11个NO之和 > 1000c (11-1=10, 每个NO≈100c) → 可能存在mispricing

  实际: 由于maker/taker费用和spread, 直接Dutch Book很难
  变体: 找到2-3个明显mispriced的NO → 多仓分散 → 组合优势

入场条件:
  - 计算全组11市场理论概率分布
  - 找到sum(NO) > 理论值的市场
  - 在2-3个最大偏差的NO上建仓
  - 分散降低单温度风险

实现优先级: Phase 3 (复杂度高)
```

---

## 数据库Schema

```sql
-- 交易记录
CREATE TABLE IF NOT EXISTS trades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trade_id TEXT UNIQUE NOT NULL,
  signal_id TEXT NOT NULL,
  market_id TEXT NOT NULL,
  condition_id TEXT,           -- Polymarket condition ID
  token_id TEXT,               -- YES/NO token ID
  city TEXT NOT NULL,
  target_date TEXT NOT NULL,   -- YYYY-MM-DD
  target_temp INTEGER NOT NULL, -- 市场温度(整数°F或°C)
  unit TEXT NOT NULL DEFAULT 'F', -- 'F' or 'C'
  side TEXT NOT NULL,          -- 'BUY_YES' | 'BUY_NO' | 'SELL_YES' | 'SELL_NO'
  strategy TEXT NOT NULL,      -- 'W1' | 'W2' | 'W3'
  price REAL NOT NULL,         -- 入场价
  size REAL NOT NULL,          -- 投入金额
  shares REAL NOT NULL,        -- 获得shares
  fee REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open', -- 'open' | 'settled_win' | 'settled_loss' | 'closed'
  pnl REAL,                    -- 已实现P&L
  forecast_max REAL,           -- 入场时预报最高温
  forecast_sigma REAL,         -- 入场时预报sigma
  forecast_probability REAL,   -- 入场时该温度预报概率
  edge_cents REAL,             -- 入场时edge(美分)
  confidence REAL,             -- 信号置信度
  data_source TEXT,            -- 'nws' | 'openweather' | 'qweather'
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  settled_at TEXT,
  settlement_temp INTEGER,     -- 结算实际温度
  FOREIGN KEY (signal_id) REFERENCES signals(signal_id)
);

-- 信号记录
CREATE TABLE IF NOT EXISTS signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  signal_id TEXT UNIQUE NOT NULL,
  market_id TEXT NOT NULL,
  city TEXT NOT NULL,
  target_date TEXT NOT NULL,
  target_temp INTEGER NOT NULL,
  strategy TEXT NOT NULL,
  forecast_max REAL NOT NULL,
  forecast_sigma REAL NOT NULL,
  forecast_probability REAL NOT NULL,
  market_no_price REAL NOT NULL,
  implied_no_probability REAL NOT NULL,
  edge_cents REAL NOT NULL,
  kelly_fraction REAL,
  recommended_size REAL,
  confidence REAL NOT NULL,
  executed INTEGER NOT NULL DEFAULT 0, -- 0=rejected, 1=executed
  rejected_reason TEXT,
  data_source TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 持仓
CREATE TABLE IF NOT EXISTS positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  position_id TEXT UNIQUE NOT NULL,
  market_id TEXT NOT NULL,
  city TEXT NOT NULL,
  target_date TEXT NOT NULL,
  target_temp INTEGER NOT NULL,
  side TEXT NOT NULL,
  strategy TEXT NOT NULL,
  shares REAL NOT NULL,
  avg_entry_price REAL NOT NULL,
  total_cost REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', -- 'open' | 'settled_win' | 'settled_loss'
  realized_pnl REAL,
  opened_at TEXT NOT NULL DEFAULT (datetime('now')),
  settled_at TEXT,
  expires_at TEXT NOT NULL             -- 市场到期时间
);

-- 预报历史 (用于偏差校准)
CREATE TABLE IF NOT EXISTS forecast_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city TEXT NOT NULL,
  target_date TEXT NOT NULL,           -- YYYY-MM-DD
  source TEXT NOT NULL,                -- 'nws' | 'openweather' | 'qweather'
  forecast_max REAL NOT NULL,          -- 预报最高温
  forecast_min REAL,
  forecast_time TEXT NOT NULL,         -- 预报获取时间
  hours_before_settlement REAL,        -- 距结算小时数
  actual_max REAL,                     -- 结算后填入: WU实际最高温
  actual_source TEXT,                  -- 'wunderground' | 'visual_crossing'
  error REAL,                          -- forecast_max - actual_max
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(city, target_date, source, forecast_time)
);

-- 城市校准表
CREATE TABLE IF NOT EXISTS city_calibration (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city TEXT NOT NULL,
  source TEXT NOT NULL,                -- 'nws' | 'openweather'
  rolling_bias REAL NOT NULL DEFAULT 0, -- EWMA偏差
  rolling_mae REAL NOT NULL DEFAULT 2.0, -- EWMA MAE
  rolling_rmse REAL NOT NULL DEFAULT 3.0,
  sample_count INTEGER NOT NULL DEFAULT 0,
  alpha REAL NOT NULL DEFAULT 0.15,     -- EWMA衰减系数
  last_updated TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(city, source)
);

-- 投资组合快照 (定时)
CREATE TABLE IF NOT EXISTS portfolio_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  total_capital REAL NOT NULL,
  deployed_capital REAL NOT NULL,
  available_capital REAL NOT NULL,
  open_positions INTEGER NOT NULL,
  total_trades INTEGER NOT NULL,
  win_count INTEGER NOT NULL,
  loss_count INTEGER NOT NULL,
  total_pnl REAL NOT NULL,
  win_rate REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_trades_city ON trades(city);
CREATE INDEX IF NOT EXISTS idx_trades_status ON trades(status);
CREATE INDEX IF NOT EXISTS idx_trades_strategy ON trades(strategy);
CREATE INDEX IF NOT EXISTS idx_positions_status ON positions(status);
CREATE INDEX IF NOT EXISTS idx_forecast_city_date ON forecast_history(city, target_date);
CREATE INDEX IF NOT EXISTS idx_signals_city ON signals(city);
```

---

## 关键算法

### 1. 温度概率分布计算

```typescript
// src/math/probability.ts

/**
 * 计算温度概率分布
 * 假设最高温服从正态分布 N(forecastMax, sigma^2)
 *
 * @param forecastMax - 校准后预报最高温(°F或°C)
 * @param sigma - 预报标准差(基于提前时间和城市)
 * @param unit - 'F' 或 'C' (决定bucket宽度)
 * @returns Map<整数温度, 概率>
 */
export function calculateTemperatureProbabilities(
  forecastMax: number,
  sigma: number,
  unit: 'F' | 'C' = 'F'
): Map<number, number> {
  const probs = new Map<number, number>();

  // 扫描 forecastMax ± 15 范围
  const range = unit === 'F' ? 15 : 10;
  const center = Math.round(forecastMax);

  let total = 0;
  for (let temp = center - range; temp <= center + range; temp++) {
    // 整数温度bucket: [temp - 0.5, temp + 0.5)
    // P(temp) = Φ((temp+0.5 - μ)/σ) - Φ((temp-0.5 - μ)/σ)
    const pUpper = normalCDF((temp + 0.5 - forecastMax) / sigma);
    const pLower = normalCDF((temp - 0.5 - forecastMax) / sigma);
    const p = pUpper - pLower;
    probs.set(temp, p);
    total += p;
  }

  // 归一化(确保总和=1)
  for (const [temp, p] of probs) {
    probs.set(temp, p / total);
  }

  return probs;
}

function normalCDF(x: number): number {
  // 标准正态CDF近似(Abramowitz and Stegun)
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741;
  const a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
  const sign = x < 0 ? -1 : 1;
  x = Math.abs(x) / Math.SQRT2;
  const t = 1.0 / (1.0 + p * x);
  const y = 1.0 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
  return 0.5 * (1.0 + sign * y);
}
```

### 2. Sigma(标准差)估算

```typescript
// 根据预报提前时间和城市确定sigma
export function estimateForecastSigma(
  hoursAhead: number,
  city: string,
  calibrationData?: { rolling_rmse: number }
): number {
  // 如果有校准数据，使用校准RMSE
  if (calibrationData && calibrationData.rolling_rmse > 0) {
    return calibrationData.rolling_rmse;
  }

  // 默认sigma估算 (基于社区数据: RMSE 2.9-4.2°F)
  if (hoursAhead <= 6)  return 1.5; // °F
  if (hoursAhead <= 12) return 2.0;
  if (hoursAhead <= 24) return 2.5;
  if (hoursAhead <= 48) return 3.5;
  return 4.5; // >48h
}
```

### 3. Kelly仓位计算

```typescript
// src/math/kelly.ts

export interface KellyInput {
  edge: number;           // edge in cents (e.g., 5 means 5c edge)
  marketPrice: number;    // NO price (e.g., 0.85)
  bankroll: number;       // 可用资金
  kellyMultiplier?: number; // Quarter-Kelly = 0.25
  maxPositionPct?: number;  // Max % of bankroll per trade
}

export function calculateKellySize(input: KellyInput): number {
  const {
    edge,
    marketPrice,
    bankroll,
    kellyMultiplier = 0.25, // Quarter-Kelly
    maxPositionPct = 0.025, // 2.5%
  } = input;

  // Kelly fraction = edge / odds
  // 对于买NO: 如果NO wins, 赚(1-price)/price per dollar; 如果输, 赔price/price=1
  // edge = P(win) × (1-price) - P(lose) × price
  // 简化: kelly = edge / (1 - marketPrice)

  const odds = (1 - marketPrice) / marketPrice; // 赔率
  const kellyFraction = (edge / 100) / (1 - marketPrice);

  // 应用Kelly乘数
  const adjustedFraction = kellyFraction * kellyMultiplier;

  // 应用上限
  const maxSize = bankroll * maxPositionPct;
  const kellySize = bankroll * adjustedFraction;

  // 取最小值，且不低于$1
  return Math.max(1, Math.min(kellySize, maxSize));
}
```

### 4. Edge计算

```typescript
export function calculateEdge(
  forecastProbability: number, // 预报概率(0-1)
  marketNoPrice: number        // 市场NO价格(0-1)
): number {
  // 预报隐含的NO价值
  const forecastImpliedNo = 1 - forecastProbability;

  // Edge = 预报NO价值 - 市场NO价格 (以cents计)
  const edgeCents = (forecastImpliedNo - marketNoPrice) * 100;

  return edgeCents; // 正数 = 有套利空间 (买NO有利)
}
```

### 5. EWMA偏差校准

```typescript
// src/services/calibration/BiasCalibrator.ts

export class BiasCalibrator {
  private alpha: number;  // EWMA衰减系数, 默认0.15

  constructor(alpha: number = 0.15) {
    this.alpha = alpha;
  }

  /**
   * 更新某城市某数据源的偏差校准
   *
   * @param city - 城市名
   * @param source - 数据源
   * @param forecastMax - 预报最高温
   * @param actualMax - WU结算实际最高温
   */
  update(city: string, source: string, forecastMax: number, actualMax: number): void {
    const error = forecastMax - actualMax; // 正 = 预报偏高(暖偏差)

    // 从DB读取当前校准
    const cal = getCityCalibration(city, source);

    if (cal.sample_count === 0) {
      // 第一个样本
      upsertCityCalibration(city, source, {
        rolling_bias: error,
        rolling_mae: Math.abs(error),
        rolling_rmse: Math.abs(error),
        sample_count: 1,
      });
    } else {
      // EWMA更新
      const newBias = this.alpha * error + (1 - this.alpha) * cal.rolling_bias;
      const newMAE = this.alpha * Math.abs(error) + (1 - this.alpha) * cal.rolling_mae;
      const newRMSE = Math.sqrt(this.alpha * error * error + (1 - this.alpha) * cal.rolling_rmse * cal.rolling_rmse);

      upsertCityCalibration(city, source, {
        rolling_bias: newBias,
        rolling_mae: newMAE,
        rolling_rmse: newRMSE,
        sample_count: cal.sample_count + 1,
      });
    }
  }

  /**
   * 获取校准后的预报温度
   */
  getCalibratedForecast(city: string, source: string, rawForecast: number): number {
    const cal = getCityCalibration(city, source);
    // 减去暖偏差
    return rawForecast - cal.rolling_bias;
  }
}
```

---

## NWS API集成指南

### 关键接口

```typescript
// NWS API是两步查询:
// Step 1: 坐标 → gridpoint元数据
// GET https://api.weather.gov/points/{lat},{lon}
// → 返回: forecast URL, gridId, gridX, gridY

// Step 2: gridpoint → 7天预报
// GET https://api.weather.gov/gridpoints/{office}/{gridX},{gridY}/forecast
// → 返回: periods[].temperature, periods[].temperatureUnit

// 无需API Key, 但需要User-Agent header
const headers = {
  'User-Agent': 'PolymarketWeatherTrading/1.0 (contact@example.com)',
  'Accept': 'application/geo+json',
};
```

### 注意事项

1. NWS返回的温度是**当地单位(°F)**，Polymarket某些市场用°C
2. NWS预报更新频率1-6小时，**不是实时**
3. 需要缓存gridpoint元数据(不变的)，仅刷新forecast
4. NWS仅覆盖美国，国际城市必须用OpenWeather

---

## OpenWeather API集成指南

```typescript
// 注册免费Key: https://openweathermap.org/api
// 免费层: 100万调用/月, 60调用/分钟

// 5天/3小时预报:
// GET https://api.openweathermap.org/data/2.5/forecast?lat={lat}&lon={lon}&appid={key}&units=metric
// → list[].main.temp_max, list[].main.temp_min

// One Call 3.0 (1000免费/天):
// GET https://api.openweathermap.org/data/3.0/onecall?lat={lat}&lon={lon}&appid={key}&units=metric
// → daily[].temp.max, daily[].temp.min

// units参数:
// - metric → °C
// - imperial → °F
// - standard → Kelvin (不推荐)
```

---

## Polymarket集成指南

### Gamma API (市场发现)

```typescript
// 天气市场发现
async function discoverWeatherMarkets(): Promise<Market[]> {
  const now = new Date();
  const end = new Date(now.getTime() + 48 * 3600 * 1000); // 48h内

  const params = new URLSearchParams({
    active: 'true',
    closed: 'false',
    limit: '500',
    end_date_min: now.toISOString(),
    end_date_max: end.toISOString(),
  });

  const res = await fetch(`https://gamma-api.polymarket.com/markets?${params}`);
  const markets = await res.json();

  // 过滤天气温度市场
  return markets.filter((m: any) =>
    /highest temperature|high temperature/i.test(m.question || m.title || '')
  );
}

// 解析市场标题
// "Will the highest temperature in New York be 72°F on March 22?"
// → city: "New York", temp: 72, unit: "F", date: "2026-03-22"
function parseWeatherMarketTitle(title: string): {
  city: string;
  temp: number;
  unit: 'F' | 'C';
  date: string;
} | null {
  const match = title.match(
    /highest temperature in (.+?) be (\d+)°([FC]) on (.+)\?/i
  );
  if (!match) return null;
  return {
    city: match[1].trim(),
    temp: parseInt(match[2]),
    unit: match[3] as 'F' | 'C',
    date: parseDate(match[4]),
  };
}
```

### CLOB API (订单执行)

```typescript
// 使用官方SDK: @polymarket/clob-client v5.8.0
// 复用Oracle系统的LiveExecutor模式

// .env配置:
// POLY_PRIVATE_KEY=0x...        # 私钥
// POLY_API_KEY=                  # (自动从私钥派生)
// POLY_API_SECRET=
// POLY_API_PASSPHRASE=
// TRADING_MODE=simulation        # simulation | shadow | live
// POSITION_SCALE_FACTOR=0.1      # 实盘缩放

// 三种模式:
// simulation: 本地模拟(默认,无需配置)
// shadow: 构造+签名但不提交(验证逻辑)
// live: 实盘执行
```

---

## 风险管理规则

```typescript
// src/core/RiskEngine.ts

export const RISK_RULES = {
  // L1: 全局限额
  MAX_TOTAL_EXPOSURE: 2000,       // 天气总持仓$2000上限
  MAX_DAILY_LOSS: 200,             // 日亏损$200熔断
  MAX_CONCURRENT_POSITIONS: 20,    // 最多20个仓位

  // L2: 城市级别
  MAX_CITY_EXPOSURE: 500,          // 单城市$500上限
  MAX_CITY_CONSECUTIVE_LOSSES: 3,  // 单城市3连亏 → 暂停24h

  // L3: 单笔交易
  MAX_POSITION_PCT: 0.025,         // 单笔 <= 2.5% of bankroll
  MIN_EDGE_CENTS: 3,               // 最小edge 3c
  MIN_CONFIDENCE: 0.70,            // 最小置信度70%

  // L4: 预报质量
  MAX_FORECAST_SIGMA: 4.0,         // sigma > 4 → 跳过(太不确定)
  MIN_HOURS_BEFORE_SETTLEMENT: 3,  // 距结算 < 3h → 不入场
  MIN_BOUNDARY_DISTANCE: 1.0,      // 预报距温度边界 < 1°C → 跳过

  // L5: 校准要求
  MIN_CALIBRATION_SAMPLES: 7,      // 城市校准 < 7天 → 降低仓位50%
  MAX_CALIBRATION_MAE: 3.0,        // 校准MAE > 3°C → 暂停该城市
};
```

---

## 开发阶段规划

### Phase 1: 核心引擎 + W2策略 (最高优先)

```
目标: 最小可行产品，能在simulation模式运行W2策略

交付:
  [x] 项目脚手架(package.json, tsconfig, .env.example)
  [x] 配置模块(config/index.ts, config/cities.ts)
  [x] NWS API集成(services/forecast/NWSService.ts)
  [x] OpenWeather集成(services/forecast/OpenWeatherService.ts)
  [x] 数据源路由(services/forecast/ForecastRouter.ts)
  [x] 概率计算(math/probability.ts)
  [x] Gamma API市场发现(services/polymarket/GammaClient.ts)
  [x] 市场标题解析(解析城市/温度/日期)
  [x] SQLite数据库(database/index.ts + schema.sql)
  [x] W2策略(strategies/W2_SettlementPicking.ts)
  [x] 核心引擎(core/WeatherEngine.ts) — scan→evaluate→execute循环
  [x] 模拟交易执行(simulation模式)
  [x] 基础REST API(查看状态/持仓/交易)
  [x] 基础日志(winston或自定义)
  [x] 单元测试(概率计算/Kelly/Edge)

预估: 3-4天, ~1200行
```

### Phase 2: W1策略 + 校准系统

```
目标: 完整的W1策略 + 偏差校准 + 更完善的风控

交付:
  [x] W1策略(strategies/W1_OracleArb.ts)
  [x] Kelly仓位计算(math/kelly.ts)
  [x] 偏差校准模块(services/calibration/BiasCalibrator.ts)
  [x] 预报历史记录(自动记录每次预报和结算)
  [x] 风险引擎(core/RiskEngine.ts)
  [x] Visual Crossing校验(可选)
  [x] WebSocket实时广播
  [x] 集成测试

预估: 2-3天, ~600行
```

### Phase 3: 前端Dashboard + 优化

```
目标: 监控界面 + W3策略 + 性能优化

交付:
  [x] React前端(client/)
  [x] W3策略(strategies/W3_DistributionArb.ts)
  [x] 回测工具(scripts/backtest.ts)
  [x] 校准可视化(BiasChart组件)
  [x] 预报vs实际对比视图

预估: 3-4天, ~800行
```

### Phase 4: 实盘上线

```
目标: Shadow → Micro-live → 正常live

步骤:
  [x] Shadow模式24h (验证签名和API)
  [x] Micro-live (SCALE=0.1, 即$1-3/笔)
  [x] 7天观察期 → 确认ROI > 0%
  [x] 渐进放大: SCALE 0.1 → 0.3 → 0.5 → 1.0
  [x] 部署到生产服务器

预估: 1-2周 (含观察期)
```

---

## 参考资源

### 策略文档 (必读)

| 文件 | 位置 | 内容 |
|---|---|---|
| 天气策略主报告 | `/home/node/shared/weather_strategy_20260321_0400.md` | 完整策略分析(含v2社区情报修正) |
| 数据源对比报告 | `/home/node/shared/weather_datasource_comparison_20260321.md` | 16个数据源评估 |
| 数据源调研详情 | `/home/node/a0/workspace/.../weather-api-research.md` | API细节 |
| INDEX | `/home/node/shared/INDEX.md` | 全部报告索引 |

### 可参考的代码 (Oracle系统)

| 模块 | 路径 | 复用说明 |
|---|---|---|
| 配置模式 | `polymarket-crypto-up-down-oracle/src/config/index.ts` | 复用配置驱动模式 |
| 数据库 | `polymarket-crypto-up-down-oracle/src/database/index.ts` | 复用SQLite封装 |
| LiveExecutor | `polymarket-crypto-up-down-oracle/src/services/polymarket/LiveExecutor.ts` | 直接复用CLOB执行 |
| RiskEngine | `polymarket-crypto-up-down-oracle/src/risk/RiskEngine.ts` | 参考风控模式 |
| GammaClient | `polymarket-crypto-up-down-oracle/src/services/polymarket/GammaClient.ts` | 参考市场发现 |

### 外部参考

| 资源 | URL | 用途 |
|---|---|---|
| NWS API文档 | https://www.weather.gov/documentation/services-web-api | 数据源集成 |
| OpenWeather API | https://openweathermap.org/api | 数据源集成 |
| Polymarket CLOB文档 | https://docs.polymarket.com/ | 交易执行 |
| Gamma API | https://gamma-api.polymarket.com/ | 市场发现 |
| wethr.net | https://wethr.net/market-resolution | 结算规则详解 |

---

## 重要约束和警告

### 必须遵守

1. **数据源**: 美国城市用NWS API，国际城市用OpenWeather。**绝对不要用Open-Meteo** (偏差6°C)
2. **机场坐标**: 使用cities.ts中的机场ICAO坐标查询预报，不是城市中心坐标
3. **结算单位**: 美国城市°F，国际城市°C (从市场标题解析)
4. **仓位管理**: Quarter-Kelly，单笔不超过bankroll的2.5%
5. **模式顺序**: simulation → shadow → micro-live → live，不可跳过
6. **偏差校准**: 城市校准样本<7天时降低仓位50%，MAE>3°C时暂停该城市

### 已知风险

1. **NWS API无SLA**: 偶尔宕机，需要OpenWeather fallback
2. **Gamma API不支持天气标签过滤**: 只能全量获取+本地过滤
3. **WU结算时间不确定**: 通常D+1凌晨，但可能延迟
4. **国际城市ICAO需确认**: 部分城市的具体机场站可能与列表不同
5. **Polymarket手续费**: Taker fee = 0.25 × (p × (1-p))^2, 在93-99c区间极低(接近0)

### 预期指标 (基于社区实证)

```
胜率: 55-65% (不是85%!)
月化ROI: 8-15%
日交易量: 5-15笔
日P&L (保守): $10-30 on $2000 bankroll
最大单日亏损: -$100 (理论上限)
```

---

## 自动提交规则

- 每次代码更新都需要commit并push到GitHub
- GitHub仓库: https://github.com/unreallife41/polymarket-weather-trading
- commit message使用英文，格式: `[phase] description`
- 示例: `[phase1] add NWS forecast service and city coordinates`

---

## 重要勘误 -- 基于工程师API实测 (2026-03-21)

> **以下修正基于工程师实际API数据验证,优先级高于上文原始设计。**
> **详见**: `docs/STRATEGY_ALIGNMENT_20260321.md` (工程师问题) + `docs/strategy_alignment_response_20260321.md` (策略师回复)

### 勘误1: 华氏城市使用2°F区间Bucket (非单度)

**原文假设**: 每个市场对应单个整数温度 (如 "NYC最高温72°F?")
**实际数据**: 美国城市使用2°F区间 (如 "NYC 56-57°F"), 国际城市使用1°C单度

**影响**:
- 概率计算必须区分两种模式:
  ```
  摄氏(1°C): P(N) = Phi((N+0.5-mu)/sigma) - Phi((N-0.5-mu)/sigma)
  华氏(2°F): P(N,N+1) = Phi((N+1.5-mu)/sigma) - Phi((N-0.5-mu)/sigma)
  边界: P(N or below) = Phi((N+0.5-mu)/sigma)
        P(N or higher) = 1 - Phi((N-0.5-mu)/sigma)
  ```
- W2 NO入场阈值需按单位区分:
  - 摄氏城市: NO >= 0.85
  - 华氏城市: NO >= 0.78 (2°F bucket概率更高, NO天然更低)
- 市场标题解析正则需支持4种格式 (建议改用slug解析)

### 勘误2: 城市池是动态的 (35个, 非15个)

**原文假设**: 15+城市 (硬编码列表)
**实际数据**: 35个城市, 且每天可能变化

**影响**:
- 系统必须**自动发现**市场, 不能硬编码城市列表
- cities.ts作为配置参考, 但市场发现基于API实时扫描
- 新城市首次出现时: 尝试自动匹配ICAO → 成功则交易 → 失败则仅记录

**新增17个城市ICAO已在** `docs/strategy_alignment_response_20260321.md` **中提供**

### 勘误3: 最低下单量$5 (非$1)

**原文假设**: $1最低
**实际数据**: CLOB API min_order_size = $5 USDC

**影响**:
- `MIN_ORDER_SIZE` 改为 5
- Kelly计算结果 < $5 时, 要么跳过要么固定$5

### 勘误4: 使用Event Slug解析 (非Question正则)

**原文假设**: 用question文本正则匹配
**工程师建议**: 用event slug + market slug解析(更稳定)

```
Event slug: highest-temperature-in-{city}-on-{month}-{day}-{year}
Market slug: ...-{N}c | ...-{N}corbelow | ...-{N}corhigher | ...-{N}-{M}f | ...-{N}forbelow | ...-{N}forhigher
```

### 勘误5: 结算时间 endDate = 12:00 UTC

市场在目标日期12:00 UTC停止交易。最后交易窗口是目标日上午(美东8:00AM)。

### 勘误6: 修正后的完整策略参数

```typescript
export const WEATHER_STRATEGY = {
  SCAN_INTERVAL_MS: 5 * 60_000,
  FORECAST_REFRESH_MS: 30 * 60_000,

  W1: {
    MIN_EDGE_CENTS: 3,          // 统一
    MIN_NO_PRICE_C: 0.80,      // 摄氏
    MIN_NO_PRICE_F: 0.72,      // 华氏(2°F bucket)
    MAX_NO_PRICE: 0.98,
    MIN_CONFIDENCE: 0.70,
  },

  W2: {
    NO_THRESHOLD_C: 0.85,      // 摄氏
    NO_THRESHOLD_F: 0.78,      // 华氏(下调7c)
    MAX_FORECAST_PROBABILITY: 0.05,
    MIN_DISTANCE_C: 3.0,       // °C
    MIN_DISTANCE_F: 5.0,       // °F
  },

  SIZING: {
    KELLY_MULTIPLIER: 0.25,
    MAX_POSITION_PCT: 0.025,
    MIN_ORDER_SIZE: 5,          // **$5 (非$1)**
  },

  RISK: {
    MAX_TOTAL_EXPOSURE: 2000,
    MAX_DAILY_LOSS: 200,
    MAX_CONCURRENT_POSITIONS: 25,  // 提升(35城市)
    MAX_CITY_EXPOSURE: 500,
    MAX_FORECAST_SIGMA_C: 4.0,
    MAX_FORECAST_SIGMA_F: 7.0,
    MIN_BOUNDARY_DISTANCE_C: 1.0,
    MIN_BOUNDARY_DISTANCE_F: 2.0,
    MIN_CALIBRATION_SAMPLES: 7,
    MIN_CALIBRATION_SAMPLES_SEOUL: 14,
    MAX_CALIBRATION_MAE_C: 3.0,
    MAX_CALIBRATION_MAE_F: 5.0,
  },

  DEFAULT_SIGMA: {
    C: { '6h': 1.4, '12h': 2.0, '24h': 2.5, '48h': 3.3 },
    F: { '6h': 2.5, '12h': 3.5, '24h': 4.5, '48h': 6.0 },
  },
};
```

---

*本提示词由天气策略分析师编写并经工程师API实测验证修正。基于: 25+份历史策略报告、X社区10+帖子深度分析、Moltbook社区量化交易者实证数据(708预报对/61仓位)、wethr.net结算规则文档、Oracle系统架构分析、16个天气数据源API评估、工程师Gamma+CLOB实测(35城市/1925市场)。*
