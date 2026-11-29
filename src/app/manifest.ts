import type { MetadataRoute } from "next";

/** CMS instalável na tela inicial (Safari → Compartilhar → Adicionar à Tela de Início). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OutBox CMS",
    short_name: "OutBox",
    description: "Clientes, artigos, Instagram e LinkedIn da OutBox.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f2f2f7",
    theme_color: "#f2f2f7",
    lang: "pt-BR",
    icons: [
      { src: "/app-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
