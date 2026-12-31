// Markup of the version report (the PDF of the completion export, SPEC 5.9): escaping, the few tags the server accepts (CompletionExporter.cs) and the stylesheet. Strings only, no DOM.
(function (root) {
  'use strict';
  const U = root.VT.urls;

  const STYLE = [
    '@page{size:A4;margin:14mm 12mm 16mm;@bottom-center{content:"עמוד " counter(page) " מתוך " counter(pages);font:8pt Arial,sans-serif;color:#666}}',
    '*{box-sizing:border-box}',
    'body{margin:0;font:9.5pt/1.45 "Segoe UI",Arial,sans-serif;color:#1d2430}',
    'h1{font-size:18pt;margin:0 0 2mm}h2{font-size:13pt;margin:7mm 0 2mm;padding-bottom:1mm;border-bottom:.5mm solid #2f5d9b;color:#234a80}h3{font-size:10.5pt;margin:4mm 0 1.5mm}',
    'h1,h2,h3{break-after:avoid;overflow-wrap:anywhere}p{margin:0 0 2mm}h2+p,h2+p+p{break-after:avoid}',
    '.sub,.muted{color:#5c6675}.muted{font-size:8.5pt}.pre{white-space:pre-wrap;overflow-wrap:anywhere}',
    'dl{display:grid;grid-template-columns:42mm 1fr;gap:1mm 3mm;margin:3mm 0}dt{color:#5c6675}dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}',
    'table{width:100%;border-collapse:collapse;margin:0 0 3mm;table-layout:fixed}thead{display:table-header-group}tr{break-inside:avoid}',
    'th,td{border:.2mm solid #c3cad5;padding:1.2mm 1.8mm;text-align:start;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#eef2f8;font-weight:600}',
    'td table{margin:0}td table th,td table td{font-size:8.5pt;padding:.8mm 1.2mm}',
    '.group th{background:#f6f8fb;text-align:start}.long{break-inside:auto}',
    '.numbered th:first-child{width:11mm}',
    '.fields th:nth-child(1){width:27%}.fields th:nth-child(3){width:24%}',
    '.history th:nth-child(1){width:29mm}.history th:nth-child(2){width:28mm}.history th:nth-child(4){width:38mm}',
    '.appendix{break-before:page}a{color:#234a80}'
  ].join('');

  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  /** @param {*} text @returns {string} the text, safe inside a tag or a quoted attribute */
  const esc = (text) => String(text === null || text === undefined ? '' : text).replace(/[&<>"']/g, (c) => ESCAPES[c]);

  /** @param {string} name @param {string} cls class names ('' for none) @param {string|string[]} html ready markup (escape texts with esc) @returns {string} */
  const tag = (name, cls, html) => '<' + name + (cls ? ' class="' + cls + '"' : '') + '>' + (Array.isArray(html) ? html.join('') : html) + '</' + name + '>';

  /** @param {string} name @param {string} cls @param {*} text plain text @returns {string} an element holding only text; '' when the text is blank */
  const textTag = (name, cls, text) => (String(text || '').trim() ? tag(name, cls, esc(text)) : '');

  /** @param {string[]} headers plain texts @param {string[]} bodyRows ready rows (see row) @param {string} [cls] @returns {string} */
  const table = (headers, bodyRows, cls) => tag('table', cls || '', [tag('thead', '', row(headers.map(esc), 'th')), tag('tbody', '', bodyRows)]);

  /** @param {string[]} cells ready markup @param {'td'|'th'} [cell] @param {string} [cls] @returns {string} */
  function row(cells, cell, cls) {
    return tag('tr', cls || '', cells.map((c) => tag(cell || 'td', '', c)));
  }

  /** @param {string} text plain text @param {number} columns @returns {string} a heading row across the whole table */
  const groupRow = (text, columns) => '<tr class="group"><th colspan="' + columns + '">' + esc(text) + '</th></tr>';

  /** @param {*} text @returns {string} typed text with its own direction, so English keeps its punctuation in place; '' when blank */
  const typed = (text) => (String(text === null || text === undefined ? '' : text).trim() ? tag('bdi', '', esc(text)) : '');

  /** @param {string[]} headers @param {string[][]} rows plain texts @param {string} [cls] @returns {string} */
  const textTable = (headers, rows, cls) => table(headers, rows.map((r) => row(r.map(typed))), cls);

  /** @param {string} url @param {string} [label] @returns {string} the label and the address ('' when both are blank); the address is a link only when it is a web address */
  function link(url, label) {
    const address = String(url || '').trim();
    const name = String(label || '').trim();
    if (!address) return esc(name);
    const safe = U.webUrl(address);
    const shown = safe ? '<a href="' + esc(safe) + '">' + tag('bdi', '', esc(address)) + '</a>' : tag('bdi', '', esc(address));
    return name ? esc(name) + ' — ' + shown : shown;
  }

  /** @param {[string, string][]} pairs label (plain) and value (ready markup; '' = "לא מולא") @returns {string} */
  const facts = (pairs) => tag('dl', '', pairs.map((p) => tag('dt', '', esc(p[0])) + tag('dd', '', p[1] || tag('span', 'muted', 'לא מולא'))));

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.reportHtml = { STYLE, esc, tag, textTag, table, row, groupRow, typed, textTable, link, facts };
})(window);
