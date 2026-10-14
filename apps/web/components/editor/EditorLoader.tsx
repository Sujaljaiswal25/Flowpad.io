"use client";

import dynamic from "next/dynamic";

// The editor needs browser APIs (canvas, localStorage), so it is never rendered on the
// server. ssr: false only works inside a Client Component, hence this wrapper.
const Editor = dynamic(() => import("./Editor").then((module) => module.Editor), {
  ssr: false,
});

export function EditorLoader() {
  return <Editor />;
}
