# SizeBatch technical report

## Decision and scope

[Gaul, Kurz and Rambau, sections 1–2](https://drops.dagstuhl.de/storage/16dagstuhl-seminar-proceedings/dsp-vol09261/DagSemProc.09261.29/DagSemProc.09261.29.pdf) describe a fashion discounter using a limited set of prepacks, with only one type per branch. [Kurz et al., section 2.3](https://d-nb.info/994733283/34) discuss improving a mix while keeping the number of items fixed. [Kiessling et al.](https://epub.uni-bayreuth.de/id/eprint/201/1/Kiessling%20Kurz%20Rambau_opus.pdf) address demand and markdowns jointly.

Here a buyer has already committed to carton quantities for one product. All cartons have equal capacity. The common size bounds and minimum batch are order inputs. A planner wants the marginal benefit of an extra mix and the freedom left among equally good allocations. The fixed commitments and batch policy are model assumptions. The data below are synthetic. No retailer field performance is inferred.

For store i, let mᵢ be cartons, dᵢⱼ forecast units of size j, and xᵢⱼ units of that size per carton. Minimize

```
sum over stores and sizes of max(0, d[i,j] - m[i] * x[i,j])
```

and then minimize the number of distinct vectors x. Since total stock and total demand are fixed, minimizing shortage also minimizes surplus and absolute deviation. A plan is the vector assigned to each labelled store. Carton permutations, names of groups and unit positions inside a carton carry no information.

## Exact solver

1. **Best mix for a group.** Begin at the lower bounds. Increasing a size from a to a+1 reduces shortage by the sum over its stores of min(mᵢ, max(0, dᵢⱼ − mᵢa)). Each size has a nonincreasing list of gains. Taking the largest available next gain merges these lists while respecting their prefixes. This maximizes total reduction for exactly the remaining number of slots. Precompute subset gains by removing the lowest set bit. Reject groups below the minimum carton run in the partition search.
2. **Tied mixes.** All gains strictly above the cutoff must be taken. For a size with w equal-cutoff entries there are w+1 possible prefix lengths. Multiply the polynomials 1 + z + … + zʷ, keeping the coefficient at the remaining number of slots. A sliding sum gives each coefficient. Each is bounded by C(55,7) = 202927725 for this domain. If no free slot remains, there is one mix.
3. **Group assignment.** For a subset M and exactly k groups, try every group G containing the lowest store in M. Minimize cost(G) + F(M minus G, k−1), with zero cost for the empty set at zero groups. Store all minimizing transitions. Each unordered partition has a unique first group. Multiply its mix count by the suffix count and sum over tied transitions. Skip further tiers once the sum of independently optimal store costs is reached.
4. **Avoiding duplicate plans.** Internal states may assign the same vector to multiple groups. Merging these groups always preserves carton minima and total cost. Thus an exact-k result improves on all smaller k only if every optimal assignment uses distinct vectors. At a tie retain the earlier tier. Every reported plan therefore induces exactly one partition. This proof would break under a maximum batch size, which is unsupported.
5. **Pair counts and indexing.** On an improving tier, propagate counts of optimal prefixes down the graph of tied choices. For each chosen group multiply its prefix weight including recipe multiplicity by the suffix count. Add that mass to every pair in the group. Diagonals equal the total. To jump to a rank, skip blocks of complete groups by count, then divide by the suffix count to index the group's mix. The bounded-composition counts skip whole branches of tied slot allocations. No list of all plans is materialized. Order follows descending complementary submasks and larger tied quantities first in earlier size columns.

For n stores, s sizes, u units and cap K, subset preparation takes O(2ⁿsu) time and storage. The partition recurrence examines O(K3ⁿ) transitions in the worst case. Cost and count tables have O(K2ⁿ) entries plus the retained tied transitions. Pair aggregation adds up to O(K2ⁿn²) work across reported tiers, beyond traversing their optimal transitions. Aggregate costs fit signed 32-bit integers. Group gains and carton totals are at most 1400. Full plan counts and ranks use BigInt. Runtime grows sharply with store count, hence the explicit 14-store bound.

## Interfaces and checks

`core.mjs` exports solve(job) and planAt(job, cap, rank). The latter accepts a one-based decimal string and returns the requested groups. In reports, stores in groups and matrix offsets are zero-based. The row at frontier[k−1] contains the limit, minimum shortage, mixes used, exact count, symmetric together matrix and one representative group list. Counts are decimal strings. The UI and CSV use one-based store and size numbers. `formats.mjs` handles validated imports and exports. Both front ends use the same solver. The CLI verify command detects edits by recomputing canonical bytes. It cannot independently establish optimality or authorship.

- [Independent Python results](evidence/reference.txt), seed 500173. Directly enumerate feasible integer vectors and Cartesian products of assignments to labelled stores. Check shipment arithmetic, both objectives, counts and each pairing for 543 jobs and 2173 limits. Among 548 tied decisions, 297 had variable pairs. All 2109 ranks across 546 decisions with 2–30 plans matched the exact winning sets. All 17 report corruptions were detected, including a consistent doubling of counts. A separate four-class closed form checks counts far beyond exact floating-point integers.
- The [launch example](examples/launch.json) is larger than the Cartesian audit. A second check generates all 86472 partitions into at most five groups and scores all 101 legal recipes for each distinct feasible subset. It agrees on every limit and pair. The [eight-store example](examples/basics.json) is included in the Cartesian audit.
- 21 Node tests include rank boundaries, permutations, fixed recipes, volumes, precision and rejection cases. Run `node cli.mjs verify examples/launch.json evidence/damaged.json` to see a deliberate 27-to-26 shortage change fail with exit code 1.

## Synthetic comparisons

[Data and counterexamples](evidence/benchmark.json) come from benchmark.mjs, Xorshift32 seed 1397316165. There are 288 base orders, half diffuse and half clustered, each tested with minimum run 1 and with a run rounded up from 16–32% of cartons. Inputs cover 5–9 stores, 3–6 sizes, 8–18 units and a cap of 2–5. Each method returns all limits on one JS thread without timeout and with a fresh cache. Timings exclude witness checks. Only the full method counts ties. After 24 warmups each of the 24 execution orders runs six times per stratum. Quality uses each order's final limit.

| Method | Total units short | Ties on shortage with exact | Median / p95 ms |
|---|---:|---:|---:|
| Best common mix | 56398 | 1 | 0.005 / 0.009 |
| Best successive two-way split | 34176 | 504 | 0.166 / 1.026 |
| Splits with local refinement | 34078 | 534 | 0.173 / 1.095 |
| Exact | 33845 | 576 | 0.153 / 0.564 |

Splitting tests every feasible binary split of one current group, allowing zero gains. The local method takes each such partition and repeatedly finds the largest strict improvement from moving one store or exchanging two. Both retain the best result seen so far and reoptimize mixes. For two mixes the split covers the entire search and tied the optimum in all 140 final-cap cases. Local refinement left 42 misses, 38 with a tighter minimum. In examples.sameCountMiss both methods use three mixes yet the local result leaves 106 short versus 103. The maximum local gap is 26. The common mix takes less time. These comparisons describe these implementations and generated orders only.

Measured on Linux x86-64, Node 24.22.3 and Python 3.12.14. At 14 stores, 8 sizes, 48 units and 6 mixes, diffuse and high-tie stress solves took 158.17 and 139.79 ms. Peak benchmark RSS was 99488 KiB. The script fails above the budget of 3 seconds per stress solve or 384 MiB of RSS. In the high-tie test six classes each require a separate mix to use all units profitably. Two classes share at most three active sizes with demand 15 per size, below 48 in total. Each class distributes 27 unused demand units among five sizes with maximum 15, giving C(31,4) − 5 C(15,4) = 24640 choices. The exact count is 24640⁶. Pair membership is fixed even with so many choices.

## Browser and release

Use Chromium on PATH as `chromium` (tested 156.0.8078.79) and enable Python assertions. Run these in the project directory, using fresh output paths.

```sh
python3 -m venv ../env
../env/bin/python -m pip install -r requirements.txt
npm ci --prefix qa --ignore-scripts
../env/bin/python -I -B browser.py ../shots
../env/bin/python -I -B a11y.py
```

[Browser checks](evidence/browser.txt) stage only the nine allowed site files under /sizebatch/. They compare served bytes, test broken-example recovery locally and exercise 1366, 768, 390 and 320 px widths in Chromium. Tests cover both languages, keyboard, invalid files, last large rank, extreme fill rates, reload, console, downloads against Node and independent shipment checks. Pass `--live` for the published URL. [Twelve axe scans](evidence/axe.txt) cover six states at two widths using WCAG 2.0/2.1 A and AA tags. Zero violations were reported. Automated CSS contrast calculations for unresolved nodes found a minimum of 6.25. These tests do not establish full accessibility. Physical phones, screen readers and other engines are untested. Large calculations run on the UI thread.

The release script writes new ZIP files from explicit allowlists. Inside the unpacked source run `sha256sum -c MANIFEST.sha256` and repeat the README checks. The site contains the MIT license, application and original synthetic examples. The shirt icons are inline vector drawings. Test-only dependencies are Playwright (Apache-2.0), greenlet (MIT and PSF), pyee (MIT), typing_extensions (PSF) and axe-core (MPL-2.0). No third-party binaries are distributed.
