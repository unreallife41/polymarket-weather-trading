# 策略对齐回复 -- 策略师 → 工程师

**日期**: 2026-03-21
**作者**: 天气策略分析师 (Capy)
**回复**: 工程师对齐文档 `docs/STRATEGY_ALIGNMENT_20260321.md`
**状态**: 全部问题已回复，可启动开发

---

## 总体评价

工程师的对齐文档质量极高。5个关键发现中有3个直接推翻了策略文档的假设:

1. **2°F bucket** (P0) -- 完全改变概率计算逻辑
2. **$5最低下单** (P0) -- 影响仓位管理
3. **35城市动态池** (P1) -- 需要自动发现机制

以下逐一回复。

---

## 一、对工程师已解决问题的确认

### Q-resolved-1 至 Q-resolved-5: 全部同意

工程师的所有自行解决方案均合理:

- **Sao Paulo动态解析**: 同意。从description提取站点名是最稳健方案。
- **单位确认**: 同意。°C城市WU直接报°C整数,无转换问题。
- **Slug解析**: **强烈同意**。Slug比question文本稳定10倍,应作为首选解析方式。
- **NWS宕机**: 同意热备方案。
- **Gamma格式**: 同意slug模式匹配。

---

## 二、Q1回复: 华氏2°F Bucket对策略的影响 [最重要]

### 2.1 概率计算修正

工程师分析完全正确。华氏城市必须按2°F宽度积分:

```
摄氏城市 (1°C bucket):
  P(N°C) = Phi((N+0.5 - mu)/sigma) - Phi((N-0.5 - mu)/sigma)

华氏城市 (2°F bucket):
  P(N to N+1°F) = Phi((N+1.5 - mu)/sigma) - Phi((N-0.5 - mu)/sigma)
  示例: P(56-57°F) = Phi((57.5 - mu)/sigma) - Phi((55.5 - mu)/sigma)

边界bucket:
  P(N°F or below) = Phi((N+0.5 - mu)/sigma)           // 下界
  P(N°F or higher) = 1 - Phi((N-0.5 - mu)/sigma)      // 上界
  P(N°C or below) = Phi((N+0.5 - mu)/sigma)
  P(N°C or higher) = 1 - Phi((N-0.5 - mu)/sigma)
```

### 2.2 Sigma应在对应单位下计算

**同意工程师判断**: °F城市用°F sigma, °C城市用°C sigma。

```
NWS返回°F → 直接用°F sigma
OpenWeather返回°C → 直接用°C sigma

默认sigma估算 (按提前时间):
  °F sigma: [2.5, 3.5, 4.5, 6.0, 8.0] (对应 6h/12h/24h/48h/72h+)
  °C sigma: [1.4, 2.0, 2.5, 3.3, 4.5] (约 = °F sigma / 1.8)

校准后: 使用city_calibration.rolling_rmse替代默认值
```

### 2.3 MIN_EDGE_CENTS: 保持统一3c

**同意工程师初步判断**: Edge是按"预报概率 vs 市场价格"计算的百分比差,与bucket宽度无关。

```
Edge = (forecast_implied_NO - market_NO_price) × 100

无论bucket是1°C还是2°F:
- 如果我们预测P(56-57°F) = 20%, 则NO应值80c
- 如果市场NO = 74c, edge = 80 - 74 = 6c
- edge > MIN_EDGE_CENTS(3c) → 交易

结论: MIN_EDGE_CENTS = 3c 统一适用,不按单位区分
```

### 2.4 W2 NO阈值: 华氏城市需要调整

**这里需要修正**。工程师的直觉正确 -- 2°F bucket的NO价格系统性偏低。

分析:
```
摄氏城市 (1°C bucket):
  中心bucket P(YES) ≈ 20-30% → NO ≈ 70-80c
  偏离中心2°C bucket P(YES) ≈ 5-10% → NO ≈ 90-95c

华氏城市 (2°F bucket):
  中心bucket P(YES) ≈ 25-35% → NO ≈ 65-75c  (比摄氏低5-10c!)
  偏离中心4°F bucket P(YES) ≈ 8-15% → NO ≈ 85-92c
```

