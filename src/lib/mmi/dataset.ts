import type { MmiDatasetRecord } from "./types";

const ALLOWED_LICENSES = new Set([
  "public-domain",
  "cc0",
  "cc-by",
  "cc-by-sa",
  "odbl",
  "apache-2.0",
  "mit",
  "proprietary-permitted",
]);

const CHECKSUM = /^[a-f0-9]{64}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?$/;

export function validateDatasetRecord(record: MmiDatasetRecord): string[] {
  const errors: string[] = [];
  if (!record.id.trim()) errors.push("id is required");
  if (!record.kind) errors.push("kind is required");
  if (!record.payload || typeof record.payload !== "object")
    errors.push("payload must be an object");
  if (!record.source?.name?.trim()) errors.push("source.name is required");
  if (!/^https:\/\//i.test(record.source?.url ?? "")) errors.push("source.url must be https");
  if (!ALLOWED_LICENSES.has(record.source?.license ?? "")) {
    errors.push("source.license is missing or not approved for training");
  }
  if (!CHECKSUM.test(record.source?.checksumSha256 ?? "")) {
    errors.push("source.checksumSha256 must be a 64-character SHA-256 digest");
  }
  if (!ISO_DATE.test(record.source?.retrievedAt ?? ""))
    errors.push("source.retrievedAt is invalid");
  if (!ISO_DATE.test(record.createdAt ?? "")) errors.push("createdAt is invalid");
  if (record.provenance === "ai-generated" && record.validation.status !== "human-verified") {
    errors.push("AI-generated records must be human-verified before use");
  }
  if (record.validation.status === "human-verified") {
    if (!record.validation.reviewer?.trim()) errors.push("human-verified records need a reviewer");
    if (!ISO_DATE.test(record.validation.reviewedAt ?? "")) {
      errors.push("human-verified records need a valid reviewedAt date");
    }
  }
  return errors;
}

export function canUseForTraining(record: MmiDatasetRecord): boolean {
  return (
    validateDatasetRecord(record).length === 0 && record.validation.status === "human-verified"
  );
}

export function assertTrainingSafe(records: MmiDatasetRecord[]): void {
  const blocked = records.filter((record) => !canUseForTraining(record));
  if (blocked.length > 0) {
    throw new Error(
      `${blocked.length} dataset record(s) are not safe for training: ${blocked
        .slice(0, 5)
        .map((record) => record.id)
        .join(", ")}`,
    );
  }
}

export function datasetReadiness(records: MmiDatasetRecord[]) {
  const total = records.length;
  const humanVerified = records.filter((record) => record.validation.status === "human-verified");
  const machineChecked = records.filter((record) => record.validation.status === "machine-checked");
  const rejected = records.filter((record) => record.validation.status === "rejected");
  return {
    total,
    humanVerified: humanVerified.length,
    machineChecked: machineChecked.length,
    rejected: rejected.length,
    trainable: records.filter(canUseForTraining).length,
  };
}
