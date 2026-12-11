"use client";
import Link from "next/link";
import { Empty } from "./bits";
import Icon from "./Icon";

export default function NotFound() {
  return (
    <Empty
      title="Station inconnue"
      text="Cette page n'existe pas sur le réseau. Tapez où vous voulez aller dans la barre « Où allez-vous ? »."
      action={
        <Link href="/" className="btn btn-primary">
          <Icon name="map" size={15} /> Revenir au plan
        </Link>
      }
    />
  );
}
