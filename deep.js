// Background worker of the deep check, so the screen stays responsive.
importScripts("opt.js");
onmessage = ({ data: { D, n, first, ms } }) => {
  const send = (p, length, better, done) => postMessage({ order: p.slice(1, -1), length, better, done });
  const best = deepSearch(D, n, first, ms, send);
  send(best, tourCost(D, best), false, true);
};
