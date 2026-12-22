"use client";

import { useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import type { SlideSpec } from "@/lib/show/spec";
import type { SlidePatch } from "@/lib/show/redo";

type PhotoChoice = "keep" | "new" | "remove" | "book";

const KIND_NAME: Record<SlideSpec["kind"], string> = {
  cover: "Capa",
  editorial: "Lâmina",
  closing: "Fechamento",
  tweet: "Lâmina",
};

/**
 * Editor de uma lâmina do programa diário: campos já preenchidos com o texto atual e a escolha da foto.
 * Só manda para o servidor o que mudou; o resto continua igual.
 */
export function SlideEditor({
  spec,
  index,
  total,
  preview,
  scheduledNote,
  pending,
  onSubmit,
  onClose,
}: {
  spec: SlideSpec;
  index: number;
  total: number;
  preview: string;
  scheduledNote: string | null;
  pending: boolean;
  onSubmit: (patch: SlidePatch) => void;
  onClose: () => void;
}) {
  const initial = fieldsOf(spec);
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [photo, setPhoto] = useState<PhotoChoice>("keep");
  const [scene, setScene] = useState("");
  const [ask, setAsk] = useState("");
  const id = (k: string) => `slide-${index}-${k}`;
  const set = (k: string) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));

  const changedText = Object.keys(initial).some(
    (k) => (values[k] ?? "") !== (initial[k] ?? ""),
  );
  const canSubmit = changedText || photo !== "keep" || ask.trim().length > 2;
  const hasImage = spec.kind !== "closing" && Boolean(spec.image);
  const photoOptions: { value: PhotoChoice; label: string }[] =
    spec.kind === "closing"
      ? [
          { value: "keep", label: "Manter a foto" },
          { value: "book", label: "Trocar por outra foto do book" },
        ]
      : [
          { value: "keep", label: hasImage ? "Manter a foto" : "Sem foto" },
          {
            value: "new",
            label: hasImage ? "Gerar outra foto" : "Gerar uma foto",
          },
          ...(spec.kind === "cover" && spec.portrait
            ? [{ value: "book" as const, label: "Trocar por outra foto do book" }]
            : []),
          ...(hasImage && spec.kind !== "cover"
            ? [{ value: "remove" as const, label: "Tirar a foto" }]
            : []),
        ];

  function submit() {
    const patch: SlidePatch = {};
    if (ask.trim()) patch.instruction = ask.trim();
    for (const k of Object.keys(initial))
      if ((values[k] ?? "") !== (initial[k] ?? ""))
        (patch as Record<string, string>)[k] = values[k] ?? "";
    if (photo === "new") {
      patch.newImage = true;
      if (scene.trim()) patch.imagePrompt = scene.trim();
    }
    if (photo === "remove") patch.removeImage = true;
    if (photo === "book") patch.newPhoto = true;
    onSubmit(patch);
  }

  return (
    <div className="mt-3 rounded-[var(--radius-panel)] border border-line bg-sunken p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold text-ink">
            Refazer {KIND_NAME[spec.kind].toLowerCase()}{" "}
            {spec.kind === "cover" ? "" : `${index + 1} de ${total}`}
          </h3>
          <p className="mt-0.5 text-[13px] text-muted">
            Só esta lâmina é desenhada de novo; as outras ficam como estão.
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onClose}
          aria-label="Fechar o editor da lâmina"
          disabled={pending}
        >
          <X className="size-4" aria-hidden />
        </Button>
      </div>

      <div className="mt-4 grid gap-5 sm:grid-cols-[180px_minmax(0,1fr)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={preview}
          alt={`Lâmina ${index + 1} como está agora`}
          className="w-[180px] rounded-[10px] border border-line object-cover"
        />

        <div className="space-y-4">
          <Field
            label="O que você quer mudar?"
            htmlFor={id("ask")}
            hint="Escreva do seu jeito. Ex.: “aumenta o texto”, “deixa a pessoa maior”, “troca a foto por uma oficina”, “manchete mais curiosa”."
          >
            <Textarea
              id={id("ask")}
              rows={2}
              value={ask}
              onChange={(e) => setAsk(e.target.value)}
              maxLength={600}
              placeholder="Ex.: aumenta o texto e deixa a foto mais fechada"
            />
          </Field>

          <details className="group rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 open:pb-4">
            <summary className="cursor-pointer select-none text-[13.5px] font-medium text-ink">
              Editar o texto e a foto direto
            </summary>
            <div className="mt-3 space-y-4">
              {fieldDefs(spec).map((f) => (
                <Field
                  key={f.key}
                  label={f.label}
                  htmlFor={id(f.key)}
                  hint={f.hint}
                >
                  {f.long ? (
                    <Textarea
                      id={id(f.key)}
                      rows={f.rows ?? 3}
                      value={values[f.key] ?? ""}
                      onChange={set(f.key)}
                      maxLength={f.max}
                    />
                  ) : (
                    <Input
                      id={id(f.key)}
                      value={values[f.key] ?? ""}
                      onChange={set(f.key)}
                      maxLength={f.max}
                    />
                  )}
                </Field>
              ))}

              <fieldset>
                <legend className="text-sm font-medium text-ink">Foto</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {photoOptions.map((o) => (
                    <label
                      key={o.value}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-[13.5px] transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ink/30 ${
                        photo === o.value
                          ? "border-ink bg-ink text-surface"
                          : "border-line bg-surface text-text hover:border-ink/40"
                      }`}
                    >
                      <input
                        type="radio"
                        name={id("photo")}
                        value={o.value}
                        checked={photo === o.value}
                        onChange={() => setPhoto(o.value)}
                        className="sr-only"
                      />
                      {o.label}
                    </label>
                  ))}
                </div>
                {photo === "new" ? (
                  <Field
                    className="mt-3"
                    label="O que deve aparecer na foto (opcional)"
                    htmlFor={id("scene")}
                    hint="Em branco, a IA usa a mesma cena de antes. A foto nova leva cerca de 1 minuto."
                  >
                    <Input
                      id={id("scene")}
                      value={scene}
                      onChange={(e) => setScene(e.target.value)}
                      placeholder="Ex.: mesa de escritório com notebook e um caderno aberto"
                      maxLength={400}
                    />
                  </Field>
                ) : null}
              </fieldset>
            </div>
          </details>

          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <Button
              size="sm"
              disabled={!canSubmit || pending}
              loading={pending}
              onClick={submit}
            >
              <RefreshCw className="size-3.5" aria-hidden />
              Refazer lâmina
            </Button>
            <span className="text-[13px] text-muted">
              {pending
                ? "Refazendo… com foto nova leva cerca de 1 minuto."
                : (scheduledNote ?? "O post continua como rascunho.")}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

type FieldDef = {
  key: string;
  label: string;
  long?: boolean;
  rows?: number;
  max: number;
  hint?: string;
};

function fieldDefs(spec: SlideSpec): FieldDef[] {
  switch (spec.kind) {
    case "cover":
      return [
        {
          key: "headline",
          label: "Manchete",
          max: 110,
          hint: "Curta e forte: até umas 8 palavras ficam no tamanho grande.",
        },
        { key: "kicker", label: "Linha laranja", max: 80 },
      ];
    case "editorial":
      return [
        { key: "title", label: "Título", max: 70 },
        { key: "text", label: "Texto", long: true, max: 260 },
        {
          key: "highlight",
          label: "Frase em destaque (laranja)",
          max: 120,
          hint: "Pode deixar em branco.",
        },
      ];
    case "closing":
      return [
        {
          key: "text",
          label: "Texto do fechamento",
          long: true,
          rows: 2,
          max: 160,
        },
        { key: "cta", label: "Chamada na caixa laranja", max: 90 },
      ];
    case "tweet":
      return [
        { key: "text", label: "Texto", long: true, max: 260 },
        {
          key: "bold",
          label: "Frase em negrito",
          max: 120,
          hint: "Pode deixar em branco.",
        },
      ];
  }
}

function fieldsOf(spec: SlideSpec): Record<string, string> {
  switch (spec.kind) {
    case "cover":
      return { headline: spec.headline, kicker: spec.kicker };
    case "editorial":
      return { title: spec.title, text: spec.text, highlight: spec.highlight };
    case "closing":
      return { text: spec.text, cta: spec.cta };
    case "tweet":
      return { text: spec.text, bold: spec.bold };
  }
}
