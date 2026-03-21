# 策略对齐文档 -- 工程师 → 策略师

**日期**: 2026-03-21
**作者**: 开发工程师 (Capy)
**目的**: 基于 Polymarket 实际 API 数据验证策略文档假设，提出差异和问题
**状态**: 待策略师确认后启动开发

---

## 一、实盘数据验证结果

我通过 Gamma API 和 CLOB API 拉取了 2026-03-20 至 03-24 的全部天气市场实时数据，以下是关键发现：

### 1.1 城市覆盖 -- 远超策略文档假设

**策略文档假设**: 15+ 城市
**实际数据**: **35 个城市**，5 个滚动日期，共约 1,925 个活跃市场

策略文档中有但实际存在的城市 (18个):
```
NYC, San Francisco(?), Los Angeles(?), Chicago, Houston(?), Dallas, Austin(?),
Denver(?), Sao Paulo, Shanghai, Singapore, Tokyo, Hong Kong, London, Munich,
Paris, Wellington, Lucknow
```

实际存在但策略文档未覆盖的城市 (17个新城市):
```
Seoul, Atlanta, Miami, Toronto, Seattle, Taipei, Tel Aviv, Warsaw,
Madrid, Milan, Beijing, Chongqing, Shenzhen, Wuhan, Buenos Aires,
Ankara, (可能还有更多)
```

带 `(?)` 的城市是策略文档列出但我在 3月22日这批数据中未确认是否活跃的。城市池可能每天轮换。

**工程师判断**: 城市池是动态的，系统必须**自动发现**而非硬编码。cities.ts 应作为机场坐标/数据源的配置参考，但市场发现必须基于 API 实时扫描。对于新发现的城市（如 Seoul、Taipei），系统需要能自动匹配机场坐标或标记为"未配置城市"跳过。

**需策略师确认**: 是否同意"自动发现 + 配置驱动"的方式？新城市出现时，是否只交易已配置好机场坐标和校准数据的城市？

---

### 1.2 市场结构 -- 华氏温度城市用2°F区间，非单度

这是**最关键的发现**，直接影响概率计算逻辑。

**策略文档假设**: 每个市场对应一个整数温度值（如 "NYC 最高温 72°F?"）
**实际数据**:

| 类型 | 格式 | 示例 |
|---|---|---|
| 摄氏单度 | "be {N}°C" | "Will the highest temperature in Seoul be 13°C on March 22?" |
| 摄氏下界 | "be {N}°C or below" | "...be 4°C or below..." |
| 摄氏上界 | "be {N}°C or higher" | "...be 14°C or higher..." |
| **华氏2°F区间** | **"be between {N}-{M}°F"** | **"...be between 56-57°F..."** |
| 华氏下界 | "be {N}°F or below" | "...be 53°F or below..." |
| 华氏上界 | "be {N}°F or higher" | "...be 72°F or higher..." |

**NYC 3月22日实际 bucket 结构**:
```
53°F or below | 54-55°F | 56-57°F | 58-59°F | 60-61°F | 62-63°F | 64-65°F | 66-67°F | 68-69°F | 70-71°F | 72°F or higher
```

**Seoul 3月22日实际 bucket 结构**:
```
4°C or below | 5°C | 6°C | 7°C | 8°C | 9°C | 10°C | 11°C | 12°C | 13°C | 14°C or higher
```

**工程影响**:
1. **概率计算必须区分两种模式**:
   - 摄氏城市: `P(temp) = Phi((temp+0.5-mu)/sigma) - Phi((temp-0.5-mu)/sigma)` (1°C 宽度)
   - 华氏城市: `P(bucket) = Phi((high+0.5-mu)/sigma) - Phi((low-0.5-mu)/sigma)` (2°F 宽度)
   - 边界 bucket: 累积概率（下界用 CDF，上界用 1-CDF）
2. **Edge 计算**: 华氏 2°F bucket 覆盖范围更宽，单个 bucket 的概率更高，edge 可能更小但置信度更高
3. **市场标题解析正则需要重写**: 策略文档的 regex 无法匹配 "between 56-57°F" 格式

