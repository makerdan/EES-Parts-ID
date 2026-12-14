// Content limits are independent: growing history must not require a single
// growing child-process buffer. Production callers use these code-owned limits.
export const HISTORY_CONTENT_LIMITS = Object.freeze({
  batchBytes: 64 * 1024 * 1024,
  blobBytes: 64 * 1024 * 1024,
  totalBytes: 2 * 1024 * 1024 * 1024,
});

export function planHistoryContentBatches(records, limits = HISTORY_CONTENT_LIMITS) {
  const batches = [];
  let batch = [];
  let batchBytes = 0;
  let totalBytes = 0;
  for (const record of records) {
    if (record.type !== "blob") continue;
    if (!Number.isSafeInteger(record.size) || record.size < 0 ||
        record.size > limits.blobBytes || record.size > limits.batchBytes ||
        record.size > limits.totalBytes - totalBytes) {
      return { complete: false, batches: [], findings: ["historical blob scan exceeded its bounded content budget"] };
    }
    if (batch.length > 0 && batchBytes + record.size > limits.batchBytes) {
      batches.push(batch);
      batch = [];
      batchBytes = 0;
    }
    batch.push(record);
    batchBytes += record.size;
    totalBytes += record.size;
  }
  if (batch.length > 0) batches.push(batch);
  return { complete: true, batches, findings: [] };
}

export function scanHistoryContentBatches(records, {
  readBatch,
  scanContent,
  maxFindings,
  limits = HISTORY_CONTENT_LIMITS,
}) {
  const plan = planHistoryContentBatches(records, limits);
  if (!plan.complete) {
    return { complete: false, scannedBlobs: 0, skippedBlobs: 0, findings: plan.findings };
  }
  const findings = [];
  let scannedBlobs = 0;
  const incomplete = (reason) => ({
    complete: false, scannedBlobs, skippedBlobs: 0, findings: [reason],
  });
  for (const batch of plan.batches) {
    // Account for Git's header and trailing LF independently of content bytes.
    const maxBuffer = batch.reduce((bytes, record) => bytes + record.size, 0) +
      batch.length * 128;
    let output;
    try {
      output = readBatch(batch, maxBuffer);
    } catch {
      // Never include Git stderr: it can contain private historical paths/data.
      return incomplete("historical blob batch could not be read completely");
    }
    if (!Buffer.isBuffer(output) || output.length > maxBuffer) {
      return incomplete("historical blob output was inconsistent");
    }
    let offset = 0;
    for (const record of batch) {
      const headerEnd = output.indexOf(10, offset);
      if (headerEnd === -1) return incomplete("historical blob output was truncated");
      const header = output.toString("utf8", offset, headerEnd);
      const match = /^([a-f0-9]{40}|[a-f0-9]{64}) blob (0|[1-9]\d*)$/.exec(header);
      const size = match ? Number(match[2]) : NaN;
      if (!match || match[1] !== record.oid || size !== record.size) {
        return incomplete("historical blob output was inconsistent");
      }
      offset = headerEnd + 1;
      const end = offset + size;
      if (end >= output.length) return incomplete("historical blob output was truncated");
      if (output[end] !== 10) return incomplete("historical blob output was inconsistent");
      const body = output.subarray(offset, end);
      offset = end + 1;
      scannedBlobs += 1;
      if (body.includes(0)) continue;
      const entryFindings = scanContent([{ filePath: record.filePath, content: body.toString("utf8") }]);
      for (const finding of entryFindings) {
        for (const refKind of record.refKinds ?? ["historical blob"]) {
          if (findings.length >= maxFindings) break;
          findings.push(`${refKind}: ${finding.replace(/^historical blob: /, "")}`);
        }
      }
    }
    if (offset !== output.length) return incomplete("historical blob output had unexpected trailing bytes");
  }
  return { complete: true, scannedBlobs, skippedBlobs: 0, findings };
}
