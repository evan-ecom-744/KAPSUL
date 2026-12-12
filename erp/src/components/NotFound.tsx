"use client";
import Link from "next/link";
import { Empty } from "./bits";
import Icon from "./Icon";

export default function NotFound() {
  return (
    <Empty
      title="Page introuvable"
      text="Cette page n'existe pas. Tapez ce que vous cherchez dans la barre de recherche (Ctrl K) ou demandez à Bulle."
      action={
        <Link href="/" className="btn btn-primary">
          <Icon name="home" size={15} /> Retour à l&apos;accueil
        </Link>
      }
    />
  );
}