**工程师建议**: 使用 slug 解析代替 question 文本解析，slug 格式更稳定：
```
摄氏: highest-temperature-in-seoul-on-march-22-2026-13c
华氏: highest-temperature-in-nyc-on-march-22-2026-56-57f
边界: ...-53forbelow / ...-14corhigher
```

**需策略师确认**: 华氏 2°F bucket 对 W1/W2 策略的 edge 计算有何影响？是否需要调整 MIN_EDGE_CENTS 阈值（因为 2°F bucket 概率更高，edge 可能系统性偏低）？

---

### 1.3 城市名称映射差异

**策略文档**: "New York"
**实际 API**: "New York City" (question 文本) / "nyc" (slug)

**策略文档**: 未列出 Seoul
**实际 API**: Seoul 用 Incheon Intl Airport (RKSI)，**不是首尔市区站**

**工程师判断**: 应建立双向映射表：`API city name ↔ 配置 city key`。用 slug 中的城市名作为主键更稳定。

---

### 1.4 结算站映射 -- 部分城市需要从市场描述中提取

从 market description 中可以提取精确的结算站和 WU URL：

```
Seoul → Incheon Intl Airport (RKSI)     [策略文档未列出]
NYC → LaGuardia Airport (KLGA)           [一致]
Chicago → O'Hare Intl Airport (KORD)     [一致]
London → London City Airport (EGLC)      [一致]
Singapore → Changi Airport (WSSS)        [一致]
```

**工程师建议**: 系统首次发现新市场时，自动解析 description 提取 WU station 名称，与 cities.ts 配置交叉验证。不匹配时告警但不阻断。

**需策略师提供**: 以下新城市的 ICAO 坐标和推荐数据源配置：
```
Seoul (RKSI?), Atlanta (KATL?), Miami (?), Toronto (?), Seattle (?),
Taipei (?), Tel Aviv (?), Warsaw (?), Madrid (?), Milan (?),
Beijing (ZBAA?), Chongqing (?), Shenzhen (?), Wuhan (?),
Buenos Aires (?)
```

或者我们可以采取另一种方式：**系统自动从 Polymarket description 中解析站点名 → 查询 ICAO 数据库 → 获取坐标**。这样就不需要手动配置每个城市了。

---

### 1.5 订单簿流动性分析

**实测数据** (2026-03-21):

| 市场 | 最佳 Bid/Ask | Spread | 深度(前5档) |
|---|---|---|---|
| Seoul 14°C or higher (56.5%) | 0.56/0.57 | 1c | ~$2,400/$750 |
| NYC 56-57°F (25.5%) | 0.25/0.26 | 1c | ~$550/$380 |

**关键发现**:
- **CLOB API 返回 `min_order_size: 5`**，但 Polymarket 网页端实测最低下单 $1。CLOB API 的 "5" 可能指 5 shares（份数）而非 $5 USDC，或仅适用于 API 限价单。**最低下单量维持策略文档的 $1**。
- Tick size: $0.01
- 主力 bucket 流动性充足（$500-2000）
- 尾部 bucket 流动性差（$5-50）
- 天气市场均为 `neg_risk: true`（多结果互斥市场架构）

**工程处理**: 代码中动态读取 CLOB API 的 `min_order_size` 做校验，而非硬编码。策略应优先交易中高概率 bucket 的 NO 面（流动性更好）。

---

### 1.6 结算时间

**实际数据**: 市场 endDate 为目标日期的 12:00 UTC（如 NYC 3月22日市场在 2026-03-22T12:00:00Z 截止）

**工程师理解**:
- 12:00 UTC = 美东 8:00 AM = 市场停止交易
- 但温度数据是当天全天（当地 00:00-23:59）
- WU 在次日更新 → 市场实际结算在 endDate + 24-48h

这意味着**最后交易窗口是目标日上午**（美东时间），系统应在此之前完成所有下单。

---

## 二、策略文档需修正的参数

基于以上实测数据，以下参数需要修正：

