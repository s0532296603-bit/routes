/* Ordering search. Used by the page and by the background worker of the deep check.
   D[a][b] is the cost of going from a to b (it need not be symmetric). A tour is p = [S, ..., E]:
   positions 1..n hold the stops 0..n-1, S = n is the start and E = n + 1 is the end. */

const tourCost = (D, p) => { let sum = 0; for (let i = 1; i < p.length; i++) sum += D[p[i - 1]][p[i]]; return sum; };

// Reverse a run, or move a run of up to 3 stops elsewhere, as long as something gets shorter.
function improveTour(D, p, n) {
  const fwd = new Float64Array(n + 2), back = new Float64Array(n + 2);
  const sums = () => { for (let i = 1; i < p.length; i++) { fwd[i] = fwd[i - 1] + D[p[i - 1]][p[i]]; back[i] = back[i - 1] + D[p[i]][p[i - 1]]; } };
  sums();
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 1; i < n; i++)   // reverse p[i..j]
      for (let j = i + 1; j <= n; j++) {
        const delta = D[p[i - 1]][p[j]] + back[j] - back[i] + D[p[i]][p[j + 1]]
                    - D[p[i - 1]][p[i]] - (fwd[j] - fwd[i]) - D[p[j]][p[j + 1]];
        if (delta < -1e-7) {
          for (let a = i, b = j; a < b; a++, b--) [p[a], p[b]] = [p[b], p[a]];
          sums(); changed = true;
        }
      }
    for (let size = 1; size <= 3; size++)   // move p[i..i+size-1] to between p[k] and p[k+1]
      for (let i = 1; i + size <= n + 1; i++)
        for (let k = 0; k <= n; k++) {
          if (k >= i - 1 && k < i + size) continue;
          const first = p[i], last = p[i + size - 1];
          const delta = D[p[i - 1]][p[i + size]] - D[p[i - 1]][first] - D[last][p[i + size]]
                      + D[p[k]][first] + D[last][p[k + 1]] - D[p[k]][p[k + 1]];
          if (delta < -1e-7) {
            const run = p.splice(i, size);
            p.splice(k < i ? k + 1 : k + 1 - size, 0, ...run);
            sums(); changed = true;
          }
        }
  }
  return p;
}

// A random change of the whole order, to get out of a dead end.
function kickTour(p, n, turn, random) {
  const S = p[0], E = p[n + 1];
  if (n < 8 || turn % 2) {   // take a random run out and put it elsewhere
    const next = p.slice(1, -1);
    const size = 1 + random(Math.min(n - 1, 12)), run = next.splice(random(n - size + 1), size);
    next.splice(random(next.length + 1), 0, ...run);
    return [S, ...next, E];
  }
  // swap two neighbouring runs, keeping their direction
  const reach = Math.max(2, Math.min(30, Math.floor(n / 2)));
  const a = 1 + random(n - 2), b = a + 1 + random(Math.min(reach, n - a - 1)), c = b + 1 + random(Math.min(reach, n + 1 - b - 1));
  return [...p.slice(0, a), ...p.slice(b, c), ...p.slice(a, b), ...p.slice(c)];
}

// Annealing: many random swaps of neighbouring runs that put two nearby stops next to each other.
// A worse order is sometimes accepted, less and less often as it cools.
function annealTour(D, start, n, near, moves, heat, random) {
  const p = start.slice(), pos = new Array(n + 2), tmp = new Array(n + 2);
  p.forEach((v, i) => pos[v] = i);
  let now = tourCost(D, p), low = now, best = p.slice(), T = heat;
  const cool = Math.pow(0.005, 1 / moves), unit = () => random(1000000) / 1000000;
  for (let it = 0; it < moves; it++, T *= cool) {
    const x = p[random(n + 1)];
    if (!near[x].length) continue;
    const y = near[x][random(near[x].length)], i = pos[x], j = pos[y];
    const length = () => 1 + (random(5) ? random(8) : random(n));
    let a, b, c;
    if (j > i + 1) { a = i + 1; b = j; c = b + length(); if (c > n + 1) continue; }
    else if (j < i) { a = j; c = i + 1; b = a + 1 + random(c - a - 1); if (a < 1 || c > n + 1 || b >= c) continue; }
    else continue;
    const d = D[p[a - 1]][p[b]] + D[p[c - 1]][p[a]] + D[p[b - 1]][p[c]] - D[p[a - 1]][p[a]] - D[p[b - 1]][p[b]] - D[p[c - 1]][p[c]];
    if (d >= 0 && unit() >= Math.exp(-d / T)) continue;
    let k = 0;
    for (let t = b; t < c; t++) tmp[k++] = p[t];
    for (let t = a; t < b; t++) tmp[k++] = p[t];
    for (let t = 0; t < k; t++) { p[a + t] = tmp[t]; pos[tmp[t]] = a + t; }
    now += d;
    if (now < low - 1e-7) { low = now; best = p.slice(); }
  }
  return best;
}

// Keep searching until the time is up. report() gets every better tour as soon as it is found.
function deepSearch(D, n, first, ms, report) {
  const until = Date.now() + ms;
  let seed = 1 + Math.floor(Math.random() * 2147483000);
  const random = k => (seed = seed * 48271 % 2147483647) % k;
  let best = first.slice(), length = tourCost(D, best), told = Date.now();
  if (n < 2) return best;
  const near = D.map((row, a) => row.map((v, b) => b).filter(b => b !== n && b !== a).sort((x, y) => row[x] - row[y]).slice(0, 12));
  near[n + 1] = [];
  const step = near.slice(0, n).reduce((sum, list, a) => sum + D[a][list[0]], 0) / n || 1;   // a typical short leg
  const offer = p => {
    const l = tourCost(D, p);
    if (l < length - 1e-7) { best = p.slice(); length = l; report(best, length, true); told = Date.now(); }
  };
  for (let turn = 0; Date.now() < until; turn++) {
    const kind = turn % 3;
    if (kind === 0 || n < 8) {   // a run of small kicks
      let current = best.slice(), cost = length;
      for (let k = 0; k < 60 && Date.now() < until; k++) {
        const next = improveTour(D, kickTour(current, n, k, random), n), l = tourCost(D, next);
        if (l < cost * 1.0005) { current = next; cost = l; offer(next); }
      }
    } else {   // annealing from the best so far: gentle, or hot enough to rebuild whole areas
      const heat = step * (kind === 1 ? 0.5 : 3);
      offer(improveTour(D, annealTour(D, best, n, near, Math.min(4000000, 40000 * n), heat, random), n));
    }
    if (Date.now() - told > 1000) { report(best, length, false); told = Date.now(); }
  }
  return best;
}
