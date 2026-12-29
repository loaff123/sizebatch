"""Independent audit by direct assignment of physical recipes to labelled stores."""
from copy import deepcopy
from itertools import product
import json
from math import comb
from pathlib import Path
from random import Random
import subprocess

ROOT = Path(__file__).resolve().parent
SEED = 500173
if not __debug__:
    raise RuntimeError("Enable assertions to run this audit")


def fields(value, names):
    assert type(value) is dict and set(value) == set(names.split())


def integer(x, lo, hi):
    assert type(x) is int and lo <= x <= hi


def vector(x, lo, hi):
    assert type(x) is list and lo <= len(x) <= hi


def natural(x):
    assert type(x) is str and x.isascii() and x.isdigit() and len(x) < 200
    assert x == str(int(x))
    return int(x)


def validate(j):
    fields(j, 'units batch cap low high stores')
    u, low, high, stores = j['units'], j['low'], j['high'], j['stores']
    integer(u, 1, 48)
    vector(low, 2, 8)
    s = len(low)
    vector(high, s, s)
    for a, b in zip(low, high):
        integer(a, 0, u)
        integer(b, a, u)
    assert sum(low) <= u <= sum(high)
    vector(stores, 2, 14)
    for row in stores:
        vector(row, s+1, s+1)
        integer(row[0], 1, 100)
        for x in row[1:]:
            integer(x, 0, 10000)
    integer(j['batch'], 1, sum(r[0] for r in stores))
    integer(j['cap'], 1, min(6, len(stores)))


def check_witness(report):
    """Check feasible shipments and count invariants, without claiming optimality."""
    fields(report, 'job frontier')
    j = report['job']
    validate(j)
    n, s = len(j['stores']), len(j['low'])
    vector(report['frontier'], j['cap'], j['cap'])
    previous = None
    for k, r in enumerate(report['frontier'], 1):
        fields(r, 'cap missing used count together groups')
        integer(r['cap'], k, k)
        integer(r['used'], 1, k)
        integer(r['missing'], 0, 10000*n*s)
        vector(r['groups'], r['used'], r['used'])
        seen = set()
        assigned = [None]*n
        missing, first = 0, -1
        for label, group in enumerate(r['groups']):
            fields(group, 'stores recipe')
            recipe, members = group['recipe'], group['stores']
            vector(recipe, s, s)
            for x, lo, hi in zip(recipe, j['low'], j['high']):
                integer(x, lo, hi)
            assert sum(recipe) == j['units'] and tuple(recipe) not in seen
            seen.add(tuple(recipe))
            vector(members, 1, n)
            cartons, last = 0, -1
            for i in members:
                integer(i, last+1, n-1)
                last = i
                assert assigned[i] is None
                assigned[i] = label
                m, *demand = j['stores'][i]
                cartons += m
                missing += sum(max(0, d-m*x) for d, x in zip(demand, recipe))
            assert cartons >= j['batch'] and first < members[0]
            first = members[0]
        assert None not in assigned and missing == r['missing']
        total = natural(r['count'])
        assert total > 0
        table = r['together']
        vector(table, n, n)
        for row in table:
            vector(row, n, n)
        for i in range(n):
            for h in range(n):
                common = natural(table[i][h])
                assert common <= total and table[i][h] == table[h][i]
                assert common > 0 if assigned[i] == assigned[h] else common < total
                if i == h or r['used'] == 1:
                    assert common == total
        if previous is not None:
            assert missing <= previous['missing']
            if missing == previous['missing']:
                for field in ('used', 'count', 'together'):
                    assert r[field] == previous[field]
            else:
                assert r['used'] == k
        previous = r
    return True


def enumerate_plans(j, alternatives=None):
    """Small instances only. Enumerate even plans violating cap or minimum run."""
    stores = j['stores']
    n, cap = len(stores), j['cap']
    box = [range(a, b+1) for a, b in zip(j['low'], j['high'])]
    recipes = [v for v in product(*box) if sum(v) == j['units']]
    cartons = [row[0] for row in stores]
    # Sum of forecast less covered demand is the total shortage.
    losses = [[sum(row[1:])-sum(min(row[0]*x, d) for x, d in zip(v, row[1:]))
               for v in recipes] for row in stores]
    best = {}
    winners = {}
    for plan in product(range(len(recipes)), repeat=n):
        used = len(set(plan))
        if used > cap:
            continue
        runs, missing = {}, 0
        for i, code in enumerate(plan):
            runs[code] = runs.get(code, 0) + cartons[i]
            missing += losses[i][code]
        if min(runs.values()) < j['batch']:
            continue
        if used not in best or missing < best[used][0]:
            best[used] = [missing, 0, [[0]*n for _ in range(n)]]
            winners[used] = set()
        entry = best[used]
        if missing == entry[0]:
            entry[1] += 1
            if alternatives is not None and entry[1] <= 30:
                winners[used].add(tuple(recipes[code] for code in plan))
            for i, x in enumerate(plan):
                for h, y in enumerate(plan):
                    entry[2][i][h] += int(x == y)
    for k in range(1, cap+1):
        missing, used = min((v[0], u) for u, v in best.items() if u <= k)
        _, count, matrix = best[used]
        if alternatives is not None and 2 <= count <= 30:
            assert count == len(winners[used])
            alternatives.append((j, k, winners[used]))
        yield missing, used, str(count), [list(map(str, row)) for row in matrix]