| 参数 | 策略文档值 | 建议修正值 | 原因 |
|---|---|---|---|
| 城市数量 | 15+ | 35+（动态） | API 实测 |
| 市场格式 | 单度°F | 2°F 区间（美国）/ 单度°C（国际）| API 实测 |
| 最低下单量 | $1 | **$1（维持不变）** | 网页端实测 $1，CLOB API 的 min_order_size=5 可能指 shares |
| 标题解析正则 | 单一模式 | 4 种模式（见 1.2 节）| API 实测 |
| 市场发现方式 | 关键词过滤 | **Event slug 模式匹配** | 更可靠 |

---

## 三、工程师已有答案的问题（不需要策略师确认）

### Q-resolved-1: Sao Paulo 机场站
**答案**: 从每个市场的 description 字段中动态提取。系统不硬编码，而是首次发现时解析并缓存。如果某天 Sao Paulo 用 SBSP，另一天用 SBGR，系统自动适配。

### Q-resolved-2: 国际城市结算单位
**答案**: 实测确认 -- 国际城市直接用 °C 整数结算（"measures temperatures to whole degrees °C"），美国城市用 °F。不存在 F→C 转换问题。°C 城市的 WU 直接显示 °C 整数值。四舍五入风险仍然存在（如 13.5°C → 13 或 14），但这是 °C 域内的四舍五入，不涉及单位转换。

### Q-resolved-3: 标题解析方案
**答案**: 不用 question 文本的正则，改用 **event slug + market slug** 解析：
```
Event slug: highest-temperature-in-{city}-on-{month}-{day}-{year}
Market slug suffix: {N}c | {N}corbelow | {N}corhigher | {N}-{M}f | {N}forbelow | {N}forhigher
```
Slug 比自然语言文本稳定得多，且已包含所有必要信息。

### Q-resolved-4: NWS API 宕机风险缓解
**方案**:
1. OpenWeather 作为热备用（所有城市都有 fallback）
2. NWS 请求失败时自动切换，并记录日志
3. 如果两个源都失败，跳过该城市本轮扫描（不强制交易）
4. 首页 Dashboard 显示数据源健康状态

### Q-resolved-5: Gamma API 格式变更风险缓解
**方案**:
1. Event slug 模式匹配（`highest-temperature-in-*`）比关键词搜索更稳定
2. 解析失败时记录原始数据 + 告警，不会静默跳过
3. 每日自动验证：解析出的城市/温度/日期是否合理（温度在 -30~50°C 范围内、日期在未来 5 天内等）

---

## 四、需要策略师确认的问题清单

### Q1: 华氏 2°F bucket 对策略参数的影响 [重要]

美国城市使用 2°F bucket（如 56-57°F），不是单度。这意味着：
- 每个 bucket 概率约为单度的 2 倍
- YES 价格更高（中心 bucket 可达 25-30c 而非 15-20c）
- NO 价格更低（中心 bucket NO = 70-75c 而非 80-85c）
- **Edge 的绝对值可能不同**

问题：
1. W1 的 `MIN_EDGE_CENTS: 3` 是否需要按单位类型区分？
2. W2 的 `NO_PRICE >= 85c` 阈值是否需要对华氏城市调低（因为 2°F bucket 的 NO 价格系统性更低）？
3. 概率分布计算中，华氏城市的 sigma 应该用 °F 还是先转 °C 再算？

**我的初步判断**:
- MIN_EDGE_CENTS 可以统一保持 3c，因为 edge 是按"预报概率 vs 市场价格"计算的，与 bucket 宽度无关
- W2 的 NO 阈值可能需要对华氏城市调低到 80c（因为 2°F bucket 单个概率更高）
- sigma 应该在对应单位下计算（°F 城市用 °F sigma，°C 城市用 °C sigma）

### Q2: 新增 17 个城市的优先级 [中等]

35 个城市全部交易 vs 只交易策略文档中的 18 个城市？

我的建议：**分层上线**
- Phase 1: 先支持策略文档中已有校准方案的 18 个城市
- Phase 2: 根据流动性和预报精度逐步启用新城市
- 自动发现但标记 "unconfigured" 的城市不交易，只记录数据用于校准

### Q3: Seoul 的 RKSI (仁川机场) 预报准确度 [中等]

