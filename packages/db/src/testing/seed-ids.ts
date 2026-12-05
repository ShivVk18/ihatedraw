/** Fixed ids from prisma/seed.ts, for e2e specs and manual checks. */
export const SEED = {
  demoUserId: "u_seed_demo_device_0001",
  guestUserId: "u_seed_guest_device_0002",
  folders: { biology: "seed_folder_biology", business: "seed_folder_business" },
  boards: { krebs: "seed_board_krebs", swot: "seed_board_swot", urlShortener: "seed_board_url_shortener" },
  /** The Krebs board is SHARED with this token; the guest device holds an EDITOR grant. */
  shareToken: "seed-share-token-krebs-0001",
  imageFileId: "seed_image_mitochondrion",
} as const;