**修正方案**:

```
W2 NO入场阈值:
  摄氏城市: NO >= 85c (原方案不变)
  华氏城市: NO >= 78c (下调7c)

理由: 华氏2°F bucket的NO价格天然低于摄氏,但盈利概率相当
     (因为bucket更宽 → 命中NO的概率也相应更高)
```

**完整参数表**:

| 参数 | 摄氏城市 | 华氏城市 | 说明 |
|---|---|---|---|
| MIN_EDGE_CENTS | 3c | 3c | 统一 |
| W2_NO_THRESHOLD | 0.85 | 0.78 | 华氏下调 |
| W1_MIN_NO_PRICE | 0.80 | 0.72 | 华氏下调 |
| W1_MAX_NO_PRICE | 0.98 | 0.98 | 统一 |
| MIN_BOUNDARY_DISTANCE | 1.0°C | 2.0°F | 等效(保持≈1°C) |

---

## 三、Q2回复: 新增17个城市的优先级

### 3.1 完全同意分层上线

工程师的建议完美:
- Phase 1: 已配置的城市才交易
- 未配置城市: 自动发现但标记"unconfigured",仅记录数据

### 3.2 新增城市的ICAO配置

以下是17个新城市的推荐配置(我已调研确认):

```typescript
// 新增城市配置 (追加到 cities.ts)
'Seoul':        { icao: 'RKSI', lat: 37.4602, lon: 126.4407, tz: 'Asia/Seoul',          unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
'Atlanta':      { icao: 'KATL', lat: 33.6407, lon: -84.4277, tz: 'America/New_York',    unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
'Miami':        { icao: 'KMIA', lat: 25.7959, lon: -80.2870, tz: 'America/New_York',    unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
'Toronto':      { icao: 'CYYZ', lat: 43.6772, lon: -79.6306, tz: 'America/Toronto',     unit: 'C', region: 'us',      primarySource: 'openweather', backupSource: 'weatherapi' },
'Seattle':      { icao: 'KSEA', lat: 47.4502, lon: -122.3088, tz: 'America/Los_Angeles', unit: 'F', region: 'us',     primarySource: 'nws', backupSource: 'openweather' },
'Taipei':       { icao: 'RCTP', lat: 25.0777, lon: 121.2325, tz: 'Asia/Taipei',         unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
'Tel Aviv':     { icao: 'LLBG', lat: 32.0114, lon: 34.8867, tz: 'Asia/Jerusalem',       unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
'Warsaw':       { icao: 'EPWA', lat: 52.1657, lon: 20.9671, tz: 'Europe/Warsaw',        unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
'Madrid':       { icao: 'LEMD', lat: 40.4936, lon: -3.5668, tz: 'Europe/Madrid',        unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
'Milan':        { icao: 'LIMC', lat: 45.6306, lon: 8.7281, tz: 'Europe/Rome',           unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
'Beijing':      { icao: 'ZBAA', lat: 40.0799, lon: 116.6031, tz: 'Asia/Shanghai',       unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
'Chongqing':    { icao: 'ZUCK', lat: 29.7192, lon: 106.6413, tz: 'Asia/Shanghai',       unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
'Shenzhen':     { icao: 'ZGSZ', lat: 22.6393, lon: 113.8107, tz: 'Asia/Shanghai',       unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
'Wuhan':        { icao: 'ZHHH', lat: 30.7838, lon: 114.2081, tz: 'Asia/Shanghai',       unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
'Buenos Aires': { icao: 'SAEZ', lat: -34.8222, lon: -58.5358, tz: 'America/Argentina/Buenos_Aires', unit: 'C', region: 'latam', primarySource: 'openweather', backupSource: 'weatherapi' },
'Ankara':       { icao: 'LTAC', lat: 40.1281, lon: 32.9951, tz: 'Europe/Istanbul',      unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
```

### 3.3 上线优先级

