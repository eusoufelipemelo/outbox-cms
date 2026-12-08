"use client";

import { useEffect, useState } from "react";

// Sinais da página do Raio-X para o CMS (abertura, "Quero corrigir isso", saída da lista).

function signal(code: string, t: "abriu" | "quero_corrigir" | "saiu") {
  const body = JSON.stringify({ code, t });
  try {
    if (navigator.sendBeacon && navigator.sendBeacon("/api/v1/raio-x", body)) return;
  } catch {}
  void fetch("/api/v1/raio-x", { method: "POST", body, keepalive: true }).catch(() => {});
}

export function Actions({ code, href, track }: { code: string; href: string; track: boolean }) {
  useEffect(() => {
    if (track) signal(code, "abriu");
  }, [code, track]);
  return (
    <a className="rx-button" href={href} target="_blank" rel="noopener" onClick={() => track && signal(code, "quero_corrigir")}>
      Quero corrigir isso
    </a>
  );
}

export function Optout({ code, done }: { code: string; done: boolean }) {
  const [left, setLeft] = useState(done);
  if (left) return <p className="rx-optout-done">Pronto. A OutBox não vai mais mandar mensagens para vocês.</p>;
  return (
    <button
      type="button"
      className="rx-optout"
      onClick={() => {
        signal(code, "saiu");
        setLeft(true);
      }}
    >
      Não quero receber contato
    </button>
  );
}