def check(report, alternatives=None):
    """Full audit for tiny jobs only. Cost grows as recipes ** stores."""
    check_witness(report)
    for row, exact in zip(report['frontier'], enumerate_plans(report['job'], alternatives), strict=True):
        assert (row['missing'], row['used'], row['count'], row['together']) == exact
    return True


def jobs():
    # A neutral store can independently take either of two required recipes.
    yield dict(units=2, batch=1, cap=3, low=[0, 0], high=[2, 2],
               stores=[[1, 2, 0], [1, 0, 2], [1, 0, 0]])
    yield json.loads((ROOT/'examples/basics.json').read_text())
    # Six individually ideal mixes exercise all six caps and every cutoff.
    yield dict(units=5, batch=1, cap=6, low=[0, 0], high=[5, 5],
               stores=[[1, x, 5-x] for x in range(6)])
    rng = Random(SEED)
    for i in range(540):
        n = 2 + i % 5
        s = rng.randint(2, 5)
        # Bound the candidate count for the independent Cartesian product.
        while True:
            u = rng.randint(1, 6)
            base = [0]*s
            for _ in range(u):
                base[rng.randrange(s)] += 1
            low = [rng.randint(0, x) for x in base]
            high = [rng.randint(x, u) for x in base]
            qty = sum(sum(v) == u for v in product(*(range(a, b+1) for a, b in zip(low, high))))
            if qty**n <= 5000:
                break
        stores = []
        for _ in range(n):
            m = rng.randint(1, 6)
            demand = [rng.randint(0, 2*m*u//s+1) for _ in range(s)]
            if i % 13 == 0:
                demand = [0]*s
            if i % 17 == 0:
                demand = [10000]*s
            stores.append([m, *demand])
        batch = rng.choice([1, 2, 4, rng.randint(1, sum(v[0] for v in stores))])
        yield dict(units=u, batch=min(batch, sum(v[0] for v in stores)), cap=n,
                   low=low, high=high, stores=stores)


def large_tie():
    # Four stores require different sizes with 30 pieces apiece in a 48 pack.
    # Each has 18 free pieces. The last four stores accept any of the four mixes.
    focused = [[1, *(30*int(i == h) for h in range(8))] for i in range(4)]
    return dict(units=48, batch=1, cap=6, low=[0]*8, high=[48]*8,
                stores=focused + [[1, *([0]*8)] for _ in range(4)])


def check_large(report):
    check_witness(report)
    count = comb(18+7, 7)**4 * 4**4
    for row in report['frontier'][3:]:
        assert row['missing'] == 0 and row['used'] == 4
        assert row['count'] == str(count)
        for i in range(8):
            for h in range(8):
                expected = count if i == h else 0 if max(i, h) < 4 else count//4
                assert row['together'][i][h] == str(expected)
    return count


def negative_controls(base):
    for path, value in [
        (('job', 'units'), True), (('job', 'batch'), 4), (('job', 'extra'), 3),
        (('frontier', 0, 'cap'), 2), (('frontier', 0, 'missing'), 0),
        (('frontier', 1, 'used'), 1), (('frontier', 1, 'count'), '02'),
        (('frontier', 1, 'count'), 2), (('frontier', 1, 'together', 0, 1), '1'),
        (('frontier', 1, 'together', 0, 0), '0'),
        (('frontier', 1, 'groups', 0, 'recipe'), [1, 1]),
        (('frontier', 1, 'groups', 1, 'stores'), [0]),
        (('frontier', 1, 'groups', 0, 'stores'), [False]),
        (('frontier', 1, 'groups', 0, 'recipe'), [0, 2]),
        (('frontier', 2, 'groups'), []), (('frontier',), base['frontier'][:2])
    ]:
        bad = deepcopy(base)
        p = bad
        for key in path[:-1]:
            p = p[key]
        p[path[-1]] = value
        yield bad
    # A self-consistent rescaling passes the feasibility check but fails exact counting.
    bad = deepcopy(base)
    for row in bad['frontier'][1:]:
        row['count'] = str(2*int(row['count']))
        row['together'] = [[str(2*int(x)) for x in line] for line in row['together']]
    assert check_witness(bad)
    yield bad


def check_ranks(cases):
    """Compare the entire set of labelled assignments, independent of rank order."""
    script = """
      import {readFileSync} from 'node:fs'
      import {planAt} from './core.mjs'
      for(const [job,k,count] of JSON.parse(readFileSync(0,'utf8'))){
        const plans=Array.from({length:count},(_,i)=>planAt(job,k,String(i+1)))
        console.log(JSON.stringify(plans))
      }
    """
    payload = [(j, k, len(winners)) for j, k, winners in cases]
    lines = subprocess.run(['node', '--input-type=module', '-e', script],
                           cwd=ROOT, input=json.dumps(payload), text=True,
                           check=True, stdout=subprocess.PIPE).stdout.splitlines()
    for (job, k, winners), line in zip(cases, lines, strict=True):
        observed = set()
        plans = json.loads(line)
        assert len(plans) == len(winners)
        for groups in plans:
            assignment = [None]*len(job['stores'])
            recipes = set()
            first = -1
            for group in groups:
                fields(group, 'stores recipe')
                recipe = tuple(group['recipe'])
                assert recipe not in recipes and all(type(x) is int for x in recipe)
                recipes.add(recipe)
                assert group['stores'] == sorted(group['stores'])
                assert group['stores'][0] > first
                first = group['stores'][0]
                for i in group['stores']:
                    integer(i, 0, len(assignment)-1)
                    assert assignment[i] is None
                    assignment[i] = recipe
            observed.add(tuple(assignment))
        assert observed == winners, (job, k)
    distinct = len({json.dumps(job) for job, _, _ in cases})
    assert distinct >= 50
    return distinct, len(cases), sum(len(w) for _, _, w in cases)


def audit_launch():
    """Enumerate store partitions and all allowed recipes for the ten-store example."""
    from functools import lru_cache
    job = json.loads((ROOT/'examples/launch.json').read_text())
    report = json.loads(subprocess.check_output(
        ['node', 'cli.mjs', 'plan', 'examples/launch.json'], cwd=ROOT))
    assert report['job'] == job and check_witness(report)
    n = len(job['stores'])
    recipes = [r for r in product(*(range(a, b+1) for a, b in zip(job['low'], job['high'])))
               if sum(r) == job['units']]

    @lru_cache(None)
    def evaluate(group):
        stores = [job['stores'][i] for i in group]
        if sum(row[0] for row in stores) < job['batch']:
            return None
        loss = {r: sum(max(0, d-m*x) for m, *demands in stores
                       for d, x in zip(demands, r)) for r in recipes}
        best = min(loss.values())
        return best, [r for r, v in loss.items() if v == best]

    def partitions(i, groups):
        if i == n:
            yield groups
            return
        for a in range(len(groups)):
            yield from partitions(i+1, groups[:a]+[groups[a]+(i,)]+groups[a+1:])
        if len(groups) < job['cap']:
            yield from partitions(i+1, groups+[(i,)])

    best, winners = {}, {}
    for visited, partition in enumerate(partitions(0, []), 1):
        scores = [evaluate(g) for g in partition]
        if None in scores:
            continue
        k = len(partition)
        v = sum(s for s, _ in scores)
        if v > best.get(k, v):
            continue
        if k not in best or v < best[k]:
            best[k], winners[k] = v, []
        winners[k].append((partition, [packs for _, packs in scores]))
    for row in report['frontier']:
        missing, used = min((v, k) for k, v in best.items() if k <= row['cap'])
        plans = set()
        for partition, packs in winners[used]:
            for chosen in product(*packs):
                assignment = {i: r for g, r in zip(partition, chosen) for i in g}
                plans.add(tuple(assignment[i] for i in range(n)))
        assert (row['missing'], row['used'], int(row['count'])) == (missing, used, len(plans))
        for a in range(n):
            for b in range(n):
                assert int(row['together'][a][b]) == sum(p[a] == p[b] for p in plans)
    print(f'Launch verified across {visited} partitions and {len(recipes)} allowed recipes')


def main():
    audit_launch()
    cases = list(jobs())
    script = """
      import {readFileSync} from 'node:fs'
      import {solve} from './core.mjs'
      for(const input of JSON.parse(readFileSync(0,'utf8'))) console.log(JSON.stringify(solve(input)))
    """
    lines = subprocess.run(['node', '--input-type=module', '-e', script],
                           cwd=ROOT, input=json.dumps(cases+[large_tie()]), text=True,
                           check=True, stdout=subprocess.PIPE).stdout.splitlines()
    rows = ties = variable = 0
    alternatives = []
    for job, line in zip(cases, lines[:-1], strict=True):
        report = json.loads(line)
        try:
            assert report['job'] == job
            check(report, alternatives)
        except AssertionError:
            print('Failed input', json.dumps(job))
            raise
        for r in report['frontier']:
            rows += 1
            ties += int(r['count'] != '1')
            variable += int(any(x not in ('0', r['count']) for row in r['together'] for x in row))
    report = json.loads(lines[-1])
    assert report['job'] == large_tie()
    count = check_large(report)
    caught = 0
    for bad in negative_controls(json.loads(lines[0])):
        try:
            check(bad)
        except AssertionError:
            caught += 1
        else:
            raise AssertionError('Missed corruption')
    distinct, decisions, ranks = check_ranks(alternatives)
    print(f'PASS seed {SEED}, {len(cases)} exhaustive jobs and {rows} cap decisions')
    print(f'{ties} tied decisions, {variable} with variable pairings, {caught} corruptions caught')
    print(f'All {ranks} ranks checked across {decisions} tied caps from {distinct} distinct jobs')
    print(f'Closed form at caps 4 to 6 confirmed {count} optimal plans and all pair counts')


if __name__ == '__main__':
    main()
