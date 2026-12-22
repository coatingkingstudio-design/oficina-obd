"use strict";

function reportText(value) {
  return String(value).replaceAll("λ", "lambda").replace(/[—–]/g, "-").replace(/\s/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/gu, "?");
}

function pdfText(value) {
  return "<" + [...reportText(value)].map(char => {
    const code = char.codePointAt(0);
    return (code <= 255 ? code : 63).toString(16).padStart(2, "0");
  }).join("") + ">";
}

function wrapReportLine(text, context) {
  const lines = [];
  let line = "";
  for (const word of reportText(text).trim().split(/\s+/)) {
    const candidate = line ? line + " " + word : word;
    if (context.measureText(candidate).width <= 495) {
      line = candidate;
      continue;
    }
    if (line) {
      lines.push(line);
      line = "";
    }
    for (const char of word) {
      if (context.measureText(line + char).width > 495) {
        lines.push(line);
        line = "";
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function makeReportPdf({ title, subtitle, sections }) {
  const context = document.createElement("canvas").getContext("2d");
  context.font = "10px Arial";
  const lines = [];
  for (const [heading, items] of sections) {
    if (!items.length) continue;
    lines.push({ text: heading, heading: true });
    for (const item of items) {
      for (const text of wrapReportLine(item, context)) lines.push({ text });
    }
    lines.push({ text: "" });
  }
  const pages = [];
  while (lines.length) {
    let limit = Math.min(44, lines.length);
    if (limit < lines.length && lines[limit - 1].heading) limit -= 1;
    pages.push(lines.splice(0, limit));
  }
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count " + pages.length + " /Kids [" +
      pages.map((_, index) => (5 + index * 2) + " 0 R").join(" ") + "] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"
  ];
  const renderLine = (text, x, y, size, bold) =>
    "BT /F" + (bold ? 2 : 1) + " " + size + " Tf 1 0 0 1 " + x + " " + y + " Tm " + pdfText(text) + " Tj ET\n";
  pages.forEach((page, index) => {
    let stream = "0.07 0.29 0.22 rg\n" + renderLine(title, 48, 785, 20, true) +
      renderLine(subtitle, 48, 762, 10, false) + "0.09 0.14 0.13 rg\n";
    page.forEach(({ text, heading }, row) => {
      stream += renderLine(text, 48, 731 - row * 15, heading ? 12 : 10, heading);
    });
    stream += renderLine("Oficina OBD  |  " + (index + 1) + " / " + pages.length, 48, 45, 9, false);
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " +
      (6 + index * 2) + " 0 R >>", "<< /Length " + stream.length + " >>\nstream\n" + stream + "endstream");
  });
  let pdf = "%PDF-1.4\n";
  const offsets = ["0000000000 65535 f \n"];
  objects.forEach((object, index) => {
    offsets.push(String(pdf.length).padStart(10, "0") + " 00000 n \n");
    pdf += (index + 1) + " 0 obj\n" + object + "\nendobj\n";
  });
  return pdf + "xref\n0 " + offsets.length + "\n" + offsets.join("") +
    "trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + pdf.length + "\n%%EOF\n";
}
