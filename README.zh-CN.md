# Rehearsal Delta

**跨时区周会遇上夏令时，究竟哪几场必须改？**

[试用 38 周示例](https://damienharry.github.io/DamienHarry/demos/rehearsal-delta/#zh) · [查看只调一段的代价](https://damienharry.github.io/DamienHarry/demos/rehearsal-delta/#one-zh) · [English](./README.md) · [离线单文件](./index.html)

[![38 周里，原定时间有 3 周冲突。只调一段要移动 34 场，分两段只需移动 3 场。](./docs/season-zh.png)](https://damienharry.github.io/DamienHarry/demos/rehearsal-delta/#zh)

工作室每周一按纽约时间 09:00 开会，每场 45 分钟。伦敦最早 14:00 有空，加德满都最晚 20:30 结束。2027 年春秋两次调钟时，纽约与伦敦有几周的时差会暂时缩短。

| 按纽约当地时间安排 | 移动场次 | 冲突周数 |
| --- | ---: | ---: |
| 全程保持 09:00 | 0 | 3 |
| 3 月 15 日到 11 月 1 日全部改为 10:00 | 34 | 0 |
| 仅 3 月 15 日、3 月 22 日、11 月 1 日改为 10:00 | 3 | 0 |

## 试一下

下载 [index.html](./index.html) 后用浏览器打开。所有计算留在本机，无需注册或安装依赖。

1. 点 3 月 15 日的方格。原时间对应伦敦 13:00，早了 60 分钟。推迟一小时，伦敦正好能开始，加德满都也能准时结束。
2. 选「最多 1 段」，然后点 6 月 7 日。这场本来可以照常开。如果为了少设一段例外而把整个夏天都改掉，就会连带移动 31 场。
3. 点「锁定原时刻」。这一周把连续调整截成两段。此时只准调一段，11 月 1 日就会留下冲突。可以改选「最少移动」。
4. 打开「设置时间与地点」，依次填写主持人和各地可用时段。先下载清单核对，再决定是否保存预览日历。

**一段**指连续几周都移动相同的非零分钟数。中断或改变移动量会另开一段。系统按顺序减少冲突周数、未满足的时段总数、移动场次、累计移动分钟数、调整段数。即使所有方案都有冲突，也会明确显示剩余问题。

## 约束与隐私

- 适合每周一次、1–104 周、每场 1–480 分钟的固定会议。主持人排在第一行。每个地点使用当地日期与星期，一天内填写一个时段，结束时刻可填 `24:00`。同一地区填两行时，两行须同时满足。
- 以原时间为基准，按 15 分钟步长前后移动，最多 4 小时。开始时刻须在主持人的同一天。如果原定时刻因调钟消失或重复，必须先更换原时刻。跨夜或碰上调钟的场次记为冲突。
- 内置 IANA 2026f 版的 2020–2040 年偏移规则，覆盖 597 个时区及别名。未来法规可能变化。优先填写 `Asia/Shanghai` 等地区名。
- 可以打开 [每周日历模板](./examples/weekly.ics)。仅支持一条带 UTC 或 IANA 时区的每周规则，需要结束时间或时长，配合 COUNT 或 UNTIL。取消、例外日期和多事件文件会被拒绝。工具忽略内嵌的时区定义。使用前请核对主持人时区，并自行填写可用时段。
- 有冲突时无法生成日历。导出的 ICS 包含全部场次，每场为单独的 UTC 事件，不带参会人或提醒，标为空闲。请只导入新建的预览日历。重复导入可能产生重复事件。工具不会发送邀请或改写原会议。
- 设置、清单与预览日历可能透露行程。保存设置时会保留锁定日期。段数上限是预览选项，下次载入时默认不限。

## 命令行

Node.js 22 或 24，无需安装第三方包。

```sh
node season.cjs examples/season.json --counts --check
node season.cjs examples/season.json --limit 1 --markdown --zh
node season.cjs examples/season.json --calendar preview.ics
node season.cjs --template examples/weekly.ics
```

用 [汇总样例](./examples/counts.json) 对照第一条命令。`--counts` 隐去日期、时刻与时区，`--details` 包含完整明细。`--limit 0` 查看原计划，`--limit 1` 至 `--limit 6` 设置调整段数上限。未指定时不限段数。

`--check` 在仍有冲突时返回 1。存在冲突而无法导出时也返回 1。输入或文件错误返回 2。工具不会覆盖已有的日历文件。

## 对比两份全天排练日历

原有 Python 工具仍支持 [Review Calendar](https://github.com/DamienHarry/review-calendar-ics) 导出的单日全天事件。它按相对演出日的天数配对，列出移动、新增、取消的场次和两版分别占用同一天的不同场次。仅凭全天日期无法判断具体时刻是否重叠。请确认两版来自同一份计划。

用 Python 3.9 及以上版本执行前两条命令。示例把演出日从 2026 年 12 月 19 日改到 20 日，原演出日变成最后一次排练日。

```sh
python3 rehearsal_delta.py examples/before.ics examples/after.ics --format markdown
python3 rehearsal_delta.py examples/before.ics examples/after.ics --no-topic > local-changes.json
node season.cjs examples/sundays.json --pin-review local-changes.json --counts --check
```

第三条命令把修订后恰好落在周日的 12 月 13 日、20 日锁在原时刻。12 月 19 日是周六，不锁定。两场冲突保留下来，所以返回 1。在网页上也可以先载入并应用 [周日设置](./examples/sundays.json)，再打开 [无标题的对比结果](./examples/changes.json) 并确认日期。

Python 对比器的 `--check` 检测两份文件是否有变化。每周排会工具的 `--check` 检测方案是否仍有冲突。

[算法、文件格式与验证方法](./docs/season.md) · [MIT 许可](./LICENSE)
