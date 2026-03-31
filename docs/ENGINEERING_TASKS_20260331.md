# 工程实施工单 -- 2026-03-31

**发起人:** 策略设计师 (Capy)
**接收人:** 工程师
**优先级:** P0（日期集中度）+ P1（BUY_YES Phase 1）
**前置文档:**
- `STRATEGY_PIVOT_BUY_YES_20260331.md` -- BUY_YES 策略完整提案
- `BACKTEST_BUY_YES_20260331.md` -- 回测报告及 Multi-Bucket 分析
- `STRATEGY_ASSESSMENT_20260329.md` -- BUY_NO 盈利能力评估

---

## 一、[P0] 日期集中度死锁修复

### 1.1 问题描述

系统连续 3 天（03-29 至 03-31）零新交易。根因是三重过滤叠加死锁：

```
Source Variance 膨胀 sigma (+20-36%)
    ↓
极端桶防护拦截大部分信号
    ↓
剩余信号全部被日期集中度拦截（100% 集中在同一日期 > 50-60% 上限）
    ↓
零交易 x 3 天，$1,062 资金闲置
```

Source variance 和极端桶防护已在 `4dab4d2` 中调整。**日期集中度是唯一未修复的环节。**

### 1.2 修改规格

**文件:** `src/core/WeatherEngine.ts` 第 228 行

**当前代码:**
```typescript
const maxConcentration = uniqueDates < 3 ? 0.60 : 0.50;
```

**修改为:**
```typescript
const maxConcentration = totalPositions < 20 ? 0.80 : (uniqueDates < 3 ? 0.60 : 0.50);
```

### 1.3 设计意图

| 条件 | maxConcentration | 说明 |
|---|---|---|
| totalPositions < 20 | **80%** | 低仓位期间放宽，防止死锁 |
| totalPositions >= 20 且 uniqueDates < 3 | 60% | 接近满仓时适度控制 |
| totalPositions >= 20 且 uniqueDates >= 3 | 50% | 满仓期间严格控制 |

**阈值 20 的依据：** maxConcurrentPositions = 25，80% = 20。接近满仓时才收紧集中度控制，确保低仓位期间不被死锁。

### 1.4 验证方法

部署后观察 1-2 个交易周期的日志：
- `[date-concentration]` 拒绝应大幅减少
- 新交易应开始生成（结束零交易状态）

---

## 二、[P1] BUY_YES Phase 1 -- Shadow Mode 开发

### 2.1 概述

在现有交易循环中**并行记录 BUY_YES 信号**（不实际下单），用 Polymarket 真实结算验证表现。

### 2.2 策略参数（基于回测决策）

以下是对回测报告 5 个问题的策略决策：

#### Q1: BUY_YES 入场标准

| 参数 | 值 | 依据 |
|---|---|---|
| YES 价格上限 | **$0.15** | 回测盈利边界，所有策略在 YES > $0.20 时亏损 |
| forecastProb 下限 | **10%** | 排除概率过低的桶 |
| 最小 edge | **5c** | forecastProb - yesPrice >= $0.05 |

#### Q2: BUY_YES 与 BUY_NO 共存方案

**采用方案 A（城市分层）：**

| 城市类型 | 策略 | 城市列表 |
|---|---|---|
| 安全城市（BUY_NO 100% WR） | BUY_NO 优先 | Tokyo, Lucknow, Austin, LA, Milan, Tel Aviv, Sao Paulo 等 |
| 高差异城市（黑名单中） | 仅 BUY_YES | Seoul, Shanghai, Chengdu（当前已暂停 BUY_NO） |
| 其他城市 | BUY_YES 优先 | 其余所有城市 |

**Phase 1（Shadow Mode）阶段：** BUY_YES 仅记录信号不下单，BUY_NO 正常运行，两者不冲突。

#### Q3: 桶选择逻辑

**采用 2-Bucket 策略（回测 ROI 最优 +24%）：**

- 买入最接近预报值的 2 个桶的 YES
- 桶生成规则：C 城市 1C 宽度，F 城市 2F 宽度
- 按 forecastProb 排序，取 top 2
- 每个桶独立过滤：YES 价格 <= $0.15 且 edge >= 5c

#### Q4: 仓位大小和风险管理

| 参数 | 值 | 说明 |
|---|---|---|
| 每桶成本上限 | **$5** | 与现有 BUY_NO 一致 |
| 每事件总成本上限 | **$10** | 2 桶 x $5 |
| Kelly 公式 | Quarter Kelly | `kellyFraction = (forecastProb * odds - (1 - forecastProb)) / odds`，乘以 0.25 |
| odds 计算 | `(1 - yesPrice) / yesPrice` | BUY_YES 的 odds 公式 |

#### Q5: 校准反馈

- 现阶段继续使用 OM 数据做 sigma 校准
- 每次 PM 结算后记录 `WU_inferred_temp = bucket_midpoint`（如 PM 判定在桶内）
- 待 WU 推断数据累积到每城市 >= 10 个样本后，切换至 WU 数据校准