Seoul 是目前流动性最高的城市 ($172K volume)，但使用仁川国际机场（RKSI），距离首尔市中心 50km。这可能导致：
- 城市中心温度 vs 机场温度偏差较大
- OpenWeather 按机场坐标查询应该能缓解，但需要验证

**需策略师评估**: 仁川机场的微气候是否会导致预报偏差大于其他城市？是否建议将 Seoul 的校准样本要求提高到 14 天？

### Q4: OpenWeather API Key 由谁提供 [操作]

系统需要 OpenWeather API Key 覆盖国际城市。选项：
- A: 用户提供已有的 Key
- B: 我用一个公共邮箱注册免费 Key（100 万次/月足够）

### Q5: 边界 bucket 的策略处理 [低]

每组 11 个市场中有 2 个边界 bucket（"or below" / "or higher"）。这些 bucket 的特点：
- 概率可能极低（0.15%）或极高（56.5%）
- "or higher" 如果概率高，说明市场预期温度在范围上方
- "or below" 如果概率高，说明市场预期温度在范围下方

问题：W1/W2 策略是否交易边界 bucket？我认为应该交易，因为：
- 低概率的边界 bucket（如 "4°C or below" = 0.15%）→ NO 价格 99.85c → 几乎无 edge
- 高概率的边界 bucket（如 "14°C or higher" = 56.5%）→ 本质上就是一个方向性押注
- 中间情况才有套利空间

**我的建议**: 边界 bucket 正常纳入概率计算，但 "or higher"/"or below" 的概率用累积分布函数（CDF）而非 PDF。不需要特殊处理。

---

## 五、开发计划调整

基于以上发现，调整后的开发计划：

### Phase 1 (合并原 Phase 1+2): 完整后端 + W1/W2 策略

**新增工作量（与原计划比）**:
1. 双模式概率计算（1°C vs 2°F bucket）
2. 新的 slug-based 市场解析（替代 regex）
3. 动态城市发现机制
4. 35 城市的 ICAO 坐标和数据源配置
5. MIN_ORDER_SIZE 维持 $1，CLOB API min_order_size 动态读取

**预估**: 5-6 天，~1800 行（原计划 Phase1+2 = 5-7 天，~1800 行，基本一致）

### Phase 2: 前端 Dashboard + W3 策略

沿用原 Phase 3 计划，3-4 天

### Phase 3: 实盘上线

simulation → shadow → micro-live → live，1-2 周

---

## 六、附录：实测数据样本

### NYC 3月22日完整 bucket 和价格

```
53°F or below    YES=2.35%   NO=97.65%
54-55°F          YES=8.5%    NO=91.5%
56-57°F          YES=25.5%   NO=74.5%
58-59°F          YES=21.5%   NO=78.5%
60-61°F          YES=18.0%   NO=82.0%
62-63°F          YES=15.5%   NO=84.5%
64-65°F          YES=7.25%   NO=92.75%
66-67°F          YES=2.2%    NO=97.8%
68-69°F          YES=1.1%    NO=98.9%
70-71°F          YES=0.5%    NO=99.5%
72°F or higher   YES=0.35%   NO=99.65%
SUM YES = 102.65%  (>100% → 存在微小套利空间，但扣除手续费后可能不可行)
```

### Seoul 3月22日完整 bucket 和价格

```
4°C or below    YES=0.15%   NO=99.85%
5°C             YES=0.30%   NO=99.70%
6°C             YES=0.30%   NO=99.70%
7°C             YES=0.35%   NO=99.65%
8°C             YES=0.35%   NO=99.65%
9°C             YES=0.30%   NO=99.70%
10°C            YES=0.90%   NO=99.10%
11°C            YES=2.1%    NO=97.90%
12°C            YES=9.5%    NO=90.50%
13°C            YES=29.5%   NO=70.50%
14°C or higher  YES=56.5%   NO=43.50%
SUM YES = 100.25%
```

---

*本文档基于 2026-03-21 Gamma API + CLOB API 实时数据，策略分析报告 v2，数据源对比报告，及开发工程师提示词综合分析。*
