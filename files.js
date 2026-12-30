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
      cells[column] = type === "inlineStr" ? textOf(c) : !value ? "" : type === "s" ? strings[+value.textContent] : value.textContent;
    });
    return Array.from(cells, x => String(x || "").replace(/\s+/g, " ").trim());
  });
  return { rows, sheets: sheets.length };
}

// With a recognised header row only the address columns are used, so order numbers do not confuse.
function rowsToLines(rows) {
  const clean = h => (h || "").replace(/["'׳״.]/g, "").trim();
  const wanted = { address: /^(כתובת|כתובת מלאה|כתובת למשלוח|כתובת הנמען)$/, city: /^(שם )?(יישוב|ישוב|עיר)$/,
                   street: /^(שם )?(רחוב)$/, num: /^(מספר בית|מס בית|בית|מספר|מס)$/ };
  for (let h = 0; h < Math.min(rows.length, 10); h++) {
    const at = {};
    rows[h].forEach((cell, i) => {
      for (const [key, re] of Object.entries(wanted)) if (at[key] === undefined && re.test(clean(cell))) at[key] = i;
    });
    if (at.address === undefined && at.street === undefined) continue;
    return rows.slice(h + 1).map(r => {
      const part = k => at[k] === undefined ? "" : r[at[k]] || "";
      const street = part("address") || [part("street"), part("num")].filter(Boolean).join(" ");
      return street ? [street, part("city")].filter(Boolean).join(", ") : "";
    }).filter(Boolean);
  }
  return rows.map(r => r.filter(Boolean).join(", ")).filter(Boolean);
}

function csvRows(text) {
  const first = text.split("\n")[0], sep = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  return text.split(/\r?\n/).map(line => (line.match(new RegExp(`("([^"]|"")*"|[^${sep}]*)(${sep}|$)`, "g")) || [])
    .map(c => c.replace(new RegExp(sep + "$"), "").replace(/^"(.*)"$/, "$1").replace(/""/g, '"').trim()));
}

async function pdfLines(buf) {
  const pdfjs = await import("./pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "./pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise, lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const items = (await (await doc.getPage(p)).getTextContent()).items.filter(i => i.str.trim());
    const rows = [];
    for (const i of items.sort((a, b) => b.transform[5] - a.transform[5])) {
      const row = rows[rows.length - 1];
      if (row && Math.abs(row.y - i.transform[5]) < 4) row.items.push(i);
      else rows.push({ y: i.transform[5], items: [i] });
    }
    for (const row of rows) {
      const rtl = row.items.some(i => /[א-ת]/.test(i.str));
      row.items.sort((a, b) => rtl ? b.transform[4] - a.transform[4] : a.transform[4] - b.transform[4]);
      lines.push(row.items.map(i => i.str.trim()).join(" "));
    }
  }
  return lines;
}

async function readAddressFile(file) {
  const name = file.name.toLowerCase(), buf = await file.arrayBuffer();
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    const lines = await pdfLines(buf);
    if (!lines.length) throw new Error("אין בקובץ טקסט. כנראה זה PDF סרוק או צילום, ואותו אני לא יודע לקרוא.");
    return { lines, note: "ב־PDF כדאי לוודא שהשורות יצאו בסדר הנכון." };
  }
  if (/\.(xlsx|xlsm|xls)$/.test(name)) {
    const { rows, sheets } = await xlsxRows(buf);
    return { lines: rowsToLines(rows), note: sheets > 1 ? "נקרא רק הגיליון הראשון." : "" };
  }
  let text = new TextDecoder("utf-8").decode(buf);
  if (text.includes("\ufffd")) text = new TextDecoder("windows-1255").decode(buf);
  return { lines: name.endsWith(".csv") ? rowsToLines(csvRows(text)) : text.split(/\r?\n/).filter(l => l.trim()), note: "" };
}
