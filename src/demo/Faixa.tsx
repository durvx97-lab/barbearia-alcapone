import { rota } from "@/util";

export function Faixa() {
  return (
    <aside className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-secondary px-4 py-2 text-center text-sm text-secondary-foreground md:[body:has([data-slot=sidebar-container])_&]:pl-[17rem]">
      <span><strong>Demonstração.</strong> Os dados são de mentira e nada é marcado de verdade.</span>
      <nav className="flex gap-4" aria-label="Demonstração">
        <a className="inline-flex min-h-8 items-center underline underline-offset-4" href={rota("")}>Ver como cliente</a>
        <a className="inline-flex min-h-8 items-center underline underline-offset-4" href={rota("painel")}>Ver como barbearia</a>
      </nav>
    </aside>
  );
}