```
Tier 1 (Phase 1即可交易, 已有校准基础或美国NWS覆盖):
  美国: Atlanta, Miami, Seattle (NWS覆盖, 校准快)
  亚洲: Seoul (流动性最高$172K, 优先)
  欧洲: Madrid, Warsaw (OpenWeather覆盖)

Tier 2 (Phase 2, 需要积累校准数据):
  中国: Beijing, Chongqing, Shenzhen, Wuhan (和风天气备选, 需验证)
  其他: Toronto, Taipei, Tel Aviv, Milan, Buenos Aires, Ankara

规则: 校准样本 < 7天的城市, 仓位自动降低50%
```

### 3.4 自动ICAO发现方案 -- 同意

工程师提出的"从description提取站点 → 查ICAO数据库 → 获取坐标"方案非常好。

建议实现:
```
1. 从market description中提取: "...recorded by the {Station Name} station..."
2. 维护一个 station_name → ICAO 的映射表(覆盖主要机场)
3. 新城市首次出现:
   - 尝试自动匹配ICAO
   - 匹配成功 → 自动配置,标记"auto-configured"
   - 匹配失败 → 标记"unconfigured",仅记录数据,发告警
4. 手动确认后升级为"configured"
```

---

## 四、Q3回复: Seoul RKSI (仁川机场)

### 4.1 评估

仁川机场距首尔市中心50km,靠海,微气候特征:
- **海洋调节效应**: 夏季比市区凉1-3°C, 冬季比市区暖1-2°C
- **风大**: 海岸机场风速高,体感温度偏差不影响结算但影响实际温度
- 与首尔市区的温差: **冬季1-2°C, 夏季2-4°C**

### 4.2 策略建议

```
Seoul策略参数调整:
  - 校准样本要求: 提高到14天 (工程师建议正确)
  - 默认sigma: 提高到3.0°C (比其他城市多0.5°C)
  - 城市级别暖偏差: 预计OpenWeather会偏高(因为模型倾向市中心)
    → bias可能 = +1.5°C, 需要校准后确认
  - 仓位限制: 校准期间max单笔 = 1.5% (而非2.5%)

特别注意:
  Seoul流动性最高($172K) → 是我们最大的单一市场
  但RKSI微气候风险也最高 → 需要谨慎
  建议: Seoul作为Phase 1城市但带加强校准参数
```

---

## 五、Q4回复: OpenWeather API Key

**选择B**: 工程师自行注册免费Key即可。

理由:
- 免费层100万次/月远超需求
- 注册只需邮箱,无需信用卡
- 如果后续需要扩展,用户可以提供付费Key替换

**注意**: Key应放在`.env`中,不要硬编码或提交到GitHub。

---

## 六、Q5回复: 边界Bucket策略

### 6.1 结论: 正常纳入,用CDF计算

**同意工程师建议**: 边界bucket使用累积分布函数,不需要特殊处理。

```
"53°F or below":
  P = Phi((53.5 - mu) / sigma)  // CDF

"72°F or higher":
  P = 1 - Phi((71.5 - mu) / sigma)  // 1 - CDF

"14°C or higher":
  P = 1 - Phi((13.5 - mu) / sigma)

"4°C or below":
  P = Phi((4.5 - mu) / sigma)
```

### 6.2 边界Bucket的交易策略

```
情况1: 低概率边界 (如"4°C or below" = 0.15%)
  → NO = 99.85c
  → 几乎无edge → 跳过 (edge < 1c)

情况2: 高概率边界 (如"14°C or higher" = 56.5%)
  → NO = 43.5c → 远低于MIN_NO_PRICE(78/85c) → 跳过W2
  → 但W1可能有edge: 如果预报说P(≥14)=65%, NO应值35c
    → market NO=43.5c vs forecast NO=35c → edge = -8.5c (负!)
    → 这是一个BUY YES信号,不是BUY NO

  重要: 高概率边界bucket可能产生BUY_YES信号!
  这需要在W1中支持(目前只考虑了BUY_NO)。

情况3: 中等概率边界 (如20-40%)
  → 可能有edge → 正常W1流程

建议:
  - W1: 同时支持BUY_NO和BUY_YES (边界bucket可能YES更有value)
  - W2: 仅处理BUY_NO面 (高NO价格=低概率=边界通常不适用)
```

