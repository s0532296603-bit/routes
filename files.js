"use strict";
// Reads an address list out of Excel (xlsx), CSV/text or PDF, on the phone.

async function unzip(buf) {
  const v = new DataView(buf), bytes = new Uint8Array(buf), out = new Map();
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("זה לא קובץ xlsx תקין (קובץ xls ישן צריך לשמור מחדש כ־xlsx).");
  let at = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nameLen = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = bytes.subarray(from, from + size);
    out.set(name, async () => new TextDecoder().decode(method === 0 ? data :
      await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()));
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}

async function xlsxRows(buf) {
  const zip = await unzip(buf);
  const xml = async name => zip.has(name) ? new DOMParser().parseFromString(await zip.get(name)(), "application/xml") : null;
  const all = (node, tag) => [...node.getElementsByTagNameNS("*", tag)];
  const textOf = node => all(node, "t").filter(t => t.parentNode.localName !== "rPh").map(t => t.textContent).join("");
  const shared = await xml("xl/sharedStrings.xml");
  const strings = shared ? all(shared, "si").map(textOf) : [];
  const sheets = [...zip.keys()].filter(n => /^xl\/worksheets\/[^/]+\.xml$/.test(n))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (!sheets.length) throw new Error("לא נמצא גיליון בקובץ.");
  const rows = all(await xml(sheets[0]), "row").map(row => {
    const cells = [];
    all(row, "c").forEach((c, i) => {
      const letters = (c.getAttribute("r") || "").replace(/\d/g, "");
      const column = letters ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : i;
      const type = c.getAttribute("t"), value = all(c, "v")[0];
      let text = type === "inlineStr" ? textOf(c) : !value ? "" : type === "s" ? strings[+value.textContent] : value.textContent;
      // Google Sheets stores 5 as "5.0", long numbers as "5.0E8": write them as the number they are
      if (value && (!type || type === "n") && text.trim() && Number.isFinite(Number(text))) text = String(Number(text));
      cells[column] = text;
    });
    return Array.from(cells, x => String(x || "").replace(/\s+/g, " ").trim());
  });
  return { rows, sheets: sheets.length };
}

