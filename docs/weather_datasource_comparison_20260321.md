# Polymarket天气交易 -- 数据源全面对比分析报告

**报告时间**: 2026-03-21 05:00 UTC
**作者**: 天气策略分析师
**目的**: 评估16+天气数据源,为不同地区市场选择最优数据方案

---

## 一、核心结论

### 1.1 数据源选择的第一原则

> **你的预报精度"相对于Weather Underground"比"绝对精度"重要100倍。**
> 一个系统性偏差2°C但可校准的数据源,优于一个"更精确"但与结算源不对齐的数据源。

### 1.2 推荐方案: 分区域多数据源

```
┌─────────────────────────────────────────────────────────────┐
│                    数据源路由策略                               │
├─────────────┬───────────────┬──────────┬────────────────────┤
│   地区       │ 主数据源       │ 备用      │ 校验源             │
├─────────────┼───────────────┼──────────┼────────────────────┤
│ 美国城市     │ NWS API       │ OpenWeather│ Visual Crossing   │
│ (NYC,LA等)  │ (免费,无限)   │ (免费)    │ (历史对比)         │
├─────────────┼───────────────┼──────────┼────────────────────┤
│ 欧洲城市     │ OpenWeather   │ Visual C. │ Visual Crossing   │
│ (London,    │ (免费1M/月)   │          │ (历史对比)         │
│  Munich,Paris)│              │          │                    │
├─────────────┼───────────────┼──────────┼────────────────────┤
│ 亚洲城市     │ OpenWeather   │ 和风天气   │ Visual Crossing   │
│ (Shanghai,  │ (免费1M/月)   │ (按量付费) │ (历史对比)         │
│ Singapore,  │              │          │                    │
│ Tokyo,HK)   │              │          │                    │
├─────────────┼───────────────┼──────────┼────────────────────┤
│ 南美城市     │ OpenWeather   │ WeatherAPI│ Visual Crossing   │
│ (SaoPaulo)  │ (免费1M/月)   │ (免费10万) │ (历史对比)         │
├─────────────┼───────────────┼──────────┼────────────────────┤
│ 大洋洲城市   │ OpenWeather   │ WeatherAPI│ Visual Crossing   │
│ (Wellington) │ (免费1M/月)  │ (免费10万) │ (历史对比)         │
└─────────────┴───────────────┴──────────┴────────────────────┘

总成本: $0/月 (全免费层足够MVP)
```

---

## 二、结算源: Weather Underground (WU)

### 2.1 WU结算规则

```
结算机构: Weather Underground (wunderground.com), 归IBM所有
数据类型: 机场METAR + SPECI (特殊观测)
  不含: 6小时极值、24小时极值、分钟观测数据
时间窗口: 当地时钟时间 00:00-23:59 (午夜到午夜)
精度: 整数°F (美国) 或 整数°C (国际)
修正政策: 结算后的修正不被采纳
```

### 2.2 WU城市-机场站映射 (已确认覆盖)

**美国城市**:

| 城市 | ICAO | 站点 | WU确认 |
|---|---|---|---|
| New York | KLGA | LaGuardia Airport | Y |
| San Francisco | KSFO | SFO International | Y |
| Los Angeles | KLAX | LAX International | Y |
| Chicago | KORD | O'Hare International | Y |
| Houston | KIAH | Bush Intercontinental | Y |
| Dallas/Austin | KDFW/KAUS | DFW / Austin-Bergstrom | Y |
| Denver | KDEN | Denver International | Y |

**国际城市** (WU国际覆盖已确认):

| 城市 | ICAO | 站点 | WU确认 |
|---|---|---|---|
| Sao Paulo | SBSP/SBGR | Congonhas/Guarulhos | Y |
| Shanghai | ZSPD/ZSSS | Pudong/Hongqiao | Y |
| Singapore | WSSS | Changi Airport | Y |
| Tokyo | RJTT/RJAA | Haneda/Narita | Y |
| Hong Kong | VHHH | HK International | Y |
| London | EGLC | London City Airport | Y |
| Munich | EDDM | Munich Airport | Y |
| Paris | LFPG | Charles de Gaulle | Y |
| Wellington | NZWN | Wellington Airport | Y |
| Lucknow | VILK | Chaudhary Charan Singh | Y (待验证) |

**关键**: 每个Polymarket市场的具体结算站需从市场描述(Rules)中提取,不同市场可能用不同站。

### 2.3 WU编程访问限制

```
WU API状态: 已关闭 (IBM 2019年停止免费API)
编程访问: 不可行 (仅网页端手动查询)
爬虫: 不推荐 (TOS限制 + 反爬)
替代: 需用其他数据源预报, 然后与WU结算结果做偏差校准
```

