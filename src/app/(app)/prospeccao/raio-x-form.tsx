"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { CopyField } from "@/components/ui/copy-field";
import { Field, Input, Select } from "@/components/ui/field";
import { NICHES } from "@/lib/prospect/config";
import { gerarRaioX, type RaioXState } from "./actions";

// Raio-X de uma empresa escolhida pela equipe: cliente antigo, indicação, alguém que pediu.
export function RaioXForm() {
  const [state, action, pending] = useActionState<RaioXState, FormData>(gerarRaioX, null);
  return (
    <form action={action} className="mt-3 rounded-[var(--radius-panel)] border border-line bg-surface p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Empresa" htmlFor="rx-name">
          <Input id="rx-name" name="name" required placeholder="Boa Vista Brasília" autoComplete="off" />
        </Field>
        <Field label="Cidade" htmlFor="rx-city">
          <Input id="rx-city" name="city" required placeholder="Brasília" autoComplete="off" />
        </Field>
        <Field label="Busca no Google" htmlFor="rx-query" hint="O que o cliente dela digita no Google.">
          <Input id="rx-query" name="query" required placeholder="móveis planejados em Brasília" autoComplete="off" />
        </Field>
        <Field label="Site (opcional)" htmlFor="rx-site" hint="Ajuda a achar o perfil certo e analisar o site.">
          <Input id="rx-site" name="website" placeholder="boavistabrasilia.com.br" autoComplete="off" inputMode="url" />
        </Field>
        <Field label="Nicho" htmlFor="rx-niche">
          <Select id="rx-niche" name="niche" defaultValue="planejados">
            {Object.entries(NICHES).map(([k, n]) => (
              <option key={k} value={k}>
                {n.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button type="submit" loading={pending}>
          {pending ? "Gerando o Raio-X" : "Gerar Raio-X"}
        </Button>
        <span className="text-sm text-muted">Usa 1 ou 2 buscas do limite grátis do mês. Não manda cartão nem retorno automático.</span>
      </div>
      {state && !state.ok ? <p className="mt-4 text-sm text-danger">{state.error}</p> : null}
      {state?.ok ? (
        <div className="mt-5 space-y-2">
          <p className="text-sm text-ink">
            Raio-X de {state.name} pronto
            {state.profile ? "" : ", sem Perfil da Empresa no Google"}. Mande este link na sua mensagem; quando abrirem, chega o aviso no Telegram. Para
            conferir sem contar como abertura, abra com ?equipe=1 no fim.
          </p>
          <CopyField value={state.url} label="Copiar link do Raio-X" />
        </div>
      ) : null}
    </form>
  );
}
