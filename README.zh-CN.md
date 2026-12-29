# iCal Drift

**逐次比对两份 .ics 日历，核对迁移、恢复备份或课程表更新后，哪些日程改了时间、消失或多了出来。**

[打开网页版](https://cutekillerxk.github.io/ical-drift/?lang=zh) · [查看示例报告](https://cutekillerxk.github.io/ical-drift/?lang=zh#demo) · [English](README.md) · [下载版本](https://github.com/cutekillerxk/ical-drift/releases) · [命令行](#命令行)

示例中，[迁移前](examples/before.ics)和[迁移后](examples/after.ics)在 2027 年 3 月都安排了 **8 次日程**。[逐个对照纽约的三个周一](https://cutekillerxk.github.io/replay-notes/?lang=zh#calendar/8)，会发现进入夏令时后，原本早上 9 点的周会变成了 10 点。原计划停开的一次周会又出现了，另一次调研会议却没了。

![示例报告展示两次时间变化、一次地点变化、两个单侧日程和一组疑似标识重写](docs/report-zh.png)

## 怎么用

1. 打开[网页版](https://cutekillerxk.github.io/ical-drift/)，点击「试用示例」。展开 3 月 15 日的设计评审，查看两侧的 UTC 时间和原始时区。
2. 从迁移前后的应用各导出一份对应日历，格式为 UTF-8 编码的 `.ics`。如果是 ZIP，请先解压。
3. 选择日期范围和显示时区。比对按每次日程的**开始时间**筛选，包含首尾两天。怀疑夏令时出错时，建议选择覆盖时钟切换前后几周的范围。
4. 逐行核对差异。如果有日程被排除，请先查看原因。JSON 包含所有记录、设置和提示，CSV 适合用表格软件查看。

**离线使用** · 点击网页底部的「保存离线版」，下载单个 HTML 文件，之后可直接断网打开。比对过程在浏览器的独立工作线程内完成，无需登录，也不会改动原文件。页面没有统计脚本，不读取远程日历，不把日历写入浏览器持久存储。内容安全策略禁止脚本联网。

报告仍可能包含隐私信息。导出时勾选「隐藏标题和地点」还会隐藏提示里的自由文本，但日期、时区和记录序号仍然可见。请在分享前自行核对。

### 为什么有的全天假期被排除了？

[查看闰日示例](https://cutekillerxk.github.io/ical-drift/?lang=zh#all-day)。开始和结束日期都写成了 2 月 29 日。结束日期不计入日程，若只放假一天，应写 3 月 1 日。页面会列出原始事件序号，并在能明确对应时显示另一份文件的起止日期。请先核对预期时长，程序不会自动修改文件。

两版公开节假日日历中，旧文件有 86 条起止日期相同的全天记录，选 2024 年可以逐条核对其中 28 条。另一份订阅源只改了 24 条日程的标识，默认模式给出 24 组配对建议，严格模式则列出两侧各 24 条单边记录。详见[原始版本与独立核验方法](docs/holidays.md#中文复现要点)。

## 命令行

独立版 `ical-drift.mjs` 已包含运行依赖，需要 Node.js 22.18 或更高版本。源码用户运行 `npm ci && npm run build` 即可生成同一工具。

```sh
node build/ical-drift.mjs --demo --lang zh
node build/ical-drift.mjs examples/before.ics examples/after.ics --from 2027-03-01 --to 2027-03-31 --zone America/New_York --lang zh
node build/ical-drift.mjs old.ics new.ics --from 2027-01-01 --to 2027-12-31 --zone Asia/Shanghai --format json --redact > report.json
```

如果直接下载独立文件，将 `build/ical-drift.mjs` 换成本地文件路径。在源码目录也可以运行 `npm run compare -- --demo --lang zh`。

| 参数 | 作用 |
| --- | --- |
| `--from`、`--to` | 日期格式 `YYYY-MM-DD`，含首尾两天，默认从今天起 90 天。 |
| `--zone` | 指定 IANA 显示时区，用于日期边界和无时区时间。默认使用系统时区。 |
| `--strict-uid` | 关闭跨标识的配对建议。 |
| `--format text\|json\|csv` | 文本输出差异，JSON 和 CSV 包含全部记录，JSON 另含设置和提示。 |
| `--show-same` | 文本报告也显示未变化的日程。 |
| `--redact` | 隐藏标题、地点及提示中的自由文本。 |
| `--check` | 发现差异或需要确认的标识变化时返回退出码 1。 |
| `--lang zh` | 使用中文标题和诊断提示。 |
| `--version` | 查看应用、Node、ICU 和时区数据库版本。 |

退出码 **0** 表示比对结束。**1** 表示启用 `--check` 后发现差异。**2** 表示参数、输入、资源限制或运行错误。**3** 表示有记录被排除，报告不完整。若同时满足 1 和 3，返回 3。

**如何看空表格**　如果存在排除项且没有日程可以比对，CSV 会保留一行 `kind=summary`，最后两列是两侧跳过的事件数。完整比对后没有日程时，CSV 只有表头。要查看排除原因，请导出 JSON。

## 如何理解结果

- **标识相同** · 单次日程按 UID 配对。重复日程先按原定时间匹配，包括由 `RECURRENCE-ID` 表示的改期，再核对实际开始时间。如果重复规则发生变化，前后 12 小时内双方各自只有一个候选时会尝试就近配对，详情中会提醒核对。
- **标识变化** · 如果两边的日程标识不同，但标题、地点和起止时间都相同，且只有一组可配对，会提示「核对标识」。标题、地点、时长一致，前后 12 小时内互为唯一候选时也会提示。空标题不会用于跨标识猜测。
- **仅迁移前有 / 仅迁移后有** · 所选范围内缺少明确的另一侧记录。也可能是日程移出了这段日期，请核实后再操作。
- **疑似重复** · 一份导出中存在标题、地点和起止时间都相同的记录。它们也可能是两次不同的会议。

比对字段包括开始时间、时长、全天设置、标题、地点。提醒、参与人、邀请状态、备注、附件不参与比对。取消的日程从可见记录中去掉。普通日程用实际经过的时间计算时差，全天日程按天计算，导出中的结束日期不含当天。

**单次改期的地点**　例外记录会单独比对地点。如果这次例外没有填写地点，报告会显示「未注明」。部分日历应用可能沿用系列地点，不能据此断定预订已取消。例外缺少标题时沿用系列标题，缺少结束时间和时长时沿用系列时长。

用[迁移前](examples/location-before.ics)和[迁移后](examples/location-after.ics)两份合成样本选择 UTC 时区，单独查看 2026 年 3 月 17 日。两侧会议均改到了 14:00，只有地点从「Room 2」变为「未注明」。[复现命令和对照](docs/verification.md#an-exception-with-no-room)

详细字段见[报告规范](docs/report.md)。

## 已知边界

有用户[迁移后只能肉眼逐条核对日历](https://www.reddit.com/r/ProtonMail/comments/1hk2pme/)，也有[某次重复日程被排除后导入失败](https://github.com/nextcloud/calendar/issues/6323)和[换算 UTC 跨午夜导致周会显示错一天](https://github.com/ivan-lednev/obsidian-day-planner/issues/820)的公开案例。测试采用相同类型的虚构数据。工具检验两份导出文件所表达的日程，无法直接发现应用内部的显示错误。

- 使用 [ical.js](https://github.com/kewisch/ical.js) 解析属性、[rrule-temporal](https://github.com/ggaabe/rrule-temporal) 展开规则、[Temporal](https://github.com/fullcalendar/temporal-polyfill) 处理时间。支持从每小时到每年的规则、点时间 `RDATE`、`EXDATE`、单次改期和取消。
- 使用运行环境的 IANA 时区库，忽略内嵌 `VTIMEZONE` 规则。Windows 时区名通过 [Unicode CLDR](https://github.com/unicode-org/cldr) 的全球默认映射转为 IANA 标识。遇到这些情况会显示提示。未知时区将排除同一 UID 的两侧日程。无时区时间按所选显示时区解释。
- 如果第一场周会落在调快时钟跳过的时段内，写成 02:30 的日程当天可能会在 03:30 开始，后续周会仍保留 02:30。此时，按小时、同日多个时刻、使用 `BYSETPOS` 或跳时跨日的规则会被排除。[复现这个一小时的差异](#首次日程遇到跳时)
- 暂不支持自定义时区、非公历、冲突的主日程、缺少主日程的例外、`RANGE=THISANDFUTURE`、`EXRULE`、含时间段的 `RDATE`，以及按分钟或秒重复的规则。受影响的日程组会被排除并标明原因。
- 每份文件只接受一个 UTF-8 的 `VCALENDAR`，上限 10 MiB、12,000 条 VEVENT、展开后 25,000 次日程。单次比对最长 732 天。超长字段、密集规则和展开后的文字总量另有限制。工作线程运行超过 20 秒后停止。

**时区版本会改变未来日程的计算结果。** [独立 Python 核验](scripts/verify-zones.py)覆盖 7 个时区和 8 种重复规则。Node 24.16.0 和 Python 都使用 IANA 2026b 时，3,036 个开始时间全部一致。仅将 Python 侧更新到 IANA 2026f 后出现了 209 个差异，全部来自卡萨布兰卡。排查时请先用 `--version` 核对时区版本，并尽量更新浏览器和操作系统。[复现方法](docs/verification.md)

## 首次日程遇到跳时

用[迁移前](examples/gap-before.ics)和[迁移后](examples/gap-after.ics)两份合成样本，选择纽约时区及 2026 年 3 月 8 日至 15 日。也可以在构建后运行下面的命令。

```sh
node build/ical-drift.mjs examples/gap-before.ics examples/gap-after.ics --from 2026-03-08 --to 2026-03-15 --zone America/New_York --lang zh --show-same --check
```

3 月 8 日纽约从 02:00 跳到 03:00。按 [RFC 5545 §3.3.5](https://datatracker.ietf.org/doc/html/rfc5545#section-3.3.5)，当日显式写出的 02:30 按跳时前的偏移量解释，与 03:30 对应同一时刻。按 [§3.3.10](https://datatracker.ietf.org/doc/html/rfc5545#section-3.3.10)，首场计入次数，之后从原始开始时间继承钟点。3 月 15 日就能看到 **02:30 → 03:30，+60 分钟**，命令返回 1。独立 Python 核验另覆盖 7 个时区的 98 组此类重复日程，共 679 次。

## 本地开发

```sh
npm ci --ignore-scripts
npm test
npm run build
npm run preview
npm run test:browser
```

构建产物是完整的 `dist/index.html` 和 `build/ical-drift.mjs`。浏览器测试通过 Playwright Core 使用本机已安装的 Chrome，也可以通过 `CHROME_PATH` 指定 Chromium 可执行文件。

发现比对异常时，可以[提交问题](https://github.com/cutekillerxk/ical-drift/issues/new)，请提供两份**虚构的最小日程样例**、预期时间、显示时区、日期范围及浏览器或 CLI 版本。请勿公开上传真实日历或未脱敏的报告。

## 项目说明

需求调研、实现、界面设计、文档、测试生成与本地验证均使用了 OpenAI Codex 辅助。仓库提供[测试集](test)、[示例输入](examples)和[独立核验脚本](scripts/verify-zones.py)供检查。

原创代码使用 [MIT 许可](LICENSE)，第三方组件保留各自的[许可和源码链接](THIRD_PARTY_NOTICES.txt)。
