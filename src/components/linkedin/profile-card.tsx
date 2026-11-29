"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { publishArticleToProfile } from "@/lib/data/linkedin-actions";

type PostOpt = { id: string; title: string };

/** Perfil pessoal de quem conectou: os artigos da OutBox saem daqui, escritos em primeira pessoa. */
export function LiProfileCard({ name, posts, target }: { name: string; posts: PostOpt[]; target: string }) {
  const [pending, start] = useTransition();
  const [postId, setPostId] = useState("");

  const publish = () =>
    start(async () => {
      const r = await publishArticleToProfile(postId);
      if (r.ok) {
        toast.success(r.message ?? "Publicado");
        setPostId("");
      } else toast.error(r.error ?? "Não foi possível publicar.");
    });

  return (
    <section className="mb-6 rounded-[var(--radius-panel)] border border-line bg-surface">
      <div className="p-4 sm:p-5">
        <p className="text-[16px] font-semibold text-ink">{name}, perfil pessoal</p>
        <p className="mt-0.5 max-w-[70ch] text-[13px] text-muted">
          {target} O texto sai em primeira pessoa, com a capa e o link para o blog. O carrossel do programa diário também vem para cá.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3 sm:px-5">
        <label className="sr-only" htmlFor="li-profile-post">
          Artigo da OutBox para publicar no perfil
        </label>
        <Select id="li-profile-post" value={postId} onChange={(e) => setPostId(e.target.value)} className="min-w-0 flex-1 basis-full sm:max-w-md sm:basis-0">
          <option value="">{posts.length ? "Escolha um artigo da OutBox" : "A OutBox ainda não tem artigo no ar"}</option>
          {posts.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </Select>
        <Button size="sm" disabled={!postId} loading={pending} onClick={publish}>
          <Send className="size-3.5" aria-hidden />
          Publicar no meu perfil
        </Button>
      </div>
    </section>
  );
}