### 2.3 Shadow Mode 信号生成伪代码

```typescript
function evaluateBuyYesShadow(city, buckets, forecast) {
  const results = [];

  // 1. 按 forecastProb 排序，取最近的 2-3 个桶
  const sortedBuckets = buckets
    .map(b => ({ ...b, forecastProb: calcForecastProb(b, forecast) }))
    .filter(b => b.forecastProb >= 0.10)  // Q1: forecastProb 下限
    .sort((a, b) => b.forecastProb - a.forecastProb)
    .slice(0, 2);  // Q3: 2-Bucket 策略

  for (const bucket of sortedBuckets) {
    const yesPrice = 1 - bucket.noPrice;  // 或通过 Gamma API 获取

    // Q1: YES 价格上限 $0.15
    if (yesPrice > 0.15) continue;

    // Q1: 最小 edge 5c
    const edge = bucket.forecastProb - yesPrice;
    if (edge < 0.05) continue;

    // Q4: Kelly 定仓位
    const odds = (1 - yesPrice) / yesPrice;
    const kellyFraction = (bucket.forecastProb * odds - (1 - bucket.forecastProb)) / odds;
    const size = Math.min(kellyFraction * 0.25 * availableCapital, 5.0);

    results.push({
      strategy: 'W1_YES_SHADOW',
      side: 'BUY_YES',
      city, bucket: bucket.label,
      yesPrice, forecastProb: bucket.forecastProb,
      edge, size,
      shadow: true,  // 标记为 shadow，不实际下单
    });
  }

  return results;
}
```

### 2.4 Shadow 信号记录需求

每个交易周期需要记录：

| 字段 | 说明 |
|---|---|
| timestamp | 信号生成时间 |
| city | 城市 |
| targetDate | 目标日期 |
| bucket | 桶标签 |
| yesPrice | YES 入场价 |
| forecastProb | 预报概率 |
| edge | forecastProb - yesPrice |
| hypotheticalSize | 假设仓位 |
| hypotheticalCost | 假设成本 |

结算后追加：

| 字段 | 说明 |
|---|---|
| pmOutcome | Polymarket 实际结算结果 |
| hypotheticalPnL | 假设盈亏 |
| isWin | 是否命中 |

### 2.5 Phase 1 流动性检查（新增）

**在 Shadow Mode 中同步记录 YES 端流动性数据：**

| 检查项 | 方法 |
|---|---|
| YES bid-ask spread | 通过 CLOB API 获取 YES token orderbook |
| 订单深度 | $5 仓位是否有足够的 ask 深度 |
| 滑点估计 | 对比 best ask vs $5 市价单的加权平均价 |

这些数据为 Phase 2 实盘决策提供流动性依据。

### 2.6 GO/NO-GO 标准（Phase 1 → Phase 2）

Phase 1 运行 5-7 天后评估：

| 条件 | 门槛 | 说明 |
|---|---|---|
| Shadow 信号数量 | >= 100 | 足够样本量 |
| 单桶命中率 | >= 20% | 基于 PM 结算 |
| 2-Bucket cluster 命中率 | >= 35% | 至少 1 个桶命中 |
| 假设净 PnL | 正值 | 累积盈利 |
| YES 端流动性 | bid-ask <= 5c，深度 >= $50 | 可执行 |

全部通过 → 进入 Phase 2（小额实盘）。

---

## 三、实施优先级

| 优先级 | 任务 | 工作量估计 | 依赖 |
|---|---|---|---|
| **P0** | 日期集中度修复（1 行代码） | 10 分钟 | 无 |
| **P1** | BUY_YES Shadow 信号生成 | 半天 | 无 |
| **P1** | Shadow 信号数据库记录 | 2 小时 | Shadow 信号生成 |
| **P1** | YES 端流动性检查 | 2 小时 | Shadow 信号生成 |
| **P2** | Shadow 结算回验 | 2 小时 | 结算处理器 |

**建议顺序：** P0 修复 → 部署重启 → P1 Shadow Mode 开发 → 部署

---

## 四、注意事项

1. **P0 修复后立即部署**，解除零交易死锁，让 BUY_NO 恢复正常运行
2. **Shadow Mode 不影响现有系统**，仅增加日志记录，不执行任何交易
3. **YES 价格获取**：优先用 `1 - noPrice` 计算，如果 Gamma API 直接提供 YES token 价格更好
4. **桶生成逻辑**：参考回测中的桶生成规则（C 城市 1C 宽度，F 城市 2F 宽度），需要与 Polymarket 实际市场桶对齐
5. **回测发现的关键限制**：YES 价格 > $0.15 时所有策略均亏损，$0.15 是硬性上限

---

*文档生成: 2026-03-31*
*前置文档: STRATEGY_PIVOT_BUY_YES_20260331.md, BACKTEST_BUY_YES_20260331.md*
*状态: 待工程师实施*
