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
