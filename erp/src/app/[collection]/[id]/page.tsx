"use client";
import { useParams } from "next/navigation";
import { getCollection } from "@/lib/schema";
import RecordView from "@/components/views/RecordView";
import NotFound from "@/components/NotFound";

export default function RecordPage() {
  const { collection, id } = useParams<{ collection: string; id: string }>();
  const def = getCollection(collection);
  if (!def) return <NotFound />;
  return <RecordView key={`${def.key}-${id}`} def={def} id={id} />;
}
