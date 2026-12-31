import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { Site } from "./Site";
import { MeuHorario } from "./MeuHorario";
import { MeusHorarios } from "./MeusHorarios";

const Faixa = import.meta.env.MODE === "demo" ? lazy(() => import("./demo/Faixa").then(m => ({ default: m.Faixa }))) : null;
const Painel = lazy(() => import("./Painel"));

const [, pagina, codigo] = ("/" + location.pathname.slice(import.meta.env.BASE_URL.length)).split("/");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {Faixa && <Suspense fallback={null}><Faixa /></Suspense>}
    {pagina === "painel" ? <Suspense fallback={null}><Painel /></Suspense>
      : pagina === "horario" && codigo ? <MeuHorario codigo={codigo} />
      : pagina === "meus-horarios" ? <MeusHorarios />
      : <Site />}
  </StrictMode>,
);