// Which columns hold the address: decided by what is in the cells, helped by the headings.
function guessColumns(rows, defaultCity) {
  const clean = h => (h || "").replace(/["'׳״.]/g, "").trim();
  const other = /שם (ה)?(לקוח|נמען|מקבל|איש)|מייל|mail|טלפון|נייד|הזמנה|משלוח|חבילה|הערות/i;   // never address parts
  const wanted = { address: /כתובת|address/i, city: /(^| )(ה)?(יישוב|ישוב|עיר)( |$)|city/i,
                   street: /(^| )(ה)?רחוב( |$)|street/i, num: /^(מספר|מס|מס בית|מספר בית|בית|מספר הבית)$/ };
  let head = -1, named = {};
  for (let h = 0; h < Math.min(rows.length, 10) && head < 0; h++) {
    const at = {};
    rows[h].forEach((cell, i) => {
      const title = clean(cell);
      if (title.length > 25 || /\d/.test(title)) return;   // data, not a heading
      for (const [key, re] of Object.entries(wanted))
        if (at[key] === undefined && re.test(title) && (key === "address" && /כתובת/.test(title) && !/מייל|mail/i.test(title) || !other.test(title)))
          { at[key] = i; break; }
    });
    if (Object.keys(at).length) { head = h; named = at; }
  }
  if (head < 0 && rows.length > 1 && !rows[0].some(c => /\d/.test(c) || knownCities().has(norm(c)))) head = 0;
  const data = rows.slice(head + 1), sample = data.slice(0, 60);
  const width = Math.max(0, ...rows.slice(0, 60).map(r => r.length));
  const columns = [...Array(width).keys()];
  const share = (i, test) => {
    const full = sample.filter(r => r[i]);
    return full.length < sample.length / 3 ? 0 : full.filter(r => test(r[i], r)).length / full.length;
  };
  const best = (test, skip = []) => columns.filter(i => !skip.includes(i))
    .map(i => [share(i, test), i]).filter(x => x[0] >= 0.5).sort((a, b) => b[0] - a[0])[0]?.[1];
  const isCity = v => knownCities().has(norm(v));
  let city = named.city;
  if (city === undefined || share(city, isCity) < 0.2) city = best(isCity) ?? city;
  const cityOf = r => knownCities().get(norm(r[city] || "")) || knownCities().get(norm(defaultCity || ""));
  const realStreet = (v, r) => {   // the whole cell is a street of that row's locality
    const c = cityOf(r), k = norm(v);
    return !!c && !/\d/.test(v) && !isCity(v) && [k, loose(k), strip(k)].some(x => streetForms(c).has(x));
  };
  const fullAddress = (v, r) => {   // "street 12", possibly with the locality
    if (!/[א-ת]/.test(v) || !/\d/.test(v)) return false;
    const p = parseAddress(v, cityOf(r)?.name), c = knownCities().get(norm(p.city));
    return !!p.num && !!c && !!c.streets[norm(p.street)];
  };
  let street = best(fullAddress, [city]), num;
  if (named.street !== undefined && share(named.street, realStreet) >= 0.3) street = named.street;
  if (street === undefined) street = named.address ?? named.street ?? best(realStreet, [city]);
  if (street !== undefined && share(street, v => /\d/.test(v)) < 0.5) {   // the number sits in its own column
    num = named.num;
    if (num === undefined && share(street + 1, v => /^\d{1,3}\s?[א-ת]?$/.test(v)) >= 0.5) num = street + 1;
  }
  // recipient details, by heading only; shown on the stop and kept on the phone
  const titled = (re, skip) => {
    const i = head < 0 ? -1 : rows[head].findIndex((t, n) => re.test(clean(t)) && !skip.includes(n));
    return i;
  };
  const used = [street, num, city].filter(x => x >= 0);
  const phone = titled(/טלפון|נייד|פלאפון|^טל$|phone/i, used);
  const note = titled(/הערה|הערות|הנחיות/, used);
  const hood = titled(/שכונה|רובע/, used);
  const name = titled(/שם|נמען|לקוח|מקבל|name/i, [...used, phone, note, hood, ...(head < 0 ? [] : rows[head].map((t, n) => /עיר|ישוב|יישוב|רחוב|כתובת/.test(t) ? n : -1))]);
  return { head, street: street ?? -1, num: num ?? -1, city: city ?? -1, name, phone, note, hood };
}

// One entry per data row: the address line, and the recipient details that go with it.
function entriesFrom(rows, map) {
  return rows.slice(map.head + 1).map(r => {
    const part = i => i >= 0 && r[i] || "";
    let line;
    if (map.street < 0) line = r.filter(Boolean).join(", ");
    else {
      const street = [part(map.street), part(map.num)].filter(Boolean).join(" "), city = part(map.city);
      line = [street, city && !street.includes(city) ? city : ""].filter(Boolean).join(", ");
    }
    const phone = part(map.phone).replace(/^([2-9]\d{7,8})$/, "0$1");   // a number cell loses the leading zero
    return { line: line.trim(), name: part(map.name), phone, note: part(map.note), hood: part(map.hood) };
  }).filter(e => e.line);
}

function csvRows(text) {
  const first = text.split("\n")[0], sep = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  return text.split(/\r?\n/).map(line => (line.match(new RegExp(`("([^"]|"")*"|[^${sep}]*)(${sep}|$)`, "g")) || [])
    .map(c => c.replace(new RegExp(sep + "$"), "").replace(/^"(.*)"$/, "$1").replace(/""/g, '"').trim()));
}

// Text pieces of one cell or line, in reading order: top to bottom, then right to left for Hebrew.
function joinPieces(items) {
  const lines = [];
  for (const i of [...items].sort((a, b) => b.y - a.y)) {
    const line = lines[lines.length - 1];
    if (line && line.y - i.y < 4) line.items.push(i);
    else lines.push({ y: i.y, items: [i] });
  }
  return lines.map(line => {
    const rtl = line.items.some(i => /[א-ת]/.test(i.str));
    return line.items.sort((a, b) => rtl ? b.x - a.x : a.x - b.x).map(i => i.str.trim()).join(" ");
  });
}

// A table with a heading row (עיר, כתובת…): columns by the headings, one row per locality cell.
// Cells wrapped over several lines stay together. Returns null when there is no such heading.
function pdfTable(pages) {
  const heading = /^(עיר|יישוב|ישוב|כתובת|כתובת מלאה|כתובת למשלוח|רחוב)$/;
  let columns = null, titles = null;
  const rows = [];
  for (const items of pages) {
    const first = items.find(i => heading.test(i.str.trim()) &&
      items.filter(j => Math.abs(j.y - i.y) < 4 && heading.test(j.str.trim())).length > 1);
    let body = items;
    if (first) {
      const top = items.filter(i => Math.abs(i.y - first.y) < 4).sort((a, b) => b.x - a.x);
      const cells = [];
      for (const i of top) {   // words of one heading sit close together
        const last = cells[cells.length - 1];
        if (last && last.x - (i.x + i.w) < 6) { last.str += " " + i.str.trim(); last.w += last.x - i.x; last.x = i.x; }
        else cells.push({ str: i.str.trim(), x: i.x, w: i.w });
      }
      columns = cells.map(c => c.x + c.w / 2);
      if (!titles) rows.push(titles = cells.map(c => c.str));
      body = items.filter(i => i.y < first.y - 4);
    }
    if (!columns) continue;
    const column = i => columns.reduce((best, x, n) => Math.abs(i.x + i.w / 2 - x) < Math.abs(i.x + i.w / 2 - columns[best]) ? n : best, 0);
    const placed = body.map(i => ({ ...i, column: column(i) }));
    const city = titles.findIndex(t => /עיר|ישוב|יישוב/.test(t)), address = titles.findIndex(t => /כתובת|רחוב/.test(t));
    // lines of one wrapped cell are closer together than lines of neighbouring rows
    const blocks = columns.map((x, n) => {
      const list = [];
      for (const i of placed.filter(p => p.column === n).sort((a, b) => b.y - a.y)) {
        const block = list[list.length - 1];
        if (block && block.low - i.y < (i.h || 9) * 1.3) { block.items.push(i); block.low = i.y; }
        else list.push({ items: [i], high: i.y, low: i.y });
      }
      return list;
    });
    const anchors = [];
    for (const key of [city, address])
      for (const b of blocks[key] || [])
        if (!anchors.some(y => Math.abs(y - (b.high + b.low) / 2) < 11)) anchors.push((b.high + b.low) / 2);
    anchors.sort((a, b) => b - a);
    const cells = anchors.map(() => columns.map(() => []));
    const nearest = y => anchors.reduce((at, a, n) => Math.abs(a - y) < Math.abs(anchors[at] - y) ? n : at, 0);
    for (const b of blocks.flat()) {
      if (!anchors.length) break;
      const crosses = anchors.filter(y => y <= b.high + 3 && y >= b.low - 3).length > 1;
      for (const i of b.items) cells[nearest(crosses ? i.y : (b.high + b.low) / 2)][i.column].push(i);
    }
    rows.push(...cells.map(row => row.map(c => joinPieces(c).join(" "))));
  }
  return titles && rows.length > 1 ? rows : null;
}

async function readPdf(buf) {
  const pdfjs = await import("./pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "./pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise, pages = [];
  for (let p = 1; p <= doc.numPages; p++)
    pages.push((await (await doc.getPage(p)).getTextContent()).items.filter(i => i.str.trim())
      .map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: i.height })));
  const rows = pdfTable(pages);
  return rows ? { rows } : { lines: pages.flatMap(joinPieces) };
}

async function readAddressFile(file) {
  const name = file.name.toLowerCase(), buf = await file.arrayBuffer();
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    const { rows, lines } = await readPdf(buf);
    if (rows) return { rows, note: "" };
    if (!lines.length) throw new Error("אין בקובץ טקסט. כנראה זה PDF סרוק או צילום, ואותו אני לא יודע לקרוא.");
    return { lines, note: "ב־PDF כדאי לוודא שהשורות יצאו בסדר הנכון." };
  }
  if (/\.(xlsx|xlsm|xls)$/.test(name)) {
    const { rows, sheets } = await xlsxRows(buf);
    return { rows, note: sheets > 1 ? "נקרא רק הגיליון הראשון." : "" };
  }
  let text = new TextDecoder("utf-8").decode(buf);
  if (text.includes("\ufffd")) text = new TextDecoder("windows-1255").decode(buf);
  if (name.endsWith(".csv")) return { rows: csvRows(text).filter(r => r.some(Boolean)), note: "" };
  return { lines: text.split(/\r?\n/).filter(l => l.trim()), note: "" };
}
