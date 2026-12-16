const encoder = new TextEncoder();
const crlf = "\r\n";

function base64(bytes) {
  let data = "";
  for (let index = 0; index < bytes.length; index += 8192) {
    data += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(data);
}

export function receiptDraft(mailto, pdf, filename) {
  const url = new URL(mailto);
  const recipient = decodeURIComponent(url.pathname);
  if (/[\r\n]/.test(recipient) || !/^[a-z0-9-]+\.pdf$/i.test(filename)) throw new Error("Invalid email draft details.");
  const boundary = `receipt-${crypto.randomUUID()}`;
  const fold = text => text.match(/.{1,76}/g)?.join(crlf) ?? "";
  const subject = Array.from(url.searchParams.get("subject") ?? "Dacha Craft receipt").reduce((chunks, char, index) => {
    if (index % 10 === 0) chunks.push("");
    chunks[chunks.length - 1] += char;
    return chunks;
  }, []).map(chunk => `=?UTF-8?B?${base64(encoder.encode(chunk))}?=`).join(crlf + " ");
  return [
    "X-Unsent: 1", `Message-ID: <${crypto.randomUUID()}@dacha-craft.local>`, `To: ${recipient}`,
    `Subject: ${subject}`, "MIME-Version: 1.0", `Content-Type: multipart/mixed; boundary="${boundary}"`, "",
    `--${boundary}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "",
    fold(base64(encoder.encode(url.searchParams.get("body") ?? ""))), "",
    `--${boundary}`, `Content-Type: application/pdf; name="${filename}"`, "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename="${filename}"`, "", fold(base64(pdf)), "",
    `--${boundary}--`, "",
  ].join(crlf);
}

export function imagePagesToPdf(pages, width, height) {
  const parts = [];
  const offsets = [0];
  let size = 0;
  const write = data => {
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    parts.push(bytes);
    size += bytes.length;
  };
  const object = (id, ...data) => {
    offsets[id] = size;
    write(`${id} 0 obj\n`);
    data.forEach(write);
    write("\nendobj\n");
  };
  write("%PDF-1.4\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${3 + 3 * index} 0 R`).join(" ")}] >>`);
  pages.forEach((jpeg, index) => {
    const id = 3 + 3 * index;
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Image ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`);
    object(id + 1, `<< /Type /XObject /Subtype /Image /Width ${width * 2} /Height ${height * 2} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
      jpeg, "\nendstream");
    const content = `q ${width} 0 0 ${height} 0 0 cm /Image Do Q\n`;
    object(id + 2, `<< /Length ${content.length} >>\nstream\n${content}endstream`);
  });
  const xref = size;
  write(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  offsets.slice(1).forEach(offset => write(`${String(offset).padStart(10, "0")} 00000 n \n`));
  write(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const pdf = new Uint8Array(size);
  let start = 0;
  for (const part of parts) {
    pdf.set(part, start);
    start += part.length;
  }
  return pdf;
}

export function renderReceiptPdf({ title, type, logo, photo, business, sections }, createCanvas = () => document.createElement("canvas")) {
  const width = 612;
  const height = 792;
  const margin = 42;
  const textWidth = width - 2 * margin;
  const pages = [];
  let ctx, canvas, y;
  const line = (start, end, top) => {
    ctx.strokeStyle = "#c9b8a6";
    ctx.beginPath();
    ctx.moveTo(start, top);
    ctx.lineTo(end, top);
    ctx.stroke();
  };
  const finish = () => {
    line(margin, width - margin, 737);
    ctx.font = "10px sans-serif";
    ctx.fillStyle = business?.accent??"#702d23";
    ctx.fillText(business ? [business.legalName||business.displayName,business.footer].filter(Boolean).join(" | ") : "Dacha Craft LLC   |   Instagram: @dacha.craft", margin, 755,textWidth);
    pages.push(Uint8Array.from(atob(canvas.toDataURL("image/jpeg", 0.9).split(",")[1]), char => char.charCodeAt(0)));
  };
  const start = () => {
    canvas = createCanvas();
    canvas.width = width * 2;
    canvas.height = height * 2;
    ctx = canvas.getContext("2d", { alpha: false });
    ctx.scale(2, 2);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    if (logo) {
      const scale=Math.min(62/(logo.naturalWidth||62),53/(logo.naturalHeight||53));
      ctx.drawImage(logo,margin,38,(logo.naturalWidth||62)*scale,(logo.naturalHeight||53)*scale);
    }
    ctx.fillStyle = business?.accent??"#702d23";
    ctx.font = "bold 13px sans-serif";
    ctx.fillText(business?business.displayName+" · "+type:type, margin + 78, 58,textWidth-78);
    ctx.font = "bold 23px Georgia, serif";
    ctx.fillText(title, margin + 78, 85, textWidth - 78);
    line(margin, width - margin, 105);
    y = 128;
  };
  const wrap = (text, max) => {
    const lines = [];
    let current = "";
    for (const word of text.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word;
      if (current && ctx.measureText(candidate).width > max) {
        lines.push(current);
        current = word;
      } else current = candidate;
    }
    return [...lines, current];
  };
  start();
  if (photo) {
    const scale = Math.min(textWidth / photo.naturalWidth, 155 / photo.naturalHeight);
    const photoWidth = photo.naturalWidth * scale;
    const photoHeight = photo.naturalHeight * scale;
    ctx.drawImage(photo, (width - photoWidth) / 2, y, photoWidth, photoHeight);
    y += photoHeight + 22;
  }
  for (const { heading, rows } of sections) {
    if (!rows.length) continue;
    if (y > 675) { finish(); start(); }
    ctx.font = "bold 14px Georgia, serif";
    ctx.fillStyle = business?.accent??"#702d23";
    ctx.fillText(heading, margin, y);
    y += 19;
    for (const [label, value] of rows) {
      ctx.font = "11px sans-serif";
      const labelLines = wrap(label, textWidth * 0.55);
      const detailLines = wrap(value, textWidth * 0.41);
      const rowHeight = Math.max(labelLines.length, detailLines.length) * 15 + 8;
      if (y + rowHeight > 725) { finish(); start(); }
      ctx.font = "11px sans-serif";
      ctx.fillStyle = "#392518";
      labelLines.forEach((text, i) => ctx.fillText(text, margin, y + i * 15, textWidth * 0.55));
      ctx.textAlign = "right";
      detailLines.forEach((text, i) => ctx.fillText(text, width - margin, y + i * 15, textWidth * 0.41));
      ctx.textAlign = "left";
      line(margin, width - margin, y + rowHeight - 13);
      y += rowHeight;
    }
    y += 13;
  }
  finish();
  return imagePagesToPdf(pages, width, height);
}
