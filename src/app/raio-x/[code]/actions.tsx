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

const WhatsIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.8-1.2.2-.6.2-1.1.1-1.2l-.5-.3Z" />
  </svg>
);

const CalendarIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7 2h2v2h6V2h2v2h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2V2Zm12 8H5v9h14v-9ZM7 12h4v4H7v-4Z" />
  </svg>
);

/** Botão principal: agenda (quando o link da agenda está no Painel) ou WhatsApp. Os dois contam como "Quero corrigir". */
export function Actions({ code, href, booking, track }: { code: string; href: string; booking: string | null; track: boolean }) {
  useEffect(() => {
    if (track) signal(code, "abriu");
  }, [code, track]);
  const tap = () => track && signal(code, "quero_corrigir");
  if (booking) {
    return (
      <>
        <a className="rx-button" href={booking} target="_blank" rel="noopener" onClick={tap}>
          <CalendarIcon />
          Agendar uma conversa
        </a>
        <a className="rx-alt" href={href} target="_blank" rel="noopener" onClick={tap}>
          Prefiro falar pelo WhatsApp
        </a>
      </>
    );
  }
  return (
    <a className="rx-button" href={href} target="_blank" rel="noopener" onClick={tap}>
      <WhatsIcon />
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