---

## 三、16个数据源逐一评估

### 3.1 评估维度

| 维度 | 权重 | 说明 |
|---|---|---|
| 与WU对齐度 | **40%** | 预报结果是否接近WU结算值 |
| 地理覆盖 | 20% | 是否覆盖Polymarket全部城市 |
| 免费额度 | 15% | 免费调用量是否足够 |
| 精度 | 15% | 独立验证的预报精度 |
| 易集成性 | 10% | API文档/SDK/响应格式 |

### 3.2 Tier 1: 强烈推荐

#### A. NWS API (api.weather.gov) -- 美国市场首选

| 维度 | 评分 | 说明 |
|---|---|---|
| WU对齐度 | **9/10** | 同源(均来自机场METAR),偏差~1.7°C (社区实证) |
| 地理覆盖 | 3/10 | **仅覆盖美国**(含领土和近海) |
| 免费额度 | **10/10** | 完全免费,无Key,无硬性限制 |
| 精度 | 9/10 | 政府权威源,24h准确率~90% |
| 易集成性 | 8/10 | RESTful JSON,按坐标查gridpoint |

```
优势:
  - 免费无限制,政府级权威
  - 基于机场站点坐标 → 与WU对齐度最高
  - 社区验证: 切换到NWS后ROI从3%→11.9%

劣势:
  - 仅美国,国际城市不可用
  - 无官方SLA
  - 预报更新频率: ~1-6h

API示例:
  GET https://api.weather.gov/points/40.7769,-73.8740  (KLGA坐标)
  → 返回 gridpoint forecast URL
  GET https://api.weather.gov/gridpoints/OKX/33,37/forecast
  → 返回7天逐日高低温预报
```

**综合评分: 9.2/10 (美国市场)**

---

#### B. OpenWeather API -- 国际市场首选

| 维度 | 评分 | 说明 |
|---|---|---|
| WU对齐度 | **7/10** | 使用ECMWF+GFS+ML后处理,需校准 |
| 地理覆盖 | **10/10** | 200+国家,全球坐标查询 |
| 免费额度 | **9/10** | 100万次/月 (≈33,000次/天) |
| 精度 | 8/10 | MAE ~0.5°C (独立验证), RMSE <2°C |
| 易集成性 | 9/10 | 成熟SDK, JSON, 文档优秀 |

```
优势:
  - 免费100万次/月 — 远超需求
  - 全球覆盖 → Polymarket所有国际城市
  - 独立验证MAE 0.5°C (371城市2020研究)
  - 可按机场坐标(lat/lon)精确查询
  - 成熟文档和SDK(Node.js/Python)

劣势:
  - 免费层无历史数据(需付费$40/月)
  - 与WU的偏差需实测校准(预计2-3°F)
  - 10分钟更新 → 对同日交易略慢

API示例:
  GET api.openweathermap.org/data/2.5/forecast?lat=-23.626&lon=-46.656&appid=KEY
  → Sao Paulo (SBSP Congonhas) 5天3小时预报

免费Key: 注册即得, 无信用卡
```

**综合评分: 8.5/10 (国际市场)**

---

#### C. Visual Crossing -- 历史校验首选

| 维度 | 评分 | 说明 |
|---|---|---|
| WU对齐度 | **8/10** | 聚合10万+站点(含机场METAR),与WU数据源重叠度高 |
| 地理覆盖 | **10/10** | 全球,50年+历史 |
| 免费额度 | 6/10 | 1,000条/天 (~30条/天如含逐小时) |
| 精度 | 8/10 | 聚合NOAA+DWD+卫星+质量控制 |
| 易集成性 | 8/10 | 单API返回历史+当前+预报,JSON/CSV |

```
优势:
  - 50年历史数据 → 完美的回测工具
  - 10万+站点含机场 → 可直接对比WU
  - 单API = 历史+当前+预报 (极简集成)
  - 按量付费仅$0.0001/条 (10万条=$10)

劣势:
  - 免费层1,000条/天 → 覆盖10城市逐日尚可,逐小时紧张
  - 预报能力弱于专注预报的API
  - 精度声称未独立验证

核心用途:
  1. 历史回测: NWS/OpenWeather预报 vs WU实际 → 偏差表
  2. 结算验证: 每日交易结算后对比WU
  3. 偏差模型训练: 60天×15城市 = 900个数据点
```

**综合评分: 8.0/10 (校验/回测用途)**

---

### 3.3 Tier 2: 有条件推荐

#### D. 和风天气 (QWeather) -- 亚洲市场备选