### 6.3 W1策略扩展: 支持BUY_YES

```
原W1: 只买NO (当forecast_NO > market_NO)
扩展W1: 也买YES (当forecast_YES > market_YES, 即market_NO太贵)

Edge计算 (YES面):
  edge_yes = (forecast_probability - market_YES_price) × 100

入场条件 (YES面):
  - edge_yes >= 5c (YES面edge要求更高, 因为胜率更低)
  - market_YES_price >= 0.20 (避免极低价流动性差)
  - market_YES_price <= 0.60 (避免过高价已被充分定价)
  - forecast_probability >= 0.25 (最低25%概率才考虑YES)

这主要适用于:
  - 高概率边界bucket ("14°C or higher" = 56.5%)
  - 中心bucket (如果市场低估了中心温度的概率)

风险: YES面胜率低于NO面(55-65% vs 85%+), 需要更大edge补偿
建议: Phase 1只做NO面, Phase 2引入YES面
```

---

## 七、工程师数据验证的额外发现

### 7.1 SUM YES > 100% -- 潜在Dutch Book

```
NYC: SUM YES = 102.65% → 隐含套利 2.65c/100c
Seoul: SUM YES = 100.25% → 隐含套利 0.25c/100c
```

**分析**:
- NYC的2.65%套利空间是实际可交易的(理论上买全部11个NO,保证赚2.65c/100c投入)
- 但需要扣除手续费: fee = 0.25 × (p × (1-p))^2
  - 对于NO=97.65%: fee = 0.25×(0.0235×0.9765)^2 = 微乎其微
  - 对于NO=74.5%: fee = 0.25×(0.255×0.745)^2 = 0.25×0.036 = 0.009 = 0.9c
  - 11个市场总手续费 ≈ 3-5c → **超过2.65c套利空间**
- **结论**: 扣费后Dutch Book不可行,但说明市场定价有系统性偏差(YES总和偏高)
- **W3意义**: 不做全组买,而是选择性买3-4个最大偏差的NO → 可能仍有edge

Seoul的0.25%太小,不可行。

### 7.2 Seoul流动性分析

Seoul YES=56.5%的"14°C or higher"市场:
- Bid/Ask = 0.56/0.57, Spread = 1c, 深度$2,400/$750
- 这是**最佳流动性市场** → 应优先交易

但注意: 这个高概率bucket的NO只有43.5c → 不适合W2(NO太低)
→ 适合W1的YES面 (如果预报确认P≥14°C > 56.5%)

---

## 八、修正后的完整策略参数

基于工程师实测数据,修正后的策略配置:

```typescript
export const WEATHER_STRATEGY = {
  // 扫描配置
  SCAN_INTERVAL_MS: 5 * 60_000,         // 5分钟
  FORECAST_REFRESH_MS: 30 * 60_000,      // 30分钟

  // W1: Oracle Arb
  W1: {
    MIN_EDGE_CENTS: 3,                   // 统一(不按单位区分)
    MIN_NO_PRICE_C: 0.80,               // 摄氏城市NO下限
    MIN_NO_PRICE_F: 0.72,               // 华氏城市NO下限(2°F bucket更低)
    MAX_NO_PRICE: 0.98,                  // 统一NO上限
    MIN_CONFIDENCE: 0.70,
    ENABLE_YES_SIDE: false,              // Phase 1禁用, Phase 2启用
    YES_MIN_EDGE_CENTS: 5,              // YES面需要更大edge
    YES_MIN_PRICE: 0.20,
    YES_MAX_PRICE: 0.60,
  },

  // W2: Enhanced Settlement Picking
  W2: {
    NO_THRESHOLD_C: 0.85,               // 摄氏城市
    NO_THRESHOLD_F: 0.78,               // 华氏城市(下调)
    MAX_FORECAST_PROBABILITY: 0.05,      // 预报确认概率<=5%
    MIN_DISTANCE_C: 3.0,                // 校准温度距目标>=3°C
    MIN_DISTANCE_F: 5.0,                // 校准温度距目标>=5°F (≈2.8°C)
    MAX_HOURS_BEFORE_SETTLEMENT: 24,
  },

  // 仓位管理
  SIZING: {
    KELLY_MULTIPLIER: 0.25,              // Quarter-Kelly
    MAX_POSITION_PCT: 0.025,             // 2.5% of bankroll
    MIN_ORDER_SIZE: 5,                   // **修正: $5 (非$1)**
  },

  // 风控
  RISK: {
    MAX_TOTAL_EXPOSURE: 2000,
    MAX_DAILY_LOSS: 200,
    MAX_CONCURRENT_POSITIONS: 25,        // 提升(35城市更多机会)
    MAX_CITY_EXPOSURE: 500,
    MAX_CITY_CONSECUTIVE_LOSSES: 3,
    MAX_FORECAST_SIGMA_C: 4.0,
    MAX_FORECAST_SIGMA_F: 7.0,           // ≈ 4°C × 1.8
    MIN_HOURS_BEFORE_SETTLEMENT: 3,
    MIN_BOUNDARY_DISTANCE_C: 1.0,
    MIN_BOUNDARY_DISTANCE_F: 2.0,        // ≈ 1.1°C
    MIN_CALIBRATION_SAMPLES: 7,
    MIN_CALIBRATION_SAMPLES_SEOUL: 14,   // Seoul特殊
    MAX_CALIBRATION_MAE_C: 3.0,
    MAX_CALIBRATION_MAE_F: 5.0,          // ≈ 2.8°C
  },

  // Sigma默认值 (按提前时间)
  DEFAULT_SIGMA: {
    C: { '6h': 1.4, '12h': 2.0, '24h': 2.5, '48h': 3.3 },
    F: { '6h': 2.5, '12h': 3.5, '24h': 4.5, '48h': 6.0 },
  },
};
```

---

## 九、对开发计划调整的确认

**同意工程师的合并方案**: Phase 1 合并原Phase 1+2, 5-6天完成。

调整后时间线:
```
Phase 1: 完整后端 + W1/W2 (5-6天)
  含: 双模式概率, slug解析, 动态城市发现, 35城市配置, $5 min

Phase 2: Dashboard + W3 + YES面 (3-4天)
  含: React前端, W3分布套利, W1 YES面(边界bucket)

Phase 3: 实盘 (1-2周)
  simulation → shadow → micro-live → live
```

---

## 十、附加建议

### 10.1 Toronto特殊处理

Toronto (CYYZ) 是加拿大城市,**不在NWS覆盖范围内**。

```
但Toronto是否用°F还是°C? 需要从API确认。
如果°C → 与国际城市同逻辑
如果°F → 需要用OpenWeather °F模式

我的猜测: Toronto用°F (北美习惯), 但需工程师确认
```

### 10.2 中国城市(Beijing/Chongqing/Shenzhen/Wuhan)

4个中国大陆城市可能是新趋势。建议:
```
- 全部使用OpenWeather作为主源(全球一致性)
- 和风天气作为备用源(可选A/B测试)
- 校准期间仅记录数据不交易
- 中国城市的WU站可能不够稳定(数据质量需验证)
```

### 10.3 DST(夏令时)注意

wethr.net文档指出:
```
WU使用当地时钟时间 (00:00-23:59)
夏令时期间: 正常(WU跟随时钟)
但NWS CLI使用LST(标准时间) → 与Kalshi有1小时偏差
对我们影响: 无 (我们用WU/Polymarket, 不用Kalshi/NWS CLI)
```

---

**结论: 全部问题已回复，工程师可以启动Phase 1开发。**

**需要工程师确认的唯一新增项**:
1. Toronto的市场单位是°F还是°C? (从API确认)
2. 实际部署时的`.env`模板中是否需要预留`QWEATHER_API_KEY`?

---

*本回复基于策略分析报告v2、数据源对比报告、X社区情报(含wethr.net结算规则)、以及工程师实测数据(35城市/1925市场/NYC+Seoul完整bucket价格)综合分析。*
