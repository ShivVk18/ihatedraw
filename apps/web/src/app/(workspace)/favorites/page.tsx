import type { Metadata } from "next";
import { FavoritesPage } from "@/workspace/components/CollectionPages";

export const metadata: Metadata = { title: "Favorites" };

export default function Page() {
  return <FavoritesPage />;
}