| 维度 | 评分 | 说明 |
|---|---|---|
| WU对齐度 | 5/10 | 未验证,需实测 |
| 地理覆盖 | 9/10 | 20万+城市,中国尤其强 |
| 免费额度 | 6/10 | 有免费层但限制不明 |
| 精度 | 6/10 | 未公开精度数据,"先进气象算法" |
| 易集成性 | 7/10 | RESTful v7.15, 中英文文档 |

```
优势:
  - 中国/亚洲覆盖最强 (可能对Shanghai/HK/Singapore更准)
  - 按量付费无预付 → 低风险尝试
  - 分钟级降水(1km中国)

劣势:
  - 精度未验证 → 必须与WU做14天对比
  - 定价需注册才知
  - 文档偏中文

推荐用法:
  - 仅作为Shanghai/HK/Singapore的备用源
  - 与OpenWeather做A/B测试: 哪个更接近WU?
```

**综合评分: 6.5/10**

---

#### E. WeatherAPI.com -- 预算备用

| 维度 | 评分 | 说明 |
|---|---|---|
| WU对齐度 | 5/10 | 未验证 |
| 地理覆盖 | 8/10 | 全球覆盖 |
| 免费额度 | 8/10 | 10万/月 (~3,300/天) |
| 精度 | 4/10 | 未公开 |
| 易集成性 | 8/10 | 简洁API, 文档好 |

```
优势: 免费10万/月, API简洁
劣势: 免费层仅3天预报, 精度未知
用途: 作为NWS/OpenWeather宕机时的fallback
```

**综合评分: 5.5/10**

---

### 3.4 Tier 3: 不推荐

| 数据源 | 评分 | 不推荐原因 |
|---|---|---|
| **Open-Meteo** | 3/10 | 偏差6°C实测,使用2-5km网格平均而非机场站点 |
| **AccuWeather** | 4/10 | 定价不透明(企业级),无法评估性价比 |
| **Tomorrow.io** | 4/10 | 免费层仅5天+1站点,企业定价不明 |
| **心知天气** | 3/10 | 免费层仅370中国城市,国际覆盖差 |
| **高德天气** | 2/10 | 仅5000次/月,仅中国城市 |
| **Weatherstack** | 1/10 | 免费层仅100次/月(=3次/天),无用 |
| **CMA/NMC** | 0/10 | 无公开API |
| **weather.com.cn** | 1/10 | 无明确公开API,企业导向 |

---

## 四、为什么不用中国数据源作为主源?

### 4.1 根本原因: 结算源对齐

```
Polymarket天气市场结算源 = Weather Underground
Weather Underground数据源 = 机场METAR/SPECI观测
                         (由各国气象局报告, 全球标准化)

中国数据源:
  CMA/NMC → 使用国家站网(含非机场站点)
  和风/心知 → 模型输出(非站点观测)
  高德 → 聚合数据(来源不明)

问题: 中国数据源的温度可能来自不同站点
      或使用不同模型/算法
      → 与WU机场站结算值不对齐
      → 产生系统性偏差 → 亏损
```

### 4.2 对比分析: 中国源 vs 国际源

| 对比维度 | 中国数据源(CMA/和风/心知) | NWS + OpenWeather |
|---|---|---|
| 对WU的对齐度 | 未知(可能差) | 已验证(NWS ~1.7°C) |
| 美国城市覆盖 | 弱(不覆盖或精度差) | 强(NWS原生) |
| 国际城市覆盖 | 中(和风20万城市) | 强(OW 200+国家) |
| 免费额度 | 低-中 | 高(NWS无限+OW 100万) |
| 精度验证 | 无独立验证 | OW有(MAE 0.5°C) |
| 机场站点数据 | 不确定 | 可按机场坐标查询 |
| 社区验证 | 无 | NWS被Moltbook交易者验证 |

### 4.3 例外: 中国源可能更优的场景

```
如果Polymarket开设中国内陆城市市场(如Lucknow不算,是印度):
  → 和风天气对Shanghai/HK等亚洲城市的短期精度可能优于OpenWeather
  → 但结算仍基于WU机场站 → 仍需校准

建议:
  1. 默认使用OpenWeather覆盖所有国际城市
  2. 对Shanghai/HK/Singapore做A/B: OpenWeather vs 和风
  3. 14天对比后看哪个更接近WU → 选更优的
  4. 和风作为备用源(OpenWeather宕机时切换)
```

---

## 五、精度验证方案 (开发前必做)

### 5.1 14天校准协议

