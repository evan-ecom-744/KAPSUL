"use client";
import { useParams } from "next/navigation";
import { getCollection } from "@/lib/schema";
import RecordView from "@/components/views/RecordView";
import NotFound from "@/components/NotFound";

export default function NewRecordPage() {
  const { collection } = useParams<{ collection: string }>();
  const def = getCollection(collection);
  if (!def || def.noCreate) return <NotFound />;
  return <RecordView key={`${def.key}-new`} def={def} />;
}
