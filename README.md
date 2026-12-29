# SizeBatch

[Open SizeBatch](https://loaff123.github.io/sizebatch/) · [简体中文](#简体中文)

Store 7 can switch between two carton mixes without increasing the shortage across ten stores. One mix leaves the store short of XS and S. The other leaves it short of M and L. Both miss three units.

SizeBatch designs apparel prepacks for a small order after carton quantities are committed. Set the carton size, bounds for each size and a minimum production run. Compare how much each extra mix helps, inspect **every tied allocation** by number and export the store dispatch list.

## Try the ten-store order

With Node 24, run both bundled examples offline.

```sh
node cli.mjs demo
```

To use the browser locally, run `python3 -m http.server 3000 --bind 127.0.0.1` in the source folder and open http://127.0.0.1:3000/. The examples and modules load over HTTP. The planner needs no application server or network connection once served locally.

1. Start with **Jersey launch**, 33 cartons of 10 units each. Select the three-mix limit. The two best plans each leave 27 units short and 27 extra.
2. Use the arrows to switch plans. In **Store allocation**, row 7 moves from B to A. Use the plan number to jump directly to any tie. The pairing panel counts how often two stores receive identical mixes across these plans.
3. Increase the limit to four. Shortage drops to 24 units. A fifth mix saves nothing. Try changing the minimum run under **Edit order**.

| Mix limit | Mixes used | Units short | Optimal plans |
|---:|---:|---:|---:|
| 1 | 1 | 52 | 1 |
| 2 | 2 | 34 | 1 |
| 3 | 3 | 27 | 2 |
| 4 | 4 | 24 | 1 |
| 5 | 4 | 24 | 1 |

## Use your own order

A store receives a single mix repeated in all its cartons. The minimum run applies to the total cartons of that mix across stores. Each store and size contributes its own shortfall. The planner minimizes the sum of these shortfalls, then uses the fewest distinct mixes. One extra unit in another size or store cannot cover a shortfall.

Copy [launch.json](examples/launch.json) or edit this smaller [example](examples/basics.json).

```json
{"units":10,"batch":7,"cap":4,"low":[2,3,3],"high":[3,5,5],"stores":[[5,10,14,26],[4,8,13,19],[3,7,12,11],[5,10,24,16],[4,7,21,12],[4,12,13,15],[5,16,20,14],[3,9,11,10]]}
```

| Key | Meaning and limits |
|---|---|
| units | 1–48 garments per carton |
| batch | Minimum cartons per mix, from 1 to the total ordered |
| cap | Maximum distinct mixes, from 1 to the smaller of 6 and the store count |
| low, high | Per-carton lower and upper counts for each of 2–8 sizes. Each pair is within 0–units and the combined bounds must allow a full carton. |
| stores | 2–14 rows. Each starts with the carton commitment (1–100), then one forecast per size (0–10000 units). |

Size order is positional. The UI uses S to L for three sizes, XS to XL for five and numbered columns otherwise. Keep your own mapping of store and size numbers. Use UTF-8 without a BOM, the six plain keys exactly once and decimal integers without exponents, fractions or negative zero. Input files are limited to 1 MiB. The browser processes the data in memory. Export before reloading.

```sh
node cli.mjs plan examples/launch.json > ../plan.json
node cli.mjs verify examples/launch.json ../plan.json
node cli.mjs csv examples/launch.json 3 2 > ../stores.csv
```

The CSV command selects limit 3, plan 2. It defaults to the highest limit and plan 1. The browser starts at limit 3 or the lower available limit and exports the current plan. Store and size numbers in the CSV start at 1. Mix letters identify groups within a plan. The report covers all limits and includes plan 1 for each. Verification compares the recomputed report byte for byte, including the final LF.

## Checks and limits

```sh
node --test test.mjs
python3 -I -B reference.py
node benchmark.mjs > ../benchmark.json
python3 -I -B release.py ../source.zip
python3 -I -B release.py --site ../site.zip
```

The [technical report](REPORT.md) explains exact counting, the browser tests, synthetic comparisons and failure cases. Among 576 synthetic orders, local reassignment matched the minimum shortage on 534. For the other 42, the exact planner found 233 fewer missing units in total. These results do not measure sales or savings. Prices, transfers, timing, changing carton commitments and forecast uncertainty are outside the model. Large orders can briefly pause the browser. Both examples are synthetic.

[MIT license](LICENSE). No third-party runtime packages.

## 简体中文

服装配码规划器用于各店收货箱数已经确定的订单。每店只能收同一种配码，同一配码跨店合计箱数需达到最低生产批量。工具先最小化逐店逐码的缺货总件数，再选用最少的配码种类。其他店或尺码的多余货品不能抵消缺货。

在源码目录用 Node 24 运行 `node cli.mjs demo`。网页离线使用可运行 `python3 -m http.server 3000 --bind 127.0.0.1`，打开 http://127.0.0.1:3000/，选择「简体中文」。

- 在「新款上架」中，十家店共订 33 箱，每箱 10 件。配码上限依次为 1 至 5 种时，最低缺货为 52、34、27、24、24 件。
- 第 3 档有两个最优方案。切换后，7 号店从缺 XS、S 变为缺 M、L，总缺货不变。门店配对分数表示共用配码的方案数占比，不代表销售概率。
- 「编辑订单」可导入[参数示例](examples/launch.json)。每箱 1–48 件，每种配码至少 1 箱，种类上限为 1–6 且不超过门店数。设置 2–8 个尺码的每箱上下限。输入 2–14 行，每行先写该店箱数（1–100），再写各码预测件数（0–10000），用英文逗号分隔。
- 文件须为不带 BOM 的 UTF-8 JSON，限 1 MiB，六个字段各出现一次，数字使用十进制整数。请自行保留列号和门店编号对应表。浏览器内计算，刷新前请导出。
- 上文 CSV 命令导出上限 3 的第 2 个方案。命令行默认导出最高上限的第一个方案，网页导出当前方案。报告包含每档第一个方案和完整计数。校验时请保留原文件及末尾换行。

案例和基准为合成数据。未估计销量、利润、调拨、交期或预测误差。较大输入可能使网页短暂停顿。复核可运行 `python3 -I -B reference.py`，详见[技术报告](REPORT.md)和 [MIT 许可](LICENSE)。
