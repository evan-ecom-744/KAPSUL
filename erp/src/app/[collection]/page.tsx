"use client";
import { useParams } from "next/navigation";
import { getCollection } from "@/lib/schema";
import ListView from "@/components/views/ListView";
import NotFound from "@/components/NotFound";

export default function CollectionPage() {
  const { collection } = useParams<{ collection: string }>();
  const def = getCollection(collection);
  if (!def) return <NotFound />;
  return <ListView key={def.key} def={def} />;
}