```
[开发前] 阶段目标: 建立每城市/每数据源的偏差校准表

执行步骤:
  Day 1:
    - 注册OpenWeather免费Key
    - (可选) 注册和风天气账号
    - 建立15城市×3数据源的自动记录脚本

  Day 1-14:
    - 每日记录:
      - NWS预报(美国城市) → D+1高温预测
      - OpenWeather预报(全部城市) → D+1高温预测
      - (可选) 和风预报(亚洲城市) → D+1高温预测
    - 次日记录:
      - Weather Underground实际结算值 (手动或爬虫)

  Day 15:
    - 计算各源各城市:
      - MAE (平均绝对误差)
      - Bias (系统性偏差方向和大小)
      - RMSE (均方根误差)
    - 输出: bias_correction[city][source] 表
    - 决定: 各城市使用哪个数据源

预计结果:
  NWS(美国): MAE ~1-2°F, Bias -0.5°F (偏冷)
  OpenWeather(全球): MAE ~1-3°F, Bias TBD
  和风(亚洲): MAE TBD
```

### 5.2 持续校准机制

```
系统运行后:
  - 每次结算自动记录: 预报值 vs WU实际值
  - EWMA滚动更新偏差 (α=0.15, 约7天半衰期)
  - 偏差超过阈值(>3°C)时告警
  - 月度review偏差趋势 → 调整数据源权重
```

---

## 六、成本分析

### 6.1 MVP阶段 ($0/月)

| 数据源 | 用途 | 免费额度 | 预计用量 | 够用? |
|---|---|---|---|---|
| NWS API | 美国预报 | 无限 | ~500/天 | Y |
| OpenWeather | 国际预报 | 100万/月 | ~1,000/天 | Y |
| Visual Crossing | 历史校验 | 1,000条/天 | ~200/天 | Y |
| WeatherAPI.com | 备用 | 10万/月 | ~0(仅故障) | Y |
| **合计** | | | | **$0/月** |

### 6.2 扩展阶段 (~$150/月)

| 数据源 | 升级 | 费用 |
|---|---|---|
| OpenWeather Developer | 100M/月, 历史数据 | $125/月 |
| Visual Crossing PAYG | 按量扩展 | ~$10-20/月 |
| 和风天气 PAYG | 亚洲补充 | ~$10-50/月 |
| **合计** | | **~$145-195/月** |

---

## 七、城市-机场-坐标-数据源完整映射

开发时需要的完整映射表:

| 城市 | ICAO | 纬度 | 经度 | 主数据源 | 备用源 | WU单位 |
|---|---|---|---|---|---|---|
| New York | KLGA | 40.7769 | -73.8740 | NWS | OpenWeather | °F |
| San Francisco | KSFO | 37.6213 | -122.3790 | NWS | OpenWeather | °F |
| Los Angeles | KLAX | 33.9425 | -118.4081 | NWS | OpenWeather | °F |
| Chicago | KORD | 41.9742 | -87.9073 | NWS | OpenWeather | °F |
| Houston | KIAH | 29.9844 | -95.3414 | NWS | OpenWeather | °F |
| Dallas | KDFW | 32.8998 | -97.0403 | NWS | OpenWeather | °F |
| Austin | KAUS | 30.1945 | -97.6699 | NWS | OpenWeather | °F |
| Denver | KDEN | 39.8561 | -104.6737 | NWS | OpenWeather | °F |
| Sao Paulo | SBSP | -23.6261 | -46.6564 | OpenWeather | WeatherAPI | °C |
| Shanghai | ZSPD | 31.1434 | 121.8052 | OpenWeather | QWeather | °C |
| Singapore | WSSS | 1.3502 | 103.9944 | OpenWeather | QWeather | °C |
| Tokyo | RJTT | 35.5533 | 139.7811 | OpenWeather | QWeather | °C |
| Hong Kong | VHHH | 22.3080 | 113.9185 | OpenWeather | QWeather | °C |
| London | EGLC | 51.5053 | 0.0553 | OpenWeather | Visual C. | °C |
| Munich | EDDM | 48.3537 | 11.7750 | OpenWeather | Visual C. | °C |
| Paris | LFPG | 49.0097 | 2.5479 | OpenWeather | Visual C. | °C |
| Wellington | NZWN | -41.3272 | 174.8050 | OpenWeather | WeatherAPI | °C |
| Lucknow | VILK | 26.7606 | 80.8893 | OpenWeather | QWeather | °C |

**重要**: 上述ICAO代码和坐标需与每个Polymarket市场的具体Rules对照确认。部分城市(如Sao Paulo)可能使用不同机场(SBSP Congonhas vs SBGR Guarulhos)。

---

*本报告调研了16个天气数据源: CMA, NMC, weather.com.cn, 高德天气, 心知天气, 和风天气, NWS API, OpenWeather, Visual Crossing, AccuWeather, Tomorrow.io, WeatherAPI.com, Weatherstack, Xweather, Open-Meteo, 以及结算源Weather Underground。结论基于API文档分析、社区实证数据(Moltbook/X)、和wethr.net技术参考。*
