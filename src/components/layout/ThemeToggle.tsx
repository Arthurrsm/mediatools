"use client";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

export const themeScript = `try{if(localStorage.getItem('theme')==='light')document.documentElement.classList.add('light')}catch(e){}`;

export function ThemeToggle() {
  const [light, setLight] = useState(false);
  useEffect(() => setLight(document.documentElement.classList.contains("light")), []);
  const toggle = () => {
    const next = !light;
    setLight(next);
    document.documentElement.classList.toggle("light", next);
    try { localStorage.setItem("theme", next ? "light" : "dark"); } catch { /* modo privado */ }
  };
  return (
    <button type="button" onClick={toggle} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-text"
      aria-label={light ? "Ativar tema escuro" : "Ativar tema claro"} title={light ? "Tema escuro" : "Tema claro"}>
      {light ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}
