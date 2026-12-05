import "server-only";

/** Blob storage lives in @outpost/storage (fs driver locally, R2 in production). */
export { getBlobStore, storageKeys, type BlobStore } from "@outpost/storage";
