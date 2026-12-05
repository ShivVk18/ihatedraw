import "server-only";

/** Blob storage lives in @sketchdoc/storage (fs driver locally, R2 in production). */
export { getBlobStore, storageKeys, type BlobStore } from "@sketchdoc/storage";
